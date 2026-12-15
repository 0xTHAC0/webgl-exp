import { useCallback, useEffect, useRef, useState } from 'react'
import { createMeadow, DEFAULT_BLADES } from './meadow/createMeadow'
import { watchFrameMask } from './meadow/frameMask'
import { startCloudShadows } from './meadow/clouds'
import { Controls } from './components/Controls'
import { BladeTuning } from './components/BladeTuning'

export default function App() {
  const containerRef = useRef(null)
  const fallbackRef = useRef(null)
  const canvasRef = useRef(null)
  const cloudsRef = useRef(null)
  const meadowRef = useRef(null)
  const [status, setStatus] = useState('loading') // 'loading' | 'live' | 'static'
  const [phase, setPhase] = useState({ index: 1, locked: false })
  const [mowing, setMowing] = useState(false)
  const [blades, setBlades] = useState(DEFAULT_BLADES)
  const bladesRef = useRef(blades)
  bladesRef.current = blades

  useEffect(() => {
    const container = containerRef.current
    const meadow = createMeadow(container, canvasRef.current, {
      framed: true,
      onPhase: (index, locked) => setPhase({ index, locked }),
    })
    const stopMask = watchFrameMask(container, fallbackRef.current, (mask) => meadow?.setMask(mask))
    if (!meadow) {
      setStatus('static')
      return stopMask
    }
    meadowRef.current = meadow
    meadow.setBlades(bladesRef.current)
    setStatus('live')
    const stopClouds = startCloudShadows(cloudsRef.current, container)
    return () => {
      stopClouds()
      stopMask()
      meadow.dispose()
      meadowRef.current = null
    }
  }, [])

  useEffect(() => {
    meadowRef.current?.setBlades(blades)
  }, [blades])

  const onTool = useCallback((on) => {
    meadowRef.current?.setTool(on)
    setMowing(on)
  }, [])
  const onPhase = useCallback((index, lock) => meadowRef.current?.setPhase(index, lock), [])
  const onSound = useCallback((on) => meadowRef.current?.setSound(on) ?? false, [])

  const className = ['meadow', 'framed', status === 'live' && 'live', status === 'static' && 'static', mowing && 'mowing']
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
            mowing={mowing}
            onTool={onTool}
            onSound={onSound}
          />
          <BladeTuning settings={blades} onChange={setBlades} onReset={() => setBlades(DEFAULT_BLADES)} />
        </>
      )}
    </main>
  )
}
