import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createMeadow } from './meadow/createMeadow'
import { DEFAULT_BLADES, PHASES, normaliseBlades, normaliseSeed } from './meadow/settings.js'
import { randomSeed, readUrlState, syncUrl, toShareUrl } from './meadow/urlState.js'
import { startMotionCamera } from './meadow/camera.js'
import { startKeyboardPointer } from './meadow/keyboardPointer.js'
import { watchFrameMask } from './meadow/frameMask'
import { startCloudShadows } from './meadow/clouds'
import { Controls } from './components/Controls'
import { BladeTuning } from './components/BladeTuning'
import { DebugOverlay } from './components/DebugOverlay'

const BLADES_KEY = 'meadow-blades'

// ?debug turns on the engine readout and puts the meadow on window.__meadow for poking at from a console.
const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')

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
  const [tool, setTool] = useState('hand')
  const [blades, setBlades] = useState(start.blades)
  const [seed, setSeed] = useState(start.seed)
  const [cameraState, setCameraState] = useState('off') // 'off' | 'starting' | 'on' | 'denied' | 'unavailable'
  const [keyHint, setKeyHint] = useState(false)
  const cameraRef = useRef(null)
  const previewRef = useRef(null)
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
    if (DEBUG) window.__meadow = meadow
    setStatus('live')
    const stopClouds = startCloudShadows(cloudsRef.current, container)
    return () => {
      stopClouds()
      stopMask()
      meadow.dispose()
      meadowRef.current = null
      if (DEBUG) delete window.__meadow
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

  const onTool = useCallback((next) => {
    setTool(meadowRef.current?.setTool(next) ?? 'hand')
  }, [])
  const onPhase = useCallback((index, lock) => meadowRef.current?.setPhase(index, lock), [])
  const onSound = useCallback((on) => meadowRef.current?.setSound(on) ?? false, [])
  const onSeed = useCallback((value) => {
    const used = meadowRef.current?.setSeed(value)
    setSeed(used ?? normaliseSeed(value))
  }, [])
  const onShuffle = useCallback(() => onSeed(randomSeed()), [onSeed])
  const readStats = useCallback(() => meadowRef.current?.stats() ?? null, [])

  // Save the meadow as it stands. The name carries the seed and the time of day, so the picture says which
  // meadow it was and the link in the address bar brings that meadow back.
  const onPoster = useCallback(() => {
    const url = meadowRef.current?.poster(2)
    if (!url) return
    const when = PHASES[meadowRef.current.stats().phase.index]?.name.replace(/\s+/g, '-') ?? 'meadow'
    const link = document.createElement('a')
    link.href = url
    link.download = `meadow-${meadowRef.current.getSeed()}-${when}.png`
    link.click()
  }, [])

  // The camera is opt-in, off by default, and released the moment it is switched off or the page goes away.
  const onCamera = useCallback(async (wanted) => {
    if (!wanted) {
      cameraRef.current?.stop()
      cameraRef.current = null
      meadowRef.current?.setMotion(null)
      setCameraState('off')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) return setCameraState('unavailable')
    setCameraState('starting')
    try {
      cameraRef.current = await startMotionCamera((sample) => meadowRef.current?.setMotion(sample))
      setCameraState('on')
    } catch (error) {
      cameraRef.current = null
      setCameraState(error?.name === 'NotAllowedError' ? 'denied' : 'unavailable')
    }
  }, [])

  // Show the viewer what the camera sees, so it is obvious what the meadow is reacting to.
  useEffect(() => {
    const host = previewRef.current
    const video = cameraRef.current?.video
    if (cameraState !== 'on' || !host || !video) return
    host.appendChild(video)
    return () => {
      if (video.parentNode === host) host.removeChild(video)
    }
  }, [cameraState])

  useEffect(() => () => cameraRef.current?.stop(), [])

  // Arrow keys brush and mow, for anyone not using a pointer. The hint appears the first time a key moves it.
  useEffect(() => {
    if (status !== 'live') return
    return startKeyboardPointer((sample) => {
      meadowRef.current?.setKeyPointer(sample)
      setKeyHint(sample !== null)
    })
  }, [status])

  const shareUrl = toShareUrl({ seed, phase: phase.locked ? phase.index : null, blades })

  const className = ['meadow', 'framed', status === 'live' && 'live', status === 'static' && 'static', tool === 'scythe' && 'mowing']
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
            tool={tool}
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
            camera={{ state: cameraState, previewRef }}
            onCamera={onCamera}
            onPoster={onPoster}
          />
          <p className={`keys${keyHint ? ' on' : ''}`} aria-live="polite">
            Arrow keys move · space brushes · Esc lets go
          </p>
          {DEBUG && <DebugOverlay read={readStats} />}
        </>
      )}
    </main>
  )
}
