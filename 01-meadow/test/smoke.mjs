// Headless smoke test: build the app, serve dist, open it in Chromium with a real GPU backend, and fail on anything
// the unit tests cannot see — a shader that will not compile, a WebGL context that never arrives, an uncaught
// exception, a canvas that stays empty. Run with `npm run test:browser`.
//
// It is a plain script rather than a vitest file so the fast unit suite stays hermetic and offline.

import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist')
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.mp3': 'audio/mpeg',
}

const checks = []
const check = (name, ok, detail = '') => {
  checks.push({ name, ok, detail })
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`)
}

function serve() {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
    const file = join(DIST, path === '/' ? 'index.html' : path)
    try {
      const body = await readFile(file)
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' })
      res.end(body)
    } catch {
      res.writeHead(404).end('not found')
    }
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

const run = async () => {
  const server = await serve()
  const url = `http://127.0.0.1:${server.address().port}/`

  // Metal on macOS; on a CI runner with no GPU, SwiftShader. Either way a real GL implementation, not a stub.
  const gpuArgs = process.platform === 'darwin'
    ? ['--use-angle=metal', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  const browser = await chromium.launch({ args: gpuArgs })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })

  const errors = []
  const shaderErrors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    const text = m.text()
    if (/shader|glsl|compile|link|webgl/i.test(text) && m.type() === 'error') shaderErrors.push(text)
  })
  // Favicon and the optional scythe sample are allowed to be missing; nothing else is.
  const missing = []
  page.on('response', (r) => {
    if (r.status() === 404 && !/favicon|scythe-draw/.test(r.url())) missing.push(r.url())
  })

  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('canvas', { timeout: 15000 })
  // Let the scene build, run its first frames and settle.
  await page.waitForTimeout(2500)

  check('no uncaught page errors', errors.length === 0, errors.join(' | '))
  check('no shader compile or link errors', shaderErrors.length === 0, shaderErrors.join(' | '))
  check('no unexpected 404s', missing.length === 0, missing.join(' | '))

  const live = await page.evaluate(() => document.querySelector('main.meadow')?.classList.contains('live'))
  check('the meadow reports a live WebGL context', live === true, `live=${live}`)

  const canvas = await page.evaluate(() => {
    const el = document.querySelector('canvas')
    return el ? { w: el.width, h: el.height } : null
  })
  check('the canvas is sized', !!canvas && canvas.w > 0 && canvas.h > 0, JSON.stringify(canvas))

  check('the controls rendered', await page.locator('.controls button').count() > 0)

  // The tuning panel starts collapsed, so open it before counting what is inside.
  await page.locator('.tuning-toggle').click()
  const sliders = page.locator('.tuning-panel input[type=range]')
  check('the blade tuning panel opens with its sliders', await sliders.count() >= 5, `${await sliders.count()} sliders`)

  const before = await page.locator('.tuning-row output').first().textContent()
  await sliders.first().fill('5')
  const after = await page.locator('.tuning-row output').first().textContent()
  check('a slider changes its uniform', before !== after, `${before} -> ${after}`)

  await page.locator('.tuning-reset').click()
  const reset = await page.locator('.tuning-row output').first().textContent()
  check('reset restores the default blade', reset === before, `${after} -> ${reset}`)
  await page.locator('.tuning-toggle').click()

  // A frame that is one flat colour means nothing was drawn, whatever the console says.
  const shot = await page.screenshot({ type: 'png' })
  const variety = await page.evaluate(async (bytes) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
    const bitmap = await createImageBitmap(blob)
    const c = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = c.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, c.width, c.height)
    const seen = new Set()
    for (let i = 0; i < data.length; i += 4 * 97) {
      seen.add((data[i] >> 3 << 10) | (data[i + 1] >> 3 << 5) | (data[i + 2] >> 3))
    }
    return seen.size
  }, [...shot])
  check('the frame has real image content', variety > 50, `${variety} distinct colours sampled`)

  await browser.close()
  server.close()

  const failed = checks.filter((c) => !c.ok)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  if (failed.length) process.exit(1)
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
