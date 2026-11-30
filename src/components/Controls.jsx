import { PHASES } from '../utils/phases'

const PhaseIcon = ({ index }) => (
  <svg width="10" height="10" viewBox="0 0 10 10">
    {index === 0 && <circle cx="5" cy="5" r="4" fill="currentColor" opacity="0.7" />}
    {index === 1 && <circle cx="5" cy="5" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />}
    {index === 2 && <path d="M5 1 L8.5 8 L1.5 8 Z" fill="currentColor" opacity="0.8" />}
    {index === 3 && <rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.7" />}
    {index === 4 && <path d="M5 1 L5 9 M1 5 L9 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
  </svg>
)

export function Controls({ phaseIndex, lockedPhase, onPhase, scytheOn, onScythe, soundOn, onSound }) {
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
