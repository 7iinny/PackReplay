// node tests/learning.mjs [site URL or file URL] · Playwright + Node 24
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'

const location = process.argv[2] ?? 'release/PackReplay.html'
const url = /^(https?|file):/i.test(location) ? new URL(location) : pathToFileURL(location)
url.searchParams.set('case', 'studio')
url.searchParams.set('lang', 'zh')
url.searchParams.delete('plan')
url.hash = 'experiments'
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
const context = await browser.newContext({
  locale: 'zh-CN',
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 980 },
})
const page = await context.newPage()
page.setDefaultTimeout(10_000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const role = (kind, name) => page.getByRole(kind, { name, exact: typeof name === 'string' })
const button = (name) => role('button', name)
const slider = (name) => role('slider', name)
const visible = async (value) => page.getByText(value, { exact: true }).first().waitFor()
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)

async function archive(name, trial) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(name).click()])
  try {
    assert.equal(download.suggestedFilename(), 'PackReplay-' + trial + '.json')
    const data = JSON.parse(await readFile(await download.path(), 'utf8'))
    assert.equal(data.kind, 'PackReplay-experiment')
    assert.equal(data.version, 1)
    assert.equal(data.experiment, trial)
    assert.equal(data.input.hours.length, 24)
    return data
  } finally {
    await download.delete()
  }
}

async function exercises(english) {
  const t = (zh, en) => (english ? en : zh)
  const save = (trial) => archive(t('保存实验数据', 'Save data'), trial)
  const tabs = [
    t(/^同均值对照/, /^Equal means/),
    t(/^随机离散/, /^Variation/),
    t(/^均衡策略/, /^Balancing/),
    t(/^测量漂移/, /^Sensor drift/),
  ]
  const openLab = async (i) => {
    await button(tabs[i]).click()
    assert.equal(await button(tabs[i]).getAttribute('aria-pressed'), 'true')
  }
  const reset = () => button(t('重置样例', 'Reset sample')).click()
  const experiments = () => role('link', t('对照实验', 'Experiments')).click()
  const guide = () => button(t('实验说明与复算', 'Guide & checks')).click()

  await reset()
  await openLab(0)
  await visible('4.320 kWh')
  const pair = (await save('mean')).values
  for (const [i, record] of pair.entries()) {
    assert.equal(record.groups.length, 100)
    near(
      record.groups.reduce((sum, g) => sum + g.capacityAh, 0),
      28500,
    )
    near(Math.min(...record.groups.map((g) => g.capacityAh)), i ? 270 : 285)
    near(record.window.usableKWh, i ? 77.76 : 82.08)
    const label = i ? 'B' : 'A'
    const first = i ? '01:10:39' : '01:35:20'
    await visible(first)
    assert.equal(Math.round(record.firstLimit.minute * 60), i ? 4239 : 5720)
    await button(t('载入 ', 'Replay ') + label).click()
    await page.getByTestId('first-limit').waitFor()
    assert.equal(await page.getByTestId('first-limit').textContent(), first)
    await experiments()
  }

  await reset()
  await openLab(1)
  await visible('86.74%')
  await visible('82.140 kWh')
  const initial = (await save('random')).values
  assert.equal(initial.failures, 437)
  near(initial.exactFailureRate, 1 - 0.98 ** 100)
  await button(t(/^更换种子/, /^Change seed/)).click()
  const seed = (await save('random')).values
  assert.equal(seed.seed, 2027)
  assert.notEqual(seed.medianKWh, initial.medianKWh)
  await slider(t('均匀分布半宽', 'Uniform half-width')).press('Home')
  await slider(t('要求达到的名义窗口比例', 'Required share of nominal window')).press('End')
  await slider(t('模拟电池包数', 'Trial count')).fill('1000')
  const fixed = (await save('random')).values
  assert.deepEqual([fixed.trials, fixed.spread, fixed.target, fixed.failures], [1000, 0, 1, 0])
  near(fixed.p95KWh, 86.4)
  await visible('0.00%')
  await visible('86.400 kWh')

  await reset()
  await openLab(2)
  await visible('10.800 Wh')
  await visible('1.080 Wh')
  const balance = await save('balance')
  assert.equal(balance.group, 'G17')
  assert.deepEqual(
    balance.values.map((row) => row.mode),
    ['none', 'passive', 'active'],
  )
  for (const [i, row] of balance.values.entries()) {
    near(row.drawnWh - row.receivedWh, row.lossWh)
    near(row.beforeWh - row.afterWh, row.lossWh)
    near(row.lossWh, [0, 10.8, 1.08][i])
    near(row.chargeHeadroomKWh, i ? 64.26 : 63.18)
  }
  const boost = slider(t('初始 SOC 增量', 'Initial SOC offset'))
  await boost.press('Home')
  const same = (await save('balance')).values
  assert.ok(same.every((row) => row.lossWh === 0))
  await boost.fill('15')
  await slider(t('停置时间', 'Rest period')).fill('2')
  await slider(t('各组端口限流', 'Current per port')).fill('4')
  await slider(t('主动转移效率', 'Transfer efficiency')).fill('80')
  const active = (await save('balance')).values[2]
  near(active.drawnWh, 28.8)
  near(active.receivedWh, 23.04)
  near(active.lossWh, 5.76)
  near(active.chargeHeadroomKWh, 66.06)
  await visible('5.760 Wh')
  await role('row', t(/^主动均衡/, /^Active/))
    .getByRole('button')
    .click()
  await page.getByTestId('first-limit').waitFor()
  await experiments()
  const applied = await save('balance')
  assert.equal(applied.settings.boost, 0)
  assert.deepEqual(applied.input.groups, active.groups)

  await reset()
  await openLab(3)
  const original = await save('drift')
  assert.equal(original.group, 'G17')
  assert.equal(original.values.length, 25)
  near(original.values[24].error, 2.4 / 270)
  assert.match(await page.getByRole('main').innerText(), /10\.889%/)
  const correct = role('checkbox', t('启用静置校准', 'Enable rest correction'))
  const metric = page.getByText(t('校准后 RMSE', 'Corrected RMSE'), { exact: true })
  assert.equal(await correct.isChecked(), false)
  assert.equal(await metric.count(), 0)
  await correct.check()
  await metric.waitFor()
  await visible('0.5292 pp')
  await visible('0.1241 pp')
  const observed = (await save('drift')).values
  assert.equal(observed.calibrationHours.length, 16)
  assert.equal(observed.calibrationHours[0], 3)
  assert.equal(observed.points[2].restVoltageV, null)
  near(observed.rawRmse, 0.005292107468975682)
  near(observed.correctedRmse, 0.001241399287001808)
  near(observed.estimatedBiasA, 0.09871945276813349)
  const graph = role('img', t('真实与偏置估计 SOC', 'True and biased SOC'))
  assert.equal(await graph.locator('circle').count(), 16)
  await button(t('误差', 'Error')).click()
  const errorGraph = role('img', t('积分与校准误差', 'Raw and corrected errors'))
  assert.equal(await errorGraph.locator('circle').count(), 16)
  assert.match(await page.getByRole('main').innerText(), /\+0\.1111 pp.*-0\.2694 pp/)
  await button('SOC').click()
  await graph.waitFor()
  await button(t(/^更换种子/, /^Change seed/)).click()
  const reseeded = (await save('drift')).values
  assert.equal(reseeded.seed, 2027)
  assert.notEqual(reseeded.points[3].restVoltageV, observed.points[3].restVoltageV)
  near(reseeded.rawRmse, observed.rawRmse)
  await slider(t('电压噪声标准差', 'Voltage noise SD')).press('Home')
  const ideal = (await save('drift')).values
  near(ideal.estimatedBiasA, 0.1)
  near(ideal.correctedRmse, 0.00016905017206946812)
  await correct.uncheck()
  assert.equal(await metric.count(), 0)
  assert.deepEqual((await save('drift')).values, original.values)
  const bias = slider(t('电流零点偏差', 'Current bias'))
  await bias.fill('-0.1')
  await role('combobox', t('选择串联组', 'Select series group')).selectOption({ label: 'G01' })
  const changed = await save('drift')
  assert.equal(changed.group, 'G01')
  near(changed.values[24].error, -0.008)
  near(changed.values[24].estimatedSoc, 0.092)
  assert.match(await page.getByRole('main').innerText(), /9\.200%/)
  await bias.fill('0')
  assert.ok((await save('drift')).values.every((row) => row.estimatedSoc === row.trueSoc))

  await guide()
  await role('heading', t('课程实验', 'Course labs')).waitFor()
  const curriculum = role(
    'link',
    t('浙江大学 2026 级培养方案', '2026 Zhejiang University curriculum'),
  )
  assert.equal(
    await curriculum.getAttribute('href'),
    'https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm',
  )
  const text = await page.getByRole('main').innerText()
  if (!english)
    for (const course of [
      '微积分（甲）Ⅰ',
      'Python程序设计',
      '储能原理',
      '电工电子学及实验',
      '概率论与数理统计',
      '科研训练基础',
      '电化学储能基础',
      '电力储能技术',
      '微机原理与工业物联网',
      '计算方法',
      '储能实验',
      '能源工程伦理与管理',
    ])
      assert.ok(text.includes(course), course)
  const tasks = button(t('进入实验', 'Try it'))
  assert.equal(await tasks.count(), 6)
  await page.getByText(t('Python 独立核验', 'Independent Python check'), { exact: true }).click()
  await visible('python examples/check_replay.py PackReplay.json')
  for (let i = 0; i < tabs.length; i++) {
    await tasks.nth(i + 1).click()
    await button(tabs[i]).waitFor()
    assert.equal(await button(tabs[i]).getAttribute('aria-pressed'), 'true')
    await guide()
  }
  await tasks.nth(5).click()
  await role('heading', t('逐时账本', 'Ledger')).first().waitFor()
  await role('link', t('实验手册', 'Guide')).click()
  await tasks.first().click()
  await page.getByTestId('first-limit').waitFor()
  assert.equal(await page.getByTestId('first-limit').textContent(), '01:10:39')
  await experiments()
}

try {
  await page.goto(url.href)
  await exercises(false)
  await button('EN · Switch to English').click()
  await role('heading', 'Experiments').waitFor()
  await exercises(true)
  assert.deepEqual(errors, [])
  console.log('PASS · Four labs, parameter changes, downloads, replay and course links in zh/en')
} finally {
  await context.close()
  await browser.close()
}
