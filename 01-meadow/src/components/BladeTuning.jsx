import { useState } from 'react'

// [key, label, min, max, step]. The defaults (DEFAULT_BLADES) are the original blade.
const SLIDERS = [
  ['fullness', 'Fullness', 1.2, 5, 0.05],
  ['tipTaper', 'Tip taper', 0.4, 1, 0.01],
  ['width', 'Width', 0.55, 1.65, 0.01],
  ['curl', 'Curl', 0, 1.8, 0.01],
  ['brightness', 'Brightness', 0.65, 1.45, 0.01],
]

export function BladeTuning({ settings, onChange, onReset }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="tuning">
      <button type="button" className="tuning-toggle" aria-expanded={open} aria-controls="blade-tuning" onClick={() => setOpen((v) => !v)}>
        Blade tuning
      </button>
      {open && (
        <section id="blade-tuning" className="tuning-panel" aria-label="Blade tuning">
          {SLIDERS.map(([key, label, min, max, step]) => (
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
          ))}
          <button type="button" className="tuning-reset" onClick={onReset}>Reset defaults</button>
        </section>
      )}
    </div>
  )
}
