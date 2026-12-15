import { useState } from 'react'
import { BLADE_LIMITS, BLADE_PRESETS, DEFAULT_BLADES } from '../meadow/settings.js'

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
  off: 'Wind from the camera',
  starting: 'Asking for the camera…',
  on: 'Camera wind is on',
  denied: 'Wind from the camera',
  unavailable: 'Camera unavailable',
}

// Two settings are "the same blade" when every slider sits within half a step of the other's.
const sameBlade = (a, b) => Object.keys(DEFAULT_BLADES)
  .every((key) => Math.abs((a?.[key] ?? 0) - (b?.[key] ?? 0)) < BLADE_LIMITS[key][2] / 2)

export function BladeTuning({
  settings, onChange, onReset, seed, onSeed, onShuffle, shareUrl, camera, onCamera, onPoster,
}) {
  const [open, setOpen] = useState(false)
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
              aria-pressed={camera.state === 'on'}
              disabled={camera.state === 'starting' || camera.state === 'unavailable'}
              onClick={() => onCamera(camera.state !== 'on')}
            >
              {CAMERA_LABEL[camera.state]}
            </button>
            <p className="tuning-note">
              {camera.state === 'on'
                ? 'Wave a hand at the camera to raise a breeze. The picture stays on this device.'
                : camera.state === 'denied'
                  ? 'Camera permission was refused. Allow it in the address bar to try again.'
                  : camera.state === 'unavailable'
                    ? 'No camera is available in this browser.'
                    : 'Uses movement only. Nothing is recorded, stored or sent anywhere.'}
            </p>
            {camera.state === 'on' && <div ref={camera.previewRef} className="tuning-camera-preview" />}
          </div>
        </section>
      )}
    </div>
  )
}
