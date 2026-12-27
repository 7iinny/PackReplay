/** One parallel group in the series string. Its Ah already include parallel cells. */
export type Group = { capacityAh: number; initialSoc: number }

export type PackInput = {
  series: number
  parallel: number
  capacityKWh: number
  minSoc: number
  maxSoc: number
  groups: Group[]
}

export type ReplayWindow = {
  voltageV: number
  nominalAh: number
  /** Signed Ah relative to the actual initial state. Group indices start at zero. */
  lowerAh: number
  upperAh: number
  lowerGroups: number[]
  upperGroups: number[]
  /** Both coordinates use the dispatcher's virtual initial SOC, minSoc. */
  lowerSoc: number
  upperSoc: number
  /** Whole physical interval, including energy initially available for discharge. */
  usableKWh: number
  nominalUsableKWh: number
  /** Reduction of the dispatchable window before rounding the schedule to 1%. */
  deratingKWh: number
  recommendedMaxSoc: number
}

export function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('数值超出回放可计算范围。')
  return value === 0 ? 0 : value
}

export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

export function initial(input: PackInput, group: Group): number {
  return clamp(group.initialSoc, input.minSoc, input.maxSoc)
}

// Compare quantities at their own scale, including when the nominal pack is
// much larger than a particular group. No fixed Ah step is used in the model.
function almostEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 64 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))
}

/** Intersect all per-group intervals on the one shared Ah axis. */
export function getWindow(input: PackInput): ReplayWindow {
  if (!Number.isSafeInteger(input?.series) || input.series < 1)
    throw new RangeError('series 必须是正整数。')
  if (!Number.isSafeInteger(input.parallel) || input.parallel < 1)
    throw new RangeError('parallel 必须是正整数。')
  if (!Number.isFinite(input.capacityKWh) || input.capacityKWh <= 0)
    throw new RangeError('capacityKWh 必须是有限正数。')
  const { series, capacityKWh, minSoc, maxSoc, groups } = input
  if (
    !Number.isFinite(minSoc) ||
    !Number.isFinite(maxSoc) ||
    minSoc < 0 ||
    minSoc > maxSoc ||
    maxSoc > 1
  )
    throw new RangeError('SOC 窗口应满足 0 ≤ minSoc ≤ maxSoc ≤ 1。')
  if (!Array.isArray(groups) || groups.length !== series)
    throw new RangeError('groups 数量必须与串联组数 series 一致。')

  const voltageV = 3.6 * series
  const kWhPerAh = voltageV / 1000
  const nominalAh = finite(capacityKWh / kWhPerAh)
  if (nominalAh <= 0) throw new RangeError('额定容量过小。')
  let lowerAh = -Infinity
  let upperAh = Infinity
  const intervals: { lo: number; hi: number }[] = []
  for (let i = 0; i < series; i++) {
    const group = groups[i]
    if (!Number.isFinite(group?.capacityAh) || group.capacityAh <= 0)
      throw new RangeError(`groups[${i}].capacityAh 必须是有限正数。`)
    if (
      !Number.isFinite(group.initialSoc) ||
      group.initialSoc < minSoc - 1e-12 ||
      group.initialSoc > maxSoc + 1e-12
    )
      throw new RangeError(`groups[${i}].initialSoc 必须在单组 SOC 窗口内。`)
    const soc = initial(input, group)
    const lo = (minSoc - soc) * group.capacityAh
    const hi = (maxSoc - soc) * group.capacityAh
    intervals.push({ lo, hi })
    lowerAh = Math.max(lowerAh, lo)
    upperAh = Math.min(upperAh, hi)
  }
  const lowerGroups: number[] = []
  const upperGroups: number[] = []
  intervals.forEach(({ lo, hi }, index) => {
    if (almostEqual(lo, lowerAh)) lowerGroups.push(index)
    if (almostEqual(hi, upperAh)) upperGroups.push(index)
  })

  const lowerSoc = finite(minSoc + lowerAh / nominalAh)
  const upperSoc = finite(minSoc + upperAh / nominalAh)
  const usableKWh = finite((upperAh - lowerAh) * kWhPerAh)
  const nominalUsableKWh = capacityKWh * (maxSoc - minSoc)
  // WattShift starts at its minimum. Energy below the starting point is
  // inaccessible to this scheduler, even if the physical pack could deliver it.
  const available = upperAh * kWhPerAh
  const deratingKWh = almostEqual(available, nominalUsableKWh)
    ? 0
    : Math.max(0, nominalUsableKWh - available)
  const percent = 100 * Math.min(maxSoc, upperSoc)
  const ticks = Math.floor(percent + 64 * Number.EPSILON * percent)
  const candidate = clamp(ticks / 100, minSoc, maxSoc)
  // A near-integral starting percentage can round up even with no headroom.
  // Check the difference on the Ah axis before accepting a whole-percent tick.
  const requiredAh = (candidate - minSoc) * nominalAh
  const recommendedMaxSoc =
    requiredAh > upperAh && !almostEqual(requiredAh, upperAh)
      ? Math.max(minSoc, (ticks - 1) / 100)
      : candidate
  return {
    voltageV,
    nominalAh,
    lowerAh,
    upperAh,
    lowerGroups,
    upperGroups,
    lowerSoc,
    upperSoc,
    usableKWh,
    nominalUsableKWh,
    deratingKWh,
    recommendedMaxSoc,
  }
}
