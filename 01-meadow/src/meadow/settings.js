// The meadow's plain settings: the times of day, the blade tuning range, and the seed. No WebGL and no three.js in
// here, so the UI, the URL state and the tests can all read the same numbers without starting a renderer.

export const PHASES = [
  { name: 'dawn', at: 0, tint: [0.93, 0.77, 0.73], angle: 0.2, shadowLen: 2.2, shadow: 0.7, night: 0.12, cloud: 0.7 },
  { name: 'midday', at: 0.22, tint: [1, 1, 1], angle: 2.1, shadowLen: 1, shadow: 1, night: 0, cloud: 1 },
  { name: 'golden hour', at: 0.5, tint: [1.1, 0.9, 0.66], angle: 2.95, shadowLen: 2.4, shadow: 0.9, night: 0, cloud: 0.8 },
  { name: 'dusk', at: 0.64, tint: [0.68, 0.58, 0.74], angle: 3.2, shadowLen: 2.6, shadow: 0.4, night: 0.5, cloud: 0.4 },
  { name: 'night', at: 0.82, tint: [0.5, 0.6, 0.82], angle: 1.6, shadowLen: 1.4, shadow: 0.4, night: 1, cloud: 0.2 },
]

// Blade tuning. These defaults reproduce the original blade exactly.
export const DEFAULT_BLADES = { width: 1, fullness: 2.4, tipTaper: 1, curl: 0, brightness: 1 }

// [min, max, step] per setting. The sliders, the shareable link and the presets all work inside these.
export const BLADE_LIMITS = {
  fullness: [1.2, 5, 0.05],
  tipTaper: [0.4, 1, 0.01],
  width: [0.55, 1.65, 0.01],
  curl: [0, 1.8, 0.01],
  brightness: [0.65, 1.45, 0.01],
}

// Named starting points for the sliders. Each is a point in the space DEFAULT_BLADES sits in, nothing more.
export const BLADE_PRESETS = {
  original: { ...DEFAULT_BLADES },
  wild: { width: 1.15, fullness: 3.1, tipTaper: 0.92, curl: 0.85, brightness: 1.05 },
  lawn: { width: 0.85, fullness: 1.6, tipTaper: 1, curl: 0.12, brightness: 0.92 },
  wheat: { width: 1.4, fullness: 4.2, tipTaper: 0.62, curl: 0.3, brightness: 1.22 },
}

/**
 * The year, as a second axis beside the time of day.
 *
 * `tint` multiplies the light, `flowers` scales how many of each kind come up, and `dry` is how much of the grass
 * has gone to straw. Summer is exactly the meadow that ships — tint of one, flowers unscaled, nothing dried —
 * so the default is unchanged and every other season is a departure from it.
 */
export const SEASONS = [
  { name: 'spring', tint: [0.96, 1.03, 0.95], flowers: 1.45, dry: 0 },
  { name: 'summer', tint: [1, 1, 1], flowers: 1, dry: 0 },
  { name: 'autumn', tint: [1.09, 0.94, 0.76], flowers: 0.5, dry: 0.55 },
  { name: 'winter', tint: [0.87, 0.92, 1.02], flowers: 0.1, dry: 0.82 },
]

export const DEFAULT_SEASON = 1 // summer, the meadow as it ships

// What the pointer can be holding. 'hand' brushes, 'scythe' mows, 'gust' blows the grass flat, 'water' makes cut
// ground grow back in seconds instead of the best part of a minute.
export const TOOLS = ['hand', 'scythe', 'gust', 'water']

/**
 * What each hand gesture does.
 *
 * Counting on your fingers picks a tool, a fist stops the clock, and a flat palm sweeps the sky on to the next
 * time of day. Every gesture does something the others do not: one finger and an open hand both used to mean
 * "the hand", which made the open hand a gesture with no effect.
 *
 * `tool` and `freeze` describe a state and hold for as long as the gesture does. `once` fires on the change
 * instead, so holding a palm up does not race through the day.
 */
export const GESTURE_ACTIONS = {
  fist: { freeze: true, label: 'Fist · stop time' },
  one: { tool: 'hand', label: 'One · brush' },
  two: { tool: 'scythe', label: 'Two · scythe' },
  three: { tool: 'gust', label: 'Three · gust' },
  four: { tool: 'water', label: 'Four · water' },
  open: { once: 'nextPhase', label: 'Palm · next hour' },
}

/**
 * Turn a settled gesture into what the meadow should be doing.
 *
 * Returns { tool, frozen, trigger }: the first two are the state to hold, and `trigger` is a one-shot the caller
 * should act on only when the gesture has just changed. An unrecognised gesture, or no hand at all, changes
 * nothing — it reports back what it was already given.
 */
export function gestureAction(gesture, current = { tool: 'hand', frozen: false }) {
  const action = GESTURE_ACTIONS[gesture]
  if (!action) return { tool: current.tool, frozen: current.frozen, trigger: null }
  return {
    tool: action.tool ?? current.tool,
    // Anything that is not a fist lets the clock run again, including the one-shots.
    frozen: !!action.freeze,
    trigger: action.once ?? null,
  }
}

// The seed the meadow ships with. Every plant's position, height, tone and tilt comes out of this one number, so
// the same seed always grows the same meadow and a different one grows a different meadow on the same terrain.
export const DEFAULT_SEED = 20261116

/**
 * Coerce anything into a usable 32-bit seed. Numbers are taken as they are; a string is hashed, so "spring" is a
 * seed as much as 42 is. Anything unusable falls back to the meadow that ships.
 */
export function normaliseSeed(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.abs(Math.trunc(value)) >>> 0
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim()
    if (/^\d+$/.test(text)) return Number(text) >>> 0
    let h = 2166136261
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
    return (h >>> 0) || 1
  }
  return DEFAULT_SEED
}

/** Clamp one blade setting into its slider range. */
export const clampBlade = (key, value) => {
  const limits = BLADE_LIMITS[key]
  if (!limits || !Number.isFinite(value)) return DEFAULT_BLADES[key]
  return Math.min(limits[1], Math.max(limits[0], value))
}

/** Fill in anything missing and clamp the rest, so no caller can hand the shader an out-of-range blade. */
export const normaliseBlades = (settings) => Object.fromEntries(
  Object.keys(DEFAULT_BLADES).map((key) => [key, clampBlade(key, settings?.[key] ?? DEFAULT_BLADES[key])]),
)
