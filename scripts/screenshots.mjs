// Rebuild the README images from the portable app in a clean browser session.
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'

const gallery = resolve('docs/images')
await mkdir(gallery, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
try {
  for (const lang of ['zh', 'en']) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1100 },
      deviceScaleFactor: 1,
      offline: true,
      reducedMotion: 'reduce',
    })
    const url = pathToFileURL('release/PackReplay.html')
    url.searchParams.set('lang', lang)
    url.searchParams.set('theme', lang === 'en' ? 'dark' : 'light')
    url.searchParams.set('case', 'studio')
    await page.goto(url.href)
    await page.getByTestId('first-limit').waitFor()
    assert.equal(await page.getByTestId('first-limit').innerText(), '01:10:39')
    await page.evaluate(() => document.fonts.ready)
    await page.locator('.chart path.trace').first().waitFor({ state: 'attached' })
    const foundation = await page.locator('.foundation').boundingBox()
    await page.screenshot({
      path: resolve(gallery, 'replay-' + lang + '.png'),
      clip: { x: 0, y: 0, width: 1440, height: Math.ceil(foundation.y + foundation.height + 19) },
      animations: 'disabled',
    })
    if (lang === 'zh') {
      await page.getByRole('link', { name: '对照实验' }).click()
      await page.getByRole('button', { name: /^测量漂移/ }).click()
      await page.getByRole('checkbox', { name: '启用静置校准' }).check()
      await page.getByRole('button', { name: '误差', exact: true }).click()
      await page.getByRole('img', { name: '积分与校准误差' }).waitFor()
      await page.mouse.move(2, 2)
      const lab = await page.locator('.experiment').boundingBox()
      await page.screenshot({
        path: resolve(gallery, 'observer-zh.png'),
        clip: { x: 0, y: lab.y - 18, width: 1440, height: lab.height + 36 },
        animations: 'disabled',
        fullPage: true,
      })
    }
    await page.close()
  }
} finally {
  await browser.close()
}
