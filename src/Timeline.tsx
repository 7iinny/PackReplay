import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { area, line } from 'd3-shape'
import {
  ChartSpline,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react'
import { sampleAt, type ReplayInput, type ReplayResult, type ReplaySample } from './core/replay.ts'
import { fmt, gid, pad, pct, time, type T } from './base.ts'
import { Seg } from './ui.tsx'

type TimelineProps = {
  t: T
  input: ReplayInput
  result: ReplayResult
  index: number
  minute: number
  sample: ReplaySample
  seek: (m: number) => void
  playing: boolean
  toggle: () => void
  speed: number
  setSpeed: (n: number) => void
}
type View = 'soc' | 'power'
export function Timeline({
  t,
  input,
  result,
  index,
  minute,
  sample,
  seek,
  playing,
  toggle,
  speed,
  setSpeed,
}: TimelineProps) {
  const [view, setView] = useState<View>('soc')
  const [zoom, setZoom] = useState(false)
  const [probe, setProbe] = useState<number | null>(null)
  const [width, setWidth] = useState(720)
  const ref = useRef<HTMLDivElement>(null)
  const hit = result.firstLimit
  const initial = hit?.minute ?? 0
  const start = zoom ? Math.min(1320, Math.max(0, Math.floor(initial / 60 - 1) * 60)) : 0
  const end = zoom ? start + 120 : 1440
  const tall = width > 500
  const height = tall ? 208 : 178
  const left = tall ? 44 : 34,
    right = 14,
    top = 16,
    bottom = height - 25
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.max(180, entry.contentRect.width))
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  const rows = useMemo(() => {
    const times = [
      ...Array.from({ length: 25 }, (_, i) => i * 60),
      ...result.limits.map((x) => x.minute),
    ].sort((a, b) => a - b)
    return times
      .filter((m, i) => m >= start && m <= end && (!i || times[i - 1] !== m))
      .map((m) => sampleAt(input, m, result))
  }, [result, input, start, end])
  const yMax =
    view === 'soc'
      ? Math.ceil(Math.max(1, ...rows.map((s) => Math.max(s.actualSoc, s.plannedSoc))) * 4 - 1e-9) /
        4
      : Math.max(1, ...input.hours.flatMap((r) => [r.charge, r.discharge]))
  const yMin =
    view === 'soc'
      ? Math.floor(
          Math.min(0, ...rows.map((s) => Math.min(s.actualSoc, s.plannedSoc))) * 4 + 1e-9,
        ) / 4
      : -yMax
  const x = (m: number) => left + ((m - start) / (end - start)) * (width - left - right)
  const y = (v: number) => bottom - ((v - yMin) / (yMax - yMin)) * (bottom - top)
  const ticks =
    view === 'soc'
      ? Array.from({ length: Math.round((yMax - yMin) * 4) + 1 }, (_, i) => yMin + i * 0.25)
      : [-yMax, -yMax / 2, 0, yMax / 2, yMax]
  const trace = (v: (s: ReplaySample) => number) =>
    line<ReplaySample>()
      .x((s) => x(s.minute))
      .y((s) => y(v(s)))(rows) ?? ''
  const traceArea =
    area<ReplaySample>()
      .x((s) => x(s.minute))
      .y0(y(0))
      .y1((s) => y(s.actualSoc))(rows) ?? ''
  const value = minMax(probe ?? minute, start, end)
  const visible = value === (probe ?? minute)
  const current = probe === null ? sample : sampleAt(input, value, result)
  const h = Math.min(23, Math.floor(value / 60))
  const command = input.hours[h].charge - input.hours[h].discharge
  const cutoff = result.hours[h].limit
  const actual = value === 1440 ? 0 : cutoff && value >= cutoff.minute ? 0 : command
  const mx = x(value)
  const onPoint = (e: PointerEvent<SVGSVGElement>) => {
    const raw =
      start +
      ((end - start) * (e.clientX - e.currentTarget.getBoundingClientRect().left - left)) /
        (width - left - right)
    const near = result.limits.find(
      (l) => Math.abs(x(l.minute) - x(raw)) < 4 && l.minute >= start && l.minute <= end,
    )
    return minMax(near?.minute ?? Math.round(raw), start, end)
  }
  function jump(m: number) {
    if (zoom && (m < start || m > end)) setZoom(false)
    seek(minMax(m, 0, 1440))
  }
  const clock = time(minute, true)
  const tickCount = zoom ? 4 : tall ? 8 : 4
  const legend =
    view === 'soc'
      ? [
          [t('原计划', 'Planned'), pct(current.plannedSoc), 'plan'],
          [t('实际等效', 'Executed'), pct(current.actualSoc), 'real'],
          [gid(index), pct(current.groupSocs[index]), 'sel'],
        ]
      : [
          [t('计划功率', 'Requested'), fmt(value === 1440 ? 0 : command, 1) + ' kW', 'plan'],
          [t('执行功率', 'Delivered'), fmt(actual, 1) + ' kW', 'real'],
        ]
  return (
    <section className="panel timeline">
      <div className="panel-head">
        <h2>
          <ChartSpline />
          {t('调度回放', 'Dispatch replay')}
        </h2>
        <Seg<View>
          value={view}
          label={t('曲线指标', 'Metric')}
          change={setView}
          items={[
            ['soc', 'SOC'],
            ['power', t('充放电', 'Power')],
          ]}
        />
      </div>
      <div className="timeline-key">
        <div className="legend" id="reading-at-playhead">
          {legend.map(([k, v, c]) => (
            <span key={c}>
              <i className={'line-key ' + c} />
              {k}
              <b>{v}</b>
            </span>
          ))}
        </div>
        <button
          className="text-link small"
          aria-pressed={zoom}
          onClick={() => {
            if (!zoom) seek(initial)
            setZoom(!zoom)
            setProbe(null)
          }}
        >
          <Crosshair />
          {zoom ? t('返回全天', 'Full day') : t('放大 2 小时', 'Zoom 2 h')}
        </button>
      </div>
      <div className="chart" ref={ref}>
        <svg
          width="100%"
          height={height}
          viewBox={'0 0 ' + width + ' ' + height}
          role="img"
          aria-label={t(
            '逐时计划和实际回放曲线。下方滑块可定位。',
            'Planned and executed trajectories. Use the time slider to inspect.',
          )}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              jump(onPoint(e))
              setProbe(null)
            } else if (e.pointerType === 'mouse') setProbe(onPoint(e))
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            setProbe(null)
            jump(onPoint(e))
          }}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              e.currentTarget.releasePointerCapture(e.pointerId)
          }}
          onPointerLeave={() => setProbe(null)}
        >
          <defs>
            <linearGradient id="socShade" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--green)" stopOpacity=".16" />
              <stop offset="1" stopColor="var(--green)" stopOpacity=".01" />
            </linearGradient>
            <pattern
              id="curtailed"
              width="5"
              height="5"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(35)"
            >
              <rect width="5" height="5" fill="var(--tint)" />
              <rect width="2" height="5" fill="var(--muted)" />
            </pattern>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={left}
                x2={width - right}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--line)"
                strokeDasharray={v === 0 ? '' : '3 4'}
              />
              <text x={left - 7} y={y(v) + 4} textAnchor="end">
                {view === 'soc' ? pct(v, 0) : +v.toFixed(1)}
              </text>
            </g>
          ))}
          {Array.from({ length: tickCount + 1 }, (_, i) => {
            const m = start + ((end - start) * i) / tickCount
            return (
              <text
                key={i}
                y={height - 4}
                x={x(m)}
                textAnchor={i === tickCount ? 'end' : i === 0 ? 'start' : 'middle'}
              >
                {time(m)}
              </text>
            )
          })}
          {view === 'soc' ? (
            <>
              <path d={traceArea} fill="url(#socShade)" />
              <path d={trace((s) => s.plannedSoc)} className="trace path-plan" />
              <path d={trace((s) => s.actualSoc)} className="trace path-real" />
              <path d={trace((s) => s.groupSocs[index])} className="trace path-sel" />
            </>
          ) : (
            result.hours
              .filter((r) => r.hour * 60 >= start && r.hour * 60 < end)
              .map((r) => {
                const kw = r.charge - r.discharge
                const x1 = x(r.hour * 60),
                  x2 = x(r.hour * 60 + 60)
                const to = x(r.limit?.minute ?? r.hour * 60 + 60)
                return (
                  <g key={r.hour}>
                    <rect
                      x={x1 + 0.6}
                      y={Math.min(y(kw), y(0))}
                      width={Math.max(0, x2 - x1 - 1.2)}
                      height={Math.abs(y(kw) - y(0))}
                      fill="url(#curtailed)"
                    />
                    <rect
                      x={x1 + 0.6}
                      y={Math.min(y(kw), y(0))}
                      width={Math.max(0, to - x1 - 1.2)}
                      height={Math.abs(y(kw) - y(0))}
                      fill="var(--green)"
                      opacity=".95"
                    />
                  </g>
                )
              })
          )}
          {result.limits
            .filter((l) => l.minute >= start && l.minute <= end)
            .map((l) => (
              <path key={l.hour} d={'M' + (x(l.minute) - 4) + ' 2h8l-4 7z'} fill="var(--warm)" />
            ))}
          {visible && (
            <g>
              <line
                x1={mx}
                x2={mx}
                y1={top - 4}
                y2={bottom}
                stroke="var(--ink)"
                strokeDasharray="3 3"
                opacity=".7"
              />
              {view === 'soc' &&
                [current.actualSoc, current.groupSocs[index]].map((v, i) => (
                  <circle
                    key={i}
                    cx={mx}
                    cy={y(v)}
                    r="4.6"
                    fill={i ? 'var(--warm)' : 'var(--green)'}
                    stroke="var(--surface)"
                    strokeWidth="2"
                  />
                ))}
              {probe !== null && (
                <g
                  transform={
                    'translate(' + minMax(mx - 36, 0, width - 72) + ' ' + (bottom - 28) + ')'
                  }
                >
                  <rect width="72" height="23" rx="5" fill="var(--ink)" />
                  <text x="36" y="16" textAnchor="middle" style={{ fill: 'var(--surface)' }}>
                    {time(value, true)}
                  </text>
                </g>
              )}
            </g>
          )}
        </svg>
      </div>
      <div className="playback">
        <div className="play-left">
          <button
            className="icon"
            aria-label={t('前一小时', 'Back one hour')}
            disabled={minute <= 0}
            onClick={() => jump(minute - 60)}
          >
            <ChevronLeft />
          </button>
          <button
            className="play"
            aria-label={
              playing
                ? t('暂停', 'Pause')
                : minute >= 1440
                  ? t('重新播放', 'Restart')
                  : t('播放', 'Play')
            }
            onClick={() => {
              setZoom(false)
              toggle()
            }}
          >
            {playing ? (
              <Pause fill="currentColor" />
            ) : minute >= 1440 ? (
              <RotateCcw />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
          <button
            className="icon"
            aria-label={t('后一小时', 'Forward one hour')}
            disabled={minute >= 1440}
            onClick={() => jump(minute + 60)}
          >
            <ChevronRight />
          </button>
        </div>
        <b className="mono clock">{clock}</b>
        <input
          aria-label={t('回放时刻', 'Playhead')}
          aria-valuetext={clock}
          aria-describedby="reading-at-playhead"
          type="range"
          min={0}
          max={1440}
          step={1 / 60}
          value={minute}
          style={{ '--value': minute / 14.4 + '%' } as CSSProperties}
          onChange={(e) => jump(e.target.valueAsNumber)}
        />
        <label className="speed">
          <span>{speed}×</span>
          <select
            aria-label={t('播放速度', 'Playback speed')}
            value={speed}
            onChange={(e) => setSpeed(+e.target.value)}
          >
            {[0.5, 1, 2, 4].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
        </label>
        <button className="plain compact locate" onClick={() => jump(hit?.minute ?? 0)}>
          {hit ? t('定位首限', 'First limit') : pad(0) + ':00'}
        </button>
      </div>
      <p className="fine chart-note">
        {view === 'soc'
          ? t(
              '等效 SOC 从调度下限起算，橙色三角标出中断。',
              'Equivalent SOC starts at the dispatch floor. Triangles mark interruptions.',
            )
          : t(
              '交流侧功率（kW）。充电为正，放电为负，斜纹标出未执行指令。',
              'AC power in kW. Charge is positive. Hatching marks curtailed instructions.',
            )}
      </p>
      {view === 'soc' && yMin < 0 && (
        <p className="fine">
          {t(
            '负等效值表示用到了额外的初始电量，各组物理 SOC 仍在边界内。',
            'A negative equivalent value uses extra initial charge. Physical group SOC remains within bounds.',
          )}
        </p>
      )}
    </section>
  )
}
function minMax(x: number, a: number, b: number) {
  return Math.max(a, Math.min(b, x))
}
