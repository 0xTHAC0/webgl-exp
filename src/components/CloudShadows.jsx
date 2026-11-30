import { useEffect, useRef } from 'react'

function makeCloudCanvas(size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.ceil(size * 0.5)
  canvas.style.width = canvas.style.height = `${size}px`
  const ctx = canvas.getContext('2d')
  const pts = []
  const angle = Math.random() * Math.PI
  const rx = 95 + Math.random() * 25
  const ry = 70 + Math.random() * 20
  const n = 14 + Math.floor(Math.random() * 6)
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2
    const r = Math.random() ** 0.6
    const ox = Math.cos(a) * rx * r
    const oy = Math.sin(a) * ry * r
    pts.push([
      150 + ox * Math.cos(angle) - oy * Math.sin(angle),
      150 + ox * Math.sin(angle) + oy * Math.cos(angle),
      (24 + Math.random() * 26) * (1.15 - r * 0.45),
    ])
  }
  const sc = size / 300
  ctx.scale(0.5, 0.5)
  ctx.filter = `blur(${Math.max(2, Math.round(size * 0.012 * 0.5))}px)`
  ctx.fillStyle = 'rgba(4, 16, 12, 0.34)'
  ctx.beginPath()
  for (const [x, y, r] of pts) ctx.arc(x * sc, y * sc, r * sc, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.filter = `blur(${Math.round(size * 0.03 * 0.5)}px)`
  for (let i = 0; i < 6; i++) {
    const [x, y, r] = pts[Math.floor(Math.random() * pts.length)]
    ctx.fillStyle = `rgba(0,0,0,${(0.15 + Math.random() * 0.2).toFixed(2)})`
    ctx.beginPath()
    ctx.arc(x * sc + (Math.random() - 0.5) * r * sc, y * sc + (Math.random() - 0.5) * r * sc, r * sc * 0.7, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvas
}

export function CloudShadows({ opacity = 1 }) {
  const containerRef = useRef(null)
  const cloudsRef    = useRef([])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    el.replaceChildren()
    const maxSide = Math.max(window.innerWidth, window.innerHeight)
    const clouds = [[0.05, 0.1, 15], [0.5, 0.5, 19], [0.78, 0.15, 13]].map(([fx, fy, speed]) => {
      const size = Math.round(maxSide * (0.3 + Math.random() * 0.2))
      const canvas = makeCloudCanvas(size)
      canvas.className = 'cloud-shadow'
      canvas.style.cssText = 'position:absolute;top:0;left:0;will-change:transform;pointer-events:none'
      el.appendChild(canvas)
      return {
        el: canvas,
        W: size,
        x: fx * window.innerWidth - size * 0.3,
        y: fy * window.innerHeight - size * 0.3,
        speed,
        drift: (Math.random() - 0.5) * 0.25,
      }
    })
    cloudsRef.current = clouds

    let raf
    let last = performance.now()
    const tick = (now) => {
      const dt = Math.min(100, now - last) / 1000
      last = now
      for (const c of clouds) {
        c.x += c.speed * dt
        c.y += c.speed * c.drift * dt
        if (c.x > window.innerWidth + 40) {
          c.x = -c.W - 40
          c.y = Math.random() * window.innerHeight - c.W * 0.4
        }
        c.el.style.transform = `translate3d(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px,0)`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div
      ref={containerRef}
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
        opacity,
        transition: 'opacity 1s',
      }}
    />
  )
}
