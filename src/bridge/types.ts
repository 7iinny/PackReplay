import type { DispatchHour, Group } from '../core/replay.ts'
import type { Pack, ReplayContext } from './context.ts'

export type { DispatchHour, Group, Pack, ReplayContext }

export interface Battery {
  capacity: number
  power: number
  efficiency: number
  wear: number
  minSoc: number
  maxSoc: number
}

export interface Job {
  id: string
  name: string
  power: number
  earliest: number
  deadline: number
  duration: number
  fixed?: number | null
}

/** WattShift native input, including an optional original group window for a round trip. */
export interface Study {
  scenario: {
    hours: { load: number; pv: number; price: number }[]
    battery: Battery
  }
  jobs: Job[]
  intensity: number[]
  parallel: number
  objective: 'cost' | 'carbon' | 'blended'
  carbonPrice: number
  packReplay?: ReplayContext
  /** Optional hourly AC import limits on the planned dispatch. */
  importCaps?: number[]
}

/** minSoc/maxSoc describe physical groups. study.scenario.battery is the actual dispatch window. */
export interface Dispatch {
  study: Study
  hours: DispatchHour[]
  cost: number
  starts: number[]
  minSoc: number
  maxSoc: number
  pack?: Pack
  groups?: Group[]
}

export interface Demo {
  id: 'studio' | 'campus' | 'cluster'
  pack: Pack
  weakIndex: number
  plan: Dispatch
  replanned: Dispatch
}

export type Incoming = { kind: 'pack'; pack: Pack } | { kind: 'plan'; plan: Dispatch }
export type Source = 'lab' | 'wattshift'
