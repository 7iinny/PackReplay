import assert from 'node:assert/strict'
import test from 'node:test'
import { getWindow, replay, sampleAt } from '../src/core/replay.ts'
import type { DispatchHour, Group, ReplayInput } from '../src/core/replay.ts'

const near = (value: number, expected: number, tolerance = 1e-10) =>
  assert.ok(Math.abs(value - expected) <= tolerance, `${value} differs from ${expected}`)

function hours(...kw: number[]): DispatchHour[] {
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    charge: Math.max(kw[hour] ?? 0, 0),
    discharge: Math.max(-(kw[hour] ?? 0), 0),
  }))
}

const group = (capacityAh: number, initialSoc = 0): Group => ({ capacityAh, initialSoc })
function pack(...kw: number[]): ReplayInput {
  return {
    series: 1,
    parallel: 500,
    capacityKWh: 3.6,
    efficiency: 1,
    minSoc: 0,
    maxSoc: 1,
    groups: [group(1000)],
    hours: hours(...kw),
  }
}

// The joint studio solution from WattShift with E = 108 kWh, P = 80 kW.
// The second run changes only the scheduler ceiling, leaving all groups intact.
function studio(replanned = false): ReplayInput {
  return {
    series: 100,
    parallel: 100,
    capacityKWh: 108,
    efficiency: 0.9,
    minSoc: 0.1,
    maxSoc: 0.9,
    groups: Array.from({ length: 100 }, (_, i) => group(i === 16 ? 270 : 300, 0.1)),
    hours: hours(
      80,
      replanned ? 1.9662369515643736 : 11.07359661284933,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      -6.299999999999997,
      7,
      -25,
      20.777777777777775,
      7,
      0,
      0,
      0,
      replanned ? -73.76961325640795 : -80,
      replanned ? 0 : -1.9662369515643974,
    ),
  }
}

test('100S100P studio: the first weak group stops charging at 01:10:39', () => {
  const input = studio()
  const copy = structuredClone(input)
  const r = replay(input)
  const { window: w, totals, firstLimit } = r
  assert.ok(firstLimit)
  assert.equal(firstLimit.direction, 'charge')
  assert.deepEqual(firstLimit.groups, [16])
  assert.equal(firstLimit.group, 16)
  assert.equal(firstLimit.soc, 0.9)
  assert.equal(Math.round(firstLimit.minute * 60), 4239)
  const eta = Math.sqrt(0.9)
  near(firstLimit.minute, 60 + ((77.76 / eta - 80) * 60) / input.hours[1].charge)
  assert.deepEqual(
    r.limits.map((l) => l.hour),
    [1, 17, 18],
  )
  assert.equal(r.limits[2].minute, 1080)
  assert.equal(r.limits[2].groups.length, 100)
  assert.equal(w.voltageV, 360)
  assert.equal(w.nominalAh, 300)
  near(w.upperAh, 216)
  near(w.upperSoc, 0.82)
  near(w.usableKWh, 77.76)
  near(w.nominalUsableKWh, 86.4)
  near(w.deratingKWh, 8.64)
  assert.equal(w.recommendedMaxSoc, 0.82)
  near(totals.missedCharge, 8.64 / eta)
  near(totals.missedDischarge, 8.64 * eta)
  near(totals.actualCharge - totals.actualDischarge, totals.lossKWh)
  assert.equal(totals.endDeviationKWh, 0)
  const atLimit = sampleAt(input, firstLimit.minute, r)
  near(atLimit.groupSocs[16], 0.9)
  near(atLimit.groupSocs[0], 0.82)
  near(sampleAt(input, 120, r).plannedGroupSocs[16], 0.1 + 240 / 270)
  assert.equal(r.nominal.firstLimit, null)
  near(r.nominal.window.usableKWh, 86.4)
  near(r.mean.window.usableKWh, 86.3136)
  assert.ok(r.mean.firstLimit)
  assert.equal(r.mean.firstLimit.groups.length, 100)
  near(r.mean.firstLimit.minute, 119.50653649506873)
  assert.deepEqual(input, copy)
})

test('WattShift 82% replan runs with the original 90% physical group limit', () => {
  const input = studio()
  const fixed = replay({ ...input, hours: studio(true).hours })
  assert.equal(fixed.firstLimit, null)
  assert.equal(fixed.totals.missedCharge, 0)
  assert.equal(fixed.totals.missedDischarge, 0)
  near(fixed.hours[1].maxGroupSoc, 0.9)
  near(fixed.hours[1].plannedSoc, 0.82)
  near(fixed.hours[1].actualSoc, 0.82)
  assert.equal(fixed.totals.actualDeltaKWh, 0)
})

test('exact boundary, idle wait and reversal are legal until another outward order', () => {
  const exact = replay(pack(3.6, 0, -3.6, 0))
  assert.deepEqual(exact.limits, [])
  assert.equal(exact.firstLimit, null)
  const afterIdle = replay(pack(3.6, 0, 0.1, -3.6, -0.3))
  assert.deepEqual(
    afterIdle.limits.map((l) => [l.minute, l.direction]),
    [
      [120, 'charge'],
      [240, 'discharge'],
    ],
  )
  near(afterIdle.totals.missedCharge, 0.1)
  near(afterIdle.totals.missedDischarge, 0.3)
  near(afterIdle.totals.endDeviationKWh, 0.2)
  assert.equal(replay(pack(3.6 + Number.EPSILON * 4)).firstLimit, null)
  // WattShift may output a residual charge below the numerical resolution of
  // an already full energy inventory. It must not mark the whole day clipped.
  assert.equal(replay(pack(3.6, Number.EPSILON)).firstLimit, null)
  assert.equal(replay(pack(3.6, 1e-8)).firstLimit?.minute, 60)
  assert.ok(replay(pack(3.60000001)).firstLimit)
})

test('between endpoints the inverter runs at full power and then stops, including at 24:00', () => {
  const input = pack(7.2, -0.9, 1.8)
  input.hours[23].discharge = 7.2
  const result = replay(input)
  assert.deepEqual(
    result.limits.map((l) => l.minute),
    [30, 150, 1410],
  )
  const samples = [
    [0, 0],
    [15, 0.5],
    [29.25, 0.975],
    [30, 1],
    [52, 1],
    [60, 1],
    [90, 0.875],
    [120, 0.75],
    [144, 0.95],
    [150, 1],
    [180, 1],
    [1380, 1],
    [1395, 0.5],
    [1410, 0],
    [1440, 0],
  ]
  for (const [minute, soc] of samples) {
    const sample = sampleAt(input, minute, result)
    near(sample.groupSocs[0], soc)
    near(sample.actualSoc, soc)
  }
  // At 02:00, projecting the original plan onto the window would wrongly report 100%.
  near(sampleAt(input, 120).plannedSoc, 1.75)
  near(sampleAt(input, 120).actualSoc, 0.75)
  near(result.totals.plannedDeltaKWh, 0.9)
  near(result.totals.endDeviationKWh, -0.9)
  near(result.totals.missedCharge, 4.5)
  near(result.totals.missedDischarge, 3.6)
})

test('initial offsets separate the two limiting sets and distinguish headroom from full capacity', () => {
  const input: ReplayInput = {
    ...pack(0.648, -0.864),
    series: 3,
    capacityKWh: 1.08,
    minSoc: 0.1,
    maxSoc: 0.9,
    groups: [group(100, 0.2), group(200, 0.15), group(200, 0.75)],
  }
  const { window: w, mean, totals, limits } = replay(input)
  near(w.lowerAh, -10)
  near(w.upperAh, 30)
  assert.deepEqual(w.lowerGroups, [0, 1])
  assert.deepEqual(w.upperGroups, [2])
  near(w.lowerSoc, 0)
  near(w.upperSoc, 0.4)
  near(w.usableKWh, 0.432)
  near(w.deratingKWh, 0.54)
  assert.equal(w.recommendedMaxSoc, 0.4)
  // Equal redistribution conserves both total Ah and initial charge.
  near(mean.window.lowerAh, (0.1 - 0.4) * (500 / 3))
  near(mean.window.upperAh, (0.9 - 0.4) * (500 / 3))
  assert.deepEqual(
    limits.map((l) => l.groups),
    [[2], [0, 1]],
  )
  near(limits[0].minute, 30)
  near(limits[1].minute, 90)
  near(totals.actualDeltaKWh, -0.108)
  near(totals.plannedDeltaKWh, -0.216)
  near(totals.endDeviationKWh, 0.108)
})

test('input group limits can differ from the virtual dispatch coordinates', () => {
  const input = pack(-3.6)
  input.groups = [group(1000, 0.5)]
  const result = replay(input)
  near(result.window.lowerSoc, -0.5)
  near(result.window.upperSoc, 0.5)
  near(result.window.usableKWh, 3.6)
  near(result.window.deratingKWh, 1.8)
  assert.equal(result.firstLimit?.minute, 30)
  assert.equal(result.firstLimit?.direction, 'discharge')
  near(result.hours[0].minGroupSoc, 0)
  near(result.hours[0].actualSoc, -0.5)
  near(result.hours[0].plannedSoc, -1)
  near(result.totals.endDeviationKWh, 1.8)
})

test('conservative percent steps, a larger-than-rated pack, and no available movement', () => {
  const input = studio()
  input.groups[16].capacityAh = 273.74
  const w = getWindow(input)
  assert.ok(w.upperSoc < 0.83 && w.upperSoc > 0.829)
  assert.equal(w.recommendedMaxSoc, 0.82)
  near(w.deratingKWh, 86.4 - 273.74 * 0.8 * 0.36)
  const bigger = getWindow({ ...pack(), groups: [group(2000)] })
  assert.equal(bigger.deratingKWh, 0)
  assert.equal(bigger.upperSoc, 2)
  assert.equal(bigger.recommendedMaxSoc, 1)
  const locked = replay({
    ...pack(1, -2),
    series: 2,
    groups: [group(100), group(200, 1)],
  })
  assert.equal(locked.window.usableKWh, 0)
  assert.equal(locked.window.recommendedMaxSoc, 0)
  assert.deepEqual(
    locked.limits.map((l) => [l.minute, l.group]),
    [
      [0, 1],
      [60, 0],
    ],
  )
  near(locked.totals.missedCharge, 1)
  near(locked.totals.missedDischarge, 2)
  near(locked.totals.actualDeltaKWh, 0)
  const fixed = replay({ ...pack(1), minSoc: 0.302, maxSoc: 0.302, groups: [group(1, 0.302)] })
  assert.equal(fixed.window.recommendedMaxSoc, 0.302)
  assert.equal(fixed.firstLimit?.minute, 0)
  assert.equal(replay({ ...pack(), maxSoc: 0 }).firstLimit, null)
  const almostTenPercent = 0.3 - 0.2
  const full = getWindow({ ...pack(), minSoc: almostTenPercent, groups: [group(1000, 1)] })
  assert.equal(full.upperAh, 0)
  assert.equal(full.recommendedMaxSoc, almostTenPercent)
})

test('physical and dispatch data reject malformed or non-finite values instead of serializing nulls', () => {
  const bad: Partial<ReplayInput>[] = [
    { series: 0 },
    { series: 0.5 },
    { series: 2 },
    { parallel: NaN },
    { parallel: -1 },
    { capacityKWh: Infinity },
    { capacityKWh: 0 },
    { capacityKWh: Number.MAX_VALUE },
    { efficiency: NaN },
    { efficiency: 0 },
    { efficiency: 1.0001 },
    { minSoc: -0.05 },
    { maxSoc: 1.1 },
    { minSoc: 0.5, maxSoc: 0.4 },
    { groups: [] },
    { groups: Array<Group>(1) },
    { groups: [group(0)] },
    { groups: [group(NaN)] },
    { groups: [group(3, Infinity)] },
    { groups: [group(3, -1e-8)] },
    { hours: [] },
    { hours: Array<DispatchHour>(24) },
    { hours: hours().reverse() },
    { hours: hours(NaN) },
    { hours: hours(Infinity) },
    { hours: hours(Number.MAX_VALUE) },
  ]
  for (const invalid of bad) assert.throws(() => replay({ ...pack(), ...invalid }), RangeError)
  const both = pack(1)
  both.hours[0].discharge = 1
  assert.throws(() => replay(both), /hours\[0\]/)
  both.hours[0].charge = -1
  assert.throws(() => replay(both), /hours\[0\]/)
  for (const minute of [NaN, -0.1, 1440.1, Infinity])
    assert.throws(() => sampleAt(pack(), minute), RangeError)
  const tiny = { ...pack(), groups: [group(1, -1e-14)] }
  assert.equal(sampleAt(tiny, 0).groupSocs[0], 0)
})

test('independent group-by-group AC ledger agrees at 4,800 hour ends and intermediate samples', () => {
  let seed = 20261227
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  for (let trial = 0; trial < 200; trial++) {
    const series = 1 + Math.floor(random() * 15)
    const minSoc = random() * 0.25
    const maxSoc = 1 - random() * 0.25
    const groups = Array.from({ length: series }, () =>
      group(100 + random() * 80, minSoc + random() * (maxSoc - minSoc)),
    )
    const scale = (series * 3.6) / 1000
    const input = {
      series,
      groups,
      minSoc,
      maxSoc,
      parallel: 50,
      capacityKWh: scale * 150,
      efficiency: 0.55 + 0.45 * random(),
      hours: hours(...Array.from({ length: 24 }, () => (random() - 0.5) * 200 * scale)),
    }
    const result = replay(input)
    const eta = Math.sqrt(input.efficiency)
    // Independent oracle: store each SOC, recompute the AC headroom of each
    // group at each step, and use the tightest. No global Ah bounds are used.
    let soc = groups.map((g) => g.initialSoc)
    for (const row of result.hours) {
      const { charge, discharge, hour } = row
      const roomIn = Math.min(
        ...groups.map((g, i) => ((maxSoc - soc[i]) * g.capacityAh * scale) / eta),
      )
      const roomOut = Math.min(
        ...groups.map((g, i) => (soc[i] - minSoc) * g.capacityAh * scale * eta),
      )
      const received = Math.min(charge, Math.max(0, roomIn))
      const sent = Math.min(discharge, Math.max(0, roomOut))
      const delta = received * eta - sent / eta
      near(row.actualCharge, received)
      near(row.actualDischarge, sent)
      near(row.missedCharge, charge - received)
      near(row.missedDischarge, discharge - sent)
      near(row.lossKWh, received - sent - delta)
      if (charge + discharge - received - sent > 1e-10) {
        assert.ok(row.limit)
        near(row.limit.minute, (hour + (received + sent) / (charge + discharge)) * 60, 1e-8)
      } else assert.equal(row.limit, null)
      for (const t of [0.37, 1]) {
        const sample = sampleAt(input, (hour + t) * 60, result)
        const energy = Math.min(received, t * charge) * eta - Math.min(sent, t * discharge) / eta
        for (let i = 0; i < series; i++) {
          const expected = soc[i] + energy / (scale * groups[i].capacityAh)
          near(sample.groupSocs[i], expected)
          assert.ok(sample.groupSocs[i] >= minSoc && sample.groupSocs[i] <= maxSoc)
        }
      }
      soc = soc.map((s, i) => s + delta / (scale * groups[i].capacityAh))
      near(row.minGroupSoc, Math.min(...soc))
      near(row.maxGroupSoc, Math.max(...soc))
    }
    const totals = result.totals
    near(totals.charge, totals.actualCharge + totals.missedCharge)
    near(totals.discharge, totals.actualDischarge + totals.missedDischarge)
    near(totals.actualDeltaKWh, totals.actualCharge - totals.actualDischarge - totals.lossKWh)
    near(totals.plannedDeltaKWh, totals.charge * eta - totals.discharge / eta)
    near(totals.endDeviationKWh, totals.missedDischarge / eta - totals.missedCharge * eta)
    const schedulable = (result.window.recommendedMaxSoc - minSoc) * input.capacityKWh
    const corrected = replay({ ...input, hours: hours(schedulable / eta, -schedulable * eta) })
    assert.equal(corrected.firstLimit, null)
    near(corrected.totals.actualDeltaKWh, 0)
  }
})
