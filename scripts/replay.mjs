#!/usr/bin/env node
// Node.js 24+, no npm install or browser required. All file handles are read-only.
import { createReadStream } from 'node:fs'
import { parseArgs } from 'node:util'
import { makeStudy, parsePackCSV, parseResult } from '../src/bridge/index.ts'
import { demos } from '../src/bridge/demo.ts'
import { replay } from '../src/core/replay.ts'
import { makeGroups } from '../src/experiments/groups.ts'
import {
  inputOf,
  ledgerCSV,
  parseGroups,
  restoreWork,
  sampleWork,
  saveWork,
  workForPlan,
} from '../src/workspace.ts'

const help = `PackReplay · 逐组回放 WattShift 的 24 小时指令

node scripts/replay.mjs [--demo studio|campus|cluster] [--replanned]
node scripts/replay.mjs --input PackReplay.json
node scripts/replay.mjs --plan WattShift-result.json [--pack EnergyStorageLab-pack.csv]

所有模式均可使用以下选项
  --groups groups.csv         覆盖各组容量与初始 SOC
  --format json|ledger|study   完整实验 JSON（默认）、逐时 CSV、修正后的 WattShift 输入
  -h, --help                   显示帮助

默认运行 studio 原计划。--replanned 选择内置的重排计划。
--plan 只有在已携带 packReplay 信息时才可省略 --pack。
一个输入文件可用 - 代替，从标准输入读取 UTF-8。所有结果写到标准输出。
详见 docs/cli.md。`

function options(args) {
  const { values: opts, tokens } = parseArgs({
    args,
    strict: true,
    tokens: true,
    options: {
      demo: { type: 'string' },
      replanned: { type: 'boolean' },
      input: { type: 'string' },
      pack: { type: 'string' },
      plan: { type: 'string' },
      groups: { type: 'string' },
      format: { type: 'string', default: 'json' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const seen = new Set()
  for (const token of tokens) {
    if (token.kind !== 'option') continue
    if (seen.has(token.name)) throw Error('选项重复 --' + token.name)
    if (token.value === '') throw Error('请为 --' + token.name + ' 提供参数。')
    seen.add(token.name)
  }
  if (opts.help) return opts
  if (!['json', 'ledger', 'study'].includes(opts.format))
    throw Error('--format 可选 json、ledger 或 study。')
  if ([opts.demo, opts.input, opts.plan].filter(Boolean).length > 1)
    throw Error('--demo、--input 和 --plan 只能选一种。')
  if (opts.pack && !opts.plan) throw Error('--pack 需要配合 --plan 使用。')
  if (opts.replanned && (opts.input || opts.plan)) throw Error('--replanned 只适用于内置算例。')
  if ([opts.input, opts.plan, opts.pack, opts.groups].filter((v) => v === '-').length > 1)
    throw Error('标准输入 - 只能使用一次。')
  return opts
}

async function read(path, label) {
  const maxMiB = label === '--pack' ? 1 : 8
  const chunks = []
  let size = 0
  try {
    for await (const data of path === '-' ? process.stdin : createReadStream(path)) {
      size += data.length
      if (size > maxMiB * 1024 * 1024) throw Error(`${label} 文件不能超过 ${maxMiB} MiB。`)
      chunks.push(data)
    }
  } catch (error) {
    if (!error.code) throw error
    throw Error(`${label} 读取失败（${error.code}），请核对文件路径与权限。`)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)).trim()
  } catch {
    throw Error(label + ' 文件需要使用 UTF-8 编码。')
  }
}

async function load(opts) {
  if (opts.input) {
    const text = await read(opts.input, '--input')
    let archive
    try {
      archive = JSON.parse(text)
    } catch {
      throw Error('--input 需要完整的 PackReplay JSON 存档。')
    }
    return restoreWork(archive)
  }
  if (opts.plan) {
    const plan = parseResult(await read(opts.plan, '--plan'))
    if (!opts.pack) {
      if (!plan.pack) throw Error('该计划未携带电池包信息，请同时提供 --pack。')
      return workForPlan(plan)
    }
    const pack = parsePackCSV(await read(opts.pack, '--pack'))
    if (plan.pack && (plan.pack.series !== pack.series || plan.pack.parallel !== pack.parallel))
      throw Error('--pack 的串并联数量与 --plan 中的电池包不一致。')
    const groups = plan.groups ?? makeGroups(pack.series, pack.capacityAh, plan.minSoc)
    return { plan, pack, groups, source: 'paired' }
  }
  const demo = demos.find((d) => d.id === (opts.demo ?? 'studio'))
  if (!demo) throw Error('--demo 可选 studio、campus 或 cluster。')
  return sampleWork(demo, opts.replanned)
}

async function run(opts) {
  if (opts.help) return help + '\n'
  const work = await load(opts)
  if (opts.groups) work.groups = parseGroups(await read(opts.groups, '--groups'), work)
  if (opts.format === 'json') return saveWork(work)
  const result = replay(inputOf(work))
  if (opts.format === 'ledger') return ledgerCSV(result)
  // Keep an existing tighter ceiling and the original physical context.
  const maxSoc = Math.min(work.plan.study.scenario.battery.maxSoc, result.window.recommendedMaxSoc)
  return JSON.stringify(makeStudy(work.plan, work.pack, work.groups, maxSoc), null, 2) + '\n'
}

process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') {
    console.error('PackReplay · 无法写入标准输出。')
    process.exitCode = 2
  }
})

try {
  process.stdout.write(await run(options(process.argv.slice(2))))
} catch (error) {
  console.error('PackReplay · ' + error.message + '\n请参阅 node scripts/replay.mjs --help')
  process.exitCode = 2
}
