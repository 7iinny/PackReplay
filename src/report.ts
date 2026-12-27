import type { Work } from './workspace.ts'
import type { ReplayResult } from './core/replay.ts'
import { fmt, gid, pad, pct, short, sign, time, urls, type T } from './base.ts'

export function report(work: Work, r: ReplayResult, t: T) {
  const { pack: p, plan } = work
  const { window: w, totals: s, firstLimit: h } = r
  const headings = [
    t('时段', 'Start'),
    t('计划充', 'Req. in'),
    t('实际充', 'In'),
    t('计划放', 'Req. out'),
    t('实际放', 'Out'),
    t('计划 SOC', 'Plan SOC'),
    t('实际等效', 'Executed'),
    t('组内范围', 'Group range'),
    t('中断组与时刻', 'Limit at'),
  ]
  const rows = r.hours
    .map((row) => {
      const label = row.limit
        ? gid(row.limit.group) +
          (row.limit.groups.length > 1 ? ' +' + (row.limit.groups.length - 1) : '') +
          ' · ' +
          time(row.limit.minute, true)
        : '—'
      return (
        '<tr' +
        (row.limit ? ' class="event"' : '') +
        '>' +
        [
          pad(row.hour) + ':00',
          ...[row.charge, row.actualCharge, row.discharge, row.actualDischarge].map((v) =>
            fmt(v, 3),
          ),
          pct(row.plannedSoc),
          pct(row.actualSoc),
          pct(row.minGroupSoc) + '–' + pct(row.maxGroupSoc),
          label,
        ]
          .map((v) => '<td>' + v + '</td>')
          .join('') +
        '</tr>'
      )
    })
    .join('')
  const values = [
    [
      t('首次受限', 'First interruption'),
      h ? time(h.minute, true) + ' · ' + gid(h.group) : t('无', 'None'),
    ],
    [t('可用能量窗口', 'Usable window'), fmt(w.usableKWh, 3) + ' kWh'],
    [
      t('调度上限建议', 'Suggested ceiling'),
      pct(Math.min(w.recommendedMaxSoc, plan.study.scenario.battery.maxSoc), 2),
    ],
    [t('参考排程日成本', 'Scheduled cost'), fmt(plan.cost, 3) + ' CNY'],
    [t('未执行充电', 'Missed charge'), fmt(s.missedCharge, 4) + ' kWh'],
    [t('未执行放电', 'Missed discharge'), fmt(s.missedDischarge, 4) + ' kWh'],
    [t('日末储能偏差', 'End deviation'), sign(s.endDeviationKWh, 4) + ' kWh'],
    [t('转换损耗', 'Conversion loss'), fmt(s.lossKWh, 4) + ' kWh'],
  ]
  const mean = work.groups.reduce((a, g) => a + g.capacityAh, 0) / p.series
  const lo = Math.min(...work.groups.map((g) => g.capacityAh)),
    hi = Math.max(...work.groups.map((g) => g.capacityAh))
  // Only controlled strings and validated numbers enter this static document.
  return `<!doctype html><html lang="${t('zh-CN', 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
 <title>PackReplay · ${t('实验报告', 'Replay report')}</title>
 <style>
 *{box-sizing:border-box}body{font:14px/1.55 system-ui,"Microsoft YaHei",sans-serif;max-width:1050px;margin:26px auto;padding:0 22px;color:#1c3032;font-variant-numeric:tabular-nums}h1{color:#006854;font-size:22px;margin:0}h2{margin:14px 0 4px;font-size:16px}p{margin:6px 0}.specs{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;background:#edf7f4;padding:16px;border-radius:10px}.specs b{display:block;font-size:17px}.scroll{overflow:auto}table{border-collapse:collapse;white-space:nowrap;width:100%;font-size:12px}td,th{text-align:right;padding:4px 6px;border-bottom:1px solid #dae6e2}.event{color:#a64110;font-weight:600}a{color:#006854}footer{margin-top:16px;color:#536568;font-size:12px}
 @page{size:A4 portrait;margin:13mm}
 @media print{body{margin:0;padding:0;font-size:10pt}h2{font-size:12pt;margin-top:10px}.specs{grid-template-columns:repeat(4,1fr);padding:8px 0;gap:6px}.specs b{font-size:10pt}.specs,footer{font-size:8.5pt}td,th{padding:2px 3px;font-size:7.8pt}.scroll{overflow:visible}tr{break-inside:avoid}}
 </style></head><body>
 <h1>PackReplay　${t('电池包回放实验报告', 'Battery dispatch replay')}</h1>
 <p>${p.series}S${p.parallel}P · ${short(p.capacityKWh, 4)} kWh · ${short(w.voltageV, 3)} V · ${t('单组范围', 'SOC window')} ${pct(plan.minSoc, 2)}–${pct(plan.maxSoc, 2)} · ${t('交流往返效率', 'AC round trip')} ${pct(plan.study.scenario.battery.efficiency, 2)}</p>
 <p>${work.source === 'inferred' ? t('串并联结构由容量推算。', 'Inferred topology. ') : ''}${t('组容量最小值 / 均值 / 最大值', 'Group min / mean / max')}　${fmt(lo, 3)} / ${fmt(mean, 3)} / ${fmt(hi, 3)} Ah　·　${t('当前调度上限', 'Dispatch ceiling')} ${pct(plan.study.scenario.battery.maxSoc, 2)}</p>
 <div class="specs">${values.map(([label, v]) => '<div>' + label + '<b>' + v + '</b></div>').join('')}</div>
 <h2>${t('验证与假设', 'Checks and assumptions')}</h2>
 <p>${t('各组初始可充入电量的最小值', 'Minimum group headroom')} ${fmt(w.upperAh, 4)} Ah × ${short(w.voltageV)} V ÷ 1000 = ${fmt((w.upperAh * w.voltageV) / 1000, 4)} kWh</p>
 <p>${t('交流充入 − 交流放出 − 损耗 = 内部储能变化', 'AC input − output − losses = stored energy change')}　${fmt(s.actualCharge, 4)} − ${fmt(s.actualDischarge, 4)} − ${fmt(s.lossKWh, 4)} ≈ ${fmt(s.actualDeltaKWh, 4)} kWh</p>
 ${r.hours.some((row) => row.actualSoc < 0) ? '<p>' + t('负的等效 SOC 来自高于调度下限的初始电量，各组仍在各自界限内。', 'Negative equivalent SOC represents extra initial charge. The groups stay in bounds.') + '</p>' : ''}
 <p>${t('按小时恒功率和 3.6 V 组参考电压插值，截断本时段后继续执行后续指令。日成本来自原排程，含放电折旧。', 'Hourly constant power and 3.6 V per group. Each clipped hour is followed by the next command. Cost is the scheduled cost including wear.')}</p>
 <h2>${t('逐时电量', 'Hourly flows')} · kWh</h2>
 <div class="scroll"><table><thead><tr>${headings.map((k) => '<th>' + k + '</th>').join('')}</tr></thead><tbody>${rows}</tbody></table></div>
 <footer>${t('仅供教学模拟。保留完整 JSON 供独立复算，不用于设备控制。', 'Teaching simulation only. Keep the JSON for verification. No equipment control.')}　<a href="${urls.repo}">PackReplay · v1.0</a></footer></body></html>`
}
