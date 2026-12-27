import { parsePack } from './context.ts'
import type { Pack } from './types.ts'

export { parsePack }

const header =
  'progress_pct,minutes,series,parallel,current_a,soc_fraction,ocv_v,terminal_v,terminal_kw,loss_kw,terminal_kwh,loss_kwh,reference_kwh,round_trip_efficiency'
const numeric = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
const cells = (line: string) => line.split(',').map((c) => c.trim().replace(/^"([^"]*)"$/, '$1'))
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-8

/** Validate the complete 101-point teaching trace, including polarity and its independent Ah integral. */
export function parsePackCSV(text: string): Pack {
  if (
    typeof text !== 'string' ||
    text.length > 1_048_576 ||
    new TextEncoder().encode(text).length > 1_048_576
  )
    throw Error('电池包 CSV 上限为 1 MiB。')
  const lines = text.trim().split(/\r?\n/)
  if (lines.length !== 102 || cells(lines[0]).join(',') !== header)
    throw Error('请从 EnergyStorageLab 电池包页导出 CSV，需含表头与 101 行实验数据。')
  const rows = lines.slice(1).map((line, i) => {
    const parts = cells(line)
    const values = parts.map(Number)
    if (
      parts.length !== 14 ||
      !parts.every((v) => numeric.test(v)) ||
      !values.every(Number.isFinite)
    )
      throw Error('电池包 CSV 第 ' + (i + 2) + ' 行有缺列或无效数字。')
    return values
  })
  const [
    ,
    ,
    series,
    parallel,
    current,
    ,
    ,
    ,
    startKW,
    lossKW,
    ,
    ,
    capacityKWh,
    roundTripEfficiency,
  ] = rows[0]
  const capacityAh = (capacityKWh * 1000) / (3.6 * series)
  const pack = parsePack({ series, parallel, capacityKWh, capacityAh, roundTripEfficiency })
  const rate = Math.abs(current) / capacityAh
  const duration = rows[100][1]
  const sign = Math.sign(current)
  const ideal = capacityKWh * 0.8
  const loss = rows[100][11]
  if (
    rate < 0.1 - 1e-9 ||
    rate > 2 + 1e-9 ||
    !close(rate * duration, 48) ||
    !close((ideal - loss) / (ideal + loss), roundTripEfficiency)
  )
    throw Error('CSV 中的电流、时长、参考容量或直流效率不一致。')
  for (const [i, row] of rows.entries()) {
    const [progress, minutes, s, p, amps, soc, ocv, terminal, kw, heat, energy, lost, kWh, dc] = row
    if (
      progress !== i ||
      s !== series ||
      p !== parallel ||
      amps !== current ||
      kWh !== capacityKWh ||
      dc !== roundTripEfficiency ||
      heat !== lossKW ||
      heat < 0 ||
      terminal <= 0 ||
      !close(minutes, (duration * i) / 100) ||
      !close(soc, 0.5 + sign * (0.4 - 0.008 * i)) ||
      !close(ocv, series * (3.1 + soc)) ||
      !close(kw, (terminal * amps) / 1000) ||
      !close(heat, ((ocv - terminal) * amps) / 1000) ||
      !close(lost, (heat * minutes) / 60) ||
      !close(energy, (Math.abs(startKW + kw) * minutes) / 120)
    )
      throw Error('电池包 CSV 第 ' + (i + 2) + ' 行与整包记录不一致。')
  }
  return pack
}
