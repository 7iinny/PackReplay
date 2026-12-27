# PackReplay

**Can one series group be at 90% while the schedule still reads 82%?**

[Open the replay](https://7iinny.github.io/PackReplay/?lang=en) · [Compare the revised schedule](https://7iinny.github.io/PackReplay/?lang=en&plan=revised) · [Offline study kit](https://github.com/7iinny/PackReplay/releases/latest/download/PackReplay-study.zip) · [中文](README.md)

PackReplay checks a fixed, 24-hour battery schedule against individual series groups with different capacities and initial states of charge. Select a group in the pack diagram, scrub through a day and inspect the interval where an AC command can no longer be delivered. Calculations run locally, in English or Chinese.

[![An interactive pack with G17 highlighted beside a timeline and a revised scheduling ceiling](docs/images/replay-en.png)](https://7iinny.github.io/PackReplay/?lang=en)

## Reproduce the example

1. In the [compute park](https://7iinny.github.io/PackReplay/?case=studio&lang=en), 99 groups have 300 Ah each. G17 has 270 Ah. All start at 10% and share a 90% group ceiling.
2. Choose **Locate** and **Zoom 2 h**. At constant power within each hour, G17 reaches the ceiling at **01:10:39**. It could take 216 Ah from its initial state. That is 77.76 kWh at 360 V, or 8.64 kWh less headroom than the matched reference.
3. In the [ledger](https://7iinny.github.io/PackReplay/?lang=en#ledger), choose **Clipped only**. Unserved AC charging and discharging total 9.1074 kWh and 8.1966 kWh respectively, even though the final stored-energy difference is zero.
4. Choose **Replanned demo** on the replay page. WattShift lowered the scheduling ceiling to 82% with the same 108 kWh nameplate, 90% group ceiling and load constraints. The revised plan passes without clipping.

The scheduled daily costs, including discharge wear, are 1,171.4435 and 1,177.9461 CNY. The difference rounds to +6.50 CNY. Neither figure represents the bill after curtailing the original commands.

## Exchange data

- [EnergyStorageLab](https://7iinny.github.io/EnergyStorageLab/?lang=en#pack) defines the topology and rating. Send a pack or export its CSV.
- [WattShift](https://7iinny.github.io/WattShift/?lang=en) plans flexible jobs and battery dispatch. Use the same rated energy and export the joint plan or full result JSON.
- **PackReplay** checks common Ah bounds and returns a conservative grid-side ceiling with the original physical limits. Ask WattShift to solve the revised study, then send the new joint plan back for verification.

- [FeederScope](https://7iinny.github.io/FeederScope/?lang=en) accepts **Export experiment → Send to FeederScope** and the replay archive JSON. Each cutoff splits an hour into operation at the original power and an idle remainder. PackReplay 1.1 and WattShift 1.2 preserve all 24 site import ceilings on replanning. Capped inputs, results and archives use v2. Uncapped v1 files remain compatible. Recheck the delivered profile because a cutoff can raise actual imports.

The hosted sites exchange data only on request. Web transfers replace job names and IDs while retaining numeric profiles. Downloaded files retain identifiers. A schedule without a matching pack is labeled as using an inferred topology. [Exchange details](docs/interop.md)

## Try a controlled experiment

| Experiment | Question |
| --- | --- |
| [Equal means](https://7iinny.github.io/PackReplay/?lang=en&trial=mean#experiments) | Why can two packs with an average group capacity of 285 Ah have usable windows 4.32 kWh apart? |
| [Variation](https://7iinny.github.io/PackReplay/?lang=en&trial=random#experiments) | Does the seeded Monte Carlo estimate agree with the analytical shortfall probability? |
| [Balancing](https://7iinny.github.io/PackReplay/?lang=en&trial=balance#experiments) | During a rest, how much energy is dissipated or transferred by each strategy? |
| [Sensor drift](https://7iinny.github.io/PackReplay/?lang=en&trial=drift&rest=1&view=error#experiments) | When do noisy rest-voltage observations improve a two-state Kalman estimate of SOC and current bias? |

## Run offline

Open `START-HERE.html` after extracting the [study kit](https://github.com/7iinny/PackReplay/releases/latest/download/PackReplay-study.zip). A [single HTML file](https://github.com/7iinny/PackReplay/releases/latest/download/PackReplay.html) is also available. Use Python 3.8+ for the independent check or Node.js 24+ for the CLI. Both run without installed packages.

```sh
python examples/check_replay.py examples/studio.json
python examples/check_replay.py examples/studio-replanned.json
node scripts/replay.mjs --demo studio --format ledger
node scripts/replay.mjs --demo studio --format study
```

For development use Node.js 24 and pnpm 11. Run `pnpm install --frozen-lockfile`, then `pnpm dev`. Run `pnpm verify` for the full single-project test suite. See the [contribution guide](CONTRIBUTING.md) for browser setup and integration checks.

## Scope and credits

This independent teaching project uses synthetic examples, reference voltage, equal Ah transfer, fixed efficiency and hourly constant power. It omits terminal-voltage dynamics, branch imbalance, temperature, aging and protection hardware. It cannot certify or control equipment. See the [model](docs/model.md), [study guide](docs/study-pack.md) and [notebook](examples/PackReplay.ipynb).

The experiments draw on the [Energy Storage Science and Engineering curriculum](https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm). The project incorporates [MIT-licensed examples and tooling](docs/sample-license.txt) from EnergyStorageLab and WattShift. The UI uses React, D3 Shape, Radix Colors, Lucide and IBM Plex Sans. Third-party notices ship with each portable build. [MIT License](LICENSE)
