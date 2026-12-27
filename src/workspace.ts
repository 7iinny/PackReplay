import { parseDispatch, parsePack, parsePackCSV, parseResult } from './bridge/index.ts'
import type { Dispatch, Pack, Demo, Incoming, Group } from './bridge/types.ts'
import { replay, type ReplayInput, type ReplayResult } from './core/replay.ts'
import { makeGroups } from './experiments/groups.ts'
import { gid } from './base.ts'

export type Work = {
  pack: Pack
  plan: Dispatch
  groups: Group[]
  source: 'sample' | 'paired' | 'inferred'
  example?: Demo['id']
}
export type ImportItem =
  | Incoming
  | { kind: 'work'; work: Work }
  | { kind: 'groups'; groups: Group[] }
export function inputOf({ pack, plan, groups }: Work): ReplayInput {
  const { series, parallel, capacityKWh } = pack
  const { minSoc, maxSoc, hours } = plan
  const { efficiency, capacity } = plan.study.scenario.battery
  if (Math.abs(capacity - capacityKWh) > 1e-9)
    throw Error('电池包与计划的额定容量不同。请先重新排程。')
  return { series, parallel, capacityKWh, efficiency, minSoc, maxSoc, groups, hours }
}
export function sampleWork(demo: Demo, revised = false): Work {
  const { pack, plan, weakIndex, id } = demo
  const groups = makeGroups(pack.series, pack.capacityAh, plan.minSoc, {
    mode: 'weak',
    weakIndex,
    weakFraction: 0.9,
  })
  return { pack, plan: revised ? demo.replanned : plan, groups, source: 'sample', example: id }
}
export function sameGroups(a: Group[], b: Group[]) {
  return (
    a.length === b.length &&
    a.every(
      (g, i) =>
        Math.abs(g.capacityAh - b[i].capacityAh) < 1e-8 &&
        Math.abs(g.initialSoc - b[i].initialSoc) < 1e-10,
    )
  )
}
export function matchDemo(work: Work, examples: Demo[]) {
  return examples.find(
    (d) =>
      d.id === work.example &&
      (work.plan === d.plan || work.plan === d.replanned) &&
      sameGroups(work.groups, sampleWork(d).groups),
  )
}
export function canCompare(a: Dispatch, b: Dispatch) {
  const comparable = ({ study }: Dispatch) => {
    const {
      scenario: { battery, hours },
      jobs,
      objective,
      parallel,
      intensity,
      carbonPrice,
      importCaps,
    } = study
    return JSON.stringify([
      battery.capacity,
      battery.minSoc,
      battery.power,
      battery.wear,
      battery.efficiency,
      hours.map((h) => [h.load, h.price, h.pv]),
      jobs.map((j) => [j.duration, j.power, j.earliest, j.deadline, j.fixed ?? null]),
      objective,
      parallel,
      intensity,
      carbonPrice,
      importCaps,
    ])
  }
  return a.minSoc === b.minSoc && a.maxSoc === b.maxSoc && comparable(a) === comparable(b)
}
/** A WattShift plan does not specify a topology. Make the fallback explicit in the UI. */
export function inferredPack(plan: Dispatch): Pack {
  const capacityKWh = plan.study.scenario.battery.capacity
  if (capacityKWh <= 0) throw Error('调度计划不含储能容量，无法估计组数。')
  const series = Math.min(
    400,
    Math.floor(capacityKWh / 0.0036 + 1e-10),
    Math.max(100, Math.ceil(capacityKWh / 36)),
  )
  const capacityAh = (capacityKWh * 1000) / (3.6 * series)
  const parallel = Math.max(
    1,
    Math.ceil(capacityAh / 5 - 1e-10),
    Math.min(2000, Math.floor(capacityAh + 1e-10), Math.round(capacityAh / 3)),
  )
  // No laboratory DC efficiency is available or applied for an inferred pack.
  return parsePack({
    series,
    parallel,
    capacityKWh,
    capacityAh,
    roundTripEfficiency: 1,
    inferred: true,
  })
}
export function workForPlan(plan: Dispatch, current?: Work): Work {
  if (plan.pack && plan.groups)
    return {
      pack: plan.pack,
      plan,
      groups: plan.groups,
      source: plan.pack.inferred ? 'inferred' : 'paired',
    }
  const same =
    current &&
    current.source !== 'sample' &&
    Math.abs(current.pack.capacityKWh - plan.study.scenario.battery.capacity) <= 1e-9
  const pack = same ? current.pack : inferredPack(plan)
  const preserve =
    same && current.plan.minSoc === plan.minSoc && current.plan.maxSoc === plan.maxSoc
  const groups = preserve ? current.groups : makeGroups(pack.series, pack.capacityAh, plan.minSoc)
  return {
    pack,
    plan,
    groups,
    source: same && current.source !== 'inferred' ? 'paired' : 'inferred',
  }
}
export function workForPack(pack: Pack, current: Work): Work {
  const { plan } = current
  const groups = makeGroups(pack.series, pack.capacityAh, plan.minSoc)
  const work: Work = { pack, plan, groups, source: 'paired' }
  inputOf(work)
  return work
}
const num = (n: number) => String(Number(n.toPrecision(15)))
export const groupsCSV = (groups: Group[]) =>
  [
    'group,capacity_ah,initial_soc_fraction',
    ...groups.map((g, i) => [gid(i), num(g.capacityAh), num(g.initialSoc)].join(',')),
  ].join('\r\n') + '\r\n'
export function parseGroups(content: string, work: Work): Group[] {
  const [head, ...records] = content.trim().split(/\r?\n/)
  if (head !== 'group,capacity_ah,initial_soc_fraction' || records.length !== work.pack.series)
    throw Error('请使用本实验导出的组参数 CSV，行数需与串联组数一致。')
  const groups = records.map((row, i) => {
    const cells = row.split(',').map((v) => v.trim())
    if (
      cells.length !== 3 ||
      cells[0] !== gid(i) ||
      !cells.slice(1).every((c) => /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(c))
    )
      throw Error('组参数格式错误，请核对 ' + gid(i) + ' 的编号和数字。')
    return { capacityAh: Number(cells[1]), initialSoc: Number(cells[2]) }
  })
  return checkGroups(groups, work.pack, work.plan)
}
function checkGroups(raw: unknown, pack: Pack, plan: Dispatch): Group[] {
  if (!Array.isArray(raw) || raw.length !== pack.series) throw Error('组参数数量与电池包不一致。')
  return raw.map((g, i) => {
    const { capacityAh, initialSoc } = g ?? {}
    if (
      !Number.isFinite(capacityAh) ||
      capacityAh < 1e-6 ||
      capacityAh > 1e6 ||
      !Number.isFinite(initialSoc) ||
      initialSoc < plan.minSoc - 1e-12 ||
      initialSoc > plan.maxSoc + 1e-12
    )
      throw Error(gid(i) + ' 的容量或初始 SOC 超出允许范围。')
    return { capacityAh, initialSoc: Math.min(plan.maxSoc, Math.max(plan.minSoc, initialSoc)) }
  })
}
/** Strip custom identifiers and any non-public fields before the handoff. */
export function feederArchive(work: Work) {
  const clean = restoreWork(JSON.parse(saveWork(work)))
  clean.plan.study.jobs.forEach((job, i) => {
    job.id = 'job-' + (i + 1)
    job.name = 'Job ' + (i + 1)
  })
  return JSON.parse(saveWork(clean)) as unknown
}
export function saveWork(work: Work) {
  const input = inputOf(work)
  return (
    JSON.stringify(
      {
        kind: 'PackReplay',
        version: work.plan.study.importCaps ? 2 : 1,
        pack: work.pack,
        plan: work.plan,
        source: work.source,
        input,
        result: replay(input),
      },
      null,
      2,
    ) + '\n'
  )
}
export function restoreWork(raw: unknown): Work {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('kind' in raw) ||
    raw.kind !== 'PackReplay' ||
    !('version' in raw) ||
    (raw.version !== 1 && raw.version !== 2) ||
    !('input' in raw) ||
    !raw.input ||
    typeof raw.input !== 'object' ||
    !('groups' in raw.input) ||
    !('plan' in raw) ||
    !('pack' in raw)
  )
    throw Error('请使用 PackReplay v1 或 v2 完整实验 JSON。')
  const plan = parseDispatch(raw.plan)
  if (
    'importCaps' in raw ||
    'importCaps' in raw.input ||
    raw.version !== (plan.study.importCaps ? 2 : 1)
  )
    throw Error('回放版本与净购电上限不匹配。含限额时需要 PackReplay v2 完整实验。')
  const pack = parsePack(raw.pack)
  const groups = checkGroups(raw.input.groups, pack, plan)
  const work: Work = {
    pack,
    plan,
    groups,
    source:
      pack.inferred || ('source' in raw && raw.source === 'inferred')
        ? 'inferred'
        : 'source' in raw && raw.source === 'sample'
          ? 'sample'
          : 'paired',
  }
  const input = inputOf(work)
  const saved = raw.input as Record<string, unknown>
  for (const k of [
    'series',
    'parallel',
    'capacityKWh',
    'minSoc',
    'maxSoc',
    'efficiency',
  ] as const) {
    if (input[k] !== saved[k]) throw Error('实验参数与原始计划不一致，请核对 ' + k + '。')
  }
  const rows = saved.hours
  if (
    !Array.isArray(rows) ||
    rows.length !== 24 ||
    input.hours.some(
      (row, i) =>
        row.hour !== rows[i]?.hour ||
        row.charge !== rows[i]?.charge ||
        row.discharge !== rows[i]?.discharge,
    )
  )
    throw Error('回放指令与文件中的逐时计划不一致。')
  replay(input)
  return work
}
export function parseFile(text: string, current: Work): ImportItem {
  if (new TextEncoder().encode(text).length > 8388608) throw Error('文件不得超过 8 MiB。')
  const content = text.trim()
  if (content.startsWith('group,')) return { kind: 'groups', groups: parseGroups(content, current) }
  if (!content.startsWith('{')) return { kind: 'pack', pack: parsePackCSV(content) }
  let raw
  try {
    raw = JSON.parse(content)
  } catch {
    throw Error('JSON 内容不完整，请重新导出。')
  }
  if (raw.kind === 'PackReplay') return { kind: 'work', work: restoreWork(raw) }
  return { kind: 'plan', plan: parseResult(raw) }
}
export function ledgerCSV(result: ReplayResult) {
  return (
    [
      'hour,planned_charge_kw,planned_discharge_kw,actual_charge_kwh,actual_discharge_kwh,missed_charge_kwh,missed_discharge_kwh,plan_soc_fraction,actual_equivalent_soc_fraction,group_min_fraction,group_max_fraction,loss_kwh,limit_minute,limiting_groups',
      ...result.hours.map((r) =>
        [
          r.hour,
          ...[
            r.charge,
            r.discharge,
            r.actualCharge,
            r.actualDischarge,
            r.missedCharge,
            r.missedDischarge,
            r.plannedSoc,
            r.actualSoc,
            r.minGroupSoc,
            r.maxGroupSoc,
            r.lossKWh,
          ].map(num),
          r.limit ? num(r.limit.minute) : '',
          r.limit?.groups.map(gid).join('|') ?? '',
        ].join(','),
      ),
    ].join('\r\n') + '\r\n'
  )
}
