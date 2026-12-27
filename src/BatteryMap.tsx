import { memo, useId, useState } from 'react'
import { Box, Grid2X2, RotateCw, ScanLine, ChevronRight } from 'lucide-react'
import { gid, pct, short, type T } from './base.ts'
import type { ReplayInput, ReplaySample, ReplayResult } from './core/replay.ts'
import { GroupPick } from './ui.tsx'
type Props = {
  input: ReplayInput
  sample: ReplaySample
  result: ReplayResult
  index: number
  select: (i: number) => void
  t: T
  edit: () => void
}
type Pt = [number, number]
const poly = (p: Pt[]) => p.map((q) => q.map((x) => x.toFixed(2)).join(',')).join(' ')
const lines = (p: Pt[]) => 'M' + p.map((q) => q.map((x) => x.toFixed(2)).join(' ')).join('L')
function tone(soc: number) {
  const s = Math.max(0, Math.min(1, soc))
  return 'hsl(' + (166 - 3 * s) + ' ' + (43 + 25 * s) + '% ' + (76 - s * 35) + '%)'
}
function MapView({ input, sample, index, select, t, result, edit }: Props) {
  const [matrix, setMatrix] = useState(false)
  const [turn, setTurn] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const selected = hover !== null && hover < input.series ? hover : index
  const id = 'pack' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const url = (s: string) => 'url(#' + id + s + ')'
  const ref = (s: string) => '#' + id + s
  const n = input.series
  const cols = Math.ceil(Math.sqrt(n))
  const rows = Math.ceil(n / cols)
  const w = turn % 2 === 0 ? cols : rows
  const h = turn % 2 === 0 ? rows : cols
  const order = Array.from({ length: n }, (_, i) => {
    const c = i % cols,
      r = Math.floor(i / cols)
    const [x, y] = [
      [c, r],
      [rows - 1 - r, c],
      [cols - 1 - c, rows - 1 - r],
      [r, cols - 1 - c],
    ][turn]
    return { x, y, i }
  }).sort((a, b) => a.x + a.y - b.x - b.y || a.x - b.x)
  const W = 760,
    H = 354
  const sc = Math.min(2.2, 608 / (38 * w + 22 * h), 235 / (9.2 * w + 13.5 * h))
  const depth = Math.min(64, 36 * sc)
  const originX = (W - (w * 38 - h * 22) * sc) / 2
  const originY = (H - (w * 9.2 + h * 13.5) * sc - depth) / 2 + 6
  function xy(x: number, y: number, z = 0): Pt {
    return [originX + (38 * x - 22 * y) * sc, originY + (9.2 * x + 13.5 * y) * sc + z]
  }
  const a = 0.28
  const plane = (z: number, expand: number) => [
    xy(-expand, -expand, z),
    xy(w + expand, -expand, z),
    xy(w + expand, h + expand, z),
    xy(-expand, h + expand, z),
  ]
  const rim = plane(depth - 6 * sc, a)
  const bottom = plane(depth + 10 * sc, a)
  const pctGroup = (i: number) => pct(sample.groupSocs[i])
  const hit = new Set(result.firstLimit?.groups ?? [])
  const getName = (i: number) =>
    gid(i) +
    ' · ' +
    pctGroup(i) +
    ' · ' +
    short(input.groups[i].capacityAh, 2) +
    ' Ah' +
    (hit.has(i) ? t(' · 首次受限', ' · First limit') : '')
  const point = order.find((o) => o.i === selected)!
  const [sx, sy] = xy(point.x + 0.5, point.y + 0.5, -5 * sc)
  const lx = sx > W * 0.61 ? Math.max(72, sx - 100) : Math.min(W - 72, sx + 100)
  const ly = Math.max(22, sy - 65)
  const front = (inset: number, z = 0) =>
    poly([
      [inset * 38 - inset * 22, inset * 9.2 + inset * 13.5 + z],
      [(1 - inset) * 38 - inset * 22, (1 - inset) * 9.2 + inset * 13.5 + z],
      [16 * (1 - inset), 22.7 * (1 - inset) + z],
      [inset * 38 - (1 - inset) * 22, inset * 9.2 + (1 - inset) * 13.5 + z],
    ])
  const edge = depth / sc
  const cap = (x: number, y: number) => (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      <ellipse rx="4.5" ry="2.5" fill="#092c35" opacity=".32" />
      <ellipse cy="-1" rx="3.8" ry="1.95" fill="#d1e0db" stroke="#ffffff" strokeWidth=".65" />
      <ellipse cy="-1.1" rx="2.15" ry="1.1" fill="#708990" />
      <ellipse cy="-1.45" rx="1.35" ry=".6" fill="#fff" opacity=".85" />
    </g>
  )
  const actionable = (i: number) => {
    setHover(null)
    select(i)
  }
  return (
    <section className="panel map-card">
      <div className="panel-head">
        <h2>
          <Box />
          {t('电池包视图', 'Battery pack')}
          <span className="meta mono">
            {input.series}S{input.parallel}P
          </span>
        </h2>
        <div className="map-modes">
          {!matrix && (
            <button
              className="icon"
              title={t('旋转 90°', 'Rotate 90°')}
              aria-label={t('旋转 90°', 'Rotate 90°')}
              onClick={() => setTurn((turn + 1) % 4)}
            >
              <RotateCw />
            </button>
          )}
          <div className="seg" role="group" aria-label={t('视角', 'View')}>
            <button aria-pressed={!matrix} onClick={() => setMatrix(false)}>
              <Box />
              {t('立体', '3D')}
            </button>
            <button aria-pressed={matrix} onClick={() => setMatrix(true)}>
              <Grid2X2 />
              {t('矩阵', 'Grid')}
            </button>
          </div>
        </div>
      </div>
      <div
        className={'map-body' + (matrix ? ' flat-mode' : '')}
        onMouseLeave={() => setHover(null)}
      >
        {matrix ? (
          <div
            role="group"
            aria-label={t('电芯组矩阵', 'Group matrix')}
            className={'flat-map' + (n > 160 ? ' dense' : '')}
            style={{ gridTemplateColumns: 'repeat(' + cols + ', 1fr)' }}
          >
            {input.groups.map((_, i) => (
              <button
                key={i}
                data-flat={i}
                tabIndex={index === i ? 0 : -1}
                aria-label={n <= 160 ? i + 1 + ' · ' + getName(i) : getName(i)}
                aria-pressed={index === i}
                onKeyDown={(e) => {
                  const d: Record<string, number> = {
                    ArrowRight: 1,
                    ArrowLeft: -1,
                    ArrowDown: cols,
                    ArrowUp: -cols,
                  }
                  const j = i + d[e.key]
                  if (j >= 0 && j < n) {
                    e.preventDefault()
                    actionable(j)
                    e.currentTarget.parentElement
                      ?.querySelector<HTMLButtonElement>('[data-flat="' + j + '"]')
                      ?.focus()
                  }
                }}
                onMouseEnter={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => actionable(i)}
                data-weak={hit.has(i)}
                style={{
                  backgroundColor: hit.has(i) ? 'var(--warm-fill)' : tone(sample.groupSocs[i]),
                }}
              >
                {n <= 160 ? i + 1 : ''}
              </button>
            ))}
          </div>
        ) : (
          <svg
            className="pack-scene"
            viewBox={'0 0 ' + W + ' ' + H}
            role="group"
            aria-label={t(
              '电池组立体示意图，点击查看组状态',
              'Interactive battery diagram, select a group to inspect it',
            )}
          >
            <defs>
              <linearGradient id={id + 'steel'} x2=".2" y2="1">
                <stop stopColor="#eef5f6" />
                <stop offset=".37" stopColor="#c2cfd2" />
                <stop offset="1" stopColor="#84969e" />
              </linearGradient>
              <linearGradient id={id + 'skirt'} x1="0" x2="0" y2="1">
                <stop stopColor="#6c8188" />
                <stop offset=".3" stopColor="#374f5d" />
                <stop offset=".88" stopColor="#162f3d" />
                <stop offset="1" stopColor="#87a0a5" />
              </linearGradient>
              <linearGradient id={id + 'glass'} x1=".1" x2=".2" y2="1">
                <stop stopColor="#fff" stopOpacity=".52" />
                <stop offset=".4" stopColor="#fff" stopOpacity=".15" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              <linearGradient id={id + 'edge'} x1="0" y1="0" x2=".14" y2="1">
                <stop stopColor="#041d2b" stopOpacity=".48" />
                <stop offset=".8" stopColor="#0f3143" stopOpacity=".12" />
                <stop offset="1" stopColor="#062832" stopOpacity=".45" />
              </linearGradient>
              <filter id={id + 'blur'} x="-60%" width="220%" y="-80%" height="260%">
                <feGaussianBlur stdDeviation="11" />
              </filter>
              <g id={id + 'cell'}>
                <path
                  d={
                    'M-19.9 13.1L15.9 21.7L35.6 9.55V' +
                    (9.55 + edge) +
                    'L15.9 ' +
                    (21.7 + edge) +
                    'L-19.9 ' +
                    (13.1 + edge) +
                    'Z'
                  }
                  fill="currentColor"
                  stroke="#07393a"
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
                <path
                  d={
                    'M-19.9 13.1L15.9 21.7L35.6 9.55V' +
                    (9.55 + edge) +
                    'L15.9 ' +
                    (21.7 + edge) +
                    'L-19.9 ' +
                    (13.1 + edge) +
                    'Z'
                  }
                  fill={url('edge')}
                />
                <path
                  d={'M15.9 21.7L35.6 9.55V' + (9.55 + edge) + 'L15.9 ' + (21.7 + edge) + 'Z'}
                  fill="#042435"
                  opacity=".31"
                />
                <path
                  d={'M-18 16V' + (edge + 11) + 'M14 23V' + (edge + 18.5)}
                  stroke="white"
                  strokeWidth="1.25"
                  opacity=".25"
                />
                <path
                  d="M-19.6 16.9L16 25.6L35.4 13.5"
                  stroke="#152f36"
                  strokeWidth="2"
                  opacity=".5"
                  fill="none"
                />
                <polygon
                  points={front(0.043)}
                  fill="currentColor"
                  stroke="#0e4047"
                  strokeWidth=".95"
                  strokeLinejoin="round"
                />
                <polygon
                  points={front(0.069)}
                  fill={url('glass')}
                  stroke="#ffffff"
                  strokeOpacity=".54"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <path d="M-8 6.5 23.6 14.2" stroke="#fff" opacity=".19" strokeWidth="2.2" />
                {cap(-3, 8.9)}
                {cap(19, 14.2)}
                <path
                  d="M5.3 10.8L10.2 12"
                  stroke="#133f44"
                  strokeOpacity=".52"
                  strokeLinecap="round"
                  strokeWidth="2.1"
                />
              </g>
            </defs>
            <polygon
              points={poly(plane(depth + 22, a + 0.13))}
              fill="#1c4a51"
              opacity=".26"
              filter={url('blur')}
            />
            <polygon
              points={poly([rim[3], rim[2], rim[1], bottom[1], bottom[2], bottom[3]])}
              fill={url('skirt')}
              stroke="#62757b"
              strokeLinejoin="round"
              strokeWidth="1.6"
            />
            <path
              d={lines([bottom[3], bottom[2], bottom[1]])}
              stroke="#b8c4c6"
              strokeWidth="3"
              fill="none"
            />
            <polygon
              points={poly(rim)}
              fill={url('steel')}
              stroke="#a4b7bd"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <polygon
              points={poly(plane(depth - 6 * sc, 0.06))}
              fill="#192f35"
              stroke="#46555e"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {Array.from({ length: w }, (_, i) => (
              <circle
                key={i}
                cx={xy(i + 0.5, h + a)[0]}
                cy={xy(i + 0.5, h + a, depth + sc)[1]}
                r={1.6 * sc}
                fill="#c0cccf"
                stroke="#192f38"
                strokeWidth=".7"
              />
            ))}
            {order.map(({ x, y, i }) => {
              const [px, py] = xy(x, y, i === index ? -3.5 * sc : 0)
              return (
                <g
                  key={i}
                  data-group={i}
                  role="button"
                  tabIndex={i === index ? 0 : -1}
                  aria-pressed={i === index}
                  aria-label={getName(i)}
                  className="pack-cell"
                  transform={'translate(' + px + ' ' + py + ') scale(' + sc + ')'}
                  color={hit.has(i) ? '#ff8544' : tone(sample.groupSocs[i])}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => actionable(i)}
                  onKeyDown={(e) => {
                    if (['Enter', ' '].includes(e.key)) {
                      e.preventDefault()
                      actionable(i)
                      return
                    }
                    const d: Record<string, number> = {
                      ArrowRight: 1,
                      ArrowLeft: -1,
                      ArrowDown: cols,
                      ArrowUp: -cols,
                    }
                    const j = i + d[e.key]
                    if (j >= 0 && j < n) {
                      e.preventDefault()
                      actionable(j)
                      ;(
                        e.currentTarget.parentElement?.querySelector(
                          '[data-group="' + j + '"]',
                        ) as SVGGElement
                      )?.focus()
                    }
                  }}
                >
                  <use href={ref('cell')} />
                  {(i === index || i === hover) && (
                    <polygon
                      points={front(0.04)}
                      stroke="#fff"
                      strokeWidth="2.4"
                      fill="none"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              )
            })}
            <g className="pack-label" pointerEvents="none">
              <path
                d={lines([
                  [sx, sy],
                  [sx, ly + 8],
                  [lx, ly + 8],
                ])}
                stroke="var(--ink)"
                fill="none"
                strokeWidth="1.45"
              />
              <circle
                cx={sx}
                cy={sy}
                r="5"
                stroke="#fff"
                strokeWidth="2"
                fill={hit.has(selected) ? '#ed6924' : '#086f62'}
              />
              <rect x={lx - 68} y={ly - 17} width="136" height="34" rx="8" fill="var(--ink)" />
              <text
                x={lx}
                y={ly + 5}
                textAnchor="middle"
                fontSize="15"
                fontWeight="600"
                fill="var(--surface)"
              >
                {gid(selected) + '   ·   ' + pctGroup(selected)}
              </text>
            </g>
          </svg>
        )}
        <div className="map-legend">
          <span>
            <i className="legend-scale" />
            SOC
          </span>
          {hit.size > 0 && (
            <span>
              <i className="legend-warm" />
              {t('首限组', 'First limit')}
            </span>
          )}
        </div>
      </div>
      <div className="map-strip">
        <GroupPick t={t} index={index} count={n} select={select} />
        <div className="snapshot">
          <span>
            <small>SOC</small>
            <b>{pctGroup(index)}</b>
          </span>
          <span>
            <small>{t('容量', 'Capacity')}</small>
            <b>{short(input.groups[index].capacityAh, 2)} Ah</b>
          </span>
          <span>
            <small>{t('初始 SOC', 'Initial SOC')}</small>
            <b>{pct(input.groups[index].initialSoc, 1)}</b>
          </span>
        </div>
        <button
          className="plain compact"
          onClick={edit}
          aria-label={t('编辑组参数', 'Edit groups')}
        >
          <ScanLine />
          <span>{t('编辑参数', 'Edit')}</span>
          <ChevronRight />
        </button>
      </div>
    </section>
  )
}
export const BatteryMap = memo(MapView)
