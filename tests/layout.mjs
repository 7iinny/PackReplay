// Node 24 + Playwright. Run against the dev server, a hosted build, or the offline HTML.
// No screenshots, downloads, live account data or persistent browser profile.
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { demos } from '../src/bridge/demo.ts'
import { sampleWork, saveWork } from '../src/workspace.ts'

const target = process.argv[2] ?? 'http://127.0.0.1:5201/'
const base = /^(https?|file):/i.test(target) ? new URL(target) : pathToFileURL(target)
const widths = [320, 390, 681, 768, 881, 1024, 1440]
const viewport = (width) => ({ width, height: width === 320 ? 640 : width < 681 ? 844 : 940 })
const errors = []
const defects = new Map()
let checks = 0
let scrollTables = 0
let scrollPlots = 0

// Same 108 kWh and dispatch as studio, with the longest group label and 400 bars.
const dense = sampleWork(demos.find((d) => d.id === 'studio'))
dense.pack = { ...dense.pack, series: 400, parallel: 25, capacityAh: 75 }
dense.groups = Array.from({ length: 400 }, (_, i) => ({
  initialSoc: 0.1,
  capacityAh: i === 399 ? 67.5 : 75,
}))
const archive = {
  name: '400S.json',
  mimeType: 'application/json',
  buffer: Buffer.from(saveWork(dense)),
}

/** Measure rendered boxes after fonts and ResizeObserver have settled. */
async function measure({ lang, theme, width }) {
  await document.fonts.ready
  const root = document.documentElement
  const dialog = document.querySelector('dialog[open]')
  const scope = dialog ?? document.querySelector('.pick-menu') ?? document.body
  const chart = scope.querySelector('.chart svg,svg.drift')
  for (
    let i = 0;
    chart && i < 8 && Math.abs(chart.viewBox.baseVal.width - chart.clientWidth) > 1;
    i++
  )
    await new Promise(requestAnimationFrame)
  const issues = new Map()
  const record = (name, pixels = 0) =>
    issues.set(name, Math.max(issues.get(name) ?? 0, Math.ceil(pixels)))
  const name = (el) =>
    el === root
      ? 'viewport'
      : el.classList.length
        ? '.' + [...el.classList].join('.')
        : el.localName
  const visible = (el) => el.getClientRects().length && el.getBoundingClientRect().width > 0
  const all = (selector) => [...scope.querySelectorAll(selector)].filter(visible)
  const outside = (a, b) => Math.max(b.left - a.left, a.right - b.right)
  const overlap = (a, b) =>
    Math.min(
      Math.min(a.right, b.right) - Math.max(a.left, b.left),
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
    )
  const threshold = 2 // CSS pixels for fractional glyph and grid rounding
  if (chart && Math.abs(chart.viewBox.baseVal.width - chart.clientWidth) > threshold)
    record('chart did not resize', Math.abs(chart.viewBox.baseVal.width - chart.clientWidth))
  if (
    innerWidth !== width ||
    !root.lang.startsWith(lang) ||
    root.classList.contains('dark') !== (theme === 'dark')
  )
    record('viewport / language / theme mismatch')
  if (!dialog && root.scrollWidth > root.clientWidth + threshold)
    record('page overflows horizontally', root.scrollWidth - root.clientWidth)
  if (dialog) {
    const r = dialog.getBoundingClientRect()
    const excess = Math.max(-r.left, r.right - root.clientWidth, -r.top, r.bottom - innerHeight)
    if (excess > threshold) record('dialog outside viewport', excess)
    if (dialog.scrollWidth > dialog.clientWidth + threshold)
      record('dialog needs horizontal scrolling', dialog.scrollWidth - dialog.clientWidth)
    if (dialog.scrollHeight > dialog.clientHeight + threshold) {
      const saved = dialog.scrollTop
      dialog.scrollTop = dialog.scrollHeight
      const inaccessible = dialog.scrollHeight - dialog.clientHeight - dialog.scrollTop
      if (
        inaccessible > threshold ||
        !['auto', 'scroll'].includes(getComputedStyle(dialog).overflowY)
      )
        record('dialog footer not reachable', inaccessible)
      dialog.scrollTop = saved
    }
  }
  if (scope === document.body && all('nav a').length !== 4)
    record('expected four visible navigation links')
  // Long tables and capacity plots may scroll inside their own wrappers.
  // Verify their last column/bar is reachable, then restore the initial scroll.
  const wide = all('.scroll-table,.capacity-tiles').filter(
    (el) => el.scrollWidth > el.clientWidth + threshold,
  )
  let tables = 0
  let plots = 0
  for (const holder of wide) {
    if (!['auto', 'scroll'].includes(getComputedStyle(holder).overflowX)) {
      record(name(holder) + ' content clipped', holder.scrollWidth - holder.clientWidth)
      continue
    }
    const start = holder.scrollLeft
    holder.scrollLeft = holder.scrollWidth
    const edge = holder.getBoundingClientRect().left + holder.clientLeft + holder.clientWidth
    const leak = holder.lastElementChild.getBoundingClientRect().right - edge
    if (leak > threshold) record(name(holder) + ' cannot reach end', leak)
    else if (holder.matches('.scroll-table')) tables++
    else plots++
    holder.scrollLeft = start
  }
  // The battery illustration intentionally bleeds 6% per side on mobile.
  // Inspect its label, picker and actions separately from that decorative SVG.
  const boxes = [
    '.nav-wrap',
    'nav',
    '.headline',
    '.head-title',
    '.actions',
    '.source-line',
    '.panel:not(.map-card)',
    '.panel-head',
    '.map-strip',
    '.map-modes',
    '.snapshot',
    '.map-legend',
    '.flat-map',
    '.window-row',
    '.limit-bar',
    '.adjust-info',
    '.legend',
    '.timeline-key',
    '.playback',
    '.rev-note',
    '.rev-buttons',
    '.derivation>div',
    '.lab-tabs',
    '.lab-pair',
    '.compare-scenario',
    '.lab-split',
    '.result-box',
    '.metrics>div',
    '.lab-controls',
    '.lab-foot',
    '.exercise',
    '.reading details',
    '.route>div',
    '.dlg-head',
    '.dlg-body',
    '.dlg-end',
    '.list-btn',
    '.input-row',
    '.transfer-summary',
    '.seg',
    '.inline',
    'button',
    'nav a',
    'h1',
    'h2',
    'h3',
    '.slider-control>span',
    '.foot',
  ].join(',')
  for (const el of all(boxes)) {
    if (!(el instanceof HTMLElement) || el.closest('.scroll-table,.flat-map button')) continue
    const excess = el.scrollWidth - el.clientWidth
    if (el.clientWidth && excess > threshold) record(name(el) + ' content overflows', excess)
    const rect = el.getBoundingClientRect()
    const boundary = el.parentElement.closest('.panel,dialog,.pick-menu') ?? root
    const leak = outside(rect, boundary.getBoundingClientRect())
    if (leak > threshold) record(name(el) + ' outside ' + name(boundary), leak)
  }
  const rows =
    'nav,.headline,.actions,.panel-head,.map-strip,.window-row,.playback,.legend,.seg,.dlg-end,.lab-tabs'
  for (const row of all(rows)) {
    const cells = [...row.children].filter(visible).map((el) => el.getBoundingClientRect())
    for (let i = 0; i < cells.length; i++)
      for (const other of cells.slice(i + 1)) {
        const cross = overlap(cells[i], other)
        if (cross > threshold) record(name(row) + ' controls overlap', cross)
      }
  }
  for (const svg of all('.chart svg,svg.drift')) {
    const owner = svg.closest('.panel,.result-box').getBoundingClientRect()
    const labels = [...svg.querySelectorAll('text')]
    const texts = labels.map((node) => node.getBoundingClientRect())
    for (let i = 0; i < texts.length; i++) {
      const leak = outside(texts[i], owner)
      if (leak > threshold) record('chart label outside panel', leak)
      for (let j = i + 1; j < texts.length; j++) {
        const cross = overlap(texts[i], texts[j])
        if (cross > threshold)
          record(
            'chart labels overlap (' + labels[i].textContent + ' / ' + labels[j].textContent + ')',
            cross,
          )
      }
    }
    if (svg.querySelector('[d*="NaN"],[d*="Infinity"]')) record('invalid chart path')
  }
  for (const label of all('.pack-label text')) {
    const r = label.getBoundingClientRect()
    const bubble = label.parentElement.querySelector('rect').getBoundingClientRect()
    const card = label.closest('.map-card').getBoundingClientRect()
    const leak = Math.max(outside(r, bubble), outside(r, card))
    if (leak > threshold) record('battery group label clipped', leak)
  }
  for (const holder of all('.capacity-tiles,.flat-map')) {
    const first = holder.firstElementChild
    if (!first || first.getBoundingClientRect().width <= 0)
      record(name(holder) + ' bars or cells collapsed')
    if (holder.matches('.capacity-tiles,.dense') && holder.childElementCount !== 400)
      record(name(holder) + ' expected all 400 groups')
  }
  return { issues: [...issues], tables, plots }
}

async function suite(browser, lang, theme) {
  const id = lang + '/' + theme
  const url = new URL(base)
  url.searchParams.set('case', 'studio')
  url.searchParams.set('lang', lang)
  url.searchParams.set('theme', theme)
  url.searchParams.delete('plan')
  url.hash = 'replay'
  const page = await browser.newPage({
    viewport: viewport(1440),
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(4500)
  page.on('pageerror', (e) => errors.push(id + ' uncaught ' + e.message))
  const click = (key) => page.locator(key).click()
  const nav = (key) => click('nav a[href="#' + key + '"]')
  const close = async () => {
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
  }
  let checked = 0
  async function inspect(state, ready) {
    await page.locator(ready).first().waitFor()
    await page.mouse.move(0, 0)
    const order = checked % 2 ? widths : [...widths].reverse()
    for (const width of order) {
      if (page.viewportSize().width !== width) await page.setViewportSize(viewport(width))
      const result = await page.evaluate(measure, { lang, theme, width })
      scrollTables += result.tables
      scrollPlots += result.plots
      for (const [issue, px] of result.issues) {
        const key = issue + ' · ' + lang
        const row = defects.get(key) ?? {
          max: 0,
          widths: new Set(),
          states: new Set(),
          themes: new Set(),
        }
        row.max = Math.max(row.max, px)
        row.widths.add(width)
        row.states.add(state)
        row.themes.add(theme)
        defects.set(key, row)
      }
      checks++
    }
    checked++
  }
  try {
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 12000 })
    await inspect('replay', '.pack-label text')
    await click('.map-modes .seg button:last-child')
    await click('.timeline .seg button:last-child')
    await click('.timeline-key button')
    await inspect('grid & power', '.flat-map button')
    await click('.map-strip > button')
    await inspect('edit group', 'dialog .input-row')
    await click('dialog .seg button:nth-child(3)')
    await inspect('edit scatter', 'dialog .slider-control')
    await close()
    await click('.actions > .primary')
    await inspect('export', 'dialog .list')
    await close()
    await click('.rev-buttons .primary')
    await inspect('send', 'dialog .steps')
    await close()
    await click('.actions > .secondary')
    await inspect('import', 'dialog .drop')
    await page.locator('dialog input[type=file]').setInputFiles(archive)
    await inspect('preview', 'dialog .transfer-summary')
    await click('dialog .dlg-end .primary')
    await click('.map-modes .seg button:first-child')
    await click('.timeline .seg button:first-child')
    await inspect('400S', '.pack-label text:has-text("G400")')
    await click('.map-modes .seg button:last-child')
    await inspect('400S grid', '.flat-map.dense button')
    await nav('experiments')
    await inspect('equal means', '.lab-pair')
    for (const [i, selector] of ['.risk-track', '.compare-bar', 'svg.drift'].entries()) {
      await click('.lab-tabs button:nth-child(' + (i + 2) + ')')
      await inspect(['variation', 'balance', 'drift'][i], selector)
    }
    await page.locator('.correct-check input').check()
    await click('.drift-switch .seg button:last-child')
    await inspect('calibrated error', 'svg.drift .path-filter')
    await nav('ledger')
    await inspect('ledger', '.ledger tbody tr')
    await nav('guide')
    for (const summary of await page.locator('details summary').all())
      if (await summary.evaluate((el) => !el.parentElement.open)) await summary.click()
    await inspect('guide', '.guide-view')
    await nav('replay')
    await click('.pick-trigger')
    await inspect('scenario menu', '.pick-menu')
    await click('.pick-menu button:last-child')
    await inspect('cluster', '.pack-label text')
    await click('.rev-buttons .secondary')
    await inspect('replanned', '.event-time .passed')
    console.log(`${id} · ${checked} states × ${widths.length} widths`)
  } catch (error) {
    errors.push(
      id + ' after ' + checked + ' states · ' + error.message.split('\n').slice(0, 4).join(' '),
    )
  } finally {
    await page.close()
  }
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
try {
  for (const theme of ['light', 'dark'])
    await Promise.all(['zh', 'en'].map((lang) => suite(browser, lang, theme)))
} finally {
  await browser.close()
}
const failed = defects.size + errors.length
console.log(
  `${failed ? 'FAIL' : 'PASS'} · ${checks} layout checks at ${widths.join('/')} px · scroll tested in ${scrollTables} tables and ${scrollPlots} capacity plots · ${failed} issues`,
)
for (const [issue, row] of defects) {
  const px = row.max ? ' · up to ' + row.max + ' px' : ''
  console.error(
    issue +
      px +
      ' · ' +
      [...row.widths].sort((a, b) => a - b).join('/') +
      ' · ' +
      [...row.themes].join('/') +
      ' · ' +
      [...row.states].join(', '),
  )
}
for (const error of errors) console.error(error)
if (failed) process.exitCode = 1
