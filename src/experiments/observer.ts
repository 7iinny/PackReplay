import { clamp, finite, initial } from '../core/physics.ts'
import { replay, type ReplayInput } from '../core/replay.ts'

export interface ObserverOptions {
  seed?: number
  /** Standard deviation of one group's rest-voltage noise in mV. */
  noiseMV?: number
}

export interface Reading {
  measuredCurrentA: number
  restVoltageV: number | null
}

interface Estimate {
  hour: number
  integratedSoc: number
  correctedSoc: number
  estimatedBiasA: number
}

export interface ObserverPoint extends Estimate {
  trueSoc: number
  rawError: number
  correctedError: number
  measuredCurrentA: number | null
  restVoltageV: number | null
  calibrated: boolean
}

export interface ObserverResult {
  seed: number
  noiseMV: number
  points: ObserverPoint[]
  calibrationHours: number[]
  /** SOC fractions, computed over the 24 hour ends, excluding the known start. */
  rawRmse: number
  correctedRmse: number
  estimatedBiasA: number
}

const OCV_INTERCEPT_V = 3.1
const BIAS_PRIOR_SD_A = 0.5

// Two open-interval draws per standard normal variate, only at complete rests.
function voltageNoise(seed: number) {
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError('seed 必须是非负整数。')
  let state = 1 + (seed % 2147483646)
  function uniform() {
    state = (48271 * state) % 2147483647
    return state / 2147483647
  }
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform())
}

function voltageSD(noiseMV: number) {
  if (!Number.isFinite(noiseMV) || noiseMV < 0 || noiseMV > 1000)
    throw new RangeError('noiseMV 须为 0 到 1000 之间的有限数。')
  return noiseMV / 1000
}

/**
 * Two-state Kalman filter with an exact initial SOC and a constant unknown bias.
 * This API deliberately has no access to the simulator, true bias, or true SOCs.
 * Every reading covers one hour. The synthetic OCV slope is 1 V per unit SOC.
 */
export function estimateFromReadings(
  capacityAh: number,
  initialSoc: number,
  readings: readonly Reading[],
  noiseMV: number,
): Estimate[] {
  if (!Number.isFinite(capacityAh) || capacityAh < 1e-6 || capacityAh > 1e6)
    throw new RangeError('组容量须在 0.000001 到 1000000 Ah 之间。')
  if (!Number.isFinite(initialSoc) || initialSoc < 0 || initialSoc > 1)
    throw new RangeError('初始 SOC 须在 [0, 1] 内。')
  const sigmaV = voltageSD(noiseMV)
  let integratedSoc = initialSoc
  let correctedSoc = initialSoc
  let estimatedBiasA = 0
  let biasSD = BIAS_PRIOR_SD_A
  const estimates = [{ hour: 0, integratedSoc, correctedSoc, estimatedBiasA }]

  for (const [i, reading] of readings.entries()) {
    const hour = i + 1
    const { measuredCurrentA, restVoltageV } = reading
    integratedSoc = finite(integratedSoc + finite(measuredCurrentA) / capacityAh)
    correctedSoc = finite(correctedSoc + (measuredCurrentA - estimatedBiasA) / capacityAh)
    if (restVoltageV !== null) {
      const observedSoc = finite(restVoltageV) - OCV_INTERCEPT_V
      // The only uncertain input is the constant bias. The full 2x2 prior
      // covariance is v vᵀ with v = [-hour / capacityAh, 1]ᵀ * biasSD.
      const socSD = (hour / capacityAh) * biasSD
      const innovationSD = Math.hypot(socSD, sigmaV)
      if (innovationSD > 0) {
        const ratio = socSD / innovationSD
        const gainSoc = ratio * ratio
        const gainBias = -(biasSD / innovationSD) * ratio
        const innovation = observedSoc - correctedSoc
        // Choose the better-conditioned form when the sensor is nearly exact.
        const retained = sigmaV / innovationSD
        correctedSoc = finite(
          gainSoc < 0.5
            ? correctedSoc + gainSoc * innovation
            : observedSoc - retained * retained * innovation,
        )
        estimatedBiasA = finite(estimatedBiasA + gainBias * innovation)
        biasSD *= retained
      }
      // With a perfect reading the posterior uncertainty is already zero.
      // Further noise-free observations add no information and need no division.
    }
    estimates.push({ hour, integratedSoc, correctedSoc, estimatedBiasA })
  }
  return estimates
}

/** Offline synthetic measurements and scoring, separate from the causal estimator. */
export function observe(
  input: ReplayInput,
  groupIndex: number,
  biasA: number,
  options: ObserverOptions = {},
): ObserverResult {
  if (!Number.isSafeInteger(groupIndex) || groupIndex < 0 || groupIndex >= input.series)
    throw new RangeError('groupIndex 超出串联组范围。')
  if (!Number.isFinite(biasA)) throw new RangeError('biasA 必须是有限数。')
  const { seed = 2026, noiseMV = 2 } = options
  const normal = voltageNoise(seed)
  const sigmaV = voltageSD(noiseMV)
  const { hours } = replay(input)
  const group = input.groups[groupIndex]!
  const start = initial(input, group)
  const truth = [start]
  const readings: Reading[] = hours.map((row, i) => {
    const soc = clamp(start + row.actualAh / group.capacityAh, input.minSoc, input.maxSoc)
    truth.push(soc)
    const deliveredAh = row.actualAh - (hours[i - 1]?.actualAh ?? 0)
    const rested = row.actualCharge === 0 && row.actualDischarge === 0
    return {
      measuredCurrentA: finite(deliveredAh + biasA), // one-hour mean
      restVoltageV: rested ? OCV_INTERCEPT_V + soc + sigmaV * normal() : null,
    }
  })
  const estimates = estimateFromReadings(group.capacityAh, start, readings, noiseMV)
  const points = estimates.map((estimate, hour): ObserverPoint => {
    const trueSoc = truth[hour]!
    const reading = readings[hour - 1]
    const restVoltageV = reading?.restVoltageV ?? null
    return {
      ...estimate,
      trueSoc,
      measuredCurrentA: reading?.measuredCurrentA ?? null,
      restVoltageV,
      calibrated: restVoltageV !== null,
      rawError: finite(estimate.integratedSoc - trueSoc),
      correctedError: finite(estimate.correctedSoc - trueSoc),
    }
  })
  function rmse(field: 'rawError' | 'correctedError') {
    return finite(Math.hypot(...points.slice(1).map((p) => p[field])) / Math.sqrt(hours.length))
  }
  return {
    seed,
    noiseMV,
    points,
    calibrationHours: points.filter((p) => p.calibrated).map((p) => p.hour),
    rawRmse: rmse('rawError'),
    correctedRmse: rmse('correctedError'),
    estimatedBiasA: points[points.length - 1]!.estimatedBiasA,
  }
}
