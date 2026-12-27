import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { labels } from '../src/base.ts'
import { demos } from '../src/bridge/demo.ts'
import { makeStudy, parseResult, type Dispatch } from '../src/bridge/index.ts'
import { replay } from '../src/core/replay.ts'
import { report } from '../src/report.ts'
import {
  groupsCSV,
  inferredPack,
  inputOf,
  parseFile,
  parseGroups,
  restoreWork,
  sampleWork,
  saveWork,
  workForPack,
  workForPlan,
} from '../src/workspace.ts'

const studio = demos.find((d) => d.id === 'studio')!
const campus = demos.find((d) => d.id === 'campus')!
const externalPlan = () =>
  parseResult(readFileSync(new URL('../examples/WattShift-result.json', import.meta.url), 'utf8'))

test('a standalone 108 kWh dispatch never inherits the open example’s synthetic weak group', () => {
  const plan = externalPlan()
  assert.equal(plan.groups, undefined)
  for (const example of [studio, campus]) {
    const current = sampleWork(example)
    const next = workForPlan(plan, current)
    assert.equal(next.source, 'inferred')
    assert.deepEqual(next.pack, inferredPack(plan))
    assert.equal(next.groups.length, next.pack.series)
    assert.ok(
      next.groups.every(
        (g) => g.initialSoc === plan.minSoc && g.capacityAh === next.pack.capacityAh,
      ),
    )
    assert.equal(replay(inputOf(next)).firstLimit, null)
    assert.equal(current.groups[example.weakIndex].capacityAh, example.pack.capacityAh * 0.9)
  }
})

test('inferred topology survives archive and WattShift round trips until an explicit pack replaces it', () => {
  const plan = externalPlan()
  const current = workForPlan(plan)
  const restored = restoreWork(JSON.parse(saveWork(current)))
  assert.equal(restored.source, 'inferred')
  const study = makeStudy(restored.plan, restored.pack, restored.groups, plan.maxSoc)
  // Identical schedule, so the same 24 commands remain valid in this receipt.
  const receipt = JSON.stringify({
    version: 1,
    study,
    solution: {
      plans: {
        joint: {
          starts: plan.starts,
          cost: plan.cost,
          simulation: { rows: plan.hours },
        },
      },
    },
  })
  const returned = parseResult(receipt)
  for (const before of [undefined, restored, sampleWork(studio)]) {
    const next = workForPlan(returned, before)
    assert.equal(next.source, 'inferred')
    assert.deepEqual(next.groups, restored.groups)
  }
  const realPack = workForPack(studio.pack, workForPlan(returned))
  assert.equal(realPack.source, 'paired')
  assert.equal(realPack.pack.roundTripEfficiency, 0.92)
  assert.equal(workForPlan(studio.replanned, restored).source, 'paired')
})

test('a deliberate matched-size lab pack and custom groups survive a fresh dispatch', () => {
  const paired = workForPack(campus.pack, sampleWork(studio))
  assert.equal(paired.pack.series, 200)
  const custom = {
    ...paired,
    groups: paired.groups.map((g, i) => (i === 123 ? { ...g, capacityAh: 135 } : g)),
  }
  const next = workForPlan(externalPlan(), custom)
  assert.equal(next.source, 'paired')
  assert.deepEqual(next.pack, campus.pack)
  assert.deepEqual(next.groups, custom.groups)
  assert.equal(replay(inputOf(next)).firstLimit?.group, 123)
})

test('group CSV normalizes roundoff at both SOC limits and rejects inconsistent rows', () => {
  const work = sampleWork(studio)
  const groups = structuredClone(work.groups)
  groups[0].initialSoc = work.plan.minSoc - 1e-13
  groups[1].initialSoc = work.plan.maxSoc + 1e-13
  const file = '\uFEFF' + groupsCSV(groups)
  const item = parseFile(file, work)
  assert.equal(item.kind, 'groups')
  if (item.kind !== 'groups') return
  assert.equal(item.groups[0].initialSoc, work.plan.minSoc)
  assert.equal(item.groups[1].initialSoc, work.plan.maxSoc)
  const result = replay(inputOf({ ...work, groups: item.groups }))
  assert.equal(result.window.usableKWh, 0)
  assert.equal(result.firstLimit?.minute, 0)
  assert.throws(() => parseGroups(file.replace('G02,', 'G01,'), work))
  groups[0].initialSoc = work.plan.minSoc - 1e-8
  assert.throws(() => parseGroups(groupsCSV(groups), work))
  groups[0].initialSoc = work.plan.minSoc
  groups[0].capacityAh = 0
  assert.throws(() => parseGroups(groupsCSV(groups), work))
})

test('half-charged groups can end at 10% while virtual inventory reads −30% in the report', () => {
  const work = sampleWork(studio)
  work.plan = structuredClone(work.plan)
  work.plan.study.jobs[0].name = 'private-job-placeholder'
  work.groups = work.groups.map(() => ({ capacityAh: 300, initialSoc: 0.5 }))
  const result = replay(inputOf(work))
  const end = result.hours[23]
  assert.ok(Math.abs(end.actualSoc + 0.3) < 1e-12)
  assert.ok(Math.abs(end.minGroupSoc - 0.1) < 1e-12)
  assert.equal(result.window.recommendedMaxSoc, 0.5)
  for (const language of ['zh', 'en'] as const) {
    const html = report(work, result, labels(language))
    assert.match(html, /[-−]30(?:\.0+)?%/)
    assert.doesNotMatch(html, /private-job-placeholder|<script/i)
  }
})

test('inferred layouts stay inside lab limits for small, fractional and high capacity inputs', () => {
  const plan: Dispatch = externalPlan()
  for (const kWh of [0.0036, 0.01, 0.36, 0.37, 108, 3600, 5000.25, 10_000]) {
    plan.study.scenario.battery.capacity = kWh
    const pack = inferredPack(plan)
    assert.ok(pack.series >= 1 && pack.series <= 400)
    assert.ok(pack.parallel >= 1 && pack.parallel <= 2000)
    assert.ok(Math.abs((pack.capacityAh * pack.series * 3.6) / 1000 - kWh) < 1e-9)
    assert.ok(pack.capacityAh / pack.parallel >= 1 - 1e-9)
    assert.ok(pack.capacityAh / pack.parallel <= 5 + 1e-9)
  }
})
