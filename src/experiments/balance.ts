import { clamp, finite, getWindow, initial, type Group } from '../core/physics.ts'
import type { ReplayInput } from '../core/replay.ts'
import type { BalanceMode, BalanceOptions, BalanceResult } from './types.ts'

function socRange(groups: Group[]): [number, number] {
  let low = Infinity
  let high = -Infinity
  for (const { initialSoc } of groups) {
    low = Math.min(low, initialSoc)
    high = Math.max(high, initialSoc)
  }
  return [low, high]
}

/** Positive Ah enter a group. A negative value describes energy drawn from it. */
function portAh(group: Group, target: number, budget: number): number {
  return clamp((target - group.initialSoc) * group.capacityAh, -budget, budget)
}

// The excess demand increases monotonically with the common SOC target.
function activeTarget(groups: Group[], budget: number, eta: number): number {
  let [low, high] = socRange(groups)
  for (let step = 0; step < 64; step++) {
    const mid = (low + high) / 2
    if (mid === low || mid === high) return mid
    let excess = 0
    for (const group of groups) {
      const ah = portAh(group, mid, budget)
      excess += ah < 0 ? eta * ah : ah
    }
    if (excess === 0) return mid
    if (excess < 0) low = mid
    else high = mid
  }
  return (low + high) / 2
}

/** Independent comparisons during a rest period, with no external power. */
export function balanceExperiment(
  input: ReplayInput,
  options: BalanceOptions = {},
): BalanceResult[] {
  const { currentA = 3, durationHours = 1, efficiency = 0.9 } = options
  if (!Number.isFinite(currentA) || currentA < 0)
    throw new RangeError('currentA 必须是有限非负数。')
  if (!Number.isFinite(durationHours) || durationHours < 0)
    throw new RangeError('durationHours 必须是有限非负数。')
  if (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 1) {
    throw new RangeError('均衡效率须在 (0, 1] 内。')
  }
  const budget = finite(currentA * durationHours)
  const { voltageV } = getWindow(input)
  const groupV = voltageV / input.series
  const start = input.groups.map((g) => ({
    capacityAh: g.capacityAh,
    initialSoc: initial(input, g),
  }))
  const storedWh = (groups: Group[]) =>
    finite(groupV * groups.reduce((sum, g) => sum + g.initialSoc * g.capacityAh, 0))
  const beforeWh = storedWh(start)
  const [lowest] = socRange(start)

  function compare(mode: BalanceMode): BalanceResult {
    const target = mode === 'active' ? activeTarget(start, budget, efficiency) : lowest
    const flows = start.map((g) => (mode === 'none' ? 0 : portAh(g, target, budget)))
    let sent = 0
    let taken = 0
    for (const ah of flows) {
      if (ah < 0) sent -= ah
      else taken += ah
    }
    // Scale only the excess side to remove any rounding residual from bisection.
    const available = sent * efficiency
    const sendScale = mode === 'active' && available > taken ? taken / available : 1
    const takeScale = mode === 'active' && taken > available ? available / taken : 1
    const drawnWh = finite(sent * sendScale * groupV)
    const receivedWh = finite(taken * takeScale * groupV)
    const lossWh = mode === 'active' ? drawnWh * (1 - efficiency) : drawnWh
    const groups = start.map(({ capacityAh, initialSoc }, i) => {
      const flow = flows[i]!
      const next = initialSoc + (flow * (flow < 0 ? sendScale : takeScale)) / capacityAh
      return {
        capacityAh,
        initialSoc: clamp(next, Math.min(initialSoc, target), Math.max(initialSoc, target)),
      }
    })
    const [low, high] = socRange(groups)
    const { usableKWh, upperAh } = getWindow({ ...input, groups })
    return {
      mode,
      groups,
      beforeWh,
      afterWh: storedWh(groups),
      drawnWh,
      receivedWh,
      lossWh,
      spread: high - low,
      usableKWh,
      chargeHeadroomKWh: upperAh * (voltageV / 1000),
    }
  }

  return [compare('none'), compare('passive'), compare('active')]
}
