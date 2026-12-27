# PackReplay

**调度计划显示 82% 时，电池包里为什么已经有一组充到了 90%？**

[打开回放台](https://7iinny.github.io/PackReplay/?lang=zh) · [直接看重排结果](https://7iinny.github.io/PackReplay/?lang=zh&plan=revised) · [下载离线课堂包](https://github.com/7iinny/PackReplay/releases/latest/download/PackReplay-study.zip) · [English](README.en.md)

PackReplay 把一份 24 小时充放电计划放进容量和初始荷电状态不同的串联组中，找出哪组最先受限、哪几小时执行不完，以及调度器还能用多少充电空间。网页在浏览器本地计算，提供中英文和明暗主题。

[![回放台展示 100 个串联组，G17 先达到上限，时间轴和逐时账本可关联检查](docs/images/replay-zh.png)](https://7iinny.github.io/PackReplay/?lang=zh)

## 三分钟复现实验

1. 打开[光储算力园区](https://7iinny.github.io/PackReplay/?case=studio&lang=zh)。100 个串联组中，99 组的容量为 300 Ah，G17 只有 270 Ah。初始 SOC 都是 10%，单组上限都是 90%。
2. 点击 **定位**，再选 **放大 2 小时**。按小时内恒功率插值，G17 在 **01:10:39** 先到达充电上限。调度侧此时只显示 82%。
3. 打开[逐时账本](https://7iinny.github.io/PackReplay/?lang=zh#ledger)，勾选 **仅受限时段**。即使日末储能偏差为零，中途也有未执行的电量。
4. 回到回放台，选择 **查看重排结果**。WattShift 仅将调度侧上限收紧到 82%，仍按原有组参数和 90% 的物理上限回放。

| 全天指标 | 原计划 | WattShift 重排 |
| --- | ---: | ---: |
| 调度侧上限 | 90% | 82% |
| 电池包额定容量 | 108 kWh | 108 kWh |
| 未执行充电量，交流侧 | 9.1074 kWh | 0 kWh |
| 未执行放电量，交流侧 | 8.1966 kWh | 0 kWh |
| 计划成本，含放电折旧 | 1,171.4435 元 | 1,177.9461 元 |

G17 从 10% 到 90% 还能接收 216 Ah，按 360 V 参考电压折合 77.76 kWh，比全一致包少 8.64 kWh。原计划和重排计划的成本相差约 **6.50 元**，按未舍入数值相减得到。原计划被截断后实际发生的电费需要另算。[模型与边界](docs/model.md)

## 四个项目如何分工

| 项目 | 输入与输出 |
| --- | --- |
| [EnergyStorageLab](https://7iinny.github.io/EnergyStorageLab/#pack) | 定义电芯与串并联结构。发送电池包设计，或导出电池包 CSV。 |
| [WattShift](https://7iinny.github.io/WattShift/) | 在负荷、光伏与任务约束下选择开工时间和电池指令。发送联合计划，或导出完整结果 JSON。 |
| **PackReplay** | 固定原指令，逐组回放。返回修正后的调度范围和原始物理边界，供 WattShift 重排并再次验证。 |
| [FeederScope](https://7iinny.github.io/FeederScope/) | 选择 **导出实验 → 发送到 FeederScope**，或导入完整回放 JSON。按中断分钟把一小时拆成原功率和停机两段，分别检查线路。 |

两个来源的额定容量应当一致。仅有计划时可使用标明来源的推算拓扑。直接发送会替换任务名和编号，仍包含负荷、价格等数值。下载文件会保留原任务标识，分享前请检查内容。四个网页都支持文件交接。[电池包与计划的操作步骤](docs/interop.md)

PackReplay 1.1 与 WattShift 1.2 起，联合计划中的 24 个净购电上限在重排时保留。含限额的输入、完整结果和回放存档采用 v2，旧版会拒绝，避免漏掉限额。无限额的 v1 文件仍可导入。电池被截断后可能超限，请把实际回放送至 FeederScope 复核。

## 四个可以自己改参数的实验

| 问题 | 课程联系 | 试一试 |
| --- | --- | --- |
| 平均容量一样，能用的能量相同吗？ | 储能原理、计算方法 | [同均值对照](https://7iinny.github.io/PackReplay/?trial=mean#experiments)中两包平均容量都是 285 Ah，可用窗口相差 4.32 kWh。 |
| 组数增多，窗口未达标概率怎么变？ | 概率论与数理统计、科研训练基础 | [随机离散](https://7iinny.github.io/PackReplay/?trial=random#experiments)对照固定种子抽样、分位数和解析概率。 |
| 多余电量被消耗或转移，损失各是多少？ | 电化学储能基础、电力储能技术 | [均衡策略](https://7iinny.github.io/PackReplay/?trial=balance#experiments)比较停置时不均衡、被动均衡和主动均衡。 |
| 电流表偏高 0.1 A 会怎样？ | 微机原理与工业物联网、自动控制理论 | [测量漂移](https://7iinny.github.io/PackReplay/?trial=drift&rest=1&view=error#experiments)比较安时积分和双状态线性卡尔曼滤波，查看噪声对校准效果的影响。 |

[课程讲义](docs/experiments.md) · [观测模型](docs/observer.md) · [复算笔记本](examples/PackReplay.ipynb) · [单文件网页](https://github.com/7iinny/PackReplay/releases/latest/download/PackReplay.html)

<details>
<summary>查看静置校准实验</summary>

[![电流偏置估计和逐时误差图，首个校准点误差暂时增大](docs/images/observer-zh.png)](https://7iinny.github.io/PackReplay/?trial=drift&rest=1&view=error#experiments)

使用种子 2026 和 2 mV 电压噪声标准差时，首个静置电压观测让绝对误差增大，但全天 24 个时段末的均方根误差从 0.5292 降至 0.1241 个百分点。改变种子和噪声再试一次。
</details>

## 独立核对

课堂包解压后打开 `START-HERE.html`。仅运行复算脚本需要 Python 3.8 或更高版本，无需安装第三方库。命令行回放使用 Node.js 24 或更高版本。

```sh
python examples/check_replay.py examples/studio.json
python examples/check_replay.py examples/studio-replanned.json
node scripts/replay.mjs --demo studio --format ledger
node scripts/replay.mjs --pack examples/EnergyStorageLab-pack.csv --plan examples/WattShift-result.json --groups examples/groups.csv
```

[命令行和批量复算](docs/cli.md) · [课堂包说明](docs/study-pack.md) · [可编辑的组参数样例](examples/groups.csv)

## 本地开发

使用 Node.js 24 和 pnpm 11。浏览器测试在 Windows 默认启用 Edge，在其他系统使用 Playwright Chromium。

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
pnpm test:e2e
pnpm test:learning
pnpm test:layout
python -X utf8 -B scripts/study_pack.py
```

`pnpm verify` 运行构建、数值测试与浏览器验收。三个仓库并列检出并分别安装依赖后，可运行 `pnpm test:interop` 验证三站往返。详细环境、真实发布站和断网验收见[贡献说明](CONTRIBUTING.md)。

## 使用范围与来源

模型使用合成教学数据，按标称电压、串联组共享安时量、固定交流往返效率和小时内恒功率计算。它只检查给定的电量约束。动态端电压、组内并联不均、温控、老化及硬件保护未建模。请勿用它控制实际设备或作安全、投资判断。

课程练习参考[浙江大学储能科学与工程培养方案](https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm)，属独立开源项目。样例和部分工具沿用 [EnergyStorageLab](https://github.com/7iinny/EnergyStorageLab) 与 [WattShift](https://github.com/7iinny/WattShift) 的 [MIT 许可](docs/sample-license.txt)。

界面使用 [React](https://github.com/facebook/react)、[D3 Shape](https://github.com/d3/d3-shape)、[Radix Colors](https://github.com/radix-ui/colors)、[Lucide](https://github.com/lucide-icons/lucide) 和 [IBM Plex Sans](https://github.com/IBM/plex)。电池包示意图由项目的 SVG 组件绘制。第三方声明随离线版分发。[项目许可](LICENSE)
