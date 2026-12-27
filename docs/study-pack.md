# PackReplay · 电池包回放实验 / Battery replay lab

**先预测**　调度台显示 82% 时，有没有一组已经充到 90%？解压整个课堂包，打开 `PackReplay.html`。首次观察先保持默认的光储算力园区，记录哪一组最先受限、何时停止充电。

**Predict first.** Can a group already be at 90% while the schedule shows 82%? Extract the whole ZIP and open `PackReplay.html`. Select **EN**. Keep the default compute park and record the first group and time to hit a limit.

## 01　手算首次受限 / Find the first limit

100 个串联组共用同一安时量。G17 有 270 Ah，其余各组为 300 Ah。均从 10% 开始，上限 90%。G17 还能接收 `270 × 0.8 = 216 Ah`，整包充电空间为 `216 × 360 ÷ 1000 = 77.76 kWh`。把它换算到 108 kWh 的调度坐标，得到 `10% + 77.76 ÷ 108 = 82%`。

All 100 groups carry the same Ah. G17 has 270 Ah, the other groups 300 Ah. Starting at 10%, G17 can accept 216 Ah before reaching 90%. At 360 V, that leaves 77.76 kWh of headroom. The 108 kWh scheduler reaches 82% at that point.

交流往返效率 90%，单程系数为 √0.90。第一个小时充电 80 kW，第二个小时为 11.073596613 kW。用 `(77.76 ÷ √0.90 − 80) ÷ 11.073596613` 算出第二小时可执行的比例。点 **定位**，核对 G17 是否在 **01:10:39** 受限。

AC round-trip efficiency is 90%. Divide headroom by √0.90, subtract the first 80 kWh of AC input, then divide by 11.073596613 kW. Use **Locate** to check the predicted stop at **01:10:39**.

## 02　对照两份账本 / Compare both days

在 **逐时账本 → 仅受限时段** 找到 01、17、18 时三个时段。原计划全天少充 **9.107360 kWh**、少放 **8.196624 kWh**。两项折回内部电量后恰好相抵。回到回放台，点 **查看重排结果**，检查计划上限是否降至 82%、单组上限是否仍为 90%，以及全天是否还有截断。

Open **Ledger → Clipped only**. Hours 01, 17 and 18 are affected. The missed 9.107360 kWh of charging and 8.196624 kWh of discharge cancel after conversion. Return to **Replay → Replanned demo**. Verify zero clipped hours with an 82% dispatch ceiling and a 90% group ceiling.

在 **接入数据** 分别载入[原计划](../examples/studio.json)和[重排存档](../examples/studio-replanned.json)。两套计划的日成本按未舍入值计算相差 **+6.50 元**。原计划未全部执行，计划成本不能当作实际账单。

Use **Connect data** to load each archive. Subtract the unrounded scheduled costs, then round the difference to **+6.50 CNY**. Actual grid costs after interrupted commands require a new dispatch calculation.

解压后的 `examples` 目录附上两份逐时账本和一份修正输入。对比 `studio-ledger.csv` 与 `studio-replanned-ledger.csv`，再打开 `WattShift-from-PackReplay.json`，核对调度上限与单组上限。

The extracted `examples` folder includes both hourly ledgers and a corrected WattShift input. Compare the CSV rows, then inspect the two SOC ceilings in the JSON.

## 03　一次只改一个条件 / Change one variable

打开 **对照实验**，让两包的组容量均值相同，再改变最小组容量。预测共同充电空间会怎样变。记录输入、预测、程序结果和差异原因。可继续阅读[模型推导](model.md)、[课程练习](experiments.md)和[测量与校准](observer.md)。

Open **Experiments**. Keep average capacity fixed and vary the smallest group. Predict the change in shared headroom. Record the inputs, your prediction, the result and an explanation. The model, course exercises and observer notes are in `docs`.

## 04　独立复算 / Reproduce the result

在解压后的 `PackReplay` 目录打开终端。Python 3.8 及以上版本仅需标准库。已有 Jupyter 时可打开[复算笔记本](../examples/PackReplay.ipynb)，执行全部单元格。若核对自己的实验，使用 **导出实验 → 完整回放 JSON**。

Run these commands from the extracted `PackReplay` folder with Python 3.8 or later. Only the standard library is needed. With Jupyter, open the notebook and run all cells. For a custom case, choose **Export → Replay archive · JSON**.

```sh
python examples/check_replay.py examples/studio.json
python examples/check_replay.py examples/studio-replanned.json
```

可选用 Node.js 24 及以上版本复算，无需安装 npm 包。第一条命令从实验室与调度台的真实导出格式重建 24 行账本。第二条读取保留原组参数的重排计划。

Optional with Node.js 24 or later, no npm install required. The first command rebuilds the ledger from the two source exports. The second reads the revised plan with its original group settings.

```sh
node scripts/replay.mjs --pack examples/EnergyStorageLab-pack.csv --plan examples/WattShift-result.json --groups examples/groups.csv --format ledger
node scripts/replay.mjs --plan examples/WattShift-replanned-result.json --format ledger
```

[命令行指南](cli.md) · [三站交接](interop.md) · [核对脚本](../examples/check_replay.py) · [数据许可](sample-license.txt) · [项目许可](../LICENSE)

课堂包可离线完成所有内置对照。修改条件后重新求解需另备 WattShift。数据为合成教学样本，模型只核对逐组电量，不能用于实际设备控制或安全评估。

All built-in comparisons work offline. Solving a changed schedule requires WattShift separately. These synthetic classroom examples check charge limits only. They cannot certify or control physical equipment.
