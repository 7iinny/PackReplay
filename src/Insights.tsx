import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BatteryCharging,
  CheckCircle2,
  Crosshair,
  SlidersHorizontal,
  Timer,
  TrendingDown,
  Activity,
} from 'lucide-react'
import { sampleAt, type ReplayResult, type ReplayInput } from './core/replay.ts'
import type { Dispatch, Group, Demo } from './bridge/types.ts'
import { fmt, gid, pct, short, sign, time, type T } from './base.ts'
import { Range } from './ui.tsx'
import { canCompare } from './workspace.ts'

type Info = { t: T; input: ReplayInput; result: ReplayResult }
export function LimitCard({
  t,
  input,
  result,
  index,
  update,
  locate,
  edit,
}: { index: number; update: (group: Group) => void; locate: () => void; edit: () => void } & Info) {
  const hit = result.firstLimit
  const group = input.groups[index]
  const profile = sampleAt(input, hit?.minute ?? 1440, result)
  const rate = (group.capacityAh / result.window.nominalAh) * 100
  const main = hit?.group ?? index
  const a = hit
    ? profile.plannedSoc
    : Math.max(input.minSoc, ...result.hours.map((r) => r.plannedSoc))
  const b = hit
    ? profile.groupSocs[main]
    : Math.max(...input.groups.map((g) => g.initialSoc), ...result.hours.map((r) => r.maxGroupSoc))
  const count =
    hit && hit.groups.length !== 1
      ? t(' 等 ' + hit.groups.length + ' 组', ' + ' + (hit.groups.length - 1))
      : ''
  const label = gid(main) + count
  const end =
    hit?.direction === 'discharge' ? t('放电下限', 'lower limit') : t('充电上限', 'upper limit')
  return (
    <section className="panel limit-card">
      <div className="panel-head">
        <h2>
          <Timer />
          {t('首次受限', 'First constraint')}
        </h2>
        {hit ? (
          <span className="status danger">
            <AlertTriangle />
            {t('计划受限', 'Clipped')}
          </span>
        ) : (
          <span className="status ok">
            <CheckCircle2 />
            {t('通过回放', 'Pass')}
          </span>
        )}
      </div>
      <div className="limit-copy">
        <div className="event-time">
          {hit ? (
            <strong className="mono" data-testid="first-limit">
              {time(hit.minute, true)}
            </strong>
          ) : (
            <strong data-testid="first-limit" className="passed">
              {t('全天可执行', 'All commands fit')}
            </strong>
          )}
          {hit && (
            <button className="plain compact" onClick={locate}>
              <Crosshair />
              {t('定位', 'Locate')}
            </button>
          )}
        </div>
        <p>
          {hit
            ? t(
                label + ' 先到达' + end + '，后续指令仍按原计划回放。',
                label + ' reached its ' + end + '. Later commands are replayed.',
              )
            : t(
                '24 小时内，所有组的电量都在设定范围内。',
                'All series groups stayed inside the specified SOC window.',
              )}
        </p>
      </div>
      <div className="limit-bars">
        {[
          [hit ? t('计划 SOC', 'Planned SOC') : t('计划最高 SOC', 'Max plan'), a],
          [hit ? gid(main) + ' SOC' : t('组内最高 SOC', 'Max group'), b],
        ].map(([key, val], i) => (
          <div className="limit-bar" key={key}>
            <span>{key}</span>
            <div className="track">
              <div
                style={{ width: Math.max(0, Math.min(100, Number(val) * 100)) + '%' }}
                className={i && hit ? 'hot' : 'good'}
              />
            </div>
            <b>{pct(Number(val), 1)}</b>
          </div>
        ))}
      </div>
      <div className="adjust-row">
        <Range
          id="capacity"
          label={gid(index) + t(' 容量保留率', ' capacity ratio')}
          min={Math.max(0.0001 / result.window.nominalAh, Math.min(50, Math.floor(rate)))}
          max={Math.min(1e8 / result.window.nominalAh, Math.max(110, Math.ceil(rate)))}
          value={rate}
          step={0.5}
          show={short(rate, 2) + '%'}
          change={(n) =>
            update({
              ...group,
              capacityAh: Math.max(1e-6, Math.min(1e6, (n * result.window.nominalAh) / 100)),
            })
          }
        />
        <div className="adjust-info">
          <span>
            {short(group.capacityAh, 3)} / {short(result.window.nominalAh, 3)} Ah
          </span>
          <button className="text-link" onClick={edit}>
            <SlidersHorizontal />
            {t('设置各组差异', 'Group settings')}
          </button>
        </div>
      </div>
    </section>
  )
}

export function Revision({
  t,
  input,
  result,
  plan,
  demo,
  previous,
  changeDemo,
  open,
  ledger,
}: Info & {
  plan: Dispatch
  demo?: Demo
  previous?: Dispatch
  changeDemo: (rev: boolean) => void
  open: () => void
  ledger: () => void
}) {
  const { window: w, totals: s } = result
  const revised = demo && plan === demo.replanned
  const change = demo
    ? demo.replanned.cost - demo.plan.cost
    : previous && canCompare(previous, plan)
      ? plan.cost - previous.cost
      : null
  const max = plan.study.scenario.battery.maxSoc
  const corrected = Math.min(w.recommendedMaxSoc, max)
  const unchanged = Math.abs(corrected - max) < 1e-9
  return (
    <section className="panel revise">
      <div className="panel-head">
        <h2>
          <BatteryCharging />
          {t('调度修正', 'Dispatch adjustment')}
        </h2>
        <span className="unit-tag">WattShift</span>
      </div>
      <div className="window-row">
        <div>
          <small>{t('当前调度上限', 'Current ceiling')}</small>
          <strong>{short(max * 100, 2)}%</strong>
        </div>
        <ArrowRight />
        <div>
          <small>{t('建议上限', 'Suggested ceiling')}</small>
          <strong data-testid="ceiling">{short(corrected * 100, 2)}%</strong>
        </div>
        <div>
          <small>{t('可用窗口', 'Usable window')}</small>
          <strong>
            {short(w.usableKWh, 2)}
            <em> kWh</em>
          </strong>
        </div>
      </div>
      <div className="loss-list">
        <span>
          {t('未执行充电', 'Missed charge')}
          <b>{fmt(s.missedCharge)} kWh</b>
        </span>
        <span>
          {t('未执行放电', 'Missed discharge')}
          <b>{fmt(s.missedDischarge)} kWh</b>
        </span>
        <span>
          {t('日末能量偏差', 'End deviation')}
          <b>{sign(s.endDeviationKWh)} kWh</b>
        </span>
      </div>
      <div className="rev-note">
        {change !== null ? (
          <>
            <span>
              {demo
                ? t('样例重排日成本变化', 'Sample cost Δ / day')
                : t('相对上一计划的成本变化', 'Cost Δ vs prior plan')}
            </span>
            <b>
              {sign(change)} {t('元', 'CNY')}
            </b>
          </>
        ) : (
          <span>
            {t('单组上限仍为 ', 'Group ceiling stays at ') +
              pct(input.maxSoc, 1) +
              t('，只修正调度侧。', '. Only the dispatch limit is adjusted.')}
          </span>
        )}
      </div>
      <div className="rev-buttons">
        {demo ? (
          <button className="secondary" onClick={() => changeDemo(!revised)}>
            {revised ? t('返回原计划', 'Original plan') : t('查看重排结果', 'Replanned demo')}
          </button>
        ) : (
          <button className="secondary" onClick={ledger}>
            {t('逐时核对', 'See ledger')}
          </button>
        )}
        <button className="primary" onClick={open}>
          {t('交回 WattShift', 'To WattShift')}
          <ArrowUpRight />
        </button>
      </div>
      {unchanged && result.firstLimit && (
        <p className="warning-note">
          {t(
            '请检查计划与各组初始值。仅调低上限可能无法解决当前冲突。',
            'Review initial states and commands. A lower ceiling alone may not resolve this conflict.',
          )}
        </p>
      )}
    </section>
  )
}

export function Details({ input, t, result, openLedger }: Info & { openLedger: () => void }) {
  const { window: w } = result
  const down = result.limits.find((l) => l.direction === 'discharge')
  return (
    <section className="panel details">
      <div className="panel-head">
        <h2>
          <Activity />
          {t('约束如何传到整包', 'From group limits to pack limits')}
        </h2>
        <button className="text-link" onClick={openLedger}>
          {t('逐时账本', 'Hourly ledger')}
          <ArrowRight />
        </button>
      </div>
      <div className="derivation">
        <div>
          <small>{t('共同可充电量', 'Shared charge headroom')}</small>
          <b>{short(w.upperAh, 3)} Ah</b>
          <p>
            {t('逐组计算剩余安时量，取最小值。由 ', 'Take the smallest headroom. Limited by ') +
              gid(w.upperGroups[0]) +
              (w.upperGroups.length > 1
                ? t(' 等 ' + w.upperGroups.length + ' 组', ' + ' + (w.upperGroups.length - 1))
                : '') +
              t(' 决定。', '.')}
          </p>
        </div>
        <div>
          <small>{t('按额定电压换算', 'At reference voltage')}</small>
          <b>{short(w.voltageV, 2)} V</b>
          <p>
            {short(w.upperAh, 3)} Ah × {short(w.voltageV, 2)} V ÷ 1000 ={' '}
            {short((w.voltageV * w.upperAh) / 1000, 3)} kWh
          </p>
        </div>
        <div>
          <small>{t('充电空间减少', 'Reduction in headroom')}</small>
          <b>
            <TrendingDown />
            {short(w.deratingKWh, 3)} kWh
          </b>
          <p>
            {t('以额定窗口 ', 'Relative to ') +
              short(input.capacityKWh * (input.maxSoc - input.minSoc)) +
              ' kWh' +
              t(' 为基准，未叠加直流损耗。', ' nominal, without double-counting DC loss.')}
          </p>
        </div>
        <div>
          <small>{t('首次放电中断', 'First discharge interruption')}</small>
          <b>{down ? time(down.minute, true) : t('无', 'None')}</b>
          <p>
            {t(
              '只截断冲突时段剩余部分，下一小时重新执行指令。',
              'Each command is curtailed only for the rest of the affected hour.',
            )}
          </p>
        </div>
      </div>
    </section>
  )
}
