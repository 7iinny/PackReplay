import { getWindow, finite, type Group } from '../core/physics.ts'
import type { ReplayInput } from '../core/replay.ts'
import type { GroupOptions, MonteCarloOptions, MonteCarloResult } from './types.ts'

const DEFAULT_SPREAD = 0.05
const DEFAULT_SEED = 2026

// Integer products stay below 2^53. The same seed produces the same stream in Python.
function capacitySampler(spread: number, seed: number): () => number {
  if (!(Number.isFinite(spread) && spread >= 0 && spread < 1))
    throw new RangeError('spread 须在 [0, 1) 内。')
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError('seed 必须是非负整数。')
  let state = 1 + (seed % 2147483646)
  return () => {
    state = (48271 * state) % 2147483647
    return 1 + spread * ((2 * state) / 2147483647 - 1)
  }
}

/** sameMean redistributes the weak pack's total Ah equally over all groups. */
export function makeGroups(
  series: number,
  nominalAh: number,
  initialSoc: number,
  options: GroupOptions = {},
): Group[] {
  const {
    mode = 'uniform',
    weakIndex = 0,
    weakFraction = 0.9,
    spread = DEFAULT_SPREAD,
    seed = DEFAULT_SEED,
  } = options
  if (!Number.isSafeInteger(series) || series < 1 || series > 1_000_000) {
    throw new RangeError('series 须为 1 到 1000000 之间的整数。')
  }
  if (!(Number.isFinite(nominalAh) && nominalAh > 0))
    throw new RangeError('nominalAh 必须是有限正数。')
  if (!(Number.isFinite(initialSoc) && initialSoc >= 0 && initialSoc <= 1))
    throw new RangeError('initialSoc 须在 [0, 1] 内。')
  if (mode === 'weak' || mode === 'sameMean') {
    if (!Number.isSafeInteger(weakIndex) || weakIndex < 0 || weakIndex >= series) {
      throw new RangeError('weakIndex 超出串联组范围。')
    }
    if (!(Number.isFinite(weakFraction) && weakFraction > 0 && weakFraction <= 1)) {
      throw new RangeError('weakFraction 须在 (0, 1] 内。')
    }
  } else if (mode !== 'uniform' && mode !== 'scatter') {
    throw new RangeError('未知的分组模式。')
  }
  const draw = capacitySampler(spread, seed)
  return Array.from({ length: series }, (_, i) => {
    let fraction = 1
    if (mode === 'weak' && i === weakIndex) fraction = weakFraction
    if (mode === 'sameMean') fraction = 1 - (1 - weakFraction) / series
    if (mode === 'scatter') fraction = draw()
    const capacityAh = nominalAh * fraction
    if (!(Number.isFinite(capacityAh) && capacityAh > 0))
      throw new RangeError('capacityAh 超出可计算范围。')
    return { capacityAh, initialSoc }
  })
}

/**
 * New packs with identical starting SOC and independent uniform capacity draws.
 * Under these assumptions the usable DC window scales with the smallest draw.
 * This experiment measures a capacity shortfall, not a hardware fault rate.
 */
export function monteCarlo(input: ReplayInput, options: MonteCarloOptions = {}): MonteCarloResult {
  const { trials = 500, seed = DEFAULT_SEED, spread = DEFAULT_SPREAD, target = 0.952 } = options
  if (
    !Number.isSafeInteger(trials) ||
    trials < 1 ||
    trials > 100_000 ||
    trials * input.series > 20_000_000
  ) {
    throw new RangeError('trials 须为 1 到 100000 之间的整数，采样总组数不超过 20000000。')
  }
  if (!(Number.isFinite(target) && target >= 0 && target <= 1))
    throw new RangeError('target 须在 [0, 1] 内。')
  const { nominalUsableKWh } = getWindow(input)
  const draw = capacitySampler(spread, seed)
  let failures = 0
  const windows = Array.from({ length: trials }, () => {
    let weakest = Infinity
    for (let i = 0; i < input.series; i++) weakest = Math.min(weakest, draw())
    if (nominalUsableKWh > 0 && weakest < target) failures++
    return finite(nominalUsableKWh * weakest)
  })
  windows.sort((a, b) => a - b)

  // Linear interpolation between adjacent ordered samples at rank (trials - 1) p.
  function quantile(p: number): number {
    const rank = (trials - 1) * p
    const left = windows[Math.floor(rank)]!
    return left + (rank % 1) * (windows[Math.ceil(rank)]! - left)
  }
  const oneGroup =
    target <= 1 - spread || nominalUsableKWh === 0
      ? 0
      : Math.max(0, (1 + (target - 1) / spread) / 2)
  const exactFailureRate = oneGroup === 0 ? 0 : -Math.expm1(input.series * Math.log1p(-oneGroup))
  return {
    trials,
    seed,
    spread,
    target,
    failures,
    failureRate: failures / trials,
    exactFailureRate,
    p05KWh: quantile(0.05),
    medianKWh: quantile(0.5),
    p95KWh: quantile(0.95),
  }
}
