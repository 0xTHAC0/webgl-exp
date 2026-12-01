// Soft cloud shadows drifting over the page. They're plain canvases moved with CSS transforms; the engine fades the
// layer through the `--cloud` custom property as the day turns.

const RESOLUTION = 0.5

// A cloud is a cluster of overlapping circles in a rotated ellipse.
function cloudShape() {
  const puffs = []
  const tilt = Math.random() * Math.PI
  const rx = 95 + Math.random() * 25
  const ry = 70 + Math.random() * 20
  const count = 14 + Math.floor(Math.random() * 6)
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2
    const r = Math.random() ** 0.6
    const ox = Math.cos(a) * rx * r
    const oy = Math.sin(a) * ry * r
    puffs.push([
      150 + ox * Math.cos(tilt) - oy * Math.sin(tilt),
      150 + ox * Math.sin(tilt) + oy * Math.cos(tilt),
      (24 + Math.random() * 26) * (1.15 - r * 0.45),
    ])
  }
  return puffs
}

function cloudCanvas(size) {
  const puffs = cloudShape()
  const scale = size / 300
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.ceil(size * RESOLUTION)
  canvas.style.width = canvas.style.height = `${size}px`
  const ctx = canvas.getContext('2d')
  ctx.scale(RESOLUTION, RESOLUTION)
  ctx.filter = `blur(${Math.max(2, Math.round(size * 0.012 * RESOLUTION))}px)`
  ctx.fillStyle = 'rgba(4, 16, 12, 0.34)'
  ctx.beginPath()
  for (const [x, y, r] of puffs) {
    ctx.moveTo(x * scale + r * scale, y * scale)
    ctx.arc(x * scale, y * scale, r * scale, 0, Math.PI * 2)
  }
  ctx.fill()
  // thin it out in places, so it doesn't read as one flat blot
  ctx.globalCompositeOperation = 'destination-out'
  ctx.filter = `blur(${Math.round(size * 0.03 * RESOLUTION)}px)`
  for (let i = 0; i < 6; i++) {
    const [x, y, r] = puffs[Math.floor(Math.random() * puffs.length)]
    ctx.fillStyle = `rgba(0,0,0,${(0.15 + Math.random() * 0.2).toFixed(2)})`
    ctx.beginPath()
    ctx.arc(x * scale + (Math.random() - 0.5) * r * scale, y * scale + (Math.random() - 0.5) * r * scale, r * scale * 0.7, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvas
}

/** Start clouds drifting in `layer`, sized to `container`. Returns a function that stops them. */
export function startCloudShadows(layer, container) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let clouds = []
  const place = () => {
    for (const c of clouds) c.el.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0)`
  }
  const build = () => {
    layer.replaceChildren()
    const largest = Math.max(container.clientWidth, container.clientHeight)
    clouds = [[0.05, 0.1, 15], [0.5, 0.5, 19], [0.78, 0.15, 13]].map(([fx, fy, speed]) => {
      const size = Math.round(largest * (0.3 + Math.random() * 0.2))
      const el = cloudCanvas(size)
      el.className = 'cloud-shadow'
      layer.appendChild(el)
      return {
        el,
        size,
        x: fx * innerWidth - size * 0.3,
        y: fy * innerHeight - size * 0.3,
        speed,
        drift: (Math.random() - 0.5) * 0.25,
      }
    })
    place()
  }
  let last = performance.now()
  let frameId = 0
  const tick = (now) => {
    frameId = requestAnimationFrame(tick)
    const dt = Math.min(100, now - last) / 1000
    last = now
    if (reducedMotion.matches || document.hidden) return
    for (const c of clouds) {
      c.x += c.speed * dt
      c.y += c.speed * c.drift * dt
      if (c.x > innerWidth + 40) {
        c.x = -c.size - 40
        c.y = Math.random() * innerHeight - c.size * 0.4
      }
    }
    place()
  }
  build()
  frameId = requestAnimationFrame(tick)
  let resizeTimer = 0
  const onResize = () => {
    clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(build, 200)
  }
  window.addEventListener('resize', onResize)
  return () => {
    cancelAnimationFrame(frameId)
    clearTimeout(resizeTimer)
    window.removeEventListener('resize', onResize)
    layer.replaceChildren()
  }
}
