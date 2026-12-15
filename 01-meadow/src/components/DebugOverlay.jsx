import { useEffect, useRef, useState } from 'react'

// A readout of what the engine is doing, shown only with ?debug in the URL. It is the quickest way to tell whether
// the wind, the camera or the quality fallback is behaving, and it makes the algorithm docs something you can watch
// rather than only read. Nothing here is loaded or rendered on a normal visit.

const pct = (v) => `${Math.round(v * 100)}%`
const deg = (radians) => `${Math.round(((radians * 180) / Math.PI + 360) % 360)}°`

export function DebugOverlay({ read, gesture }) {
  const [stats, setStats] = useState(null)
  const frame = useRef(0)

  useEffect(() => {
    // Four times a second: often enough to watch, rarely enough that reading it cannot be what makes it slow.
    const tick = () => setStats(read())
    tick()
    frame.current = window.setInterval(tick, 250)
    return () => clearInterval(frame.current)
  }, [read])

  if (!stats) return null

  const rows = [
    ['fps', `${stats.fps.toFixed(0)} (${stats.frameMs.toFixed(1)} ms)`],
    ['draw calls', `${stats.calls}`],
    ['triangles', stats.triangles.toLocaleString()],
    ['blades', `${stats.blades.toLocaleString()} of ${stats.bladesPlaced.toLocaleString()}`],
    ['flowers', stats.flowers.toLocaleString()],
    ['critters', `${stats.crittersAbroad.reduce((a, b) => a + b, 0)} out of ${stats.critters}`],
    ['moths', `${stats.crittersAbroad[4]}`],
    ['pixel ratio', `${stats.pixelRatio.toFixed(2)}${stats.qualitySteps ? ` (-${stats.qualitySteps})` : ''}`],
    ['view', `${stats.view.w.toFixed(1)} × ${stats.view.h.toFixed(1)} units`],
    ['seed', `${stats.seed}`],
    ['phase', `${stats.phase.index} ${stats.phase.locked ? 'locked' : 'running'} · night ${pct(stats.phase.night)}`],
    ['wind', `${deg(stats.wind.angle)} · ${pct(stats.wind.strength)} · bands ${pct(stats.wind.bands)}`],
    ['heard', pct(stats.wind.gust)],
    ['tool', [
      stats.tool.name,
      stats.tool.vortex > 0.02 && `vortex ${pct(stats.tool.vortex)}`,
      stats.tool.water > 0.02 && `water ${pct(stats.tool.water)}`,
      stats.frozen && 'frozen',
    ].filter(Boolean).join(' · ')],
    ['camera', stats.motion.on
      ? `${stats.motion.driving ? 'driving' : 'waiting'} · ${stats.motion.present ? 'movement' : 'still'} · energy ${pct(stats.motion.energy)} · gust ${pct(stats.motion.gust)}`
      : 'off'],
  ]

  // The raw measurement behind each finger decision. Thresholds for hand shape only settle against real hands,
  // and these are the numbers that settle them.
  const reach = gesture?.reach && Object.keys(gesture.reach).length
    ? Object.entries(gesture.reach).map(([finger, value]) => `${finger[0]}${value.toFixed(2)}`).join(' ')
    : null
  if (reach) rows.push(['hand', `${gesture.raw} · ${reach}`])

  return (
    <aside className="debug" aria-label="Engine stats">
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}
