import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createMeadow } from './meadow/createMeadow'
import {
  DEFAULT_BLADES, PHASES, gestureAction, normaliseBlades, normaliseSeed,
} from './meadow/settings.js'
import { randomSeed, readUrlState, syncUrl, toShareUrl } from './meadow/urlState.js'
import { startMotionCamera } from './meadow/camera.js'
import { startGestureReader } from './meadow/gestures.js'
import { startKeyboardPointer } from './meadow/keyboardPointer.js'
import { watchFrameMask } from './meadow/frameMask'
import { startCloudShadows } from './meadow/clouds'
import { Controls } from './components/Controls'
import { BladeTuning } from './components/BladeTuning'
import { CameraHud } from './components/CameraHud'
import { DebugOverlay } from './components/DebugOverlay'

const BLADES_KEY = 'meadow-blades'
const CAMERA_KEY = 'meadow-camera'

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
  const [season, setSeason] = useState(start.season)
  const [cameraState, setCameraState] = useState('off') // 'off' | 'starting' | 'on' | 'denied' | 'unavailable'
  const [keyHint, setKeyHint] = useState(false)
  const [cameraMode, setCameraMode] = useState('motion') // 'motion' | 'gestures'
  const [gesture, setGesture] = useState('none')
  // What the reader actually saw this frame, before the hold-before-acting smoothing. Shown so a misread is
  // something you can see and report rather than guess at.
  const [gestureRead, setGestureRead] = useState(null)
  const [cameraNotice, setCameraNotice] = useState(null) // e.g. the hand reader would not load
  const cameraRef = useRef(null)
  const gestureRef = useRef(null)
  const lastGesture = useRef('none')
  const previewRef = useRef(null)
  const bladesRef = useRef(blades)
  bladesRef.current = blades

  useEffect(() => {
    const container = containerRef.current
    const meadow = createMeadow(container, canvasRef.current, {
      framed: true,
      seed: start.seed,
      season: start.season,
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
    syncUrl({ seed, season, phase: phase.locked ? phase.index : null, blades })
  }, [seed, season, phase, blades])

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
  const onSeason = useCallback((index) => setSeason(meadowRef.current?.setSeason(index) ?? index), [])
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

  // Act on a settled gesture: fingers pick a tool, a fist stops the clock. Nothing happens until a gesture has
  // held for a few readings, so a hand passing through does not change anything.
  const applyGesture = useCallback((sample) => {
    const meadow = meadowRef.current
    if (!meadow) return
    setGesture(sample.gesture)
    setGestureRead({ raw: sample.raw, fingers: sample.fingers, extended: sample.extended, reach: sample.reach })

    const now = { tool: meadow.getTool(), frozen: meadow.stats().frozen }
    const next = gestureAction(sample.gesture, now)
    if (next.frozen !== now.frozen) meadow.setFrozen(next.frozen)
    if (next.tool !== now.tool) setTool(meadow.setTool(next.tool))

    // One-shots fire on the change, not every frame the gesture is held, or a raised palm would race through
    // the whole day in a second.
    if (sample.gesture !== lastGesture.current) {
      lastGesture.current = sample.gesture
      if (next.trigger === 'nextPhase') {
        const from = meadow.stats().phase.index
        meadow.setPhase((from + 1) % PHASES.length, true)
      }
    }

    // The hand still steers the meadow while it is gesturing, as it does with motion alone.
    meadow.setMotion({ x: sample.x, y: sample.y, present: sample.present, energy: 0.25, dx: 0, dy: 0 })
  }, [])

  /**
   * Turn the camera on or off. `mode` is 'gestures' to read hands, 'motion' for wind from any movement at all,
   * or false to stop and release it. Reports back 'on', 'needs-gesture' when the browser will not hand over a
   * camera without the visitor doing something first, or the state it ended in.
   */
  const onCamera = useCallback(async (mode) => {
    gestureRef.current?.stop()
    gestureRef.current = null
    if (!mode) {
      cameraRef.current?.stop()
      cameraRef.current = null
      meadowRef.current?.setMotion(null)
      meadowRef.current?.setFrozen(false)
      setCameraState('off')
      setCameraNotice(null)
      setGesture('none')
      setGestureRead(null)
      lastGesture.current = 'none'
      // Switching it off by hand is remembered, so nobody is asked for a camera twice over.
      try {
        localStorage.setItem(CAMERA_KEY, 'off')
      } catch {
        // Nothing to remember it with; it will simply offer again next time.
      }
      return 'off'
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('unavailable')
      return 'unavailable'
    }
    try {
      localStorage.removeItem(CAMERA_KEY)
    } catch {
      // As above: not being able to remember is not a reason to refuse.
    }
    setCameraNotice(null)
    setCameraState('starting')
    try {
      cameraRef.current ??= await startMotionCamera((sample) => {
        // While gestures are reading the hand, they own the meadow's movement; motion only fills in otherwise.
        if (!gestureRef.current) meadowRef.current?.setMotion(sample)
      })
      if (mode === 'gestures') {
        setCameraState('loading')
        gestureRef.current = await startGestureReader(cameraRef.current.video, applyGesture)
      }
      setCameraState('on')
      setCameraMode(mode)
      return 'on'
    } catch (error) {
      // A camera that was refused is over. A landmarker that would not load is not: the camera is already
      // running, so it stays on raising wind from movement, and only the gesture reading is lost.
      if (cameraRef.current) {
        gestureRef.current = null
        setCameraMode('motion')
        setCameraState('on')
        setCameraNotice('gestures-unavailable')
        return 'on'
      }
      // Safari will not start a camera that nothing asked for. That is worth waiting for a click over; a
      // refusal, or no camera at all, is not.
      if (error?.name === 'NotAllowedError' && !navigator.userActivation?.hasBeenActive) {
        setCameraState('off')
        return 'needs-gesture'
      }
      setCameraState(error?.name === 'NotAllowedError' ? 'denied' : 'unavailable')
      return 'denied'
    }
  }, [applyGesture])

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

  useEffect(() => () => {
    gestureRef.current?.stop()
    cameraRef.current?.stop()
  }, [])

  // The camera is the point of the piece now, so it starts itself: gestures on load, as far as the browser
  // allows. Safari and friends will not hand over a camera without a user gesture, so a refusal that is only
  // about that is retried on the first click or key anywhere on the page. Somebody who turns it off is
  // remembered and not asked again, and ?camera=off keeps it off for a link.
  useEffect(() => {
    if (status !== 'live') return
    if (new URLSearchParams(location.search).get('camera') === 'off') return
    try {
      if (localStorage.getItem(CAMERA_KEY) === 'off') return
    } catch {
      // No storage is no reason not to start.
    }

    let cancelled = false
    let waiting = null

    const begin = async () => {
      if (cancelled || cameraRef.current) return
      const started = await onCamera('gestures')
      // A browser that insists on a user gesture gets one: the next thing the visitor does anywhere.
      if (!cancelled && started === 'needs-gesture') {
        waiting = () => {
          window.removeEventListener('pointerdown', waiting, true)
          window.removeEventListener('keydown', waiting, true)
          waiting = null
          begin()
        }
        window.addEventListener('pointerdown', waiting, true)
        window.addEventListener('keydown', waiting, true)
      }
    }
    begin()

    return () => {
      cancelled = true
      if (waiting) {
        window.removeEventListener('pointerdown', waiting, true)
        window.removeEventListener('keydown', waiting, true)
      }
    }
  }, [status, onCamera])

  // Arrow keys brush and mow, for anyone not using a pointer. The hint appears the first time a key moves it.
  useEffect(() => {
    if (status !== 'live') return
    return startKeyboardPointer((sample) => {
      meadowRef.current?.setKeyPointer(sample)
      setKeyHint(sample !== null)
    })
  }, [status])

  const shareUrl = toShareUrl({ seed, season, phase: phase.locked ? phase.index : null, blades })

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
            camera={{ state: cameraState, mode: cameraMode }}
            onCamera={onCamera}
          />
          <BladeTuning
            settings={blades}
            onChange={setBlades}
            onReset={() => setBlades(DEFAULT_BLADES)}
            seed={seed}
            onSeed={onSeed}
            onShuffle={onShuffle}
            shareUrl={shareUrl}
            onPoster={onPoster}
            season={season}
            onSeason={onSeason}
          />
          <CameraHud camera={{ state: cameraState, mode: cameraMode, notice: cameraNotice, gesture, read: gestureRead, previewRef }} />
          <p className={`keys${keyHint ? ' on' : ''}`} aria-live="polite">
            Arrow keys move · space brushes · Esc lets go
          </p>
          {DEBUG && <DebugOverlay read={readStats} gesture={gestureRead} />}
        </>
      )}
    </main>
  )
}
