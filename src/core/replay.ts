import { clamp, finite, getWindow, initial } from './physics.ts'
import type { PackInput, ReplayWindow } from './physics.ts'

export { getWindow } from './physics.ts'
export type { Group, PackInput, ReplayWindow } from './physics.ts'

/** Constant non-negative AC kW for the hour starting at hour. */
export type DispatchHour = { hour: number; charge: number; discharge: number }
export type ReplayInput = PackInput & { efficiency: number; hours: DispatchHour[] }

export type Limit = {
  minute: number
  hour: number
  direction: 'charge' | 'discharge'
  /** First limiting group and all simultaneous limiting groups, zero based. */
  group: number
  groups: number[]
  /** Physical group boundary. */
  soc: number
}

export type ReplayHour = DispatchHour & {
  /** AC kWh during this hour. A clipped command runs at full power then stops. */
  actualCharge: number
  actualDischarge: number
  missedCharge: number
  missedDischarge: number
  /** Cumulative, signed transfers since 00:00 at the end of this hour. */
  plannedAh: number
  actualAh: number
  /** Dispatch coordinates. Physical group extrema are separate. */
  plannedSoc: number
  actualSoc: number
  minGroupSoc: number
  maxGroupSoc: number
  lossKWh: number
  limit: Limit | null
}

export type ReplayTotals = {
  charge: number
  discharge: number
  actualCharge: number
  actualDischarge: number
  missedCharge: number
  missedDischarge: number
  lossKWh: number
  plannedDeltaKWh: number
  actualDeltaKWh: number
  /** Actual minus planned terminal energy, internal kWh. */
  endDeviationKWh: number
}

export type Reference = {
  window: ReplayWindow
  totals: ReplayTotals
  firstLimit: Limit | null
}

type Run = Reference & { hours: ReplayHour[]; limits: Limit[] }
export type ReplayResult = Run & { nominal: Reference; mean: Reference }
export type ReplaySample = {
  minute: number
  plannedAh: number
  actualAh: number
  plannedSoc: number
  actualSoc: number
  groupSocs: number[]
  /** Counterfactual trajectory. Deliberately allowed outside the physical window. */
  plannedGroupSocs: number[]
  minGroupSoc: number
  maxGroupSoc: number
}

function validatePlan(input: ReplayInput): void {
  if (!Number.isFinite(input.efficiency) || input.efficiency <= 0 || input.efficiency > 1)
    throw new RangeError('交流往返效率 efficiency 应大于 0 且不超过 1。')
  if (!Array.isArray(input.hours) || input.hours.length !== 24)
    throw new RangeError('hours 必须包含 24 个小时的指令。')
  for (let h = 0; h < 24; h++) {
    const row = input.hours[h]
    if (row?.hour !== h) throw new RangeError(`hours[${h}].hour 应为 ${h}，从 0 到 23 依次排列。`)
    const { charge, discharge } = row
    if (!Number.isFinite(charge) || !Number.isFinite(discharge) || charge < 0 || discharge < 0)
      throw new RangeError(`hours[${h}] 的 charge、discharge 必须是有限非负数。`)
    if (charge > 0 && discharge > 0) throw new RangeError(`hours[${h}] 不能同时充放电。`)
  }
}

function transfer(row: DispatchHour, eta: number, kWhPerAh: number): number {
  const ah = finite((row.charge * eta - row.discharge / eta) / kWhPerAh)
  if (ah === 0 && (row.charge > 0 || row.discharge > 0))
    throw new RangeError('指令过小，无法换算为安时量。')
  return ah
}

/** Only charge/discharge which would run *past* a bound produces a limit. */
function interruption(
  input: ReplayInput,
  window: ReplayWindow,
  hour: number,
  startAh: number,
  deltaAh: number,
  toleranceAh: number,
): Limit | null {
  if (deltaAh === 0) return null
  const charging = deltaAh > 0
  const headroom = charging ? window.upperAh - startAh : startAh - window.lowerAh
  const demand = Math.abs(deltaAh)
  const roundoff = 64 * Number.EPSILON * Math.max(Math.abs(startAh), demand, headroom)
  // A solver can leave one residual command smaller than an ulp of the
  // transferred Ah even at a full boundary. Keep the same tolerance there.
  if (demand - headroom <= roundoff + Math.min(toleranceAh, demand * 1e-8)) return null
  const groups = charging ? window.upperGroups : window.lowerGroups
  return {
    hour,
    minute: 60 * (hour + headroom / demand),
    direction: charging ? 'charge' : 'discharge',
    group: groups[0],
    groups: [...groups],
    soc: charging ? input.maxSoc : input.minSoc,
  }
}

/** Avoid reporting a negative zero after a nominally closed AC cycle. */
function netEnergy(deltaKWh: number, charge: number, discharge: number, eta: number): number {
  const scale = Math.max(charge * eta, finite(discharge / eta))
  return Math.abs(deltaKWh) <= 64 * Number.EPSILON * scale ? 0 : deltaKWh
}

function run(input: ReplayInput, window: ReplayWindow): Run {
  const { groups, minSoc, maxSoc } = input
  const { lowerAh, upperAh, nominalAh } = window
  const kWhPerAh = window.voltageV / 1000
  const eta = Math.sqrt(input.efficiency)
  const smallestAh = groups.reduce((min, g) => Math.min(min, g.capacityAh), Infinity)
  const toleranceAh = Math.min(1e-10, 1e-12 * smallestAh)
  const limits: Limit[] = []
  let plannedAh = 0
  let actualAh = 0
  const hours: ReplayHour[] = input.hours.map(({ hour, charge, discharge }) => {
    const deltaAh = transfer({ hour, charge, discharge }, eta, kWhPerAh)
    plannedAh = finite(plannedAh + deltaAh)
    // The smallest group has the largest excursion on the unprotected path.
    finite(plannedAh / smallestAh)
    const limit = interruption(input, window, hour, actualAh, deltaAh, toleranceAh)
    const endAh = clamp(actualAh + deltaAh, lowerAh, upperAh)
    // Compute from Ah, avoiding loss of resolution from rounded event times.
    const fraction = limit ? clamp((endAh - actualAh) / deltaAh, 0, 1) : 1
    actualAh = endAh
    if (limit) limits.push(limit)
    const actualCharge = charge * fraction
    const actualDischarge = discharge * fraction
    const lossKWh = actualCharge * (1 - eta) + actualDischarge * (1 / eta - 1)
    let minGroupSoc = maxSoc
    let maxGroupSoc = minSoc
    for (const group of groups) {
      const soc = clamp(initial(input, group) + actualAh / group.capacityAh, minSoc, maxSoc)
      minGroupSoc = Math.min(minGroupSoc, soc)
      maxGroupSoc = Math.max(maxGroupSoc, soc)
    }
    return {
      hour,
      charge,
      discharge,
      actualCharge,
      actualDischarge,
      missedCharge: charge - actualCharge,
      missedDischarge: discharge - actualDischarge,
      plannedAh,
      actualAh,
      plannedSoc: finite(minSoc + plannedAh / nominalAh),
      actualSoc: minSoc + actualAh / nominalAh,
      minGroupSoc,
      maxGroupSoc,
      lossKWh,
      limit,
    }
  })
  const totals: ReplayTotals = {
    charge: 0,
    discharge: 0,
    actualCharge: 0,
    actualDischarge: 0,
    missedCharge: 0,
    missedDischarge: 0,
    lossKWh: 0,
    plannedDeltaKWh: 0,
    actualDeltaKWh: 0,
    endDeviationKWh: 0,
  }
  for (const row of hours) {
    totals.charge += row.charge
    totals.discharge += row.discharge
    totals.actualCharge += row.actualCharge
    totals.actualDischarge += row.actualDischarge
    totals.missedCharge += row.missedCharge
    totals.missedDischarge += row.missedDischarge
    totals.lossKWh += row.lossKWh
  }
  totals.plannedDeltaKWh = netEnergy(plannedAh * kWhPerAh, totals.charge, totals.discharge, eta)
  totals.actualDeltaKWh = netEnergy(
    actualAh * kWhPerAh,
    totals.actualCharge,
    totals.actualDischarge,
    eta,
  )
  totals.endDeviationKWh = totals.actualDeltaKWh - totals.plannedDeltaKWh
  for (const value of Object.values(totals)) finite(value)
  return { hours, window, limits, firstLimit: limits[0] ?? null, totals }
}

function reference(input: ReplayInput, capacityAh: number, initialSoc: number): Reference {
  const groups = Array.from({ length: input.series }, () => ({ capacityAh, initialSoc }))
  const same = { ...input, groups }
  const { window, totals, firstLimit } = run(same, getWindow(same))
  return { window, totals, firstLimit }
}

/** Replay the original AC commands without rescheduling any hour. */
export function replay(input: ReplayInput): ReplayResult {
  const window = getWindow(input)
  validatePlan(input)
  // Weighted mean SOC preserves the initial stored energy at 3.6 V per group.
  let sumAh = 0
  let meanSoc = 0
  for (const group of input.groups) {
    sumAh = finite(sumAh + group.capacityAh)
    meanSoc += (initial(input, group) - meanSoc) * (group.capacityAh / sumAh)
  }
  return {
    ...run(input, window),
    nominal: reference(input, window.nominalAh, input.minSoc),
    mean: reference(input, sumAh / input.series, meanSoc),
  }
}

/** Reuse a result from this same input when sampling repeatedly for a timeline. */
export function sampleAt(input: ReplayInput, minute: number, result?: ReplayResult): ReplaySample {
  if (!Number.isFinite(minute) || minute < 0 || minute > 1440)
    throw new RangeError('minute 必须在 0 到 1440 之间。')
  const { hours, window } = result ?? replay(input)
  const { nominalAh, lowerAh, upperAh, voltageV } = window
  const { minSoc, maxSoc } = input
  const hour = Math.min(23, Math.floor(minute / 60))
  const row = hours[hour]
  const prev = hours[hour - 1]
  const elapsed = (minute - 60 * hour) / 60
  const deltaAh = transfer(row, Math.sqrt(input.efficiency), voltageV / 1000) * elapsed
  const plannedAh = (prev?.plannedAh ?? 0) + deltaAh
  const stopped = row.limit && minute >= row.limit.minute
  const actualAh = stopped ? row.actualAh : clamp((prev?.actualAh ?? 0) + deltaAh, lowerAh, upperAh)
  const groupSocs: number[] = []
  const plannedGroupSocs: number[] = []
  let minGroupSoc = maxSoc
  let maxGroupSoc = minSoc
  for (const group of input.groups) {
    const start = initial(input, group)
    const soc = clamp(start + actualAh / group.capacityAh, minSoc, maxSoc)
    groupSocs.push(soc)
    plannedGroupSocs.push(finite(start + plannedAh / group.capacityAh))
    minGroupSoc = Math.min(minGroupSoc, soc)
    maxGroupSoc = Math.max(maxGroupSoc, soc)
  }
  return {
    minute,
    plannedAh,
    actualAh,
    plannedSoc: minSoc + plannedAh / nominalAh,
    actualSoc: minSoc + actualAh / nominalAh,
    groupSocs,
    plannedGroupSocs,
    minGroupSoc,
    maxGroupSoc,
  }
}
