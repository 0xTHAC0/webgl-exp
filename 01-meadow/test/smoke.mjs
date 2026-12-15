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
  // A fake camera that plays a moving test pattern, so the camera wind can be exercised without a real one.
  const browser = await chromium.launch({
    args: [...gpuArgs, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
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

  // A preset is just a point in the slider space, so picking one has to move the sliders and mark itself pressed.
  await page.locator('.tuning-blade-preset', { hasText: 'Wheat' }).click()
  const presetValue = await page.locator('.tuning-row output').first().textContent()
  const pressed = await page.locator('.tuning-blade-preset[aria-pressed="true"]').textContent()
  check('a preset moves the sliders', presetValue !== reset, `${reset} -> ${presetValue}`)
  check('the chosen preset shows as pressed', pressed === 'Wheat', String(pressed))
  await page.locator('.tuning-blade-preset', { hasText: 'Original' }).click()

  // The address bar has to follow the meadow on screen, because that is what a shared link is.
  await page.locator('.tuning-seed input').fill('spring')
  await page.locator('.tuning-seed-go').click()
  await page.waitForTimeout(400)
  const seeded = new URL(page.url())
  check('growing a named seed puts it in the URL', seeded.searchParams.has('seed'), seeded.search)

  await page.locator('.tuning-seed-shuffle').click()
  await page.waitForTimeout(400)
  const shuffled = new URL(page.url())
  check('shuffle grows a different meadow', shuffled.searchParams.get('seed') !== seeded.searchParams.get('seed'),
    `${seeded.searchParams.get('seed')} -> ${shuffled.searchParams.get('seed')}`)

  const shareLabel = await page.locator('.tuning-share').textContent()
  check('the share button is offered', /copy link/i.test(shareLabel), String(shareLabel))
  await page.locator('.tuning-toggle').click()

  // Reopening a shared link has to reproduce it exactly, which is the whole point of putting it in the URL.
  const shared = `${url.replace(/\/$/, '')}/?seed=spring&phase=golden-hour&c=1.2&f=4`
  const second = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const sharedErrors = []
  second.on('pageerror', (e) => sharedErrors.push(String(e)))
  await second.goto(shared, { waitUntil: 'load' })
  await second.waitForSelector('main.meadow.live', { timeout: 15000 })
  await second.waitForTimeout(1200)
  await second.locator('.tuning-toggle').click()
  const values = await second.locator('.tuning-row output').allTextContents()
  check('a shared link loads without errors', sharedErrors.length === 0, sharedErrors.join(' | '))
  check('a shared link restores its blade settings', values[0] === '4.00' && values[3] === '1.20', values.join(' '))
  const sharedSeed = new URL(second.url()).searchParams.get('seed')
  check('a shared word seed resolves to a number', /^\d+$/.test(String(sharedSeed)), String(sharedSeed))

  await second.close()

  // Camera: it now starts itself, so the thing to check is that it did, that the preview shows what it sees,
  // that the movement reaches the wind, and that the one button in the bar walks round its three states.
  const cam = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const camErrors = []
  cam.on('pageerror', (e) => camErrors.push(String(e)))
  await cam.context().grantPermissions(['camera'], { origin: url.replace(/\/$/, '') })
  // Block the gesture model so the run is deterministic and offline; the fallback to motion is what we assert.
  await cam.route('**/cdn.jsdelivr.net/**', (r) => r.abort())
  await cam.route('**/storage.googleapis.com/**', (r) => r.abort())
  await cam.goto(`${url.replace(/\/$/, '')}/?debug`, { waitUntil: 'load' })
  await cam.waitForSelector('main.meadow.live', { timeout: 15000 })

  await cam.waitForSelector('.tool-camera.live', { timeout: 20000 })
  check('the camera starts itself', true)
  check('an unreachable hand reader falls back to motion wind',
    await cam.locator('.tool-camera[aria-label="Camera: motion"]').count() === 1)

  const feed = await cam.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 1200))
    const video = document.querySelector('.camera-hud-preview video')
    return { found: !!video, w: video?.videoWidth ?? 0, playing: !!video && !video.paused }
  })
  check('the camera is delivering frames', feed.w > 0 && feed.playing, JSON.stringify(feed))

  // The point of the feature: movement has to reach the wind. The fake device plays a moving pattern.
  const motion = await cam.evaluate(async () => {
    const peak = { energy: 0, gust: 0, present: false, driving: false }
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100))
      const m = window.__meadow.stats().motion
      peak.energy = Math.max(peak.energy, m.energy)
      peak.gust = Math.max(peak.gust, m.gust)
      peak.present ||= m.present
      peak.driving ||= m.driving
    }
    return peak
  })
  check('the engine sees the movement', motion.present && motion.driving, JSON.stringify(motion))
  check('the movement raises a gust', motion.gust > 0.05,
    `gust ${motion.gust.toFixed(3)}, energy ${motion.energy.toFixed(3)}`)
  check('the fallback is not an uncaught error', camErrors.length === 0, camErrors.join(' | '))

  check('the preview is visible without opening anything',
    await cam.locator('.camera-hud-preview video').count() === 1)
  check('the debug overlay reports the camera', (await cam.locator('.debug').textContent()).includes('camera'))

  // One button, walking round: motion -> off.
  await cam.locator('.tool-camera').click()
  await cam.waitForTimeout(400)
  check('the button switches the camera off', await cam.locator('.tool-camera.live').count() === 0)
  const released = await cam.evaluate(() => document.querySelectorAll('.camera-hud-preview video').length === 0)
  check('switching it off releases the camera', released)

  // Keyboard control, on the same ?debug page: the arrow keys have to move the engine's pointer, space has to
  // press it, and escape has to let go. This is the whole interaction for anyone not using a mouse.
  await cam.locator('.tuning-toggle').click() // close the panel so nothing in it has focus
  await cam.locator('body').press('Tab') // somebody arriving on the keyboard, not having touched a pointer
  await cam.waitForTimeout(700)
  await cam.keyboard.down('ArrowRight')
  await cam.waitForTimeout(500)
  const moved = await cam.evaluate(() => window.__meadow.stats().keyboard)
  await cam.keyboard.up('ArrowRight')
  check('the arrow keys move the cursor', moved.on && moved.x > 0.05, JSON.stringify(moved))

  await cam.keyboard.down('Space')
  await cam.waitForTimeout(250)
  const held = await cam.evaluate(() => window.__meadow.stats().keyboard.down)
  await cam.keyboard.up('Space')
  check('space presses the cursor', held === true, String(held))

  await cam.waitForTimeout(600)
  const driving = await cam.evaluate(() => window.__meadow.stats().keyboard.driving)
  check('the keyboard is driving the meadow', driving === true, String(driving))
  check('the keyboard hint is shown', await cam.locator('.keys.on').count() === 1)

  await cam.keyboard.press('Escape')
  await cam.waitForTimeout(250)
  const letGo = await cam.evaluate(() => window.__meadow.stats().keyboard)
  check('escape lets go', letGo.on === false && letGo.down === false, JSON.stringify(letGo))
  check('keyboard control raised no errors', camErrors.length === 0, camErrors.join(' | '))

  // The poster: a real PNG, bigger than the screen, and the meadow must look the same afterwards.
  const ratioBefore = await cam.evaluate(() => window.__meadow.stats().pixelRatio)
  const poster = await cam.evaluate(() => window.__meadow.poster(2))
  const ratioAfter = await cam.evaluate(() => window.__meadow.stats().pixelRatio)
  check('the poster is a PNG data URL', poster.startsWith('data:image/png;base64,'), poster.slice(0, 32))
  check('the poster has real content in it', poster.length > 100000, `${Math.round(poster.length / 1024)} kB`)
  check('the pixel ratio is put back afterwards', ratioBefore === ratioAfter, `${ratioBefore} -> ${ratioAfter}`)
  const size = await cam.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.width, h: img.height })
    img.onerror = () => resolve({ w: 0, h: 0 })
    img.src = url
  }), poster)
  check('the poster is larger than the window', size.w > 1280, JSON.stringify(size))

  // Tools: each one has to be reachable, report itself to the engine, and put itself away on escape.
  check('every tool has a button, plus the camera', await cam.locator('.tool button').count() === 4)
  for (const [selector, name] of [['.tool-scythe', 'scythe'], ['.tool-gust', 'gust'], ['.tool-water', 'water']]) {
    await cam.locator(selector).click()
    const picked = await cam.evaluate(() => window.__meadow.stats().tool.name)
    check(`picking up the ${name}`, picked === name, picked)
  }

  // The watering can has to actually reach the cut field, not just light its button up.
  await cam.mouse.move(600, 400)
  await cam.mouse.down()
  await cam.waitForTimeout(500)
  const soaking = await cam.evaluate(() => window.__meadow.stats().tool.water)
  await cam.mouse.up()
  check('watering reaches the field', soaking > 0.3, `water ${soaking.toFixed(2)}`)

  await cam.keyboard.press('Escape')
  await cam.waitForTimeout(900) // the soak eases away rather than snapping off
  const empty = await cam.evaluate(() => window.__meadow.stats().tool)
  check('escape puts the tool away and the soak dries out', empty.name === 'hand' && empty.water < 0.01,
    JSON.stringify(empty))

  // The panel has been opened and closed above, so open it again before looking inside.
  if (await cam.locator('.tuning-panel').count() === 0) await cam.locator('.tuning-toggle').click()
  check('the poster button is offered', await cam.locator('.tuning-poster').count() === 1)
  await cam.close()

  // Seasons: the look has to actually change, and summer has to still be the meadow that shipped.
  {
    const read = async (query) => {
      const p = await browser.newPage({ viewport: { width: 1000, height: 650 } })
      await p.goto(`${url.replace(/\/$/, '')}/?debug&phase=midday&seed=7${query}`, { waitUntil: 'load' })
      await p.waitForSelector('main.meadow.live', { timeout: 15000 })
      await p.waitForTimeout(2200)
      const out = await p.evaluate(() => ({ season: window.__meadow.stats().season, flowers: window.__meadow.stats().flowers }))
      await p.close()
      return out
    }
    const summer = await read('')
    const autumn = await read('&season=autumn')
    const winter = await read('&season=winter')
    const spring = await read('&season=spring')

    check('summer is the default and nothing is dried', summer.season.name === 'summer' && summer.season.dry === 0,
      JSON.stringify(summer))
    check('autumn dries the grass', autumn.season.dry > 0.4, `dry ${autumn.season.dry}`)
    check('autumn thins the flowers', autumn.flowers < summer.flowers * 0.75,
      `${summer.flowers} -> ${autumn.flowers}`)
    check('winter nearly empties the meadow of flowers', winter.flowers < summer.flowers * 0.25,
      `${summer.flowers} -> ${winter.flowers}`)
    check('spring brings more flowers than summer', spring.flowers > summer.flowers,
      `${summer.flowers} -> ${spring.flowers}`)
  }

  // Moths are the one critter that is only out after dark, so the pair of readings is the behaviour itself.
  {
    const counts = {}
    for (const when of ['midday', 'night']) {
      const p = await browser.newPage({ viewport: { width: 1100, height: 700 } })
      await p.goto(`${url.replace(/\/$/, '')}/?debug&phase=${when}&seed=7`, { waitUntil: 'load' })
      await p.waitForSelector('main.meadow.live', { timeout: 15000 })
      await p.waitForTimeout(2500)
      counts[when] = await p.evaluate(() => window.__meadow.stats().crittersAbroad)
      await p.close()
    }
    check('moths are out at night', counts.night[4] > 0, `night ${JSON.stringify(counts.night)}`)
    check('moths are not out at midday', counts.midday[4] === 0, `midday ${JSON.stringify(counts.midday)}`)
    check('the day critters are out at midday', counts.midday[0] > 0 && counts.midday[3] > 0,
      JSON.stringify(counts.midday))
    check('the day critters have turned in at night', counts.night[0] === 0 && counts.night[3] === 0,
      JSON.stringify(counts.night))
    check('fireflies are lit at night and dark by day', counts.night[2] > 0 && counts.midday[2] === 0,
      `night ${counts.night[2]}, midday ${counts.midday[2]}`)
  }

  // An arbitrary seed has to grow a meadow that is actually drawn — the layout loop can place nothing at all if a
  // seed interacts badly with the frame mask, and that failure is invisible to every check above.
  for (const seedValue of ['1', '2', '4294967295', 'autumn']) {
    const p = await browser.newPage({ viewport: { width: 900, height: 600 } })
    const seedErrors = []
    p.on('pageerror', (e) => seedErrors.push(String(e)))
    await p.goto(`${url.replace(/\/$/, '')}/?seed=${seedValue}`, { waitUntil: 'load' })
    await p.waitForSelector('main.meadow.live', { timeout: 15000 })
    await p.waitForTimeout(1500)
    const frame = await p.screenshot({ type: 'png' })
    check(`seed "${seedValue}" grows a drawn meadow`, seedErrors.length === 0 && frame.length > 20000,
      `${seedErrors.join(' | ') || `${frame.length} bytes`}`)
    await p.close()
  }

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
