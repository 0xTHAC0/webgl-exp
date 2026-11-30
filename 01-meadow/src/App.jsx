import { useState, useCallback, useEffect } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { Meadow } from './components/Meadow'
import { Controls } from './components/Controls'
import { CanvasErrorBoundary } from './components/ErrorBoundary'
import { useAmbientAudio } from './hooks/useAmbientAudio'

const DEFAULT_BLADE_SETTINGS = {
  fullness: 0.70,
  tipTaper: 0.73,
  width: 0.88,
  curl: 0.38,
  brightness: 0.92,
}

export default function App() {
  const [phaseIndex, setPhaseIndex] = useState(1) // midday default
  const [lockedPhase, setLockedPhase] = useState(null)
  const [scytheOn, setScytheOn] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [bladeSettings, setBladeSettings] = useState(DEFAULT_BLADE_SETTINGS)
  useAmbientAudio(soundOn)

  const lastTap = useCallback((() => {
    const taps = {}
    return (i) => {
      const now = performance.now()
      if (taps[i] && now - taps[i] < 400) {
        // Double-tap: lock/unlock
        setLockedPhase(prev => prev === i ? null : i)
        taps[i] = 0
      } else {
        taps[i] = now
        setPhaseIndex(i)
      }
    }
  })(), [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && scytheOn) setScytheOn(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [scytheOn])

  return (
    <div style={{ width: '100%', height: '100%', background: '#171815', position: 'relative' }}>
      <main aria-label="Interactive meadow" style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 48% 45%, #203f18 0%, #152713 64%, #171815 100%)', zIndex: 0 }} />
        <CanvasErrorBoundary>
          <Canvas
            camera={{ fov: 60, near: 0.1, far: 100, position: [0, 0, 10] }}
            gl={{
              antialias: true,
              alpha: false,
              powerPreference: 'high-performance',
              toneMapping: THREE.NoToneMapping,
            }}
            onCreated={({ gl }) => gl.setClearColor(new THREE.Color('#0a1609'), 1)}
            style={{ position: 'relative', zIndex: 1, width: '100%', height: '100%' }}
            dpr={Math.min(window.devicePixelRatio || 1, 1.5)}
          >
            <Meadow
              phaseIndex={phaseIndex}
              locked={lockedPhase !== null}
              scytheOn={scytheOn}
              soundOn={soundOn}
              bladeSettings={bladeSettings}
            />
          </Canvas>
        </CanvasErrorBoundary>
      </main>

      {/* UI controls */}
      <Controls
        phaseIndex={phaseIndex}
        lockedPhase={lockedPhase}
        onPhase={lastTap}
        scytheOn={scytheOn}
        onScythe={() => setScytheOn(v => !v)}
        soundOn={soundOn}
        onSound={() => setSoundOn(v => !v)}
        bladeSettings={bladeSettings}
        onBladeSettings={setBladeSettings}
        onResetBlades={() => setBladeSettings(DEFAULT_BLADE_SETTINGS)}
      />

    </div>
  )
}
