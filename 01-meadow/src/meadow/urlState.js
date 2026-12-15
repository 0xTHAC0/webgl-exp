// A meadow you can link to. The seed, the time of day and the blade settings travel in the query string, so a
// meadow somebody liked can be shared as a URL and comes back exactly as it was.
//
// Nothing here touches the engine: it reads and writes plain state, and App.jsx hands that state to createMeadow.
// Anything missing or malformed is simply left at its default, so a hand-edited link can never break the page.

import {
  DEFAULT_BLADES, DEFAULT_SEASON, DEFAULT_SEED, PHASES, SEASONS, clampBlade, normaliseSeed,
} from './settings.js'

// Short query keys, one per blade setting, so a shared link stays readable.
const BLADE_KEYS = { w: 'width', f: 'fullness', t: 'tipTaper', c: 'curl', b: 'brightness' }

const phaseSlug = (name) => name.replace(/\s+/g, '-')

/**
 * Read the meadow described by a query string (defaults to the page's own). `hasSeed` and `hasBlades` say whether
 * the link actually asked for those, so a caller can tell "the default" apart from "spelled out as the default".
 */
export function readUrlState(search = typeof location === 'undefined' ? '' : location.search) {
  const params = new URLSearchParams(search)
  const state = {
    seed: DEFAULT_SEED,
    season: DEFAULT_SEASON,
    phase: null,
    blades: { ...DEFAULT_BLADES },
    hasSeed: params.has('seed'),
    hasBlades: Object.keys(BLADE_KEYS).some((key) => params.has(key)),
  }

  if (params.has('seed')) state.seed = normaliseSeed(params.get('seed'))

  const wanted = params.get('season')
  if (wanted) {
    const index = SEASONS.findIndex((s) => s.name === wanted.toLowerCase())
    if (index >= 0) state.season = index
  }

  const phase = params.get('phase')
  if (phase) {
    const index = PHASES.findIndex((p) => phaseSlug(p.name) === phase.toLowerCase())
    if (index >= 0) state.phase = index
  }

  for (const [key, name] of Object.entries(BLADE_KEYS)) {
    const raw = params.get(key)
    if (raw === null) continue
    const value = Number(raw)
    if (Number.isFinite(value)) state.blades[name] = clampBlade(name, value)
  }

  return state
}

/** Build the query string for a meadow, leaving out everything still at its default. */
export function toQuery({ seed, season, phase, blades }) {
  const params = new URLSearchParams()
  if (seed !== undefined && normaliseSeed(seed) !== DEFAULT_SEED) params.set('seed', String(normaliseSeed(seed)))
  if (season !== undefined && season !== DEFAULT_SEASON && SEASONS[season]) params.set('season', SEASONS[season].name)
  if (phase !== null && phase !== undefined && PHASES[phase]) params.set('phase', phaseSlug(PHASES[phase].name))
  for (const [key, name] of Object.entries(BLADE_KEYS)) {
    const value = blades?.[name]
    if (value !== undefined && Math.abs(value - DEFAULT_BLADES[name]) > 1e-9) params.set(key, String(Number(value.toFixed(3))))
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** The full shareable URL for a meadow. */
export function toShareUrl(state, base = typeof location === 'undefined' ? 'http://localhost/' : location.href) {
  const url = new URL(base)
  url.search = toQuery(state)
  url.hash = ''
  return url.toString()
}

/** Keep the address bar in step without adding history entries, so Back still leaves the page. */
export function syncUrl(state) {
  if (typeof history === 'undefined') return
  const next = toShareUrl(state)
  if (next !== location.href) history.replaceState(null, '', next)
}

/** A fresh seed to hand to setSeed(). */
export const randomSeed = () => Math.floor(Math.random() * 0xffffffff) >>> 0
