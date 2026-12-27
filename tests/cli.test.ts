import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import type { Dispatch, Pack, Study } from '../src/bridge/types.ts'
import type { ReplayInput, ReplayResult } from '../src/core/replay.ts'
import { groupsCSV, restoreWork } from '../src/workspace.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const example = (name: string) =>
  readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8')
type Archive = {
  kind: string
  version: number
  input: ReplayInput
  result: ReplayResult
  pack: Pack
  plan: Dispatch
}

function cli(args: string[], input: string | Buffer = '', status = 0): string {
  const run = spawnSync(process.execPath, ['scripts/replay.mjs', ...args], {
    cwd: root,
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000,
    maxBuffer: 2 * 1024 * 1024,
  })
  assert.ifError(run.error)
  assert.equal(run.status, status, args.join(' ') + '\n' + run.stderr)
  if (status === 0) {
    assert.equal(run.stderr, '')
    return run.stdout
  }
  assert.equal(run.stdout, '')
  assert.match(run.stderr, /^PackReplay · /)
  assert.doesNotMatch(run.stderr, /\n\s+at |private-placeholder/)
  return run.stderr
}

test('CLI exports replayable JSON for all three demo days and their saved replans', () => {
  for (const name of ['studio', 'campus', 'cluster']) {
    const original = JSON.parse(cli(['--demo', name])) as Archive
    const revised = JSON.parse(cli(['--demo', name, '--replanned'])) as Archive
    assert.equal(original.kind, 'PackReplay')
    assert.equal(original.version, 1)
    assert.equal(original.result.hours.length, 24)
    assert.equal(original.result.firstLimit?.group, 16)
    assert.equal(original.result.window.recommendedMaxSoc, 0.82)
    assert.equal(revised.plan.study.scenario.battery.maxSoc, 0.82)
    assert.equal(revised.input.maxSoc, 0.9)
    assert.deepEqual(revised.input.groups, original.input.groups)
    assert.equal(revised.result.firstLimit, null)
    assert.equal(revised.result.totals.missedCharge, 0)
    assert.equal(revised.result.totals.missedDischarge, 0)
    assert.doesNotThrow(() => restoreWork(original))
    assert.doesNotThrow(() => restoreWork(revised))
  }
})

test('CLI ledger reports 24 intervals and points to the limiting group at fractional minutes', () => {
  const csv = cli(['--input', 'examples/studio.json', '--format', 'ledger'])
  const lines = csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(','))
  assert.equal(lines.length, 25)
  assert.equal(lines[0][0], 'hour')
  assert.equal(lines[0].at(-1), 'limiting_groups')
  for (let h = 0; h < 24; h++) {
    assert.equal(Number(lines[h + 1][0]), h)
    assert.equal(lines[h + 1].length, lines[0].length)
  }
  assert.equal(lines[1].at(-1), '')
  assert.equal(lines[2].at(-1), 'G17')
  assert.equal(Math.round(Number(lines[2].at(-2)) * 60), 4239)
  assert.equal(Number(lines[2][5]).toFixed(6), '9.107360')
})

test('CLI reads real pack and dispatch exports, with either uniform or user-supplied groups', () => {
  const pair = [
    '--pack',
    'examples/EnergyStorageLab-pack.csv',
    '--plan',
    'examples/WattShift-result.json',
  ]
  const uniform = JSON.parse(cli(pair)) as Archive
  assert.equal(uniform.result.firstLimit, null)
  assert.equal(uniform.result.window.recommendedMaxSoc, 0.9)
  const supplied = JSON.parse(cli([...pair, '--groups', 'examples/groups.csv'])) as Archive
  const demo = JSON.parse(cli([])) as Archive
  assert.deepEqual(supplied.input, demo.input)
  assert.deepEqual(supplied.result, demo.result)
  const corrected = JSON.parse(
    cli(['--plan', '-'], example('WattShift-replanned-result.json')),
  ) as Archive
  assert.equal(corrected.result.firstLimit, null)
  assert.deepEqual(corrected.input.groups, demo.input.groups)
  assert.equal(corrected.input.maxSoc, 0.9)
  assert.equal(corrected.plan.study.scenario.battery.maxSoc, 0.82)
})

test('CLI study preserves jobs, prices, constraints and physical context, without double derating', () => {
  const original = JSON.parse(example('studio.json')) as Archive
  const file = JSON.parse(
    cli(['--input', '-', '--format', 'study'], '\uFEFF' + JSON.stringify(original)),
  ) as Study
  const { packReplay, ...adjusted } = file
  const expected = structuredClone(original.plan.study)
  expected.scenario.battery.maxSoc = 0.82
  assert.deepEqual(adjusted, expected)
  assert.deepEqual(packReplay, {
    version: 1,
    pack: original.pack,
    groups: original.input.groups,
    minSoc: 0.1,
    maxSoc: 0.9,
  })
  const groups = original.input.groups.map((g) => ({ ...g, capacityAh: 300 }))
  const rerun = JSON.parse(
    cli(
      ['--demo', 'studio', '--replanned', '--groups', '-', '--format', 'study'],
      groupsCSV(groups),
    ),
  ) as Study
  assert.equal(rerun.scenario.battery.maxSoc, 0.82)
  assert.equal(rerun.scenario.battery.capacity, 108)
  assert.deepEqual(rerun.packReplay?.groups, groups)
})

test('CLI archive import recomputes stale outputs and rejects conflicting source commands', () => {
  const old = JSON.parse(example('studio.json')) as Archive
  old.result.firstLimit = null
  old.result.totals.missedCharge = 0
  const fresh = JSON.parse(cli(['--input', '-'], JSON.stringify(old))) as Archive
  assert.equal(fresh.result.firstLimit?.group, 16)
  assert.ok(fresh.result.totals.missedCharge > 9)
  old.input.hours[1].charge = 0
  assert.match(cli(['--input', '-'], JSON.stringify(old), 2), /指令/)
})

test('CLI rejects conflicting flags, invalid files and malformed text without partial output', () => {
  assert.match(cli(['--help']), /--format json\|ledger\|study/)
  for (const args of [
    ['--demo', 'missing'],
    ['--format', 'report'],
    ['--input', '-', '--demo', 'studio'],
    ['--input', '-', '--groups', '-'],
    ['--input', '-', '--replanned'],
    ['--demo', 'studio', '--demo', 'campus'],
    ['--pack', '-'],
    ['--unknown'],
    ['--input', 'no-such-packreplay-file.json'],
    ['--input'],
    ['--format='],
  ])
    cli(args, '', 2)
  assert.match(cli(['--plan', 'examples/WattShift-result.json'], '', 2), /--pack/)
  assert.match(
    cli(['--groups', '-'], 'group,capacity_ah,initial_soc_fraction\nG01,300,0.1', 2),
    /组参数/,
  )
  assert.match(cli(['--input', '-'], 'private-placeholder', 2), /JSON/)
  assert.match(cli(['--input', '-'], Buffer.from([0xff]), 2), /UTF-8/)
})
