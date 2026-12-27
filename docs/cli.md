# 命令行复算

在 PackReplay 根目录使用 Node.js 24 或更高版本。命令只读输入文件，所有结果写到标准输出。无需安装 npm 依赖，也无需启动网页。

## 先跑一个算例

```sh
node scripts/replay.mjs --demo studio --format ledger
node scripts/replay.mjs --demo studio | python examples/check_replay.py -
node scripts/replay.mjs --demo studio --replanned | python examples/check_replay.py -
```

后两行需要 Python 3.8 或更高版本，使用[独立核对脚本](../examples/check_replay.py)复算实际组、额定一致组和同均值组。默认算例的 G17 在 **01:10:39** 首次受限，全天少充 9.107360 kWh、少放 8.196624 kWh。重排版的两项未执行量均为零。手算过程见[模型说明](model.md)。

| 选项              | 用途                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------ |
| `--demo 名称`     | 选内置算例 `studio`、`campus` 或 `cluster`。省略输入时使用 studio                    |
| `--replanned`     | 选用已由 WattShift 求出的内置重排计划，仅用于内置算例                                |
| `--input 文件`    | 重读 PackReplay v1 实验存档，核对输入与原计划，再重新计算全部输出                    |
| `--plan 文件`     | 读取 WattShift 完整结果中的联合计划                                                  |
| `--pack 文件`     | 配合 `--plan` 指定 EnergyStorageLab 电池包 CSV。计划已附带 `packReplay` 信息时可省略 |
| `--groups 文件`   | 可用于任一输入模式，覆盖各组容量与初始 SOC                                           |
| `--format json`   | 输出完整 PackReplay 存档，默认行为                                                   |
| `--format ledger` | 输出 24 行逐时账本 CSV，另有一行表头                                                 |
| `--format study`  | 输出保留任务与组参数、修正调度上限后的 WattShift 输入 JSON                           |
| `--help`          | 显示用法                                                                             |

`--demo`、`--input`、`--plan` 三选一。一个文件名可替换为 `-`，从标准输入读取。文件使用 UTF-8，支持 UTF-8 BOM。电池包 CSV 最大 1 MiB，其余文件各自最大 8 MiB。失败时错误写到标准错误，退出码为 2。成功回放的退出码为 0，即便计划存在截断。批量筛查请读取 `result.firstLimit`，值为 `null` 说明没有指令被截断。

## 读取真实导出文件

```sh
node scripts/replay.mjs --pack examples/EnergyStorageLab-pack.csv --plan examples/WattShift-result.json --groups examples/groups.csv --format ledger
node scripts/replay.mjs --plan examples/WattShift-replanned-result.json | python examples/check_replay.py -
node scripts/replay.mjs --input examples/studio.json --format ledger
```

- [电池包 CSV](../examples/EnergyStorageLab-pack.csv) 来自 EnergyStorageLab 的电池包实验，含 101 个数据点。整包额定 kWh 必须与计划一致。
- [原始计划](../examples/WattShift-result.json) 来自 WattShift 的完整计算结果。传入没有组参数的计划与电池包时，默认使用全部额定容量、初始值等于下限的一致组。
- [组参数 CSV](../examples/groups.csv) 每个串联组一行，依次为 `G01`、`G02` 等。列名为 `group,capacity_ah,initial_soc_fraction`。容量已含并联贡献，SOC 以小数填写，例如 `G17,270,0.1`。
- [重排结果](../examples/WattShift-replanned-result.json) 已带有电池包、组参数与单组边界。单组上限仍为 90%，调度上限为 82%。再次使用 `--groups` 会覆盖这些组参数。

账本中的计划功率为交流侧 kW，实际及未执行电量为交流侧 kWh，损耗为 kWh。SOC 列均为小数。`limit_minute` 是从零点起算的分钟数，允许小数。`limiting_groups` 用 `|` 连接并列组号。未截断的时段末两列留空。

## 将修正后的输入送回 WattShift

只需 PackReplay 即可查看修正后的输入。

```sh
node scripts/replay.mjs --demo studio --format study
```

如果同级目录中有支持保留 `packReplay` 字段的 WattShift 源码，可以把修正、求解、回放和 Python 核对连在一起。

```sh
node scripts/replay.mjs --demo studio --format study | node ../WattShift/scripts/solve.mjs - | node scripts/replay.mjs --plan - | python examples/check_replay.py -
```

`study` 保留任务、固定开工条件、电价、目标、交流功率、效率、额定容量与 SOC 下限。调度上限取建议值与当前值中的较小者，已收紧的上限不会被自动提高。`packReplay` 另存原物理边界和各组参数，供返回后核对。若所用 WattShift 丢弃这一字段，应先换用支持该字段的版本，避免把调度上限当成单组上限。

## 本地测试

```sh
node --test tests/replay.test.ts tests/cli.test.ts
```

测试使用仓库内的算例和导出样本。日常回放、命令行测试均无需相邻仓库。上述跨项目管道另需 WattShift 源码。
