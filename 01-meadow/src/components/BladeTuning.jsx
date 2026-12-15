import { useState } from 'react'
import { BLADE_LIMITS, BLADE_PRESETS, DEFAULT_BLADES, GESTURE_ACTIONS } from '../meadow/settings.js'

const SLIDERS = [
  ['fullness', 'Fullness'],
  ['tipTaper', 'Tip taper'],
  ['width', 'Width'],
  ['curl', 'Curl'],
  ['brightness', 'Brightness'],
]

const PRESETS = [
  ['original', 'Original'],
  ['wild', 'Wild'],
  ['lawn', 'Lawn'],
  ['wheat', 'Wheat'],
]

const CAMERA_LABEL = {
  starting: 'Asking for the camera…',
  loading: 'Loading the hand reader…',
}

function cameraNote(camera, live) {
  if (camera.state === 'denied') return 'Camera permission was refused. Allow it in the address bar to try again.'
  if (camera.state === 'unavailable') return 'No camera is available in this browser.'
  if (camera.notice === 'gestures-unavailable') {
    return 'The hand reader could not be loaded, so the camera is raising wind from movement instead.'
  }
  if (camera.state === 'loading') return 'Fetching the hand reader, about 10 MB, once.'
  if (live && camera.mode === 'gestures') return 'Hold up fingers to change tool, or a fist to stop time.'
  if (live) return 'Wave a hand to raise a breeze.'
  return 'Read on this device only. Nothing is recorded, stored or sent anywhere. Gestures fetch a hand-reading '
    + 'model from a CDN the first time.'
}

// Two settings are "the same blade" when every slider sits within half a step of the other's.
const sameBlade = (a, b) => Object.keys(DEFAULT_BLADES)
  .every((key) => Math.abs((a?.[key] ?? 0) - (b?.[key] ?? 0)) < BLADE_LIMITS[key][2] / 2)

export function BladeTuning({
  settings, onChange, onReset, seed, onSeed, onShuffle, shareUrl, camera, onCamera, onPoster,
}) {
  const [open, setOpen] = useState(false)
  const live = camera.state === 'on'
  const busy = camera.state === 'starting' || camera.state === 'loading'
  const [draftSeed, setDraftSeed] = useState('')
  const [copied, setCopied] = useState(false)

  const applySeed = (event) => {
    event.preventDefault()
    if (draftSeed.trim()) onSeed(draftSeed.trim())
    setDraftSeed('')
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard access can be refused; the address bar already holds the same link, so there is nothing to fix.
    }
  }

  return (
    <div className="tuning">
      <button type="button" className="tuning-toggle" aria-expanded={open} aria-controls="blade-tuning" onClick={() => setOpen((v) => !v)}>
        Blade tuning
      </button>
      {open && (
        <section id="blade-tuning" className="tuning-panel" aria-label="Blade tuning">
          <div className="tuning-presets" role="group" aria-label="Blade presets">
            {PRESETS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="tuning-preset"
                aria-pressed={sameBlade(settings, BLADE_PRESETS[key])}
                onClick={() => onChange({ ...BLADE_PRESETS[key] })}
              >
                {label}
              </button>
            ))}
          </div>

          {SLIDERS.map(([key, label]) => {
            const [min, max, step] = BLADE_LIMITS[key]
            return (
              <label key={key} className="tuning-row">
                <span>{label}</span>
                <output>{settings[key].toFixed(2)}</output>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={settings[key]}
                  onChange={(event) => onChange({ ...settings, [key]: Number(event.target.value) })}
                />
              </label>
            )
          })}

          <button type="button" className="tuning-reset" onClick={onReset}>Reset defaults</button>

          <form className="tuning-seed" onSubmit={applySeed}>
            <label htmlFor="meadow-seed">Seed</label>
            <input
              id="meadow-seed"
              type="text"
              inputMode="text"
              autoComplete="off"
              placeholder={String(seed)}
              value={draftSeed}
              onChange={(event) => setDraftSeed(event.target.value)}
            />
            <button type="submit" className="tuning-seed-go">Grow</button>
            <button type="button" className="tuning-seed-shuffle" onClick={onShuffle}>Shuffle</button>
          </form>

          <button type="button" className="tuning-share" onClick={copyLink}>
            {copied ? 'Link copied' : 'Copy link to this meadow'}
          </button>

          <button type="button" className="tuning-poster" onClick={onPoster}>Save a poster</button>

          <div className="tuning-camera">
            <button
              type="button"
              className="tuning-camera-toggle"
              aria-pressed={live && camera.mode === 'motion'}
              disabled={busy || camera.state === 'unavailable'}
              onClick={() => onCamera(live && camera.mode === 'motion' ? false : 'motion')}
            >
              {busy ? CAMERA_LABEL[camera.state] : 'Wind from the camera'}
            </button>
            <button
              type="button"
              className="tuning-camera-toggle"
              aria-pressed={live && camera.mode === 'gestures'}
              disabled={busy || camera.state === 'unavailable'}
              onClick={() => onCamera(live && camera.mode === 'gestures' ? false : 'gestures')}
            >
              Hand gestures
            </button>

            <p className="tuning-note">{cameraNote(camera, live)}</p>

            {live && camera.mode === 'gestures' && (
              <ul className="tuning-gestures">
                {Object.entries(GESTURE_ACTIONS).map(([name, action]) => (
                  <li key={name} className={camera.gesture === name ? 'on' : undefined}>{action.label}</li>
                ))}
              </ul>
            )}

            {live && <div ref={camera.previewRef} className="tuning-camera-preview" />}
          </div>
        </section>
      )}
    </div>
  )
}
