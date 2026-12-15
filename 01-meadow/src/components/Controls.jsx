import { useEffect, useRef, useState } from 'react'
import { PHASES } from '../meadow/settings.js'

const LOCK_HINT_KEY = 'meadow-lock-hint'

// Everything but the hand, which is what you have when no tool is picked up.
const TOOL_BUTTONS = [
  {
    name: 'scythe',
    label: 'Scythe',
    icon: (
      <>
        <path d="M3 21 C6 18 18 12 20 4" />
        <path d="M20 4 C16 6 12 10 14 14" />
        <path d="M14 14 C10 16 6 18 3 21" />
      </>
    ),
  },
  {
    name: 'gust',
    label: 'Gust',
    icon: (
      <>
        <path d="M3 8h11a3 3 0 1 0-3-3" />
        <path d="M3 13h15a3 3 0 1 1-3 3" />
        <path d="M3 18h7" />
      </>
    ),
  },
  {
    name: 'water',
    label: 'Watering can',
    icon: (
      <>
        <path d="M12 3c3 4 5 6.2 5 8.6A5 5 0 0 1 7 11.6C7 9.2 9 7 12 3Z" />
        <path d="M9.5 20.5c1.6-1.2 3.4-1.2 5 0" />
      </>
    ),
  },
]

const TOOL_HINT = {
  hand: 'Pick a tool · Esc to put it away',
  scythe: 'Sweep to mow · Esc to put it away',
  gust: 'Sweep to blow the grass flat · Esc to put it away',
  water: 'Hold over stubble to grow it back · Esc to put it away',
}

// The first time someone picks a phase, tell them it can be locked; after that, only on a double tap.
function lockHintSeen() {
  try {
    if (localStorage.getItem(LOCK_HINT_KEY)) return true
    localStorage.setItem(LOCK_HINT_KEY, '1')
  } catch {}
  return false
}

export function Controls({ phase, onPhase, tool, onTool, onSound, camera, onCamera }) {
  const [phaseHint, setPhaseHint] = useState(null) // index of the phase being described
  const [toolHint, setToolHint] = useState(false)
  const [soundOn, setSoundOn] = useState(true)
  const [soundAvailable, setSoundAvailable] = useState(true)
  const phaseHintTimer = useRef(0)
  const toolHintTimer = useRef(0)
  const lastTap = useRef({ index: -1, at: 0 })
  const soundWanted = useRef(true)

  const showPhaseHint = (index, ms) => {
    clearTimeout(phaseHintTimer.current)
    setPhaseHint(index)
    if (ms) phaseHintTimer.current = window.setTimeout(() => setPhaseHint(null), ms)
  }
  const hidePhaseHint = () => {
    clearTimeout(phaseHintTimer.current)
    setPhaseHint(null)
  }

  const tapPhase = (index) => {
    const now = performance.now()
    const double = lastTap.current.index === index && now - lastTap.current.at < 400
    onPhase(index, double)
    lastTap.current = { index, at: now }
    if (double) showPhaseHint(index, 1600)
    else if (!lockHintSeen()) showPhaseHint(index, 2600)
  }

  const setTool = (next) => {
    onTool(next)
    clearTimeout(toolHintTimer.current)
    setToolHint(next !== 'hand')
    if (next !== 'hand') toolHintTimer.current = window.setTimeout(() => setToolHint(false), 1800)
  }

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && tool !== 'hand') setTool('hand')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Browsers only allow sound after a gesture, so it starts with the first one anywhere on the page.
  useEffect(() => {
    const start = () => {
      window.removeEventListener('pointerdown', start, true)
      window.removeEventListener('keydown', start, true)
      if (soundWanted.current && !onSound(true)) setSoundAvailable(false)
    }
    window.addEventListener('pointerdown', start, true)
    window.addEventListener('keydown', start, true)
    return () => {
      window.removeEventListener('pointerdown', start, true)
      window.removeEventListener('keydown', start, true)
    }
  }, [onSound])

  useEffect(() => () => {
    clearTimeout(phaseHintTimer.current)
    clearTimeout(toolHintTimer.current)
  }, [])

  const toggleSound = () => {
    soundWanted.current = !soundWanted.current
    onSound(soundWanted.current)
    setSoundOn(soundWanted.current)
  }

  // One button, three states: off, wind from movement, hand gestures. Clicking walks round them.
  const cameraLive = camera.state === 'on'
  const cameraBusy = camera.state === 'starting' || camera.state === 'loading'
  const cycleCamera = () => {
    const next = !cameraLive ? 'gestures' : camera.mode === 'gestures' ? 'motion' : false
    onCamera(next)
    clearTimeout(toolHintTimer.current)
    setToolHint(true)
    toolHintTimer.current = window.setTimeout(() => setToolHint(false), 2600)
  }

  const cameraHint = camera.state === 'denied'
    ? 'Camera blocked · allow it in the address bar'
    : camera.state === 'unavailable'
      ? 'No camera here · needs localhost or https'
      : camera.state === 'loading'
        ? 'Loading the hand reader…'
        : camera.state === 'starting'
          ? 'Asking for the camera…'
          : cameraLive && camera.mode === 'gestures'
            ? 'Fingers change tool · fist stops time'
            : cameraLive
              ? 'Wave to raise a breeze · click for gestures'
              : null

  const hintText = phaseHint === null
    ? ''
    : `${PHASES[phaseHint].name} · ${phase.locked && phase.index === phaseHint ? 'locked' : 'tap twice to lock'}`

  return (
    <>
      <div className="controls">
        <span className={`hint${phaseHint !== null ? ' on' : ''}`} aria-live="polite">{hintText}</span>
        <div className="phases" role="group" aria-label="Time of day">
          {PHASES.map((p, i) => (
            <button
              key={p.name}
              type="button"
              aria-label={p.name}
              aria-pressed={phase.index === i}
              className={phase.locked && phase.index === i ? 'paused' : undefined}
              onClick={() => tapPhase(i)}
              onPointerEnter={(e) => e.pointerType === 'mouse' && showPhaseHint(i)}
              onPointerLeave={(e) => e.pointerType === 'mouse' && hidePhaseHint()}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && showPhaseHint(i)}
              onBlur={hidePhaseHint}
            />
          ))}
        </div>
        {soundAvailable && (
          <button type="button" className="sound" aria-label="Sound" aria-pressed={soundOn} onClick={toggleSound}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" opacity="0.8" />
              <g className="waves"><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a9 9 0 0 1 0 14" /></g>
              <g className="mute"><line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" /></g>
            </svg>
          </button>
        )}
      </div>

      <div className="tool" role="group" aria-label="Tool">
        <span className={`hint${toolHint ? ' on' : ''}`}>{cameraHint ?? TOOL_HINT[tool]}</span>

        {/* The camera, first in the row: it is the thing people most want to find and least expect to be there. */}
        <button
          type="button"
          className={`scythe tool-camera${cameraLive ? ' live' : ''}`}
          aria-label={cameraLive ? `Camera: ${camera.mode}` : 'Camera'}
          aria-pressed={cameraLive}
          disabled={cameraBusy || camera.state === 'unavailable'}
          onClick={cycleCamera}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setToolHint(true)}
          onPointerLeave={(e) => {
            if (e.pointerType !== 'mouse') return
            clearTimeout(toolHintTimer.current)
            setToolHint(false)
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {cameraLive && camera.mode === 'gestures'
              ? <path d="M7 11V6.5a1.5 1.5 0 0 1 3 0V11m0-1.5V5a1.5 1.5 0 0 1 3 0v4.5m0-1a1.5 1.5 0 0 1 3 0V13m0-1.5a1.5 1.5 0 0 1 3 0V16a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5v-4" />
              : (
                <>
                  <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2L9 4h6l1.5 2h2A2.5 2.5 0 0 1 21 8.5v8A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5Z" />
                  <circle cx="12" cy="12.5" r="3.2" />
                </>
              )}
          </svg>
        </button>
        <span className="tool-divider" aria-hidden="true" />

        {TOOL_BUTTONS.map(({ name, label, icon }) => (
          <button
            key={name}
            type="button"
            className={`scythe tool-${name}`}
            aria-label={label}
            aria-pressed={tool === name}
            onClick={() => setTool(tool === name ? 'hand' : name)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setToolHint(true)}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'mouse') return
              clearTimeout(toolHintTimer.current)
              setToolHint(false)
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {icon}
            </svg>
          </button>
        ))}
      </div>
    </>
  )
}
