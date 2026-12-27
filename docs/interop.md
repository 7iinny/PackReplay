# 把电池包和联合计划放在一起检查

[打开 PackReplay](https://7iinny.github.io/PackReplay/) · [实验室电池包](https://7iinny.github.io/EnergyStorageLab/#pack) · [WattShift 调度台](https://7iinny.github.io/WattShift/) · [模型推导](model.md) · [命令行复算](cli.md)

## 先跑一轮 108 kWh 示例

1. 在 PackReplay 打开 **光储算力园区**。100S100P 电池包每组额定 300 Ah，只有 G17 降到 270 Ah。各组从 10% 开始，物理上限均为 90%。原计划中 G17 在 **01:10:39** 首次达到上限。
2. 选择 **交回 WattShift → 发送到 WattShift**。新标签页先显示实验预览。核对 108 kWh、80 kW、原单组 SOC 10%–90%、本次调度上限 82%，再点 **确认应用**。WattShift 将重新求解。
3. 在 WattShift 点 **导出 → 发送到 PackReplay**。回到原标签页，检查预览中的单组上限仍为 90%、计划上限为 82%，再选 **载入回放**。应看到 **全天可执行**。再次交回仍为 82%。

| 核对项           |          原计划 |          重排后 |
| ---------------- | --------------: | --------------: |
| 调度侧 SOC 上限  |             90% |             82% |
| 单组 SOC 上限    |             90% |             90% |
| 全天未执行充电量 |    9.107360 kWh |           0 kWh |
| 全天未执行放电量 |    8.196624 kWh |           0 kWh |
| 联合计划成本     | 1,171.443452 元 | 1,177.946107 元 |

成本变化按未舍入值相减再显示两位小数，结果为 **+6.50 元**。两栏是 WattShift 对两套计划的报价，均含折旧。原计划未能全部执行，表中原成本不能当作截断后的实付电费。PackReplay 核对已给计划的电量和账单，不搜索开工时刻，也不认证计划最优。

## 改用自己的电池包与计划

在 PackReplay 的 **接入数据** 打开任一来源，完成修改后点击对方页面的 **发送到 PackReplay**。从旧站独立发送时会打开新的回放页。从回放页打开旧站时，数据会回到原标签页。预览后才会载入，可取消或撤销。

| 来源             | 在线入口                                          | 离线交接文件                                                                              |
| ---------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| EnergyStorageLab | **串并联电池包 → 容量与效率 → 发送到 PackReplay** | **导出 CSV**，选择 [EnergyStorageLab-pack.csv](../examples/EnergyStorageLab-pack.csv)     |
| WattShift        | **导出 → 发送到 PackReplay**                      | **导出 → 完整计算结果**，选择 [WattShift-result.json](../examples/WattShift-result.json)  |
| PackReplay       | **交回 WattShift → 发送到 WattShift**             | **下载重排 JSON**，在 WattShift 导入 `WattShift-from-PackReplay.json`，再导出完整计算结果 |

断网、弹窗被拦截或接收页未响应时，在本地打开各站的离线版，使用上表文件。导入电池包后各组先恢复一致。要重现首例，再导入 [groups.csv](../examples/groups.csv)，或选择 **设置各组差异 → 单弱组**，指定 G17 下降 10%。也可直接载入[重排后的完整结果](../examples/WattShift-replanned-result.json)或选择内置的 **查看重排结果**。

**容量不一致时先重排。** WattShift 的光储算力园区默认容量为 240 kWh，本页的光储算力园区示例改成了 108 kWh。新计划没有匹配电池包时，页面标明推算的示意拓扑。此时 `pack.inferred` 为 `true`，直流效率字段中的 1 仅为占位符，页面用横线表示未知。回传后仍保留该标记。若再导入不同容量的电池包，先按提示把新额定容量和原始 SOC 窗口交给 WattShift 求解，回传后再设置组差异。旧指令不会按容量比例缩放。WattShift 接受的容量最高为 10,000 kWh。

## 文件约定

- **电池包 CSV** 使用 UTF-8，允许 BOM，最大 1 MiB。按实验室原表头读取 101 个进度点，核对充放电方向、串并联数、电流、SOC、端电压、功率、积分电量与参考容量。串联组数为 1–400，并联数为 1–2000。单组额定 Ah 为 `reference_kwh × 1000 ÷ (3.6 × series)`。实验室的直流往返效率只作参考。实际回放采用计划中的交流往返效率，不重复计入直流损耗。
- **联合结果 JSON** 最大 8 MiB。需要 WattShift 的 `study`、`solution.plans.joint.starts`、`cost` 和 `simulation.rows`。每行的 `hour` 从 0 到 23 顺序排列，`charge` 和 `discharge` 为非负交流侧 kW，每段一小时。校验会检查任务约束、功率、日初和日末库存以及据此复算的总成本。仅含输入的 `WattShift-study.json` 和逐时账本 CSV 缺少组合信息。
- **净购电上限** 保存在 `study.importCaps`，按 0 到 23 点排列，每个数为相应小时园区表计的 kW 上限。装有上限的完整结果和存档用 v2，未设上限时用 v1。重排时保留全部 24 项，需使用 PackReplay 1.1 与 WattShift 1.2 或更高版本。若电池放电提前停止，实际购电可能超限，请在 FeederScope 中复核。
- **重排输入** 是 WattShift 原生 study。保留原始逐时输入、任务窗口与锁定时刻、并发上限、目标、碳参数、容量、交流功率、效率和折旧。常规修正只收紧 `scenario.battery.maxSoc`。界面及命令行取建议上限与当前上限中的较小值。
- **原始组参数** 放在可选的 `study.packReplay` 中，保留 `version: 1`、`pack`、`groups`、`minSoc` 和 `maxSoc`。每个串联组的 `capacityAh` 已含并联贡献，`initialSoc` 为 0–1 小数。重排时此字段只供回传。若旧版 WattShift 丢弃了它，请换用支持该字段的版本，再从原始计划重排。
- **实验存档** 选 **导出实验 → 完整回放 JSON**。再次载入会校验输入与调度记录并重算回放。自定义任务名和编号会保留在下载的文件中，分享前请检查内容。

## 在线传输的范围

在线发送由按钮触发。三个页面必须位于 `https://7iinny.github.io`，或位于同一协议和端口的本机回环地址。仅接受 `/EnergyStorageLab/`、`/WattShift/`、`/PackReplay/` 及对应 `index.html`。接收端核对来源、项目路径、打开方或已登记的子窗口。握手只传协议及站点标识，数据经浏览器的专用消息端口交换。链接、查询参数和存储中不写入计划。

实验室只发送串并联数、参考 kWh、安时容量和直流往返效率。WattShift 和 PackReplay 在线交接把任务名和编号换成顺序标签。逐时负荷、光伏、价格、排放因子、任务功率和时间窗口仍会交给对方页面，用于重新求解。共享同一网站来源的页面并非相互隔离的安全域。仅在信任这些页面时发送。

## 开发者验收

把三个仓库放在同级目录，分别安装各自的前端依赖。以下命令在 PackReplay 仓库根目录运行。需要 Node.js 24 及 Playwright 可用的浏览器，Windows 默认选 Edge。

```sh
node scripts/sample-demos.mjs
node --test tests/bridge*.test.ts
node tests/interop-live.mjs --local https://7iinny.github.io
```

第一条命令会重新生成内置样本模块及上文三份 CSV、JSON 文件。电池包来自 EnergyStorageLab 的 `benchCSV`，计划由 WattShift 的 `solve` 和 `resultJSON` 生成。两次求解都保留原场景的交流参数。三套场景为 100S100P 光储算力园区、200S50P 校园和 100S200P 算力中心。数据为合成教学算例，许可见[样本声明](sample-license.txt)。

第三条命令使用内存中的三个生产构建响应浏览器请求，不访问线上站点。去掉 `--local` 会访问指定的部署地址。省略地址时默认使用 `http://127.0.0.1:4173/`，三个项目应分别位于对应子目录。正式站域名下的测试还会验证原有的实验室与调度台双向交接。

三个项目分别运行 `pnpm build` 后，使用 `node tests/interop-live.mjs --offline` 直接打开三个 `release` 目录里的单文件 HTML。浏览器从启动起禁用网络，验证文件导入、重排、回放和存档。
