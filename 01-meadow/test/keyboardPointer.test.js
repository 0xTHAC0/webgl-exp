import { describe, expect, it } from 'vitest'
import { createKeyboardCursor } from '../src/meadow/keyboardPointer.js'

const DT = 1 / 60

// Hold a set of keys for a while and report where the cursor ends up.
function drive(cursor, keys, seconds, shift = false) {
  for (const key of keys) cursor.press(key, shift)
  let sample
  for (let t = 0; t < seconds; t += DT) sample = cursor.step(DT)
  for (const key of keys) cursor.release(key, shift)
  return sample
}

describe('createKeyboardCursor', () => {
  it('starts in the middle, resting', () => {
    const cursor = createKeyboardCursor()
    expect(cursor.state).toEqual({ x: 0, y: 0, down: false })
    expect(cursor.idle).toBe(true)
  })

  it('does not drift when nothing is held', () => {
    const cursor = createKeyboardCursor()
    for (let i = 0; i < 100; i++) cursor.step(DT)
    expect(cursor.state).toEqual({ x: 0, y: 0, down: false })
  })

  it('moves the way the key points, with screen up as +y', () => {
    expect(drive(createKeyboardCursor(), ['ArrowRight'], 0.5).x).toBeGreaterThan(0)
    expect(drive(createKeyboardCursor(), ['ArrowLeft'], 0.5).x).toBeLessThan(0)
    expect(drive(createKeyboardCursor(), ['ArrowUp'], 0.5).y).toBeGreaterThan(0)
    expect(drive(createKeyboardCursor(), ['ArrowDown'], 0.5).y).toBeLessThan(0)
  })

  it('accepts WASD as well as the arrows', () => {
    const arrows = drive(createKeyboardCursor(), ['ArrowRight'], 0.5)
    const letters = drive(createKeyboardCursor(), ['d'], 0.5)
    expect(letters.x).toBeCloseTo(arrows.x, 10)
  })

  it('does not make diagonals faster than straight lines', () => {
    const straight = drive(createKeyboardCursor(), ['ArrowRight'], 0.5)
    const diagonal = drive(createKeyboardCursor(), ['ArrowRight', 'ArrowUp'], 0.5)
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(Math.abs(straight.x), 10)
  })

  it('cancels opposing keys instead of jittering', () => {
    const sample = drive(createKeyboardCursor(), ['ArrowLeft', 'ArrowRight'], 0.5)
    expect(sample.x).toBe(0)
    expect(sample.y).toBe(0)
  })

  it('goes faster with shift held', () => {
    const normal = drive(createKeyboardCursor(), ['ArrowRight'], 0.3)
    const quick = drive(createKeyboardCursor(), ['ArrowRight'], 0.3, true)
    expect(quick.x).toBeGreaterThan(normal.x * 1.5)
  })

  it('stops at the edge of the view rather than running off it', () => {
    const cursor = createKeyboardCursor()
    const sample = drive(cursor, ['ArrowRight', 'ArrowUp'], 30)
    expect(sample.x).toBeCloseTo(0.5, 10)
    expect(sample.y).toBeCloseTo(0.5, 10)

    const back = drive(cursor, ['ArrowLeft', 'ArrowDown'], 30)
    expect(back.x).toBeCloseTo(-0.5, 10)
    expect(back.y).toBeCloseTo(-0.5, 10)
  })

  it('presses and releases with space or enter', () => {
    for (const key of [' ', 'Enter']) {
      const cursor = createKeyboardCursor()
      cursor.press(key)
      expect(cursor.step(DT).down).toBe(true)
      expect(cursor.idle).toBe(false)
      cursor.release(key)
      expect(cursor.step(DT).down).toBe(false)
      expect(cursor.idle).toBe(true)
    }
  })

  it('keeps moving while pressed, so a sweep can mow', () => {
    const cursor = createKeyboardCursor()
    cursor.press(' ')
    const sample = drive(cursor, ['ArrowRight'], 0.4)
    expect(sample.down).toBe(true)
    expect(sample.x).toBeGreaterThan(0)
  })

  it('reports whether it recognised a key, so the caller knows what to swallow', () => {
    const cursor = createKeyboardCursor()
    expect(cursor.press('ArrowUp')).toBe(true)
    expect(cursor.press(' ')).toBe(true)
    expect(cursor.press('q')).toBe(false)
    expect(cursor.press('Tab')).toBe(false)
    expect(cursor.release('q')).toBe(false)
  })

  it('is busy while a key is held and idle again once it is let go', () => {
    const cursor = createKeyboardCursor()
    expect(cursor.idle).toBe(true)
    cursor.press('ArrowUp')
    expect(cursor.idle).toBe(false)
    cursor.release('ArrowUp')
    expect(cursor.idle).toBe(true)
  })

  it('goes back to the middle when reset', () => {
    const cursor = createKeyboardCursor()
    cursor.press(' ')
    drive(cursor, ['ArrowRight'], 0.6)
    expect(cursor.reset()).toEqual({ x: 0, y: 0, down: false })
    expect(cursor.idle).toBe(true)
  })

  it('survives an absurd or negative time step', () => {
    const cursor = createKeyboardCursor()
    cursor.press('ArrowRight')
    for (const dt of [0, -1, 1e9, NaN]) {
      const sample = cursor.step(dt)
      expect(Number.isFinite(sample.x)).toBe(true)
      expect(Number.isFinite(sample.y)).toBe(true)
      expect(Math.abs(sample.x)).toBeLessThanOrEqual(0.5)
    }
  })

  it('ignores a key released that was never held', () => {
    const cursor = createKeyboardCursor()
    cursor.release('ArrowLeft')
    expect(cursor.step(DT)).toEqual({ x: 0, y: 0, down: false })
  })
})
