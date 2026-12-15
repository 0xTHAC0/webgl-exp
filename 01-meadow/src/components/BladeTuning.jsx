import { useState } from 'react'
import { BLADE_LIMITS, BLADE_PRESETS, DEFAULT_BLADES, SEASONS } from '../meadow/settings.js'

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

// Two settings are "the same blade" when every slider sits within half a step of the other's.
const sameBlade = (a, b) => Object.keys(DEFAULT_BLADES)
  .every((key) => Math.abs((a?.[key] ?? 0) - (b?.[key] ?? 0)) < BLADE_LIMITS[key][2] / 2)

export function BladeTuning({
  settings, onChange, onReset, seed, onSeed, onShuffle, shareUrl, onPoster, season, onSeason,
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
          <div className="tuning-presets" role="group" aria-label="Season">
            {SEASONS.map((entry, index) => (
              <button
                key={entry.name}
                type="button"
                className="tuning-preset tuning-season"
                aria-pressed={season === index}
                onClick={() => onSeason(index)}
              >
                {entry.name[0].toUpperCase() + entry.name.slice(1)}
              </button>
            ))}
          </div>

          <div className="tuning-presets" role="group" aria-label="Blade presets">
            {PRESETS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="tuning-preset tuning-blade-preset"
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

        </section>
      )}
    </div>
  )
}
