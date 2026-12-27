import assert from 'node:assert/strict'
import test from 'node:test'
import { demos } from '../src/bridge/demo.ts'
import { replay, sampleAt, type ReplayInput } from '../src/core/replay.ts'
import { driftExperiment } from '../src/experiments/drift.ts'
import { estimateFromReadings, observe, type Reading } from '../src/experiments/observer.ts'
import { inputOf, sampleWork } from '../src/workspace.ts'

function near(actual: number, expected: number, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`)
}

function demo() {
  return inputOf(sampleWork(demos[0]))
}

function single(currentA: number, capacityAh = 100): ReplayInput {
  return {
    series: 1,
    parallel: 1,
    efficiency: 1,
    capacityKWh: 0.0036 * capacityAh,
    minSoc: 0.1,
    maxSoc: 0.9,
    groups: [{ capacityAh, initialSoc: 0.2 }],
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      charge: Math.max(0, currentA) * 0.0036,
      discharge: Math.max(0, -currentA) * 0.0036,
    })),
  }
}

test('只在整小时实际无充放电后采样，部分截断和立即截断分开处理', () => {
  const input = demo()
  const result = replay(input)
  const original = structuredClone(input)
  const obs = observe(input, 16, 0.1)
  assert.deepEqual(input, original)
  assert.equal(obs.points.length, 25)
  assert.deepEqual(obs.calibrationHours, [3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 19, 20, 21, 22, 23, 24])
  assert.equal(obs.points[0].restVoltageV, null)
  assert.equal(obs.points[0].measuredCurrentA, null)
  assert.ok(result.hours[1].limit && result.hours[1].actualCharge > 0)
  assert.equal(obs.points[2].restVoltageV, null)
  assert.equal(obs.points[3].calibrated, true)
  assert.ok(result.hours[18].discharge > 0 && result.hours[18].actualDischarge === 0)
  assert.equal(obs.points[19].calibrated, true)
  const raw = driftExperiment(input, 0.1, 16)
  for (const p of obs.points) {
    near(p.trueSoc, sampleAt(input, p.hour * 60, result).groupSocs[16])
    near(p.integratedSoc, raw[p.hour].estimatedSoc)
    near(p.rawError, raw[p.hour].error)
    near(p.correctedError, p.correctedSoc - p.trueSoc)
    assert.equal(p.restVoltageV !== null, p.calibrated)
  }
  near(obs.rawRmse, Math.sqrt(((0.1 / 270) ** 2 * 25 * 49) / 6))
  near(obs.correctedRmse, 0.001241399287001808)
  near(obs.estimatedBiasA, 0.09871945276813349)
  assert.ok(Math.abs(obs.points[3].correctedError) > Math.abs(obs.points[3].rawError))
})

test('对所有样例及每个前缀，用独立的带先验最小二乘公式验证双状态估计', () => {
  for (const d of demos)
    for (const revised of [false, true])
      for (const bias of [-0.25, 0, 0.1]) {
        const input = inputOf(sampleWork(d, revised))
        const index = d.weakIndex
        const group = input.groups[index]
        const obs = observe(input, index, bias, { seed: 117, noiseMV: 5 })
        let currentSum = 0
        let numerator = 0
        let denominator = (0.005 / 0.5) ** 2
        let errorSquares = 0
        for (const p of obs.points.slice(1)) {
          const sensitivity = p.hour / group.capacityAh
          currentSum += p.measuredCurrentA!
          const integrated = group.initialSoc + currentSum / group.capacityAh
          if (p.restVoltageV !== null) {
            numerator += sensitivity * (integrated - (p.restVoltageV - 3.1))
            denominator += sensitivity ** 2
          }
          const fittedBias = numerator / denominator
          near(p.estimatedBiasA, fittedBias)
          near(p.correctedSoc, integrated - sensitivity * fittedBias)
          errorSquares += (p.trueSoc - p.correctedSoc) ** 2
        }
        near(obs.correctedRmse, Math.sqrt(errorSquares / 24))
      }
})

test('无静置时不可区分相同电流读数背后的两种真值，偏置维持先验', () => {
  const one = observe(single(1), 0, 0)
  const two = observe(single(0.75), 0, 0.25)
  assert.deepEqual(two.calibrationHours, [])
  near(one.points[24].trueSoc, 0.44)
  near(two.points[24].trueSoc, 0.38)
  for (const p of two.points.slice(1)) {
    near(p.measuredCurrentA!, one.points[p.hour].measuredCurrentA!)
    near(p.correctedSoc, one.points[p.hour].correctedSoc)
    near(p.correctedSoc, p.integratedSoc)
    assert.equal(p.estimatedBiasA, 0)
  }
  assert.equal(two.correctedRmse, two.rawRmse)
})

test('无噪声首次观测后识别恒定偏置，重复静置避免零方差除法', () => {
  const obs = observe(demo(), 16, -0.125, { noiseMV: 0 })
  assert.equal(obs.points[2].estimatedBiasA, 0)
  for (const p of obs.points.slice(3)) {
    near(p.estimatedBiasA, -0.125)
    near(p.trueSoc, p.correctedSoc)
    if (p.calibrated) near(p.restVoltageV!, 3.1 + p.trueSoc)
  }
  assert.ok(obs.correctedRmse > 0)
  const idle = observe(single(0), 0, 0.5, { noiseMV: 0 })
  assert.equal(idle.calibrationHours.length, 24)
  near(idle.correctedRmse, 0)
})

test('噪声可复现，种子不会改变真值和积分结果，零偏置时校正可能反而增加误差', () => {
  const input = single(0)
  const a = observe(input, 0, 0)
  const b = observe(input, 0, 0, { seed: 2027 })
  assert.deepEqual(a, observe(input, 0, 0, { seed: 2026, noiseMV: 2 }))
  assert.notEqual(a.points[1].restVoltageV, b.points[1].restVoltageV)
  assert.equal(a.rawRmse, 0)
  assert.ok(a.correctedRmse > a.rawRmse)
  for (const p of b.points) {
    assert.equal(p.integratedSoc, a.points[p.hour].integratedSoc)
    assert.equal(p.trueSoc, a.points[p.hour].trueSoc)
  }
})

test('估计器仅使用电流、静置电压与初态，没有未来读数依赖', () => {
  const observations: Reading[] = [
    { measuredCurrentA: 2, restVoltageV: null },
    { measuredCurrentA: 0.1, restVoltageV: 3.5 },
    { measuredCurrentA: -2, restVoltageV: null },
  ]
  const estimate = estimateFromReadings(10, 0.2, observations, 2)
  near(estimate[1].correctedSoc, 0.4)
  assert.ok(estimate[2].estimatedBiasA > 0)
  assert.deepEqual(estimate.slice(0, 3), estimateFromReadings(10, 0.2, observations.slice(0, 2), 2))
  const revised = [...observations, { measuredCurrentA: 0, restVoltageV: 3.99 }]
  assert.deepEqual(estimateFromReadings(10, 0.2, revised, 2).slice(0, 4), estimate)
})

test('教学范围两端、小噪声及零噪声的结果均为有限数', () => {
  for (const capacityAh of [1e-6, 1e6])
    for (const noiseMV of [0, 1e-12, 2, 1000]) {
      const obs = observe(single(0, capacityAh), 0, 1, { noiseMV, seed: 0 })
      for (const p of obs.points) {
        assert.ok(
          [p.trueSoc, p.correctedSoc, p.integratedSoc, p.estimatedBiasA].every(Number.isFinite),
        )
      }
      assert.ok([obs.correctedRmse, obs.rawRmse].every(Number.isFinite))
    }
})

test('拒绝无效组号、噪声、种子和非有限读数', () => {
  const input = single(0)
  for (const run of [
    () => observe(input, 1, 0),
    () => observe(input, 0, NaN),
    () => observe(input, 0, 0, { seed: -1 }),
    () => observe(input, 0, 0, { noiseMV: -1 }),
    () => observe(input, 0, 0, { noiseMV: 1001 }),
    () => estimateFromReadings(0, 0.2, [], 2),
    () => estimateFromReadings(2, 1.1, [], 2),
    () => estimateFromReadings(2, 0.2, [{ measuredCurrentA: Infinity, restVoltageV: null }], 2),
    () => estimateFromReadings(2, 0.2, [{ measuredCurrentA: 0, restVoltageV: NaN }], 2),
  ])
    assert.throws(run, RangeError)
})
