import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createMeadow } from './meadow/createMeadow'
import { DEFAULT_BLADES, normaliseBlades, normaliseSeed } from './meadow/settings.js'
import { randomSeed, readUrlState, syncUrl, toShareUrl } from './meadow/urlState.js'
import { watchFrameMask } from './meadow/frameMask'
import { startCloudShadows } from './meadow/clouds'
import { Controls } from './components/Controls'
import { BladeTuning } from './components/BladeTuning'

const BLADES_KEY = 'meadow-blades'

// Where the first meadow comes from: a shared link wins, then whatever the last visit left behind, then the default.
function initialState() {
  const url = readUrlState()
  if (url.hasBlades) return url
  try {
    const saved = localStorage.getItem(BLADES_KEY)
    if (saved) return { ...url, blades: normaliseBlades(JSON.parse(saved)) }
  } catch {
    // A stored value that will not parse is simply ignored; the default blade is always valid.
  }
  return url
}

export default function App() {
  const containerRef = useRef(null)
  const fallbackRef = useRef(null)
  const canvasRef = useRef(null)
  const cloudsRef = useRef(null)
  const meadowRef = useRef(null)
  const start = useMemo(initialState, [])
  const [status, setStatus] = useState('loading') // 'loading' | 'live' | 'static'
  const [phase, setPhase] = useState({ index: start.phase ?? 1, locked: start.phase !== null })
  const [mowing, setMowing] = useState(false)
  const [blades, setBlades] = useState(start.blades)
  const [seed, setSeed] = useState(start.seed)
  const bladesRef = useRef(blades)
  bladesRef.current = blades

  useEffect(() => {
    const container = containerRef.current
    const meadow = createMeadow(container, canvasRef.current, {
      framed: true,
      seed: start.seed,
      onPhase: (index, locked) => setPhase({ index, locked }),
    })
    const stopMask = watchFrameMask(container, fallbackRef.current, (mask) => meadow?.setMask(mask))
    if (!meadow) {
      setStatus('static')
      return stopMask
    }
    meadowRef.current = meadow
    meadow.setBlades(bladesRef.current)
    // A link that names a time of day holds it there, so the shared meadow is the one that was shared.
    if (start.phase !== null) meadow.setPhase(start.phase, true)
    setStatus('live')
    const stopClouds = startCloudShadows(cloudsRef.current, container)
    return () => {
      stopClouds()
      stopMask()
      meadow.dispose()
      meadowRef.current = null
    }
  }, [start])

  useEffect(() => {
    meadowRef.current?.setBlades(blades)
    try {
      localStorage.setItem(BLADES_KEY, JSON.stringify(blades))
    } catch {
      // Private browsing can refuse storage; the sliders still work, they just will not be remembered.
    }
  }, [blades])

  // Keep the address bar showing the meadow on screen, so copying it from there works as well as the button does.
  useEffect(() => {
    syncUrl({ seed, phase: phase.locked ? phase.index : null, blades })
  }, [seed, phase, blades])

  const onTool = useCallback((on) => {
    meadowRef.current?.setTool(on)
    setMowing(on)
  }, [])
  const onPhase = useCallback((index, lock) => meadowRef.current?.setPhase(index, lock), [])
  const onSound = useCallback((on) => meadowRef.current?.setSound(on) ?? false, [])
  const onSeed = useCallback((value) => {
    const used = meadowRef.current?.setSeed(value)
    setSeed(used ?? normaliseSeed(value))
  }, [])
  const onShuffle = useCallback(() => onSeed(randomSeed()), [onSeed])

  const shareUrl = toShareUrl({ seed, phase: phase.locked ? phase.index : null, blades })

  const className = ['meadow', 'framed', status === 'live' && 'live', status === 'static' && 'static', mowing && 'mowing']
    .filter(Boolean)
    .join(' ')

  return (
    <main ref={containerRef} className={className} aria-label="Interactive meadow">
      <div ref={fallbackRef} className="fallback" />
      <canvas ref={canvasRef} />
      <div ref={cloudsRef} className="clouds" />
      <a
        className="article-link"
        href="https://0xthac0.github.io/writing/a-grass-blade-in-a-tuft"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Read how Meadow works (opens in a new tab)"
      >
        How it works <span aria-hidden="true">↗</span>
      </a>
      {status === 'live' && (
        <>
          <Controls
            phase={phase}
            onPhase={onPhase}
            mowing={mowing}
            onTool={onTool}
            onSound={onSound}
          />
          <BladeTuning
            settings={blades}
            onChange={setBlades}
            onReset={() => setBlades(DEFAULT_BLADES)}
            seed={seed}
            onSeed={onSeed}
            onShuffle={onShuffle}
            shareUrl={shareUrl}
          />
        </>
      )}
    </main>
  )
}
