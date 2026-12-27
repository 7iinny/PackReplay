export type T = (zh: string, en: string) => string
export type Lang = 'zh' | 'en'
export type Page = 'replay' | 'experiments' | 'ledger' | 'guide'
export const labels = (lang: Lang): T => (lang === 'zh' ? (zh) => zh : (_, en) => en)
export const fmt = (x: number, d = 2) =>
  x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })
export const short = (x: number, d = 2) => x.toLocaleString('en-US', { maximumFractionDigits: d })
export const pct = (x: number, d = 1) => fmt(100 * x, d) + '%'
export const sign = (x: number, d = 2) => (x > 0 ? '+' : '') + fmt(x, d)
export const gid = (index: number) => 'G' + String(index + 1).padStart(2, '0')
export const pad = (x: number) => String(x).padStart(2, '0')
export function time(m: number, seconds = false) {
  const s = Math.max(0, Math.min(86400, Math.round(seconds ? m * 60 : Math.round(m) * 60)))
  return (
    pad(Math.floor(s / 3600)) +
    ':' +
    pad(Math.floor(s / 60) % 60) +
    (seconds ? ':' + pad(s % 60) : '')
  )
}
export const urls = {
  repo: 'https://github.com/7iinny/PackReplay',
  lab: 'https://7iinny.github.io/EnergyStorageLab/#pack',
  ws: 'https://7iinny.github.io/WattShift/',
  zip: 'https://github.com/7iinny/PackReplay/releases/latest/download/PackReplay-study.zip',
}
export const demoTitle = (id: string, t: T) =>
  id === 'studio'
    ? t('光储算力园区', 'Compute park')
    : id === 'campus'
      ? t('校园微网', 'Campus microgrid')
      : id === 'cluster'
        ? t('低碳算力中心', 'Low-carbon cluster')
        : t('导入的计划', 'Imported plan')
export function download(name: string, content: string) {
  const csv = name.endsWith('.csv')
  const blob = new Blob([csv ? '\ufeff' + content : content], {
    type:
      (csv ? 'text/csv' : name.endsWith('.html') ? 'text/html' : 'application/json') +
      ';charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 45000)
}
export const message = (why: unknown) => (why instanceof Error ? why.message : String(why))
