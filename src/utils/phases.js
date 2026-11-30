export const PHASES = [
  { name: 'dawn',         at: 0,    tint: [0.93, 0.77, 0.73], angle: 0.2,  shadowLen: 2.2, shadow: 0.7, night: 0.12, cloud: 0.7 },
  { name: 'midday',       at: 0.22, tint: [1.0,  1.0,  1.0 ], angle: 2.1,  shadowLen: 1.0, shadow: 1.0, night: 0,    cloud: 1.0 },
  { name: 'golden hour',  at: 0.5,  tint: [1.1,  0.9,  0.66], angle: 2.95, shadowLen: 2.4, shadow: 0.9, night: 0,    cloud: 0.8 },
  { name: 'dusk',         at: 0.64, tint: [0.68, 0.58, 0.74], angle: 3.2,  shadowLen: 2.6, shadow: 0.4, night: 0.5,  cloud: 0.4 },
  { name: 'night',        at: 0.82, tint: [0.5,  0.6,  0.82], angle: 1.6,  shadowLen: 1.4, shadow: 0.4, night: 1.0,  cloud: 0.2 },
]

export function lerpPhase(a, b, t) {
  const lerp = (x, y) => x + (y - x) * t
  return {
    tint:      a.tint.map((v, i) => lerp(v, b.tint[i])),
    angle:     lerp(a.angle, b.angle),
    shadowLen: lerp(a.shadowLen, b.shadowLen),
    shadow:    lerp(a.shadow, b.shadow),
    night:     lerp(a.night, b.night),
    cloud:     lerp(a.cloud, b.cloud),
  }
}
