# 从 24 条指令算出首次受限时刻

在 [studio 算例](../src/bridge/demo.ts) 中，WattShift 要求 00:00 起充电 80 kW，01:00 起改为 11.073596613 kW。**01:10:39 左右，G17 先充到 90%，其余 99 组仍在 82%。** 全部放回起点后，日末偏差为零。要判断这一天能否按计划执行，仍需检查中间每一段的指令。

[命令行复算](cli.md) · [物理窗口](../src/core/physics.ts) · [回放源码](../src/core/replay.ts) · [独立逐组验算](../tests/replay.test.ts)

## 1. 先算每组还能接收或放出多少 Ah

把电池包看作 `S` 个串联组，每组由 `P` 节电芯并联。已知每组的实际容量 `Cᵢ`（Ah），其中已经包含并联的贡献。串联各组流过相同的电流，所以从零点起的净转移量 `q`（Ah）对所有组相同。充入为正，放出为负。

| 量                       | 公式                     | studio              |
| ------------------------ | ------------------------ | ------------------- |
| 拓扑                     | `S × P`                  | 100S100P            |
| 整包参考电压             | `V = 3.6 S`              | 360 V               |
| 每 Ah 对应的整包内部能量 | `k = V / 1000`           | 0.36 kWh/Ah         |
| 额定 Ah                  | `C₀ = capacityKWh / k`   | 108 / 0.36 = 300 Ah |
| 每组实际 SOC             | `sᵢ(q) = sᵢ(0) + q / Cᵢ` | 所有组从 10% 开始   |

对每组同时要求 `a ≤ sᵢ(q) ≤ b`，其中 `a = minSoc`，`b = maxSoc`。取各组允许区间的交集。

```text
L = maxᵢ [(a − sᵢ(0)) Cᵢ]        最多还能放出 −L Ah
U = minᵢ [(b − sᵢ(0)) Cᵢ]        最多还能充入  U Ah
可执行区间为 [L, U]，初值 q = 0
```

在 10%–90% 窗口内，G17 容量 270 Ah，只能再接收 `270 × 0.8 = 216 Ah`。其余各组还能接收 240 Ah。故整包 `L = 0`、`U = 216`，可用能量为 `216 × 0.36 = 77.76 kWh`，比额定窗口的 86.40 kWh 少 8.64 kWh。此时 G17 到达 90%，其余组处于 `10% + 216 / 300 = 82%`。

## 2. 找出指令何时必须停止

每行代表从整点开始、恒定交流功率持续一小时的指令。`charge` 和 `discharge` 用 kW 表示，均为非负数，同一小时至多一个非零。交流往返效率取自 WattShift，单程系数 `η = √efficiency`。充放各计算一次相应方向的损耗。EnergyStorageLab 恒流实验的直流往返效率只留作来源信息，避免重复扣损。

```text
Δq = (charge × η − discharge / η) × 1 h / k
```

每小时从实际起点 `q` 出发。充电剩余空间 `R = U − q`，放电剩余空间 `R = q − L`。

- 若 `|Δq| ≤ R`，整段执行。恰好在整点触边、之后空闲或反向，都没有未执行电量。
- 若 `|Δq| > R`，只执行 `f = R / |Δq|` 小时。开始计时的小时号为 `h`，截断时刻距零点 `60(h + f)` 分钟。已经贴边且继续向外时，`f = 0`。
- 截断前按原功率运行，之后停到下一整点。下个小时从实际状态执行下一条原指令。`limits` 每个被截断的小时记一条，`firstLimit` 取第一条。平手时保留全部限制组。

在 studio 中，充满 G17 需要交流输入 `77.76 / √0.9 = 81.966236952 kWh`。第一小时已输入 80 kWh，第二小时只需 `(81.966236952 − 80) / 11.073596613 ≈ 0.177561 h`。所以首次受限在第 70.65365 分钟。这里直接解线性方程，时间轴的采样间隔不影响结果。

`plannedAh` 累计每条完整指令，`actualAh` 逐时累计实际执行部分。两条轨迹从首次受限后可以分开。举例说，充电过量被截断，下一小时的放电依然会立刻降低实际 SOC。若只把整天原计划逐点限制到上下界，会错误地让实际 SOC 继续停在上限。

## 3. 对账与两个对照组

`actualCharge`、`actualDischarge`、`missedCharge`、`missedDischarge` 都是交流侧时段电量或全天合计，单位 kWh。令 `C`、`D` 为实际充入、放出电量，`Mᶜ`、`Mᵈ` 为对应未执行量。

```text
内部能量变化 actualDeltaKWh = k × actualAh = C η − D / η
转换损耗 lossKWh             = C (1 − η) + D (1 / η − 1)
交流净输入 C − D             = actualDeltaKWh + lossKWh
末端偏差 endDeviationKWh     = actualDeltaKWh − plannedDeltaKWh
                             = Mᵈ / η − Mᶜ η
```

默认原计划少充 `8.64 / √0.9 ≈ 9.10736 kWh`，少放 `8.64 × √0.9 ≈ 8.19662 kWh`。两者对应的内部能量恰好相抵。电池未执行的指令对后续电网购电、弃光和费用的影响，需要另行计算。

| 回放对象             | 各组容量         | 各组初始 SOC             | studio 可用能量 |
| -------------------- | ---------------- | ------------------------ | --------------- |
| 额定一致组 `nominal` | 额定 Ah          | 调度起点 `a`             | 86.4000 kWh     |
| 同均值组 `mean`      | 实际容量算术均值 | 以实际容量加权的平均 SOC | 86.3136 kWh     |
| 实际组               | 每组输入值       | 每组输入值               | 77.7600 kWh     |

同均值对照保留了总 Ah 和初始储能量。把一组容量从 300 Ah 降至 270 Ah，平均容量只降到 299.7 Ah。单靠均值会高估能通过串联组共同转移的能量。三次回放使用相同的交流指令。

## 4. 把可用空间反馈给 WattShift

`plannedSoc`、`actualSoc` 用 WattShift 的坐标 `a + q / C₀` 表示。`lowerSoc`、`upperSoc` 把 `L`、`U` 换到同一个坐标系。当各组已有不同余量时，等效坐标可能小于 0 或大于 1。检查实际组值请看 `groupSocs` 或 `minGroupSoc`、`maxGroupSoc`。

WattShift 从调度下限起步，要求日末回到下限。保持额定 kWh 和原下限不变，只修改调度上限。

| 字段                | 含义                                                                          |
| ------------------- | ----------------------------------------------------------------------------- |
| `usableKWh`         | 完整物理窗口 `(U − L) k`                                                      |
| `nominalUsableKWh`  | 额定窗口 `(b − a) capacityKWh`                                                |
| `deratingKWh`       | 调度起点上方的可用量减少值 `max(0, nominalUsableKWh − U k)`，不含向下取整余量 |
| `recommendedMaxSoc` | 将 `min(b, a + U / C₀)` 向下取整到 1 个百分点，最低取 `a`                     |

例如所有组均为 300 Ah，起点均为 50%，单组边界仍为 10%–90%。此时 `[L, U] = [−120, 120] Ah`，完整物理窗口仍有 86.4 kWh，但从当前状态只能再充 43.2 kWh。调度起点映射为 10%，故建议调度上限为 50%。若一组已在上界、另一组已在下界，交集只有零，允许上限等于下限。

默认算例保留 108 kWh，给 WattShift 的调度上限为 **82%**。这样 `108 × (0.82 − 0.10) = 77.76 kWh`，已经计入弱组的影响。再次缩小额定容量会重复降额。新计划返回后仍用原组容量、原始 SOC 和 **90% 单组上限** 回放。原任务、目标、价格与功率条件一起保留，任务能否移时由原来的约束决定。

## 5. 复算接口与适用范围

将以下内容保存为项目根目录下的 `inspect-day.mjs`，用 `node inspect-day.mjs` 查看首次截断时 G17 与其他组的 SOC，以及重排后的首次受限记录。

```js
import { readFileSync } from 'node:fs'
import { getWindow, replay, sampleAt } from './src/core/replay.ts'

const readInput = (name) => JSON.parse(readFileSync('./examples/' + name, 'utf8')).input
const input = readInput('studio.json')
const replannedHours = readInput('studio-replanned.json').hours
const original = replay(input)
const sample = sampleAt(input, original.firstLimit?.minute ?? 0, original)
const revised = replay({ ...input, hours: replannedHours })

console.log(getWindow(input).recommendedMaxSoc) // 0.82
console.log(sample.groupSocs[16], sample.groupSocs[0]) // 约 0.90、0.82
console.log(revised.firstLimit) // null
```

`hours` 有序包含 0–23 点共 24 行。`sampleAt` 接收 0–1440 的小数分钟，1440 表示 24:00。可选第三参复用同一输入的回放结果。`plannedGroupSocs` 展示假设全部执行时的组 SOC，允许越界。组下标从 0 数，页面 G17 对应索引 16。初始 SOC 只允许在边界外出现不超过 `1e-12` 的浮点误差。容量、效率和指令必须有限，误差范围内恰好触边按完成处理。

该模型仅检验参考电压下的逐组电量约束。它忽略组内失配、随 SOC 变化的电压、温度、老化、动态功率限制和实际保护逻辑。均衡和估算实验独立运行，不会在回放期间自动调整组参数。所有结果用于教学与算例复核，不能作为实物电池的保护定值或安全评估。
