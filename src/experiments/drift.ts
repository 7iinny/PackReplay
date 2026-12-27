import { clamp, finite, initial } from '../core/physics.ts'
import { replay, type ReplayInput } from '../core/replay.ts'
import type { DriftPoint } from './types.ts'

/** Positive bias always adds indicated charge, including during idle hours. */
export function driftExperiment(input: ReplayInput, biasA = 0.1, groupIndex = 0): DriftPoint[] {
  if (!Number.isFinite(biasA)) throw new RangeError('biasA 必须是有限数。')
  if (!Number.isSafeInteger(groupIndex) || groupIndex < 0 || groupIndex >= input.series) {
    throw new RangeError('groupIndex 超出串联组范围。')
  }
  const { hours } = replay(input)
  const group = input.groups[groupIndex]!
  const start = initial(input, group)
  function point(hour: number, actualAh: number): DriftPoint {
    const trueSoc = clamp(start + actualAh / group.capacityAh, input.minSoc, input.maxSoc)
    const error = finite((biasA * hour) / group.capacityAh)
    return { hour, trueSoc, estimatedSoc: finite(trueSoc + error), error }
  }
  return [point(0, 0), ...hours.map((h) => point(h.hour + 1, h.actualAh))]
}
