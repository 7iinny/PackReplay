# 复现与贡献 / Reproducing PackReplay

## Run locally

Use Node.js 24 and pnpm 11. The main entry is [src/main.tsx](src/main.tsx). The CLI and numerical modules run under Node without transpilation. The web app uses React and Vite. Run commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Windows browser tests launch installed Microsoft Edge in a fresh headless context. On other platforms run `pnpm exec playwright install chromium` first. Set `BROWSER_CHANNEL` to select an installed Chromium channel. Python checks use the standard library. Packaging requires Python 3.9+.

## Check a change

| Command | What it checks |
| --- | --- |
| `pnpm test` | Numerical boundaries, reference cases, exchange formats, CLI and the Python cross-checks when Python is present |
| `pnpm build` | TypeScript, static assets, portable HTML, license notices and checksum |
| `pnpm test:e2e` | Offline playback, keyboard interaction, edits, archive and study round trips |
| `pnpm test:learning` | Both languages, four experiments, course links, controls and data downloads |
| `pnpm test:layout` | Seven viewport widths, both languages and color themes, including 400 groups |
| `pnpm screenshots` | Rebuild public images from the packaged app |
| `python -X utf8 -B scripts/study_pack.py` | Package and extract the study kit, check local references and run the notebook and numerical examples |

Run `pnpm verify` to build and execute the first five checks. Browser tests accept a deployed URL directly, for example `node tests/browser.mjs https://7iinny.github.io/PackReplay/`.

## Check a three-project round trip

Clone [EnergyStorageLab](https://github.com/7iinny/EnergyStorageLab) v1.3.0+ and [WattShift](https://github.com/7iinny/WattShift) v1.1.0+ in sibling directories using the same capitalization as the repository names. Install each lockfile separately.

```sh
pnpm test:interop
node tests/interop-live.mjs --offline
node tests/interop-live.mjs https://7iinny.github.io
```

The first command builds all three apps in memory and intercepts browser requests locally. The second requires all three offline HTML builds. The last visits the deployed sites with synthetic example data. Only the live check needs the hosted apps.

Run `node scripts/sample-demos.mjs` to regenerate the source fixtures from both sibling projects. Review any change in units, daily cost, group bounds or event times. If the study changed, refresh the two studio archives using `node scripts/replay.mjs --demo studio` and its `--replanned` variant. Save output as UTF-8 without a shell-specific encoding conversion.

## Reviewing a contribution

- Include a failing input and the expected result when fixing a numerical discrepancy. Keep energy, charge, power and SOC units explicit. Preserve the physical window across scheduler exchanges.
- Keep custom load profiles, identifiers, local paths and machine configuration out of fixtures, screenshots and reports. Use synthetic or redistributable data and document its source.
- Keep the portable build usable without a server, CDN, browser profile or external fonts. Check both languages and keyboard access after interface changes.
- For a release, publish the contents of `dist/` on the Pages branch. Attach the portable HTML, classroom ZIP and checksum manifest from `release/`. Verify as a signed-out visitor.

欢迎用中文提交能复现的问题。说明样例、输入、期望与实际行为即可。分享实验文件前请移除私有任务名和用电曲线。
