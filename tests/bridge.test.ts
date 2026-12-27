import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  makeStudy,
  parseDispatch,
  parsePack,
  parsePackCSV,
  parseResult,
  resizeStudy,
} from '../src/bridge/index.ts'
import { demos } from '../src/bridge/demo.ts'
import { getWindow, replay } from '../src/core/replay.ts'

const example = (name: string) =>
  readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8')
const csv = example('EnergyStorageLab-pack.csv')
const json = example('WattShift-result.json')
const revised = example('WattShift-replanned-result.json')
const studio = demos[0]

test('inferred topology remains marked through compact and full round trips', () => {
  const inferred = { ...studio.pack, inferred: true as const, roundTripEfficiency: 1 }
  const study = makeStudy(studio.plan, inferred, studio.replanned.groups!, 0.82)
  assert.deepEqual(study.packReplay?.pack, inferred)
  const plan = parseResult({ ...JSON.parse(revised), study })
  assert.equal(parseDispatch(plan).pack?.inferred, true)
  assert.throws(() => parsePack({ ...inferred, inferred: 'true' }))
  assert.throws(() => parsePack({ ...studio.pack, inferred: true }))
})

test('real lab export and full joint result recover exactly the static 108 kWh demo', () => {
  const pack = parsePackCSV(csv)
  const plan = parseResult('\ufeff' + json)
  const after = parseResult(revised)
  assert.deepEqual(pack, studio.pack)
  assert.deepEqual(plan, studio.plan)
  assert.deepEqual(after, studio.replanned)
  assert.equal(pack.capacityAh, 300)
  assert.equal(pack.roundTripEfficiency, 0.92)
  assert.equal(plan.study.scenario.battery.efficiency, 0.9)
  assert.equal((after.cost - plan.cost).toFixed(2), '6.50')
})

test('all generated plans preserve the physical 90% ceiling after repeated dispatch at 82%', () => {
  for (const { plan, pack, weakIndex, replanned } of demos) {
    const { minSoc, maxSoc, groups } = replanned
    assert.ok(groups)
    const input = {
      ...pack,
      minSoc,
      maxSoc,
      groups,
      efficiency: plan.study.scenario.battery.efficiency,
    }
    assert.equal(replay({ ...input, hours: plan.hours }).firstLimit?.group, weakIndex)
    assert.equal(replay({ ...input, hours: replanned.hours }).firstLimit, null)
    const upper = getWindow(input).recommendedMaxSoc
    assert.equal(upper, 0.82)
    assert.equal(maxSoc, 0.9)
    for (const dispatch of [plan, replanned]) {
      const copy = structuredClone(dispatch)
      const study = makeStudy(dispatch, pack, groups, upper)
      assert.deepEqual(study, replanned.study)
      assert.deepEqual(dispatch, copy)
      assert.deepEqual(parseDispatch(copy), dispatch)
      study.packReplay!.groups[0].capacityAh = 1
      study.scenario.hours[0].load = 0
      assert.deepEqual(dispatch, copy)
    }
  }
})

test('new capacity requires an explicit resize, without carrying the previous weak group', () => {
  const { replanned, pack } = studio
  const next = { ...pack, parallel: 200, capacityKWh: 216, capacityAh: 600 }
  assert.throws(() => makeStudy(replanned, next, replanned.groups!, 0.82))
  const study = resizeStudy(replanned, next)
  assert.equal(study.packReplay, undefined)
  assert.equal(study.scenario.battery.capacity, 216)
  assert.equal(study.scenario.battery.maxSoc, 0.9)
  assert.deepEqual(study.jobs, replanned.study.jobs)
  assert.equal(replanned.study.scenario.battery.maxSoc, 0.82)
  assert.throws(() =>
    resizeStudy(replanned, {
      ...next,
      series: 400,
      parallel: 2000,
      capacityAh: 10000,
      capacityKWh: 14400,
    }),
  )
  assert.throws(() => makeStudy(replanned, pack, replanned.groups!, 0.91))
  assert.throws(() => makeStudy(replanned, pack, replanned.groups!, 0.85))
})

test('100 intervals must agree on topology, reference voltage, SOC trace, power and integrated Ah', () => {
  const lines = csv.trim().split(/\r?\n/)
  assert.deepEqual(parsePackCSV(lines.join('\n')), studio.pack)
  for (const [column, value] of [
    [0, '52'],
    [1, '-1'],
    [2, '2.2'],
    [3, '0'],
    [4, '-300'],
    [5, '0.8'],
    [6, '370'],
    [7, ''],
    [8, '=1+2'],
    [9, '1e999'],
    [10, '1'],
    [11, 'NaN'],
    [12, '109'],
    [13, '0.95'],
  ] as const) {
    const changed = lines[51].split(',').with(column, value).join(',')
    assert.throws(() => parsePackCSV(lines.with(51, changed).join('\n')))
  }
  assert.throws(() => parsePackCSV(lines.slice(0, -1).join('\n')))
  assert.throws(() => parsePackCSV(lines.map((s) => s.replace(',108,', ',111,')).join('\n')))
  assert.throws(() => parsePackCSV('中'.repeat(350_000)), /MiB/)
  const pack = studio.pack
  for (const patch of [
    { series: 401 },
    { parallel: 0 },
    { referenceV: 370 },
    { referenceCellV: 3.7 },
    { capacityAh: 301 },
    { roundTripEfficiency: 0 },
    { capacityKWh: '108' },
  ])
    assert.throws(() => parsePack({ ...pack, ...patch }))
})

test('full results reject incomplete inputs, inconsistent schedules and non-numeric values', () => {
  const { plan } = studio
  const input = plan.study
  assert.throws(() => parseResult(input), /完整计算结果/)
  assert.throws(() => parseResult('中'.repeat(2_800_000)), /MiB/)
  assert.throws(() => parseResult('{'), /解析/)
  for (const patch of [
    { version: 2 },
    { solution: {} },
    { study: null },
    { study: { ...input, objective: 'other' } },
    { study: { ...input, jobs: [input.jobs[0], input.jobs[0]] } },
    { study: { ...input, jobs: [{ ...input.jobs[0], name: 'x\u202ey' }, ...input.jobs.slice(1)] } },
    { study: { ...input, intensity: Array(24) } },
  ])
    assert.throws(() => parseResult({ ...JSON.parse(json), ...patch }))
  const result = JSON.parse(json)
  const joint = result.solution.plans.joint
  for (const patch of [
    { hour: 1 },
    { charge: 81 },
    { charge: NaN },
    { discharge: 1 },
    { charge: '80' },
    { energy: 0 },
    { loss: 0 },
    { grid: 0 },
    { price: 1 },
    { load: 0 },
    { cost: Infinity },
    { soc: 0.8 },
  ]) {
    const rows = joint.simulation.rows.with(0, { ...joint.simulation.rows[0], ...patch })
    assert.throws(() =>
      parseResult({
        ...result,
        solution: {
          plans: {
            joint: {
              ...joint,
              simulation: { ...joint.simulation, rows },
            },
          },
        },
      }),
    )
  }
  joint.simulation.summary.cost++
  assert.throws(() => parseResult(result), /成本汇总/)
})

test('compact archives recheck numeric constraints, limits, duplicated provenance and totals', () => {
  const plan = studio.plan
  assert.throws(() => parseDispatch({ ...plan, hours: plan.hours.slice(1) }), /24/)
  assert.throws(() => parseDispatch({ ...plan, starts: [12, 11, 21] }))
  assert.throws(() => parseDispatch({ ...plan, starts: [11, 11, 13] }), /并发/)
  assert.throws(() => parseDispatch({ ...plan, cost: 1 }), /成本/)
  assert.throws(() => parseDispatch({ ...plan, minSoc: 0 }))
  assert.throws(() => parseDispatch({ ...plan, maxSoc: 0.1 }))
  assert.throws(
    () =>
      parseDispatch({ ...plan, hours: plan.hours.with(0, { hour: 0, charge: 0, discharge: 1 }) }),
    /区间/,
  )
  assert.throws(() =>
    parseDispatch({ ...plan, hours: plan.hours.with(0, { hour: 0, charge: 79, discharge: 0 }) }),
  )
  const after = studio.replanned
  assert.throws(() => parseDispatch({ ...after, groups: after.groups!.slice(1) }))
  assert.throws(() =>
    parseDispatch({
      ...after,
      groups: after.groups!.with(1, { capacityAh: 250, initialSoc: 0.1 }),
    }),
  )
  for (const patch of [{ version: 2 }, { maxSoc: 0.8 }, { minSoc: 0 }, { groups: Array(100) }])
    assert.throws(() =>
      parseDispatch({
        ...after,
        study: { ...after.study, packReplay: { ...after.study.packReplay, ...patch } },
      }),
    )
  const raw = JSON.parse(revised)
  raw.study.jobs[0].privateField = 'omit'
  raw.study.packReplay.groups[4].note = 'omit'
  raw.study.scenario.hours[1].privateField = 'omit'
  raw.study.scenario.battery.note = 'omit'
  assert.deepEqual(parseResult(raw), after)
})
