import type { Group } from '../core/replay.ts'

export type GroupMode = 'uniform' | 'weak' | 'scatter' | 'sameMean'

export interface GroupOptions {
  mode?: GroupMode
  /** Zero-based group number. The weak group retains weakFraction of nominal Ah. */
  weakIndex?: number
  weakFraction?: number
  /** Relative half-width, e.g. 0.05 for uniform draws between 95% and 105%. */
  spread?: number
  seed?: number
}

export interface MonteCarloOptions {
  seed?: number
  spread?: number
  trials?: number
  /** Required fraction of the nominal usable energy window. */
  target?: number
}

export interface MonteCarloResult {
  trials: number
  seed: number
  spread: number
  target: number
  failures: number
  failureRate: number
  exactFailureRate: number
  p05KWh: number
  medianKWh: number
  p95KWh: number
}

export interface BalanceOptions {
  durationHours?: number
  /** Current limit of each group port, with all ports operating concurrently. */
  currentA?: number
  /** One-way efficiency of the active balancing stage. */
  efficiency?: number
}

export type BalanceMode = 'none' | 'passive' | 'active'

export interface BalanceResult {
  mode: BalanceMode
  groups: Group[]
  beforeWh: number
  afterWh: number
  drawnWh: number
  receivedWh: number
  lossWh: number
  /** Difference between largest and smallest group SOC, as a fraction. */
  spread: number
  /** Full DC window and its remaining charging portion at the new state. */
  usableKWh: number
  chargeHeadroomKWh: number
}

export interface DriftPoint {
  hour: number
  trueSoc: number
  estimatedSoc: number
  error: number
}
