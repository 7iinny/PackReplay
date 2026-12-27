import { useEffect, useRef, useState } from 'react'
import { line } from 'd3-shape'
import type { DriftPoint } from './experiments/types.ts'
import type { ObserverResult } from './experiments/observer.ts'
import { pct, short, sign, type T } from './base.ts'
import { Seg } from './ui.tsx'
type Metric = 'soc' | 'error'
export function DriftChart({
  t,
  drift,
  observer,
}: {
  t: T
  drift: DriftPoint[]
  observer: ObserverResult | null
}) {
  const [metric, change] = useState<Metric>(() =>
    new URLSearchParams(location.search).get('view') === 'error' ? 'error' : 'soc',
  )
  const [w, setW] = useState(580)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setW(Math.max(170, entry.contentRect.width))
    })
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const error = metric === 'error'
  const actual = drift.map((p) => (error ? 0 : p.trueSoc))
  const raw = drift.map((p) => (error ? p.error : p.estimatedSoc))
  const filtered = observer?.points.map((p) => (error ? p.correctedError : p.correctedSoc)) ?? []
  const high = Math.max(0, ...actual, ...raw, ...filtered)
  const low = Math.min(0, ...actual, ...raw, ...filtered)
  const interval = Math.max(0.000001, Math.max(error ? 0 : 1, high) - low) / 5
  const base = 10 ** Math.floor(Math.log10(interval))
  const quant =
    [1, 2, 2.5, 5, 10].map((mult) => mult * base).find((v) => v >= interval) ?? base * 10
  const upper = Math.max(error ? quant : 1, Math.ceil(high / quant) * quant)
  const lower = Math.floor(low / quant) * quant
  const y = (v: number) => 184 - ((v - lower) * 164) / (upper - lower)
  const x = (i: number) => 52 + (i * (w - 64)) / 24
  const curve = line<number>()
    .x((_, i) => x(i))
    .y((v) => y(v))
  const ticks = Array.from({ length: Math.round((upper - lower) / quant) + 1 }, (_, i) =>
    Math.abs(lower + i * quant) < quant * 1e-7 ? 0 : lower + i * quant,
  )
  const label = (v: number) => {
    if (Math.abs(v * 100) > 10000 || (Math.abs(v * 100) < 0.001 && v !== 0))
      return (v * 100).toExponential(1)
    return error
      ? short(100 * v, Math.max(1, Math.ceil(-Math.log10((upper - lower) * 100)) + 2))
      : pct(v, 0)
  }
  const firstRest = observer?.points.find((p) => p.calibrated)
  return (
    <div className="drift-wrap" ref={ref}>
      <div className="inline drift-switch">
        <small>
          {error ? t('估计偏差 · 百分点', 'Error · pp') : t('荷电状态 · %', 'State of charge · %')}
        </small>
        <Seg<Metric>
          label={t('漂移指标', 'Drift metric')}
          items={[
            ['soc', 'SOC'],
            ['error', t('误差', 'Error')],
          ]}
          value={metric}
          change={change}
        />
      </div>
      <div className="legend">
        {!error && (
          <span>
            <i className="line-key real" />
            {t('真实 SOC', 'True SOC')}
          </span>
        )}
        <span>
          <i className="line-key sel" />
          {error ? t('积分误差', 'Raw error') : t('积分 SOC', 'Integrated SOC')}
        </span>
        {observer && (
          <span>
            <i className="line-key filter" />
            {error ? t('校准后误差', 'Corrected error') : t('静置校准', 'Rest correction')}
          </span>
        )}
      </div>
      <svg
        className="drift"
        viewBox={'0 0 ' + w + ' 215'}
        role="img"
        aria-label={
          error
            ? t('积分与校准误差', 'Raw and corrected errors')
            : t('真实与偏置估计 SOC', 'True and biased SOC')
        }
      >
        {ticks.map((v) => (
          <g key={v}>
            <text x="45" y={y(v) + 4} textAnchor="end">
              {label(v)}
            </text>
            <line
              stroke={error && v === 0 ? 'var(--muted)' : 'var(--line)'}
              strokeDasharray={v === 0 ? '' : '3 4'}
              x1="52"
              x2={w - 12}
              y1={y(v)}
              y2={y(v)}
            />
          </g>
        ))}
        {(w < 290 ? [0, 12, 24] : [0, 6, 12, 18, 24]).map((i) => (
          <text
            key={i}
            x={x(i)}
            y="206"
            textAnchor={i === 0 ? 'start' : i === 24 ? 'end' : 'middle'}
          >
            {i} h
          </text>
        ))}
        {!error && <path className="trace path-real" d={curve(actual) ?? ''} />}
        <path className="trace path-sel" strokeDasharray="6 4" d={curve(raw) ?? ''} />
        {observer && (
          <>
            <path className="trace path-filter" d={curve(filtered) ?? ''} />
            {observer.calibrationHours.map((hour) => (
              <circle key={hour} r="3" cx={x(hour)} cy={y(filtered[hour])} fill="var(--observer)">
                <title>
                  {hour} h ·{' '}
                  {error ? sign(filtered[hour] * 100, 4) + ' pp' : pct(filtered[hour], 4)}
                </title>
              </circle>
            ))}
          </>
        )}
      </svg>
      {error && firstRest && (
        <p className="fine">
          {t('首次观测', 'First reading')} {firstRest.hour} h　{t('积分', 'Raw')}{' '}
          {sign(firstRest.rawError * 100, 4)} pp　{t('校准', 'Corrected')}{' '}
          {sign(firstRest.correctedError * 100, 4)} pp
        </p>
      )}
    </div>
  )
}
