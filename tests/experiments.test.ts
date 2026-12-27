import assert from 'node:assert/strict'
import test from 'node:test'
import { getWindow, sampleAt, type Group, type ReplayInput } from '../src/core/replay.ts'
import {
  balanceExperiment,
  driftExperiment,
  makeGroups,
  monteCarlo,
} from '../src/experiments/index.ts'

function pack(groups: Group[] = makeGroups(100, 300, 0.1)): ReplayInput {
  return {
    series: groups.length,
    parallel: 100,
    capacityKWh: 1.08 * groups.length,
    minSoc: 0.1,
    maxSoc: 0.9,
    efficiency: 0.9,
    groups,
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, charge: 0, discharge: 0 })),
  }
}

function near(a: number, b: number, tolerance = 1e-9) {
  assert.ok(Math.abs(a - b) <= tolerance, `${a} differs from ${b}`)
}

test('一组容量偏低与同均值整包的总 Ah 相同，实际窗口相差 8.5536 kWh', () => {
  const weak = makeGroups(100, 300, 0.1, { mode: 'weak', weakIndex: 16 })
  const equal = makeGroups(100, 300, 0.1, { mode: 'sameMean', weakIndex: 16 })
  const sum = (groups: Group[]) => groups.reduce((n, g) => n + g.capacityAh, 0)
  assert.equal(weak[16].capacityAh, 270)
  near(sum(weak), sum(equal))
  near(equal[0].capacityAh, 299.7)
  assert.deepEqual(getWindow(pack(weak)).upperGroups, [16])
  near(getWindow(pack(weak)).usableKWh, 77.76)
  near(getWindow(pack(equal)).usableKWh, 86.3136)
  assert.notEqual(equal[0], equal[1])
})

test('固定种子可复现，单次抽样的窗口与逐组求交相同', () => {
  const draw = (seed: number) => makeGroups(100, 300, 0.2, { mode: 'scatter', spread: 0.07, seed })
  const groups = draw(0)
  assert.deepEqual(groups, draw(0))
  assert.notDeepEqual(groups, draw(1))
  assert.ok(groups.every((g) => g.capacityAh >= 279 && g.capacityAh <= 321 && g.initialSoc === 0.2))
  const once = monteCarlo(pack(), { trials: 1, spread: 0.07, seed: 0 })
  near(once.medianKWh, getWindow(pack(groups)).usableKWh)
  assert.equal(once.p05KWh, once.p95KWh)
})

test('均匀离散的解析概率和固定种子抽样独立校验', () => {
  const stats = monteCarlo(pack())
  assert.equal(stats.failures, 437)
  assert.equal(stats.failureRate, 437 / 500)
  near(stats.exactFailureRate, 1 - 0.98 ** 100)
  near(stats.p05KWh, 82.08374494046149)
  near(stats.medianKWh, 82.14038644979726)
  near(stats.p95KWh, 82.33296067290611)
  const two = monteCarlo(pack(makeGroups(2, 300, 0.1)), {
    target: 1,
    spread: 0.1,
    trials: 10000,
    seed: 42,
  })
  near(two.exactFailureRate, 0.75)
  near(two.failureRate, 0.75, 0.02)
})

test('容量恰好达标、零离散和零宽窗口均无未达标事件', () => {
  const input = pack()
  const fixed = monteCarlo(input, { target: 1, spread: 0 })
  assert.equal(fixed.failures, 0)
  assert.equal(fixed.exactFailureRate, 0)
  near(fixed.medianKWh, 86.4)
  assert.equal(monteCarlo(input, { target: 0.9, spread: 0.1 }).exactFailureRate, 0)
  const zero = monteCarlo({ ...input, maxSoc: input.minSoc })
  assert.equal(zero.medianKWh, 0)
  assert.equal(zero.failures, 0)
  assert.equal(zero.exactFailureRate, 0)
})

test('停置限流为每组 1 Ah，主动损失 0.72 Wh，被动耗散 3.6 Wh', () => {
  const input = pack([
    { capacityAh: 10, initialSoc: 0.8 },
    { capacityAh: 10, initialSoc: 0.2 },
  ])
  const original = structuredClone(input)
  const rows = balanceExperiment(input, { currentA: 2, durationHours: 0.5, efficiency: 0.8 })
  const [none, passive, active] = rows
  assert.deepEqual(input, original)
  assert.deepEqual(
    rows.map((r) => r.mode),
    ['none', 'passive', 'active'],
  )
  assert.deepEqual(none.groups, original.groups)
  near(none.chargeHeadroomKWh, 0.0072)
  near(passive.chargeHeadroomKWh, 0.0144)
  near(active.chargeHeadroomKWh, 0.0144)
  near(passive.lossWh, 3.6)
  near(passive.receivedWh, 0)
  near(active.drawnWh, 3.6)
  near(active.receivedWh, 2.88)
  near(active.lossWh, 0.72)
  near(passive.spread, 0.5)
  near(active.spread, 0.42)
  for (const r of rows) {
    near(r.beforeWh - r.afterWh, r.lossWh)
    near(r.drawnWh - r.receivedWh, r.lossWh)
    assert.ok(r.chargeHeadroomKWh <= r.usableKWh)
  }
})

test('主动均衡考虑不同组容量，电流充足时公共目标满足接收量等于送出量乘效率', () => {
  const input = pack([
    { capacityAh: 10, initialSoc: 0.8 },
    { capacityAh: 20, initialSoc: 0.2 },
  ])
  const [none, passive, active] = balanceExperiment(input, { currentA: 10, efficiency: 0.5 })
  near(none.beforeWh, 43.2)
  near(passive.groups[0].initialSoc, 0.2)
  near(passive.lossWh, 21.6)
  near(active.groups[0].initialSoc, 0.32)
  near(active.groups[1].initialSoc, 0.32)
  near(active.spread, 0)
  near(active.lossWh, 8.64)
  near(active.beforeWh - active.afterWh, 8.64)
})

test('均衡不会修复初始 SOC 相同的低容量组，零时间或零电流也不会变更状态', () => {
  const input = pack(makeGroups(100, 300, 0.1, { mode: 'weak' }))
  for (const row of balanceExperiment(input)) {
    assert.deepEqual(row.groups, input.groups)
    near(row.lossWh, 0)
    near(row.usableKWh, 77.76)
  }
  input.groups[0].initialSoc = 0.8
  for (const options of [{ durationHours: 0 }, { currentA: 0 }]) {
    for (const row of balanceExperiment(input, options)) {
      assert.deepEqual(row.groups, input.groups)
      near(row.lossWh, 0)
    }
  }
})

test('多端口同时工作时满足每组限流、总能量守恒、SOC 极差不增', () => {
  const groups = makeGroups(100, 300, 0.1, { mode: 'scatter', spread: 0.2 })
  groups.forEach((g, i) => (g.initialSoc = 0.1 + (0.8 * (i % 11)) / 10))
  for (const currentA of [0.1, 3, 500])
    for (const efficiency of [0.2, 0.9, 1]) {
      for (const row of balanceExperiment(pack(groups), { currentA, efficiency })) {
        near(row.beforeWh - row.afterWh, row.lossWh)
        if (row.mode === 'active') near(row.drawnWh * efficiency, row.receivedWh)
        assert.ok(row.spread <= 0.8 + 1e-12)
        for (const [i, g] of row.groups.entries()) {
          assert.equal(g.capacityAh, groups[i].capacityAh)
          assert.ok(
            Math.abs(g.initialSoc - groups[i].initialSoc) * g.capacityAh <= currentA + 1e-10,
          )
          assert.ok(0.1 <= g.initialSoc && g.initialSoc <= 0.9)
        }
      }
    }
})

test('偏置对实际执行电流积分，触限后的停置时间仍累积误差，估计值不截断', () => {
  const input = pack(makeGroups(100, 300, 0.1, { mode: 'weak', weakIndex: 16 }))
  input.hours[0].charge = 120
  const points = driftExperiment(input, 0.1, 16)
  assert.equal(points.length, 25)
  assert.equal(points[0].error, 0)
  near(points[1].trueSoc, 0.9)
  near(points[24].trueSoc, sampleAt(input, 1440).groupSocs[16])
  near(points[24].error, 2.4 / 270)
  assert.ok(points[24].estimatedSoc > input.maxSoc)
  near(driftExperiment(input, -0.1, 0)[24].error, -0.008)
  assert.ok(driftExperiment(input, 0, 16).every((p) => p.estimatedSoc === p.trueSoc))
})

test('实验入口拒绝非法参数', () => {
  const input = pack()
  for (const run of [
    () => makeGroups(0, 300, 0.1),
    () => makeGroups(4, 300, 0.1, { mode: 'weak', weakIndex: 4 }),
    () => makeGroups(4, 300, 0.1, { mode: 'weak', weakFraction: 0 }),
    () => makeGroups(4, 300, 0.1, { mode: 'scatter', spread: 1 }),
    () => monteCarlo(input, { seed: -1 }),
    () => monteCarlo(input, { target: 1.1 }),
    () => monteCarlo(input, { trials: 0.1 }),
    () => balanceExperiment(input, { durationHours: -1 }),
    () => balanceExperiment(input, { efficiency: 0 }),
    () => balanceExperiment(input, { currentA: Infinity }),
    () => driftExperiment(input, NaN),
    () => driftExperiment(input, 0, 100),
  ])
    assert.throws(run, RangeError)
})
