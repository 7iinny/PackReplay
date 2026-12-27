import { parsePack, parseContext } from './context.ts'
import type { Battery, Dispatch, Group, Job, Pack, Study } from './types.ts'

const jsonLimit = 8_388_608

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('需要 WattShift 的完整结果 JSON。')
  return value as Record<string, unknown>
}

function array(value: unknown, count: number, key: string): unknown[] {
  if (!Array.isArray(value) || value.length !== count) throw Error(key + ' 需要 ' + count + ' 项。')
  // A structured clone can be sparse even though JSON cannot.
  return Array.from(value)
}

function number(value: unknown, min: number, max: number, key: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw Error(key + ' 应在 ' + min + ' 到 ' + max + ' 之间。')
  return value
}

function integer(value: unknown, min: number, max: number, key: string): number {
  if (!Number.isInteger(value)) throw Error(key + ' 需要整数。')
  return number(value, min, max, key)
}

function text(value: unknown, name: boolean): string {
  if (
    typeof value !== 'string' ||
    value.length > 96 ||
    !value.trim() ||
    (name && Array.from(value).length > 40) ||
    /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value)
  )
    throw Error('请检查任务名、编号的长度和控制字符。')
  return value
}

function readBattery(raw: unknown): Battery {
  const b = record(raw)
  const minSoc = number(b.minSoc, 0, 1, '调度 SOC 下限')
  return {
    capacity: number(b.capacity, 0, 10_000, '储能容量'),
    power: number(b.power, 0, 5_000, '交流功率上限'),
    efficiency: number(b.efficiency, 1e-8, 1, '交流往返效率'),
    wear: number(b.wear, 0, 1000, '放电折旧'),
    minSoc,
    maxSoc: number(b.maxSoc, minSoc, 1, '调度 SOC 上限'),
  }
}

function readJob(raw: unknown): Job {
  const row = record(raw)
  const earliest = integer(row.earliest, 0, 23, '最早开工')
  const deadline = integer(row.deadline, earliest + 1, 24, '截止时间')
  const duration = integer(row.duration, 1, deadline - earliest, '任务时长')
  const power = number(row.power, Number.MIN_VALUE, 1_000_000, '任务功率')
  const job: Job = {
    id: text(row.id, false),
    name: text(row.name, true),
    earliest,
    deadline,
    duration,
    power,
  }
  if (row.fixed !== undefined)
    job.fixed =
      row.fixed === null ? null : integer(row.fixed, earliest, deadline - duration, '锁定开工')
  return job
}

/** Mirror the documented native input ranges. No optimizer or saved solution is copied. */
export function parseStudy(raw: unknown): Study {
  const source = record(raw)
  const scenario = record(source.scenario)
  if (
    'importCaps' in scenario ||
    ('version' in source && source.version !== ('importCaps' in source ? 2 : 1))
  )
    throw Error('WattShift 输入版本与净购电上限不符。')
  const battery = readBattery(scenario.battery)
  const hours = array(scenario.hours, 24, '逐时输入').map((item) => {
    const row = record(item)
    return {
      load: number(row.load, 0, 5_000_000, '基础负荷'),
      pv: number(row.pv, 0, 5_000_000, '光伏出力'),
      price: number(row.price, 0, 1000, '购电价'),
    }
  })
  const intensity = array(source.intensity, 24, '碳强度').map((v) => number(v, 0, 10, '碳强度'))
  const objective = source.objective
  if (objective !== 'cost' && objective !== 'carbon' && objective !== 'blended')
    throw Error('WattShift 调度目标无效。')
  if (!Array.isArray(source.jobs) || source.jobs.length < 1 || source.jobs.length > 4)
    throw Error('WattShift 需要 1–4 项任务。')
  const jobs = Array.from(source.jobs, readJob)
  if (new Set(jobs.map((j) => j.id.trim())).size !== jobs.length)
    throw Error('WattShift 任务编号重复。')
  const study: Study = {
    scenario: { hours, battery },
    intensity,
    jobs,
    objective,
    parallel: integer(source.parallel, 1, 4, '并发上限'),
    carbonPrice: number(source.carbonPrice, 0, 1_000_000, '碳价'),
  }
  if (source.packReplay !== undefined) study.packReplay = parseContext(source.packReplay, battery)
  if ('importCaps' in source)
    study.importCaps = array(source.importCaps, 24, '净购电上限').map((v) =>
      number(v, 0, 1e9, '净购电上限'),
    )
  return study
}

function agrees(value: unknown, expected: number, key: string) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    Math.abs(value - expected) > 1e-8 + 1e-12 * Math.abs(expected)
  )
    throw Error(key + ' 与联合计划不一致。')
}

/** Reconcile the selected hours against AC limits, job windows, inventory, imports and bill.
 * This checks internal consistency only. It cannot establish optimality or authorship. */
function readPlan(study: Study, rawStarts: unknown, rows: unknown, rawCost: unknown): Dispatch {
  const { jobs, scenario, packReplay } = study
  const { battery: b } = scenario
  const starts = array(rawStarts, jobs.length, '开工时刻').map((v, i) => {
    const j = jobs[i]
    return integer(v, j.fixed ?? j.earliest, j.fixed ?? j.deadline - j.duration, '开工时刻')
  })
  const eta = Math.sqrt(b.efficiency)
  const reserve = b.capacity * b.minSoc
  let energy = reserve
  let bill = 0
  let out = 0
  const hours = array(rows, 24, '联合计划').map((value, hour) => {
    const row = record(value)
    const label = '第 ' + hour + ' 时段'
    if (row.hour !== hour) throw Error('联合计划需要依次列出 0–23 点。')
    const charge = number(row.charge, 0, b.power, label + '充电功率')
    const discharge = number(row.discharge, 0, b.power, label + '放电功率')
    if (charge > 0 && discharge > 0) throw Error(label + '含同时充放电。')
    const { load: base, pv, price } = scenario.hours[hour]
    const active = jobs.filter((j, i) => hour >= starts[i] && hour < starts[i] + j.duration)
    if (active.length > study.parallel) throw Error(label + '超过任务并发上限。')
    const load = base + active.reduce((sum, j) => sum + j.power, 0)
    const demand = Math.max(0, load - pv)
    if (discharge > demand) throw Error(label + '的放电量超过净负荷。')
    energy += charge * eta - discharge / eta
    if (energy < reserve - 1e-8 || energy > b.capacity * b.maxSoc + 1e-8)
      throw Error(label + '超出原调度 SOC 区间。')
    const grid = demand - discharge + Math.max(0, charge - Math.max(0, pv - load))
    if (study.importCaps && grid > study.importCaps[hour] + 1e-8)
      throw Error(label + '的联合计划超过净购电上限。')
    const cost = grid * price + discharge * b.wear
    bill += grid * price
    out += discharge
    const expected = {
      load,
      pv,
      price,
      energy,
      grid,
      cost,
      soc: b.capacity ? energy / b.capacity : 0,
      curtailed: Math.max(0, pv - load - charge),
      loss: charge * (1 - eta) + discharge * (1 / eta - 1),
    }
    for (const [key, actual] of Object.entries(expected))
      if (row[key] !== undefined) agrees(row[key], actual, label + ' ' + key)
    return { hour, charge, discharge }
  })
  agrees(energy, reserve, '日末储能量')
  const cost = bill + out * b.wear
  agrees(rawCost, cost, '联合成本')
  return {
    study,
    starts,
    hours,
    cost,
    minSoc: packReplay?.minSoc ?? b.minSoc,
    maxSoc: packReplay?.maxSoc ?? b.maxSoc,
    ...(packReplay ? { pack: packReplay.pack, groups: packReplay.groups } : {}),
  }
}

/** Accept a full WattShift-result.json or the joint-only browser message. */
export function parseResult(raw: unknown): Dispatch {
  if (typeof raw === 'string') {
    if (raw.length > jsonLimit || new TextEncoder().encode(raw).length > jsonLimit)
      throw Error('WattShift 结果 JSON 上限为 8 MiB。')
    try {
      raw = JSON.parse(raw.trim())
    } catch {
      throw Error('无法解析 WattShift 结果 JSON，请检查文件是否完整。')
    }
  }
  const result = record(raw)
  if (!result.study || !result.solution)
    throw Error('请在 WattShift 的“导出实验”中选择“完整计算结果” WattShift-result.json。')
  const study = parseStudy(result.study)
  if ('importCaps' in result || result.version !== (study.importCaps ? 2 : 1))
    throw Error('WattShift 结果版本不匹配。含净购电上限时需要 v2 完整结果。')
  const joint = record(record(record(result.solution).plans).joint)
  if (
    (study.importCaps && joint.importCapsApplied !== true) ||
    (!study.importCaps && joint.importCapsApplied !== undefined)
  )
    throw Error('联合计划的净购电限额标记与输入不一致，请重新导出。')
  const simulation = record(joint.simulation)
  if (simulation.strategy !== undefined && simulation.strategy !== 'optimal')
    throw Error('需要联合优化的电池调度。')
  const plan = readPlan(study, joint.starts, simulation.rows, joint.cost)
  if (joint.jobLoad !== undefined)
    array(joint.jobLoad, 24, '任务负荷').forEach((load, h) => {
      const expected = study.jobs.reduce(
        (sum, j, i) => sum + (h >= plan.starts[i] && h < plan.starts[i] + j.duration ? j.power : 0),
        0,
      )
      agrees(load, expected, '任务负荷')
    })
  if (simulation.summary !== undefined)
    agrees(record(simulation.summary).cost, plan.cost, '成本汇总')
  return plan
}

/** Revalidate a compact PackReplay archive, never trust duplicate or precomputed limits. */
export function parseDispatch(raw: unknown): Dispatch {
  const saved = record(raw)
  if ('importCaps' in saved) throw Error('净购电上限必须保存在计划的 study 中。')
  const plan = readPlan(parseStudy(saved.study), saved.starts, saved.hours, saved.cost)
  if (saved.minSoc !== plan.minSoc || saved.maxSoc !== plan.maxSoc)
    throw Error('存档的单组 SOC 边界与调度记录不一致。')
  if (saved.pack !== undefined || saved.groups !== undefined) {
    const context = parseContext(
      {
        version: 1,
        pack: saved.pack,
        groups: saved.groups,
        minSoc: saved.minSoc,
        maxSoc: saved.maxSoc,
      },
      plan.study.scenario.battery,
    )
    if (JSON.stringify(context) !== JSON.stringify(plan.study.packReplay))
      throw Error('存档中的电池包与调度来源不一致。')
  }
  return plan
}

/** Older readers reject capped standalone studies rather than dropping limits. */
export function studyFile(study: Study) {
  return study.importCaps ? { ...study, version: 2 as const } : study
}

/** Intentional change of pack. A new WattShift solve is required before these hours can be used. */
export function resizeStudy(plan: Dispatch, pack: Pack): Study {
  const { study, minSoc, maxSoc } = parseDispatch(plan)
  const capacity = parsePack(pack).capacityKWh
  if (capacity > 10_000) throw Error('WattShift 的储能容量上限为 10,000 kWh。')
  delete study.packReplay
  study.scenario.battery = { ...study.scenario.battery, capacity, minSoc, maxSoc }
  return studyFile(study)
}

/** Keep the original physical SOC limits across repeated solve → replay round trips. */
export function makeStudy(plan: Dispatch, pack: Pack, groups: Group[], maxSoc: number): Study {
  const checked = parseDispatch(plan)
  const { study } = checked
  const battery = study.scenario.battery
  battery.maxSoc = number(maxSoc, checked.minSoc, battery.maxSoc, '建议调度 SOC 上限')
  study.packReplay = parseContext(
    {
      version: 1,
      pack,
      groups,
      minSoc: checked.minSoc,
      maxSoc: checked.maxSoc,
    },
    battery,
  )
  return studyFile(study)
}
