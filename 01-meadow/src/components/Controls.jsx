import { PHASES } from '../utils/phases'
import { useState } from 'react'

const PhaseIcon = ({ index }) => (
  <svg width="10" height="10" viewBox="0 0 10 10">
    {index === 0 && <circle cx="5" cy="5" r="4" fill="currentColor" opacity="0.7" />}
    {index === 1 && <circle cx="5" cy="5" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />}
    {index === 2 && <path d="M5 1 L8.5 8 L1.5 8 Z" fill="currentColor" opacity="0.8" />}
    {index === 3 && <rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.7" />}
    {index === 4 && <path d="M5 1 L5 9 M1 5 L9 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
  </svg>
)

const SLIDERS = [
  ['fullness', 'Fullness', 0.25, 1.1, 0.01],
  ['tipTaper', 'Tip taper', 0.5, 0.92, 0.01],
  ['width', 'Width', 0.55, 1.65, 0.01],
  ['curl', 'Curl', 0, 1.8, 0.01],
  ['brightness', 'Brightness', 0.65, 1.45, 0.01],
]

export function Controls({ phaseIndex, lockedPhase, onPhase, scytheOn, onScythe, soundOn, onSound, bladeSettings, onBladeSettings, onResetBlades }) {
  const [bladePanelOpen, setBladePanelOpen] = useState(false)
  const updateBlade = (key, value) => onBladeSettings(current => ({ ...current, [key]: Number(value) }))
  return (
    <>
      {/* Phase selector — bottom right */}
      <div style={{
        position: 'fixed',
        bottom: 'clamp(20px,3vh,38px)',
        right:  'clamp(20px,3vw,42px)',
        display: 'flex',
        alignItems: 'center',
        gap: 7,
        padding: '4px 6px 4px 9px',
        background: 'rgba(9,14,8,0.46)',
        borderRadius: 999,
        color: 'rgba(255,255,255,0.85)',
      }}>
        <span style={{ fontSize: 10, opacity: 0.58 }}>{PHASES[phaseIndex].name}</span>
        <div style={{ display: 'flex', gap: 2 }}>
          {PHASES.map((ph, i) => (
            <button
              key={ph.name}
              title={ph.name}
              onClick={() => onPhase(i)}
              style={{
                width: 14, height: 18,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'inherit',
                opacity: i === phaseIndex ? 1 : 0.4,
                transform: i === phaseIndex ? 'scale(1.3)' : 'none',
                transition: 'opacity 0.2s, transform 0.2s',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <div style={{
                width: 6, height: 6,
                borderRadius: '50%',
                background: (lockedPhase === i) ? 'none' : 'currentColor',
                boxShadow: (lockedPhase === i) ? 'inset 0 0 0 2px currentColor' : 'none',
                opacity: i === phaseIndex ? 1 : 0.38,
                transition: 'opacity 0.2s, transform 0.2s',
                transform: i === phaseIndex ? 'scale(1.35)' : 'none',
              }} />
            </button>
          ))}
        </div>
        {/* Sound toggle */}
        <button
          onClick={onSound}
          aria-pressed={soundOn}
          title={soundOn ? 'Mute' : 'Unmute'}
          style={{
            width: 20, height: 20, opacity: 0.65,
            background: 'none', border: 'none', cursor: 'pointer', color: 'inherit',
            display: 'grid', placeItems: 'center',
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" opacity="0.8" />
            {soundOn
              ? <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a9 9 0 0 1 0 14" /></>
              : <><line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" /></>
            }
          </svg>
        </button>
      </div>

      <div style={{ position: 'fixed', top: 18, right: 18, zIndex: 3 }}>
        <button
          onClick={() => setBladePanelOpen(open => !open)}
          aria-expanded={bladePanelOpen}
          aria-controls="blade-tuning"
          style={{ background: 'rgba(9,14,8,0.72)', color: 'rgba(255,255,255,0.88)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 999, padding: '7px 10px', fontSize: 11, cursor: 'pointer' }}
        >
          Blade tuning
        </button>
        {bladePanelOpen && (
          <section id="blade-tuning" aria-label="Blade tuning" style={{ marginTop: 8, width: 192, padding: 12, background: 'rgba(9,14,8,0.86)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 12, color: 'rgba(255,255,255,0.9)', backdropFilter: 'blur(8px)' }}>
            {SLIDERS.map(([key, label, min, max, step]) => (
              <label key={key} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, marginBottom: 10, fontSize: 11 }}>
                <span>{label}</span><output>{bladeSettings[key].toFixed(2)}</output>
                <input aria-label={label} style={{ gridColumn: '1 / -1', accentColor: '#9acd5c' }} type="range" min={min} max={max} step={step} value={bladeSettings[key]} onChange={event => updateBlade(key, event.target.value)} />
              </label>
            ))}
            <button onClick={onResetBlades} style={{ width: '100%', border: 0, borderRadius: 7, padding: '6px 8px', color: '#18300f', background: '#b8df7a', cursor: 'pointer', fontSize: 11 }}>Reset defaults</button>
          </section>
        )}
      </div>

      {/* Scythe toggle — bottom left */}
      <div style={{
        position: 'fixed',
        bottom: 'clamp(20px,3vh,38px)',
        left: 'clamp(20px,3vw,42px)',
        background: 'rgba(9,14,8,0.46)',
        borderRadius: 999,
        padding: 4,
      }}>
        <button
          onClick={onScythe}
          aria-pressed={scytheOn}
          title={scytheOn ? 'Put away scythe (Esc)' : 'Take out scythe'}
          style={{
            width: 24, height: 24,
            background: scytheOn ? 'rgba(255,255,255,0.9)' : 'none',
            border: 'none',
            borderRadius: '50%',
            cursor: 'pointer',
            color: scytheOn ? '#13240f' : 'rgba(255,255,255,0.85)',
            display: 'grid',
            placeItems: 'center',
            transition: 'background 0.2s, color 0.2s',
          }}
        >
          {/* Scythe icon (simplified) */}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 21 C6 18 18 12 20 4" />
            <path d="M20 4 C16 6 12 10 14 14" />
            <path d="M14 14 C10 16 6 18 3 21" />
          </svg>
        </button>
      </div>
    </>
  )
}
