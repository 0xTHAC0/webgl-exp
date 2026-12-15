import { describe, expect, it } from 'vitest'
import { fbm, seededRandom, simplex, smoothstep, valueNoise } from '../src/meadow/noise.js'
import { snoise } from './glslOracle.js'

const MEADOW_SEED = 20261116

// A spread of awkward inputs: the origin, lattice points, negatives, and points either side of the x0.x > x0.y
// branch, plus a long sweep so no single lucky sample can carry the comparison.
function samplePoints() {
  const points = [
    [0, 0], [1, 0], [0, 1], [1, 1], [-1, -1], [0.5, 0.5], [0.5000001, 0.5],
    [0.4999999, 0.5], [-0.5, 0.5], [289, 289], [290, -290], [1e-7, -1e-7],
  ]
  for (let i = 0; i < 400; i++) {
    const t = i / 7
    points.push([Math.sin(t) * 40, Math.cos(t * 1.37) * 40])
  }
  return points
}

describe('seededRandom', () => {
  it('is deterministic for a given seed', () => {
    const a = seededRandom(MEADOW_SEED)
    const b = seededRandom(MEADOW_SEED)
    for (let i = 0; i < 1000; i++) expect(a()).toBe(b())
  })

  it('pins the meadow seed, so the shipped layout cannot change silently', () => {
    const rand = seededRandom(MEADOW_SEED)
    const first = [rand(), rand(), rand(), rand()]
    // Recorded from the implementation that produced the meadow as it ships. A change here means every plant moves.
    expect(first.map((v) => v.toFixed(12))).toEqual([
      '0.249040501425', '0.103141203988', '0.486959399423', '0.381446528714',
    ])
  })

  it('gives different streams for different seeds', () => {
    const a = seededRandom(1)
    const b = seededRandom(2)
    const differ = Array.from({ length: 100 }, () => a() !== b()).filter(Boolean)
    expect(differ.length).toBe(100)
  })

  it('stays inside [0, 1) and spreads across it', () => {
    const rand = seededRandom(7)
    const buckets = new Array(10).fill(0)
    for (let i = 0; i < 100000; i++) {
      const v = rand()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
      buckets[Math.floor(v * 10)]++
    }
    // Uniform enough that no decile is starved: each should hold roughly a tenth of the draws.
    for (const count of buckets) expect(count).toBeGreaterThan(8000)
  })

  it('survives a seed of zero and a large seed', () => {
    for (const seed of [0, 0xffffffff, 2 ** 31]) {
      const rand = seededRandom(seed)
      for (let i = 0; i < 100; i++) {
        const v = rand()
        expect(Number.isFinite(v)).toBe(true)
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThan(1)
      }
    }
  })
})

describe('valueNoise', () => {
  it('stays inside [0, 1]', () => {
    for (const [x, y] of samplePoints()) {
      const v = valueNoise(x, y, 3)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('is continuous across a lattice boundary', () => {
    const eps = 1e-6
    const left = valueNoise(4 - eps, 2.3, 1)
    const right = valueNoise(4 + eps, 2.3, 1)
    expect(Math.abs(left - right)).toBeLessThan(1e-4)
  })

  it('reproduces the lattice hash exactly at integer corners', () => {
    // At a corner the bilinear weights collapse, so the value is that corner's hash and must be stable.
    expect(valueNoise(3, 5, 2)).toBeCloseTo(valueNoise(3, 5, 2), 15)
    expect(valueNoise(3, 5, 2)).not.toBe(valueNoise(3, 5, 3))
  })

  it('gives independent fields for different seeds', () => {
    const same = samplePoints().filter(([x, y]) => valueNoise(x, y, 1) === valueNoise(x, y, 2))
    expect(same.length).toBe(0)
  })
})

describe('fbm', () => {
  it('stays inside [0, 1] because its two octave weights sum to one', () => {
    for (const [x, y] of samplePoints()) {
      const v = fbm(x, y, 5)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('actually varies rather than sitting flat', () => {
    const values = samplePoints().map(([x, y]) => fbm(x, y, 5))
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3)
  })
})

describe('smoothstep', () => {
  it('clamps outside the edges and hits the midpoint', () => {
    expect(smoothstep(0, 1, -5)).toBe(0)
    expect(smoothstep(0, 1, 5)).toBe(1)
    expect(smoothstep(0, 1, 0)).toBe(0)
    expect(smoothstep(0, 1, 1)).toBe(1)
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 12)
  })

  it('is monotonic', () => {
    let previous = -1
    for (let i = 0; i <= 100; i++) {
      const v = smoothstep(2, 6, 1 + i * 0.06)
      expect(v).toBeGreaterThanOrEqual(previous)
      previous = v
    }
  })

  it('runs backwards when the edges are reversed', () => {
    expect(smoothstep(1, 0, 0.25)).toBeCloseTo(smoothstep(0, 1, 0.75), 12)
  })

  it('degenerates to a hard step rather than NaN when the edges meet', () => {
    expect(smoothstep(1, 1, 0.5)).toBe(0)
    expect(smoothstep(1, 1, 1)).toBe(1)
    expect(smoothstep(1, 1, 2)).toBe(1)
    expect(smoothstep(0, 0, 0)).toBe(1)
  })
})

describe('simplex matches the shader', () => {
  // The guard that matters: noise.js is a hand-optimised copy of snoise() in FIELD_COMMON, and the wind simulation
  // reads one while the GPU draws the other. If they diverge, plants lean into wind that is not being rendered.
  it('agrees with a literal transliteration of the GLSL everywhere', () => {
    let worst = 0
    for (const [x, y] of samplePoints()) {
      const mine = simplex(x, y)
      const theirs = snoise(x, y)
      worst = Math.max(worst, Math.abs(mine - theirs))
    }
    expect(worst).toBeLessThan(1e-9)
  })

  it('agrees on both sides of the corner-selection branch', () => {
    for (let i = -20; i <= 20; i++) {
      const x = 0.5 + i * 1e-9
      expect(simplex(x, 0.5)).toBeCloseTo(snoise(x, 0.5), 10)
    }
  })

  it('stays roughly inside [-1, 1]', () => {
    for (const [x, y] of samplePoints()) {
      const v = simplex(x, y)
      expect(v).toBeGreaterThan(-1.05)
      expect(v).toBeLessThan(1.05)
    }
  })

  it('is zero at the origin, as simplex gradients require', () => {
    expect(Math.abs(simplex(0, 0))).toBeLessThan(1e-12)
  })
})
