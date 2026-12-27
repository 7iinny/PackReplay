# 静置校准能消掉电流偏差吗？

电流表若始终多读 0.1 A，24 小时就会多记 2.4 Ah。对 G17 的 270 Ah，这相当于 **0.889 个百分点**。现在给估计器一条额外线索，每静置满一个完整小时，允许读取一次带噪声的组开路电压。它能把偏差估计到多准？

这项自拟练习可联系自动控制理论（ENER3057M）的状态估计，也可延伸到电储方向的信号分析与处理（EE2001M），观察测量噪声和采样时机的影响。课名见浙江大学本科生院[专业原页](https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm)所附[2026 级培养方案第 6 页](https://bksy.zju.edu.cn/_upload/article/files/64/57/e9d852ea448bbc55d52014866871/bf5d001e-d272-480d-a760-00841d6197b7.pdf#page=6)。这是项目内的选做实验。

## 先动手，再推导

1. 选择「光储算力园区」原计划，重置样例。进入「对照实验 → 测量漂移」，选 G17，让电流零点偏差保持 +0.1 A。此时先看未经修正的安时积分。
2. 勾选「启用静置校准」，电压噪声标准差设为 2 mV，种子为 2026。切换到「误差」查看两条曲线在零线两侧的位置，再点「保存实验数据」导出 `PackReplay-drift.json`。开关只改变估计和专项导出，不会更改回放的充放电指令、物理边界或组状态。
3. 把噪声改成 0，再把电流偏置改成 0、噪声恢复 2 mV。先预测哪种方法更准，再核对两个均方根误差（RMSE）。最后更换种子，检验结论能否重复。

| G17 的默认对照 | 安时积分 | 静置校准 |
| --- | ---: | ---: |
| 03:00 的 SOC，真值 90% | 90.111% | 89.731% |
| 24:00 的 SOC，真值 10% | 10.889% | 10.011% |
| 24 个小时末的 RMSE | 0.5292 个百分点 | 0.1241 个百分点 |

校准后的日末偏置估计为 **+0.09872 A**。第一笔观测只有 3.996813 V，比理想值 4 V 低。该次更新让 SOC 误差从 +0.111 个百分点变为 −0.269 个百分点，绝对值反而增加。后面还有 15 次观测。这一次的全天改善不保证每次、每个时刻都改善。

## 哪些时刻有电压观测？

00:00 初始 SOC 已知，不计为观测。只在刚结束的整小时内，**实际充入和放出都为零**时，模拟一笔组开路电压。整小时是否静置由模拟器提供的工作状态确定，估计器不能根据带偏置的电流表自行断定。

- 01:10:39 才停止充电，01:00–02:00 内还有电流。02:00 不采样，03:00 才是第一个观测点。
- 18:00 时 G17 已到下限，该时段的放电指令完全未执行。18:00–19:00 全程没有电流，19:00 可以观测。
- 默认共 16 个点，落在 03–09、15–17、19–24 的整点。图上只连整点样本，小时内的中断位置请查看回放台。

生成器用 [EnergyStorageLab 电芯模型](https://github.com/7iinny/EnergyStorageLab/blob/main/src/core/cell.ts#L58-L61) 的合成直线 $U_{\mathrm{oc}}=3.1+z$，其中 $z$ 是 0 到 1 的 SOC 比例，电压单位为 V。原模型的讲解区间为 10%–90%，超出时这里只作线性外推。该电压只供生成静置观测，功率回放仍按每组 3.6 V 换算，互不替代。

## 分清模拟器、估计器和评分

[实现](../src/experiments/observer.ts)把这三步分开。

1. 模拟器计算小时内实际流过的安时量，除以 1 h 得到平均电流 $I_k$。充入为正，模拟读数 $I^m_k=I_k+b$。只有静置小时末额外生成 $U_k=3.1+z_k+v_k$。$v_k$ 为零均值高斯噪声，标准差是界面值除以 1000 后的伏数。
2. `estimateFromReadings` 只接收容量、已知初始 SOC、读数序列与噪声标准差。它逐时更新，不接收真实偏置、真实 SOC 序列、调度计划或未来观测。练习保留静置时的电流读数参与积分，没有把“此时实际电流为零”另外当作直接测量偏置的方程。
3. 最后才将估计结果与模拟真值比较。两条估计路径都不截断，避免把越界误差藏起来。每个小时末按 $e_k=\hat z_k-z_k$ 求误差，页面值为 $100\sqrt{\sum_{k=1}^{24} e_k^2/24}$ 个百分点。初值已知，所以分母用 24。

## 双状态卡尔曼滤波

设组容量 $Q$ 以 Ah 计，$\Delta t=1$ h。状态 $x=[z,b]^\mathsf{T}$ 包括 SOC 和恒定电流偏置。初始估计为 $[z_0,0]^\mathsf{T}$。初始 SOC 精确，偏置先验标准差选 0.5 A，这是一个教学参数。假定容量已知，除恒定偏置外没有电流噪声，也没有额外过程噪声。由此得到预测式

$$
F=\begin{bmatrix}1&-\Delta t/Q\\0&1\end{bmatrix},
\quad B=\begin{bmatrix}\Delta t/Q\\0\end{bmatrix},
\quad P_0=\operatorname{diag}(0,0.5^2),
$$

$$
\hat x_k^-=F\hat x_{k-1}+B I_k^m,\qquad P_k^-=F P_{k-1}F^\mathsf{T}.
$$

没有电压读数时，保留预测值。有读数时，把电压减去 3.1 V，再按每单位 SOC 对应 1 V 换算成观测 $y_k$。取 $H=[1,0]$，2 mV 的噪声对应 $R=0.002^2$。按[斯坦福 STATS 306B 第 11 讲的预测与校正公式](https://web.stanford.edu/class/stats306b/doc/stats306b-spring14-lecture11_scribed.pdf#page=2)更新

$$
K_k=\frac{P_k^-H^\mathsf{T}}{H P_k^-H^\mathsf{T}+R},\qquad
\hat x_k=\hat x_k^-+K_k(y_k-H\hat x_k^-).
$$

这里可把协方差写得更简单。到第 $k$ 小时，偏置每增加 1 A，积分 SOC 就要下调 $a_k=k\Delta t/Q$。初始值准确且没有其他过程扰动，所以 $P_k^-=s_b^2[-a_k,1]^\mathsf{T}[-a_k,1]$，其中 $s_b$ 是这次校正前的偏置标准差。令 $D=\sqrt{(a_k s_b)^2+R}$，两项增益分别为

$$
K_z=(a_k s_b/D)^2,\qquad K_b=-a_k s_b^2/D^2,\qquad
s_b^{\mathrm{new}}=s_b\sqrt R/D.
$$

代码只保存 $s_b$，用 `Math.hypot` 计算 $D$，避免相近的协方差数值相减。若电压完全无噪声，首次有效观测后偏置不确定度归零。后续 $D=0$ 时跳过重复更新，观测点仍保留。首次校准前的误差仍参与全天评分。

## 不重写滤波器也能核对

取带噪声的专项导出，在文件所在目录执行这段 Python。它把静置观测视为带先验的一元最小二乘问题，直接核对日末偏置。每个观测点的解释变量为 $a_k$，因变量为积分 SOC 与电压换算 SOC 之差。只需标准库。

```python
import json
import math
from pathlib import Path

doc = json.loads(Path("PackReplay-drift.json").read_text(encoding="utf-8-sig"))
values = doc["values"]
points = values["points"]
q = doc["input"]["groups"][int(doc["group"][1:]) - 1]["capacityAh"]
sigma = values["noiseMV"] / 1000
num, den = 0.0, (sigma / 0.5) ** 2
for p in points[1:]:
    if p["restVoltageV"] is not None:
        a = p["hour"] / q
        num += a * (p["integratedSoc"] - (p["restVoltageV"] - 3.1))
        den += a * a

bias = num / den if den else 0.0
print(f"日末偏置估计 {bias:+.5f} A")
assert math.isclose(bias, values["estimatedBiasA"], abs_tol=1e-8, rel_tol=1e-8)
```

`values.points` 共 25 行，首行没有前一小时的读数。`restVoltageV` 缺失时为 `null`，`calibrated` 标记有观测的点。`rawRmse`、`correctedRmse` 以 SOC 比例保存，乘 100 可与网页的百分点对照。关闭开关后，`values` 恢复为原有的积分数组。完整回放 JSON 的复核方法见[课程讲义](experiments.md)。

噪声使用与[容量抽样](../src/experiments/groups.ts)相同的整数递推规则，每次有观测时消耗两个均匀样本，用 $\sqrt{-2\ln u_1}\cos(2\pi u_2)$ 生成一个标准正态样本。固定种子和观测顺序即可重复实验。[自动化测试](../tests/observer.test.ts)还检查了同读数、不同真值的情形。若全天没有静置，估计器无法从电流读数单独区分电流和偏置，校正轨迹会与积分轨迹重合。

滤波理论可追溯至 [Kalman 1960 年原文](https://doi.org/10.1115/1.3662552)。这里的一小时静置条件、初始标准差和噪声强度均为项目设定。模型没有描述电压弛豫、滞回、温度变化、容量辨识或真实传感器的动态误差，不用于设备控制或安全判断。
