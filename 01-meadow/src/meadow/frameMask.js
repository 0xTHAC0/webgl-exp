// The meadow's watercolour frame: a rounded rectangle pushed out of true by slow noise, softened, mottled and
// grained, then thresholded back into a painted edge. The same image masks the static fallback (as CSS) and is
// handed to the engine as a canvas, whose alpha decides where plants grow.

function maskSvg(width, height) {
  const n = Math.min(1, Math.min(width, height) / 760)
  const inset = Math.round(38 * n)
  const corner = Math.round(44 * n)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <filter id="e" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.0035 0.0055" numOctaves="3" seed="21" result="slow"/>
        <feDisplacementMap in="SourceGraphic" in2="slow" scale="${Math.round(36 * n)}" xChannelSelector="R" yChannelSelector="G" result="shape"/>
        <feGaussianBlur in="shape" stdDeviation="${(7 * Math.max(n, 0.6)).toFixed(1)}" result="wash"/>
        <feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="4" seed="8" result="bloomNoise"/>
        <feColorMatrix in="bloomNoise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0" result="bloom"/>
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="13" result="grainNoise"/>
        <feColorMatrix in="grainNoise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0" result="grain"/>
        <feComposite in="wash" in2="bloom" operator="arithmetic" k1="0" k2="1" k3="0.5" k4="-0.25" result="mottled"/>
        <feComposite in="mottled" in2="grain" operator="arithmetic" k1="0" k2="1" k3="0.14" k4="-0.07" result="painted"/>
        <feComponentTransfer in="painted"><feFuncA type="linear" slope="6.5" intercept="-2.6"/></feComponentTransfer>
      </filter>
      <rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="${corner}" fill="#fff" filter="url(#e)"/>
    </svg>`
}

const dataUrl = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`

/**
 * Keep a frame mask sized to `container`: applied to `fallback` as a CSS mask, and passed to `onMask` as a canvas.
 * Returns a function that stops watching.
 */
export function watchFrameMask(container, fallback, onMask) {
  let current = ''
  let timer = 0
  const update = async () => {
    const width = Math.round(container.clientWidth)
    const height = Math.round(container.clientHeight)
    const key = `${width}x${height}`
    if (!width || !height || key === current) return
    current = key
    const url = dataUrl(maskSvg(width, height))
    fallback.style.maskImage = `url("${url}")`
    fallback.style.setProperty('-webkit-mask-image', `url("${url}")`)
    const image = new Image()
    image.src = url
    try {
      await image.decode()
    } catch {
      return
    }
    if (key !== current) return
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, width, height)
    onMask(canvas)
  }
  const observer = new ResizeObserver(() => {
    clearTimeout(timer)
    timer = window.setTimeout(update, 180)
  })
  observer.observe(container)
  update()
  return () => {
    clearTimeout(timer)
    observer.disconnect()
    current = 'stopped'
  }
}
