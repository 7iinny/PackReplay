import { useState } from 'react'
import { Download, ListFilter, Sheet } from 'lucide-react'
import { download, fmt, pct, pad, gid, sign, time, type T } from './base.ts'
import type { ReplayResult } from './core/replay.ts'
import { ledgerCSV } from './workspace.ts'
export function Ledger({
  result,
  t,
  locate,
}: {
  result: ReplayResult
  t: T
  locate: (m: number, i?: number) => void
}) {
  const [only, setOnly] = useState(false)
  const s = result.totals
  const rows = result.hours.filter((r) => !only || r.limit)
  return (
    <section className="panel ledger">
      <div className="panel-head">
        <h2>
          <Sheet />
          {t('逐时账本', 'Hourly ledger')}
        </h2>
        <div className="row-actions">
          <button
            aria-pressed={only}
            className={'secondary compact' + (only ? ' soft' : '')}
            onClick={() => setOnly(!only)}
          >
            <ListFilter />
            {t('仅受限时段', 'Clipped only')} · {result.limits.length}
          </button>
          <button
            className="secondary compact"
            onClick={() => download('PackReplay-ledger.csv', ledgerCSV(result))}
          >
            <Download />
            CSV
          </button>
        </div>
      </div>
      <p className="muted">
        {t(
          '每行对应一小时。电量单位为 kWh，SOC 取时段末值。点击时间返回回放。',
          'One row per hour. Energy in kWh, SOC at end of hour. Select a time to replay.',
        )}
      </p>
      <div className="scroll-table">
        <table>
          <thead>
            <tr>
              {[
                t('起始', 'Start'),
                t('计划充', 'Req. in'),
                t('实际充', 'In'),
                t('少充', 'Missed in'),
                t('计划放', 'Req. out'),
                t('实际放', 'Out'),
                t('少放', 'Missed out'),
                t('转换损耗', 'Loss'),
                t('计划 SOC', 'Plan SOC'),
                t('实际等效', 'Executed'),
                t('单组范围', 'Group range'),
                t('受限时刻', 'Interrupted'),
              ].map((a) => (
                <th key={a}>{a}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.hour} className={r.limit ? 'flagged' : ''}>
                <td>
                  <button className="text-link" onClick={() => locate(r.hour * 60)}>
                    {pad(r.hour) + ':00'}
                  </button>
                </td>
                {[
                  r.charge,
                  r.actualCharge,
                  r.missedCharge,
                  r.discharge,
                  r.actualDischarge,
                  r.missedDischarge,
                  r.lossKWh,
                ].map((v, j) => (
                  <td key={j} className={(j === 2 || j === 5) && v > 1e-9 ? 'emphasis' : ''}>
                    {Math.abs(v) < 1e-9 ? '—' : fmt(v, 3)}
                  </td>
                ))}
                <td>{pct(r.plannedSoc)}</td>
                <td>{pct(r.actualSoc)}</td>
                <td>
                  {pct(r.minGroupSoc)} – {pct(r.maxGroupSoc)}
                </td>
                <td>
                  {r.limit ? (
                    <button
                      className="text-link"
                      onClick={() => locate(r.limit!.minute, r.limit!.group)}
                    >
                      {time(r.limit.minute, true)} · {gid(r.limit.group)}
                      {r.limit.groups.length > 1 ? ' +' + (r.limit.groups.length - 1) : ''}
                    </button>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>{t('全天', 'Day')}</th>
              {[
                s.charge,
                s.actualCharge,
                s.missedCharge,
                s.discharge,
                s.actualDischarge,
                s.missedDischarge,
                s.lossKWh,
              ].map((v, i) => (
                <th key={i}>{fmt(v, 3)}</th>
              ))}
              <th colSpan={4}>
                {t('末端储能偏差', 'End deviation')}　{sign(s.endDeviationKWh, 3)} kWh
              </th>
            </tr>
          </tfoot>
        </table>
      </div>
      {!rows.length && (
        <p className="empty">
          {t(
            '没有指令被截断。关闭筛选可查看全天。',
            'No interruptions. Turn off the filter to inspect all hours.',
          )}
        </p>
      )}
      <div className="balance-proof">
        <b>{t('能量守恒核对', 'Energy balance')}</b>
        <span>
          {fmt(s.actualCharge, 4)} − {fmt(s.actualDischarge, 4)} − {fmt(s.lossKWh, 4)} ≈{' '}
          {fmt(s.actualDeltaKWh, 4)} kWh
        </span>
        <span>
          {t(
            '交流充入 − 交流放出 − 转换损耗 = 内部储能变化。全天合计不随筛选改变。',
            'AC in − AC out − losses = change in stored energy. Filtering does not change totals.',
          )}
        </span>
      </div>
    </section>
  )
}
