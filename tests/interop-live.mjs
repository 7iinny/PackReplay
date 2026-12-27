// Node 24 + Playwright. --local serves in-memory production builds through browser routing.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { parsePackCSV, parseResult } from '../src/bridge/index.ts'
import { demos } from '../src/bridge/demo.ts'

const base = new URL(
  process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'http://127.0.0.1:4173/',
)
const local = process.argv.includes('--local')
const offline = process.argv.includes('--offline')
const site = (id) =>
  offline
    ? new URL('../../' + id + '/release/' + id + '.html', import.meta.url).href
    : new URL('/' + id + '/', base).href
const packSite = site('PackReplay')
const labSite = site('EnergyStorageLab') + '#pack'
const wattSite = site('WattShift')

async function serve(context) {
  const { build } = await import('vite')
  const files = new Map()
  for (const id of ['EnergyStorageLab', 'WattShift', 'PackReplay']) {
    const root = fileURLToPath(new URL('../../' + id + '/', import.meta.url))
    const destination = '/' + id + '/'
    const config = {
      root,
      base: './',
      configFile: false,
      logLevel: 'error',
      build: { write: false },
    }
    const bundles = await build(config)
    for (const bundle of [bundles].flat()) {
      for (const item of bundle.output) {
        const path = destination + item.fileName
        const contentType = item.fileName.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : item.fileName.endsWith('.css')
            ? 'text/css'
            : item.fileName.endsWith('.woff2')
              ? 'font/woff2'
              : 'text/javascript'
        files.set(path, {
          contentType,
          body: item.type === 'chunk' ? item.code : Buffer.from(item.source),
        })
      }
    }
    files.set(destination, files.get(destination + 'index.html'))
    files.set(destination + 'mark.svg', {
      contentType: 'image/svg+xml',
      body: await readFile(root + 'public/mark.svg'),
    })
  }
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    const file = files.get(url.pathname)
    if (url.origin !== base.origin || !file || route.request().method() !== 'GET') {
      errors.push('Unexpected resource ' + url.pathname)
      return route.abort()
    }
    return route.fulfill(file)
  })
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
const context = await browser.newContext({
  offline,
  locale: 'zh-CN',
  viewport: { width: 1440, height: 980 },
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})
const errors = []
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
context.setDefaultTimeout(local ? 10_000 : 30_000)
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
async function popup(page, action, url) {
  const [target] = await Promise.all([page.waitForEvent('popup'), action.click()])
  await target.waitForURL(url)
  assert.equal(target.url(), url)
  return target
}
async function download(page, action, name) {
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()])
  try {
    assert.equal(file.suggestedFilename(), name)
    return await readFile(await file.path(), 'utf8')
  } finally {
    await file.delete()
  }
}

async function applyInWattShift(tab, expectedCapacity, expectedCeiling) {
  await tab.getByText('预览 PackReplay 调度条件').waitFor()
  const dialog = tab.getByRole('dialog')
  assert.match(await dialog.innerText(), new RegExp(expectedCapacity + ' kWh'))
  assert.match(await dialog.innerText(), new RegExp('本次调度上限\\s*' + expectedCeiling + '%'))
  await button(tab, '确认应用').click()
  await dialog.waitFor({ state: 'hidden' })
  await button(tab, '导出').click()
  const saved = await download(tab, button(tab, /完整计算结果/), 'WattShift-result.json')
  const plan = parseResult(saved)
  assert.equal(plan.maxSoc, 0.9)
  assert.equal(plan.study.scenario.battery.capacity, expectedCapacity)
  assert.equal(plan.study.scenario.battery.maxSoc, expectedCeiling / 100)
  assert.ok(
    plan.study.jobs.every((job, i) => job.id === 'job-' + (i + 1) && job.name === 'Job ' + (i + 1)),
  )
  await button(tab, '导出').click()
  await button(tab, /发送到 PackReplay/).click()
  return plan
}

async function receiveInReplay(page, capacity) {
  const preview = page.getByRole('dialog', { name: '预览 · WattShift' })
  await preview.waitFor()
  assert.ok((await preview.innerText()).includes(capacity + ' kWh'))
  assert.ok((await preview.innerText()).includes('不会重复降额'))
  await button(page, '载入回放').click()
  assert.equal(await page.getByTestId('first-limit').innerText(), '全天可执行')
}

async function checkReplan() {
  const page = await context.newPage()
  await page.goto(packSite)
  assert.equal(await page.getByTestId('ceiling').innerText(), '82%')
  await button(page, '交回 WattShift').click()
  const original = JSON.parse(
    await download(page, button(page, '下载重排 JSON'), 'WattShift-from-PackReplay.json'),
  )
  assert.deepEqual(original, demos[0].replanned.study)
  const peer = await popup(page, button(page, '发送到 WattShift'), wattSite)
  const plan = await applyInWattShift(peer, 108, 82)
  assert.equal(plan.cost, demos[0].replanned.cost)
  assert.equal(plan.groups[16].capacityAh, 270)
  await receiveInReplay(page, 108)
  assert.equal(await page.getByTestId('ceiling').innerText(), '82%')
  assert.match(await page.locator('.rev-note').innerText(), /\+6\.50/)
  await button(page, '交回 WattShift').click()
  const resend = JSON.parse(
    await download(page, button(page, '下载重排 JSON'), 'WattShift-from-PackReplay.json'),
  )
  assert.deepEqual(resend, plan.study)
  await peer.close()
  await page.close()
  console.log('108 kWh · 90% → 82% · +6.50 CNY · no clipping or repeated derating')
}

async function checkLab() {
  const lab = await context.newPage()
  await lab.goto(labSite)
  const pack = parsePackCSV(
    await download(lab, button(lab, '导出 CSV'), 'EnergyStorageLab-pack.csv'),
  )
  assert.deepEqual(pack, demos[0].pack)
  const page = await popup(lab, button(lab, '发送到 PackReplay'), packSite)
  await page.getByRole('dialog', { name: '预览 · EnergyStorageLab' }).waitFor()
  await button(page, '载入回放').click()
  assert.equal(await page.getByTestId('first-limit').innerText(), '全天可执行')
  await button(page, '接入数据').click()
  const lab2 = await popup(page, button(page.getByRole('dialog'), /^EnergyStorageLab/), labSite)
  const field = lab2.getByRole('spinbutton', { name: '并联数' })
  await field.fill('200')
  await field.press('Enter')
  await lab2.locator('.pack-summary').getByText(/216/).waitFor()
  await button(lab2, '发送到 PackReplay').click()
  await page.getByText(/计划与电池包的容量不符/).waitFor()
  assert.equal(await button(page, '载入回放').count(), 0)
  const resized = await popup(page, button(page, '发送到 WattShift'), wattSite)
  const plan = await applyInWattShift(resized, 216, 90)
  assert.equal(plan.pack.parallel, 200)
  assert.ok(plan.groups.every((g) => g.capacityAh === 600))
  await receiveInReplay(page, 216)
  assert.equal(await page.getByTestId('ceiling').innerText(), '90%')
  await Promise.all([lab.close(), lab2.close(), resized.close(), page.close()])
  console.log('Lab CSV and popup · 100S100P → 100S200P · resized 216 kWh plan returned')
}

async function checkStandalone() {
  const ws = await context.newPage()
  await ws.goto(wattSite)
  await button(ws, '导出').click()
  const page = await popup(ws, button(ws, /发送到 PackReplay/), packSite)
  const preview = page.getByRole('dialog', { name: '预览 · WattShift' })
  await preview.waitFor()
  assert.match(await preview.innerText(), /240 kWh/)
  assert.match(await preview.innerText(), /推算/)
  await button(page, '取消').click()
  assert.equal(await page.getByTestId('ceiling').innerText(), '82%')
  await button(page, '接入数据').click()
  const fresh = await popup(page, button(page.getByRole('dialog'), /^WattShift/), wattSite)
  await button(fresh, '导出').click()
  await button(fresh, /发送到 PackReplay/).click()
  await button(page, '载入回放').click()
  await button(page, '交回 WattShift').click()
  const inferred = await popup(page, button(page, '发送到 WattShift'), wattSite)
  await inferred.getByText(/串并联数从额定容量推算/).waitFor()
  const plan = await applyInWattShift(inferred, 240, 90)
  assert.equal(plan.pack.inferred, true)
  await receiveInReplay(page, 240)
  await button(page, '接入数据').click()
  assert.match(await page.locator('.source-note').innerText(), /直流参考效率\s*—/)
  await Promise.all([fresh.close(), inferred.close()])
  await ws.evaluate(() => {
    window.open = () => null
  })
  await button(ws, /发送到 PackReplay/).click()
  await ws.getByText(/未能送达/).waitFor()
  assert.equal(
    parseResult(await download(ws, button(ws, /完整计算结果/), 'WattShift-result.json')).study
      .scenario.battery.capacity,
    240,
  )
  await Promise.all([page.close(), ws.close()])
  console.log(
    'Standalone WattShift · cancel preview · inferred pack stays labeled · blocked pop-up file fallback',
  )
}

async function checkFiles() {
  const lab = await context.newPage()
  const ws = await context.newPage()
  const page = await context.newPage()
  await Promise.all([lab.goto(labSite), ws.goto(wattSite), page.goto(packSite)])
  const upload = (target, name, contents) =>
    target.locator('dialog[open] input[type=file]').setInputFiles({
      name,
      mimeType: name.endsWith('.json') ? 'application/json' : 'text/csv',
      buffer: Buffer.from(contents),
    })
  // Use browser downloads, retain original task labels and disable networking during the exchange.
  await context.setOffline(true)
  try {
    await button(page, '交回 WattShift').click()
    const name = 'WattShift-from-PackReplay.json'
    const study = await download(page, button(page, '下载重排 JSON'), name)
    await button(page.getByRole('dialog'), '关闭').click()
    await button(ws, '导入').click()
    await upload(ws, name, study)
    await ws.getByText('预览 PackReplay 调度条件').waitFor()
    await button(ws, '确认应用').click()
    await ws.getByRole('dialog').waitFor({ state: 'hidden' })
    await button(ws, '导出').click()
    const result = await download(ws, button(ws, /完整计算结果/), 'WattShift-result.json')
    assert.deepEqual(parseResult(result), demos[0].replanned)
    await button(page, '接入数据').click()
    await upload(page, 'WattShift-result.json', result)
    await receiveInReplay(page, 108)
    await button(lab, /对照 200S50P/).click()
    const csv = await download(lab, button(lab, '导出 CSV'), 'EnergyStorageLab-pack.csv')
    assert.equal(parsePackCSV(csv).series, 200)
    await button(page, '接入数据').click()
    await upload(page, 'EnergyStorageLab-pack.csv', csv)
    await page
      .getByRole('dialog', { name: '预览 · EnergyStorageLab' })
      .getByText(/200S50P/)
      .waitFor()
    await button(page, '载入回放').click()
    await button(page, '导出实验').click()
    const archive = JSON.parse(
      await download(page, button(page, /完整回放 JSON/), 'PackReplay.json'),
    )
    assert.equal(archive.pack.series, 200)
    assert.equal(archive.input.groups.length, 200)
    assert.equal(archive.plan.study.jobs[0].name, demos[0].plan.study.jobs[0].name)
    console.log('Offline file handoff · native job labels · 200S50P CSV · verified archive')
  } finally {
    await context.setOffline(offline)
    await Promise.all([page.close(), lab.close(), ws.close()])
  }
}

async function checkLegacy() {
  const lab = await context.newPage()
  await lab.goto(site('EnergyStorageLab') + '#wattshift')
  const ws = await popup(lab, button(lab, '发送到 WattShift'), wattSite)
  await ws.getByText('预览 EnergyStorageLab 场景').waitFor()
  await button(ws, '确认应用').click()
  await ws.getByRole('dialog').waitFor({ state: 'hidden' })
  await ws.getByTestId('sync').click()
  const returned = await popup(
    ws,
    button(ws, '发送到实验室'),
    site('EnergyStorageLab') + '#wattshift',
  )
  await returned.locator('.handoff-preview').waitFor()
  await button(returned, '保留当前').click()
  await Promise.all([returned.close(), ws.close(), lab.close()])
  console.log('Legacy EnergyStorageLab ↔ WattShift handoff')
}

try {
  if (!offline) {
    if (local) await serve(context)
    await checkReplan()
    await checkLab()
    await checkStandalone()
    if (base.origin === 'https://7iinny.github.io') await checkLegacy()
  }
  await checkFiles()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
