import { useEffect, useRef } from 'react'

function buildSvgMask(w, h) {
  const n = Math.min(1, Math.min(w, h) / 760)
  const r = Math.round(38 * n)
  const rx = Math.round(44 * n)
  const disp = Math.round(36 * n)
  const blur = (7 * Math.max(n, 0.6)).toFixed(1)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <filter id="e" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.0035 0.0055" numOctaves="3" seed="21" result="slow"/>
      <feDisplacementMap in="SourceGraphic" in2="slow" scale="${disp}" xChannelSelector="R" yChannelSelector="G" result="shape"/>
      <feGaussianBlur in="shape" stdDeviation="${blur}" result="wash"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="4" seed="8" result="bloomNoise"/>
      <feColorMatrix in="bloomNoise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0" result="bloom"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="13" result="grainNoise"/>
      <feColorMatrix in="grainNoise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0" result="grain"/>
      <feComposite in="wash" in2="bloom" operator="arithmetic" k1="0" k2="1" k3="0.5" k4="-0.25" result="mottled"/>
      <feComposite in="mottled" in2="grain" operator="arithmetic" k1="0" k2="1" k3="0.14" k4="-0.07" result="painted"/>
      <feComponentTransfer in="painted"><feFuncA type="linear" slope="6.5" intercept="-2.6"/></feComponentTransfer>
    </filter>
    <rect x="${r}" y="${r}" width="${w - r * 2}" height="${h - r * 2}" rx="${rx}" fill="#fff" filter="url(#e)"/>
  </svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function FrameMask({ children }) {
  const ref = useRef(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    let prev = ''
    const apply = () => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      const key = `${w}x${h}`
      if (key === prev || !w || !h) return
      prev = key
      const url = buildSvgMask(w, h)
      el.style.maskImage = `url("${url}")`
      el.style.webkitMaskImage = `url("${url}")`
      el.style.maskSize = '100% 100%'
      el.style.webkitMaskSize = '100% 100%'
      el.style.maskRepeat = 'no-repeat'
    }

    const ro = new ResizeObserver(apply)
    ro.observe(el)
    apply()
    return () => ro.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      style={{
        position: 'fixed',
        top:    'clamp(6px,1.8vh,22px)',
        left:   'clamp(6px,1.6vw,28px)',
        right:  'clamp(6px,1.6vw,28px)',
        bottom: 'clamp(6px,1.8vh,22px)',
        overflow: 'hidden',
        borderRadius: 0,
      }}
    >
      {children}
    </div>
  )
}
