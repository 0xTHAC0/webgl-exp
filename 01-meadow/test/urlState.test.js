import { describe, expect, it } from 'vitest'
import {
  BLADE_LIMITS, BLADE_PRESETS, DEFAULT_BLADES, DEFAULT_SEASON, DEFAULT_SEED, PHASES, SEASONS,
  clampBlade, normaliseBlades, normaliseSeed,
} from '../src/meadow/settings.js'
import { readUrlState, toQuery, toShareUrl } from '../src/meadow/urlState.js'

describe('normaliseSeed', () => {
  it('keeps a whole number as it is', () => {
    expect(normaliseSeed(42)).toBe(42)
    expect(normaliseSeed(DEFAULT_SEED)).toBe(DEFAULT_SEED)
  })

  it('reads a numeric string as that number', () => {
    expect(normaliseSeed('42')).toBe(42)
    expect(normaliseSeed(' 42 ')).toBe(42)
  })

  it('hashes a word into a stable seed', () => {
    expect(normaliseSeed('spring')).toBe(normaliseSeed('spring'))
    expect(normaliseSeed('spring')).not.toBe(normaliseSeed('summer'))
  })

  it('always lands on a usable 32-bit integer', () => {
    for (const input of [0, -7, 3.9, 2 ** 40, 'x', 'a much longer phrase', '0', 'ß✿']) {
      const seed = normaliseSeed(input)
      expect(Number.isInteger(seed)).toBe(true)
      expect(seed).toBeGreaterThanOrEqual(0)
      expect(seed).toBeLessThanOrEqual(0xffffffff)
    }
  })

  it('falls back to the shipped meadow for nothing usable', () => {
    for (const input of [undefined, null, '', '   ', NaN, Infinity, {}, []]) {
      expect(normaliseSeed(input)).toBe(DEFAULT_SEED)
    }
  })
})

describe('blade settings', () => {
  it('clamps each setting into its slider range', () => {
    for (const [key, [min, max]] of Object.entries(BLADE_LIMITS)) {
      expect(clampBlade(key, -999)).toBe(min)
      expect(clampBlade(key, 999)).toBe(max)
      expect(clampBlade(key, (min + max) / 2)).toBeCloseTo((min + max) / 2, 12)
    }
  })

  it('fills in anything missing', () => {
    expect(normaliseBlades({})).toEqual(DEFAULT_BLADES)
    expect(normaliseBlades(undefined)).toEqual(DEFAULT_BLADES)
    expect(normaliseBlades({ curl: 0.5 })).toEqual({ ...DEFAULT_BLADES, curl: 0.5 })
  })

  it('rejects junk without producing NaN', () => {
    const blades = normaliseBlades({ width: 'wide', curl: NaN, fullness: null })
    for (const value of Object.values(blades)) expect(Number.isFinite(value)).toBe(true)
  })

  it('has a default inside every range', () => {
    for (const [key, [min, max]] of Object.entries(BLADE_LIMITS)) {
      expect(DEFAULT_BLADES[key]).toBeGreaterThanOrEqual(min)
      expect(DEFAULT_BLADES[key]).toBeLessThanOrEqual(max)
    }
  })

  it('has every preset inside every range and complete', () => {
    for (const [name, preset] of Object.entries(BLADE_PRESETS)) {
      expect(Object.keys(preset).sort(), name).toEqual(Object.keys(DEFAULT_BLADES).sort())
      for (const [key, [min, max]] of Object.entries(BLADE_LIMITS)) {
        expect(preset[key], `${name}.${key}`).toBeGreaterThanOrEqual(min)
        expect(preset[key], `${name}.${key}`).toBeLessThanOrEqual(max)
      }
    }
  })

  it('ships "original" as the default blade', () => {
    expect(BLADE_PRESETS.original).toEqual(DEFAULT_BLADES)
  })
})

describe('readUrlState', () => {
  it('gives the shipped meadow for an empty query', () => {
    expect(readUrlState('')).toEqual({
      seed: DEFAULT_SEED,
      season: DEFAULT_SEASON,
      phase: null,
      blades: { ...DEFAULT_BLADES },
      hasSeed: false,
      hasBlades: false,
    })
  })

  it('reads a seed, a phase and blade settings', () => {
    const state = readUrlState('?seed=7&phase=golden-hour&c=1.2')
    expect(state.seed).toBe(7)
    expect(state.phase).toBe(PHASES.findIndex((p) => p.name === 'golden hour'))
    expect(state.blades.curl).toBe(1.2)
    expect(state.hasSeed).toBe(true)
    expect(state.hasBlades).toBe(true)
  })

  it('ignores a phase it does not know', () => {
    expect(readUrlState('?phase=teatime').phase).toBe(null)
  })

  it('clamps blade settings from a hand-edited link', () => {
    const state = readUrlState('?f=99&c=-99')
    expect(state.blades.fullness).toBe(BLADE_LIMITS.fullness[1])
    expect(state.blades.curl).toBe(BLADE_LIMITS.curl[0])
  })

  it('survives junk without throwing or producing NaN', () => {
    for (const query of ['?seed=', '?f=abc', '?phase=', '?seed=%E2%9C%BF&b=NaN', '?=&&&']) {
      const state = readUrlState(query)
      expect(Number.isFinite(state.seed)).toBe(true)
      for (const value of Object.values(state.blades)) expect(Number.isFinite(value)).toBe(true)
    }
  })

  it('accepts a word as a seed', () => {
    expect(readUrlState('?seed=spring').seed).toBe(normaliseSeed('spring'))
  })
})

describe('toQuery', () => {
  it('writes nothing for the shipped meadow', () => {
    expect(toQuery({ seed: DEFAULT_SEED, phase: null, blades: DEFAULT_BLADES })).toBe('')
  })

  it('leaves out every setting still at its default', () => {
    const query = toQuery({ seed: DEFAULT_SEED, phase: null, blades: { ...DEFAULT_BLADES, curl: 0.4 } })
    expect(query).toBe('?c=0.4')
  })

  it('names the phase rather than numbering it', () => {
    expect(toQuery({ seed: DEFAULT_SEED, phase: 2, blades: DEFAULT_BLADES })).toBe('?phase=golden-hour')
  })

  it('round-trips through readUrlState', () => {
    const state = { seed: 1234, phase: 3, blades: { ...DEFAULT_BLADES, curl: 1.25, width: 1.4 } }
    const back = readUrlState(toQuery(state))
    expect(back.seed).toBe(state.seed)
    expect(back.phase).toBe(state.phase)
    expect(back.blades).toEqual(state.blades)
  })

  it('round-trips every preset at every phase', () => {
    for (const blades of Object.values(BLADE_PRESETS)) {
      for (let phase = 0; phase < PHASES.length; phase++) {
        const back = readUrlState(toQuery({ seed: 99, phase, blades }))
        expect(back.phase).toBe(phase)
        for (const key of Object.keys(DEFAULT_BLADES)) expect(back.blades[key]).toBeCloseTo(blades[key], 3)
      }
    }
  })
})

describe('seasons', () => {
  it('ships summer, which must be the meadow as it was before seasons existed', () => {
    const summer = SEASONS[DEFAULT_SEASON]
    expect(summer.name).toBe('summer')
    expect(summer.tint).toEqual([1, 1, 1])
    expect(summer.flowers).toBe(1)
    expect(summer.dry).toBe(0)
  })

  it('describes every season fully and sanely', () => {
    for (const season of SEASONS) {
      expect(season.tint).toHaveLength(3)
      for (const channel of season.tint) expect(channel).toBeGreaterThan(0.5)
      expect(season.flowers).toBeGreaterThan(0)
      expect(season.dry).toBeGreaterThanOrEqual(0)
      expect(season.dry).toBeLessThanOrEqual(1)
    }
  })

  it('reads a season by name and ignores one it does not know', () => {
    expect(readUrlState('?season=autumn').season).toBe(SEASONS.findIndex((s) => s.name === 'autumn'))
    expect(readUrlState('?season=monsoon').season).toBe(DEFAULT_SEASON)
    expect(readUrlState('?season=').season).toBe(DEFAULT_SEASON)
  })

  it('leaves summer out of a link and names the rest', () => {
    expect(toQuery({ seed: DEFAULT_SEED, season: DEFAULT_SEASON, phase: null, blades: DEFAULT_BLADES })).toBe('')
    expect(toQuery({ seed: DEFAULT_SEED, season: 3, phase: null, blades: DEFAULT_BLADES })).toBe('?season=winter')
  })

  it('round-trips every season', () => {
    for (let season = 0; season < SEASONS.length; season++) {
      expect(readUrlState(toQuery({ seed: DEFAULT_SEED, season, phase: null, blades: DEFAULT_BLADES })).season)
        .toBe(season)
    }
  })
})

describe('toShareUrl', () => {
  it('replaces the query and drops the hash', () => {
    const url = toShareUrl({ seed: 5, phase: null, blades: DEFAULT_BLADES }, 'https://example.com/labs/meadow?old=1#top')
    expect(url).toBe('https://example.com/labs/meadow?seed=5')
  })

  it('leaves a clean URL clean for the shipped meadow', () => {
    const url = toShareUrl({ seed: DEFAULT_SEED, phase: null, blades: DEFAULT_BLADES }, 'https://example.com/m')
    expect(url).toBe('https://example.com/m')
  })
})
