// Brushing and mowing without a pointer.
//
// The meadow's whole interaction was a pointer sweeping over the canvas, which left it out of reach for anyone
// navigating by keyboard. The arrow keys (or WASD) drive a cursor across the field, space or enter presses it, and
// escape puts it away. It feeds the engine the same virtual pointer the camera does, so brushing, picking, the
// vortex and the scythe all work exactly as they do under a mouse.
//
// createKeyboardCursor() is the state machine on its own, with no DOM in it, so it can be tested directly.

// Direction per key. Screen up is +y, matching the world the engine reports into.
const KEYS = {
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, 1], s: [0, -1], a: [-1, 0], d: [1, 0],
}
const PRESS_KEYS = new Set([' ', 'Enter'])

const SPEED = 0.42 // of the view per second
const FAST = 2.3 // with shift held
const LIMIT = 0.5 // the cursor stays inside the view

/** The cursor as plain state: which keys are held, where it is, and whether it is pressed. */
export function createKeyboardCursor() {
  const held = new Set()
  let x = 0
  let y = 0
  let down = false
  let fast = false

  return {
    /** Returns true when the key was one of ours, so the caller knows to swallow it. */
    press(key, shift = false) {
      fast = shift
      if (KEYS[key]) {
        held.add(key)
        return true
      }
      if (PRESS_KEYS.has(key)) {
        down = true
        return true
      }
      return false
    },

    release(key, shift = false) {
      fast = shift
      if (KEYS[key]) {
        held.delete(key)
        return true
      }
      if (PRESS_KEYS.has(key)) {
        down = false
        return true
      }
      return false
    },

    /** Nothing held and nothing pressed: the cursor is resting and the caller can stop its loop. */
    get idle() {
      return held.size === 0 && !down
    },

    /** Move by one frame and report where the cursor is now. */
    step(dt) {
      // A tab waking up, or a first frame with no previous timestamp, can hand over a step that is not a number.
      const elapsed = Number.isFinite(dt) ? Math.max(0, Math.min(0.2, dt)) : 0
      let dx = 0
      let dy = 0
      for (const key of held) {
        dx += KEYS[key][0]
        dy += KEYS[key][1]
      }
      // Diagonals move at the same speed as the straight directions rather than faster.
      const length = Math.hypot(dx, dy)
      if (length > 0) {
        const travel = (SPEED * (fast ? FAST : 1) * elapsed) / length
        x = Math.max(-LIMIT, Math.min(LIMIT, x + dx * travel))
        y = Math.max(-LIMIT, Math.min(LIMIT, y + dy * travel))
      }
      return { x, y, down }
    },

    /** Put it back in the middle with nothing held, as escape does. */
    reset() {
      held.clear()
      down = false
      x = 0
      y = 0
      return { x, y, down }
    },

    get state() {
      return { x, y, down }
    },
  }
}

/**
 * Wire the cursor to the window and report it to `onChange(sample | null)`, where null means the keyboard has let
 * go of the meadow. Returns a stop function.
 */
export function startKeyboardPointer(onChange) {
  const cursor = createKeyboardCursor()
  let active = false
  let frame = 0
  let last = 0

  // Never steal a key from somebody typing a seed into the box.
  const typing = (event) => {
    const el = event.target
    return el instanceof HTMLElement
      && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
  }

  const tick = (now) => {
    frame = requestAnimationFrame(tick)
    const dt = last ? (now - last) / 1000 : 1 / 60
    last = now
    onChange(cursor.step(dt))
    if (cursor.idle) stopLoop()
  }

  const startLoop = () => {
    if (frame) return
    last = 0
    frame = requestAnimationFrame(tick)
  }

  const stopLoop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }

  const onKeyDown = (event) => {
    if (typing(event) || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape') {
      if (!active) return
      active = false
      cursor.reset()
      stopLoop()
      onChange(null)
      return
    }
    if (!cursor.press(event.key, event.shiftKey)) return
    event.preventDefault()
    active = true
    onChange(cursor.state)
    startLoop()
  }

  const onKeyUp = (event) => {
    if (!cursor.release(event.key, event.shiftKey)) return
    onChange(cursor.state)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)

  return () => {
    stopLoop()
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
  }
}
