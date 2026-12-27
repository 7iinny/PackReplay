// Uses a fresh, signed-out browser context. No persistent storage from a personal profile.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { parseDispatch } from '../src/bridge/index.ts'
import { restoreWork } from '../src/workspace.ts'

const target = process.argv[2] ? new URL(process.argv[2]) : pathToFileURL('release/PackReplay.html')
const offline = target.protocol === 'file:'
target.searchParams.set('lang', 'zh')
target.searchParams.set('theme', 'light')
target.searchParams.set('case', 'studio')
target.hash = 'replay'
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
const context = await browser.newContext({
  offline,
  locale: 'zh-CN',
  reducedMotion: 'reduce',
  viewport: { width: 1432, height: 980 },
  acceptDownloads: true,
})
const page = await context.newPage()
page.setDefaultTimeout(9000)
const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const link = (name) => page.getByRole('link', { name, exact: true })
const events = []
const network = []
context.on('request', (req) => {
  if (/^https?:/.test(req.url())) network.push(req.url())
})
page.on('pageerror', (e) => events.push(e.message))
const main = page.getByRole('main')
const first = () => page.getByTestId('first-limit').innerText()
const ceiling = () => page.getByTestId('ceiling').innerText()
const dialog = () => page.getByRole('dialog')
async function getDownload(action) {
  const [download] = await Promise.all([page.waitForEvent('download'), action.click()])
  try {
    return [download.suggestedFilename(), await readFile(await download.path(), 'utf8')]
  } finally {
    await download.delete()
  }
}
async function submit(name, contents) {
  await btn('接入数据').click()
  await dialog()
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(contents) })
}
async function close() {
  await page.keyboard.press('Escape')
  await dialog().waitFor({ state: 'hidden' })
}
async function checkSample() {
  assert.equal(await first(), '01:10:39')
  assert.equal(await ceiling(), '82%')
  assert.match(await main.innerText(), /9\.11 kWh/)
  assert.equal(await page.locator('.pack-cell').count(), 100)
}
try {
  await page.goto(target.href, { waitUntil: 'networkidle' })
  await checkSample()
  await page.evaluate(() => document.fonts.ready)
  assert.equal(
    await page.locator('.brand img').evaluate((img) => img.complete && img.naturalWidth > 0),
    true,
  )
  assert.equal(await page.evaluate(() => document.fonts.check('500 15px Plex')), true)
  await btn('旋转 90°').click()
  const cell = page.locator('[data-group="25"]')
  await cell.focus()
  await cell.press('Enter')
  assert.equal(await cell.getAttribute('aria-pressed'), 'true')
  await cell.press('ArrowRight')
  assert.equal(await page.locator('[data-group="26"]').getAttribute('aria-pressed'), 'true')
  await btn('矩阵').click()
  await page.locator('.flat-map button').nth(16).click()
  assert.equal(await page.locator('.flat-map button[tabindex="0"]').count(), 1)
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator('.flat-map button:focus').getAttribute('data-flat'), '26')
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.locator('.flat-map button:focus').getAttribute('data-flat'), '16')
  await btn('立体').click()
  await page.mouse.move(1, 1)
  assert.equal(await page.getByRole('combobox', { name: '选择串联组' }).inputValue(), '16')
  await btn('编辑组参数').focus()
  await page.keyboard.press('Enter')
  await dialog().waitFor()
  await close()
  assert.equal(await page.locator('button:focus').getAttribute('aria-label'), '编辑组参数')
  await btn('编辑组参数').click()
  await dialog().getByRole('button', { name: '单弱组' }).click()
  await dialog().getByRole('button', { name: '下一组' }).click()
  await dialog().getByRole('button', { name: '逐组' }).click()
  assert.equal(await dialog().getByRole('spinbutton').first().inputValue(), '270')
  await dialog().getByRole('spinbutton').first().fill('0')
  await btn('应用并回放').click()
  await page.getByRole('alert').waitFor()
  await dialog().getByRole('spinbutton').first().fill('270')
  await btn('应用并回放').click()
  await checkSample()
  await page.locator('#capacity').fill('100')
  assert.equal(await first(), '全天可执行')
  assert.equal(await ceiling(), '90%')
  await btn('撤销').click()
  await checkSample()
  await btn('重做').click()
  assert.equal(await first(), '全天可执行')
  await btn('重置样例').click()
  await checkSample()
  await btn('查看重排结果').click()
  assert.equal(await first(), '全天可执行')
  assert.equal(await ceiling(), '82%')
  assert.match(await main.innerText(), /\+6\.50/)
  await btn('返回原计划').click()
  await checkSample()
  console.log(
    'PASS group selection, keyboard, mixed-mode edits, undo/redo and confirmed sample pair',
  )

  const playhead = page.getByRole('slider', { name: '回放时刻' })
  await playhead.fill('300')
  await btn('播放').click()
  await page.waitForFunction(() => Number(document.querySelector('.playback input').value) > 303)
  await btn('暂停').click()
  await btn('定位首限').click()
  assert.equal(await playhead.getAttribute('aria-valuetext'), '01:10:39')
  await btn('放大 2 小时').click()
  await btn('充放电').click()
  await page.locator('.chart svg').click({ position: { x: 170, y: 86 } })
  await btn('返回全天').click()
  await btn('SOC').click()
  await link('逐时账本').click()
  // The hash change can arrive after click() returns. count() alone never waits.
  await page.getByRole('heading', { level: 1, name: '逐时账本', exact: true }).waitFor()
  const table = main.locator('tbody tr')
  assert.equal(await table.count(), 24)
  await btn(/^仅受限时段/).click()
  await main.getByRole('button', { name: /^仅受限时段/, pressed: true }).waitFor()
  assert.deepEqual(await table.locator('td:first-child button').allTextContents(), [
    '01:00',
    '17:00',
    '18:00',
  ])
  await table.first().getByRole('button').last().click()
  assert.equal(await playhead.getAttribute('aria-valuetext'), '01:10:39')
  console.log('PASS playback, power/SOC zoom, exact event navigation and hourly filtering')

  await btn('导出实验').click()
  const [name, archive] = await getDownload(btn(/^完整回放 JSON/))
  const [, ledger] = await getDownload(btn(/^逐时账本 CSV/))
  const [, groups] = await getDownload(btn(/^组参数 CSV/))
  const [, html] = await getDownload(btn(/^实验报告 HTML/))
  assert.equal(name, 'PackReplay.json')
  const obj = JSON.parse(archive)
  assert.equal(restoreWork(obj).pack.series, 100)
  parseDispatch(obj.plan)
  assert.equal(groups.trim().split(/\r?\n/).length, 101)
  assert.equal(ledger.trim().split(/\r?\n/).length, 25)
  assert.doesNotMatch(html, /<script/i)
  const report = await context.newPage()
  await report.setContent(html)
  assert.equal(await report.locator('tbody tr').count(), 24)
  assert.match(await report.locator('body').innerText(), /01:10:39/)
  await report.close()
  const check = spawnSync(
    process.env.PYTHON ?? 'python',
    ['-X', 'utf8', '-B', 'examples/check_replay.py', '-'],
    { encoding: 'utf8', input: archive },
  )
  if (check.error?.code !== 'ENOENT') assert.equal(check.status, 0, check.stderr + check.stdout)
  await close()
  await submit('corrupt.csv', groups.replace('G01,', 'G03,'))
  await page.getByRole('alert').waitFor()
  await close()
  await checkSample()
  await submit('edited.csv', groups.replace('G17,270,', 'G17,300,'))
  await btn('载入回放').click()
  assert.equal(await first(), '全天可执行')
  obj.result.firstLimit = null
  await submit('archive.json', JSON.stringify(obj))
  await btn('载入回放').click()
  await checkSample()
  await btn('交回 WattShift').click()
  const [, study] = await getDownload(btn('下载重排 JSON'))
  const adjusted = JSON.parse(study)
  assert.equal(adjusted.scenario.battery.maxSoc, 0.82)
  assert.equal(adjusted.packReplay.maxSoc, 0.9)
  assert.equal(adjusted.packReplay.groups[16].capacityAh, 270)
  await close()
  console.log(
    'PASS browser downloads, archive re-computation, invalid groups, PDF-ready report and conservative study',
  )

  await btn('编辑组参数').focus()
  await page.keyboard.press('Enter')
  await dialog().waitFor()
  await close()
  assert.equal(await page.locator('button:focus').getAttribute('aria-label'), '编辑组参数')
  await btn('编辑组参数').click()
  await dialog().getByRole('button', { name: '全一致' }).click()
  await btn('应用并回放').click()
  const external = await readFile('examples/groups.csv', 'utf8')
  const raised = external.replace(/,0\.1(?=\r?$)/gm, ',0.5')
  await submit('raised.csv', raised)
  await btn('载入回放').click()
  await main.getByText(/负等效值/).waitFor()
  const plot = page.locator('.chart')
  const inside = await plot.evaluate((el) => {
    const h = el.querySelector('svg').getBoundingClientRect()
    return [...el.querySelectorAll('.trace')].every(
      (path) => path.getBoundingClientRect().bottom <= h.bottom + 1,
    )
  })
  assert.equal(inside, true)
  await btn('重置样例').click()
  await btn('切换主题').click()
  assert.equal(await page.locator('html.dark').count(), 1)
  await btn('EN · Switch to English').click()
  await page.getByRole('heading', { name: 'Battery replay' }).waitFor()
  await btn(/^Scenario/).click()
  await btn('Low-carbon cluster').click()
  assert.match(await main.innerText(), /216 kWh/)
  await page.setViewportSize({ width: 375, height: 812 })
  await btn('Replanned demo').click()
  assert.equal(await first(), 'All commands fit')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(events, [])
  if (offline) assert.deepEqual(network, [])
  console.log(
    'PASS negative equivalent plot, alternate case, bilingual theme and mobile; no runtime errors' +
      (offline ? ' or HTTP requests' : ''),
  )
} finally {
  await browser.close()
}
