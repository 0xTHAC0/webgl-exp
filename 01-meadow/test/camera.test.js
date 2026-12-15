import { describe, expect, it } from 'vitest'
import { GRID_H, GRID_W, createMotionTracker } from '../src/meadow/camera.js'

// The tracker is the part that decides what movement means. Feeding it synthetic frames checks the behaviour that
// matters — a still room reads as still, a moving blob is found where it actually is, and the reported direction
// matches the way the blob went — without needing a camera or a browser.

const DT = 1 / 30

const still = (level = 0.5) => new Float32Array(GRID_W * GRID_H).fill(level)

// A bright square of side `size` centred on (cx, cy) in grid cells.
function withBlob(cx, cy, size = 8, level = 0.5, blob = 1) {
  const frame = still(level)
  const half = size / 2
  for (let y = Math.max(0, Math.round(cy - half)); y < Math.min(GRID_H, Math.round(cy + half)); y++) {
    for (let x = Math.max(0, Math.round(cx - half)); x < Math.min(GRID_W, Math.round(cx + half)); x++) {
      frame[y * GRID_W + x] = blob
    }
  }
  return frame
}

// Settle the easing by feeding the same movement repeatedly, as a real hand held in place would.
function hold(tracker, frames, times = 12) {
  let sample
  for (let i = 0; i < times; i++) sample = tracker.feed(frames[i % frames.length], DT)
  return sample
}

describe('createMotionTracker', () => {
  it('reads the very first frame as still, having nothing to compare it with', () => {
    const sample = createMotionTracker().feed(withBlob(10, 10), DT)
    expect(sample.present).toBe(false)
    expect(sample.energy).toBe(0)
  })

  it('reads an unchanging picture as still', () => {
    const tracker = createMotionTracker()
    const frame = withBlob(24, 18)
    tracker.feed(frame, DT)
    for (let i = 0; i < 10; i++) {
      const sample = tracker.feed(frame, DT)
      expect(sample.present).toBe(false)
      expect(sample.energy).toBe(0)
    }
  })

  it('ignores faint sensor noise rather than calling it a wave', () => {
    const tracker = createMotionTracker()
    const base = still()
    tracker.feed(base, DT)
    const noisy = Float32Array.from(base, (v, i) => v + (i % 2 ? 0.01 : -0.01))
    expect(tracker.feed(noisy, DT).present).toBe(false)
  })

  // The test above only exercises the per-cell threshold: its changes are too faint for any cell to count, so a
  // tracker with no count floor at all would still pass it. This one changes a handful of cells hard, which is
  // what a hot pixel or a flickering lamp looks like, and pins the floor itself.
  it('ignores a few cells changing hard, however far they change', () => {
    const tracker = createMotionTracker()
    const base = still()
    tracker.feed(base, DT)
    const sparkle = Float32Array.from(base)
    for (let i = 0; i < 4; i++) sparkle[i * 137] = 1 // four cells, as far from 0.5 as they can go
    expect(tracker.feed(sparkle, DT).present).toBe(false)
  })

  it('believes a change once enough cells are in on it', () => {
    const tracker = createMotionTracker()
    const base = still()
    tracker.feed(base, DT)
    const several = Float32Array.from(base)
    for (let i = 0; i < 6; i++) several[i * 137] = 1 // the same change, two cells wider
    expect(tracker.feed(several, DT).present).toBe(true)
  })

  it('notices a blob appearing', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), DT)
    const sample = tracker.feed(withBlob(24, 18, 10), DT)
    expect(sample.present).toBe(true)
    expect(sample.energy).toBeGreaterThan(0)
  })

  it('finds movement on the side it is actually on, mirrored into view coordinates', () => {
    // The frame arrives already mirrored by the camera, so a blob on the right of the frame is on the right.
    const right = createMotionTracker()
    right.feed(still(), DT)
    const onRight = right.feed(withBlob(GRID_W * 0.8, GRID_H / 2, 10), DT)
    expect(onRight.x).toBeGreaterThan(0.15)

    const left = createMotionTracker()
    left.feed(still(), DT)
    const onLeft = left.feed(withBlob(GRID_W * 0.2, GRID_H / 2, 10), DT)
    expect(onLeft.x).toBeLessThan(-0.15)
  })

  it('puts the top of the frame at the top of the meadow', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), DT)
    // Row 0 is the top of the image, which is +y in world space.
    const high = tracker.feed(withBlob(GRID_W / 2, GRID_H * 0.15, 8), DT)
    expect(high.y).toBeGreaterThan(0.1)
  })

  it('stays inside the view it reports into', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), DT)
    for (const [x, y] of [[0, 0], [GRID_W, GRID_H], [GRID_W / 2, 0], [0, GRID_H]]) {
      const sample = tracker.feed(withBlob(x, y, 12), DT)
      expect(sample.x).toBeGreaterThanOrEqual(-0.5)
      expect(sample.x).toBeLessThanOrEqual(0.5)
      expect(sample.y).toBeGreaterThanOrEqual(-0.5)
      expect(sample.y).toBeLessThanOrEqual(0.5)
    }
  })

  it('reports travel in the direction the blob is going', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), DT)
    let sample
    for (let step = 0; step < 14; step++) sample = tracker.feed(withBlob(8 + step * 2.2, GRID_H / 2, 9), DT)
    expect(sample.present).toBe(true)
    expect(sample.dx).toBeGreaterThan(0)
    expect(Math.abs(sample.dy)).toBeLessThan(Math.abs(sample.dx))
  })

  it('reverses the reported travel when the blob turns round', () => {
    const forward = createMotionTracker()
    forward.feed(still(), DT)
    let going
    for (let step = 0; step < 14; step++) going = forward.feed(withBlob(8 + step * 2.2, GRID_H / 2, 9), DT)

    const backward = createMotionTracker()
    backward.feed(still(), DT)
    let coming
    for (let step = 0; step < 14; step++) coming = backward.feed(withBlob(40 - step * 2.2, GRID_H / 2, 9), DT)

    expect(Math.sign(going.dx)).toBe(-Math.sign(coming.dx))
  })

  it('gives a bigger wave more energy than a smaller one', () => {
    const small = createMotionTracker()
    small.feed(still(), DT)
    const gentle = small.feed(withBlob(GRID_W / 2, GRID_H / 2, 6), DT)

    const big = createMotionTracker()
    big.feed(still(), DT)
    const sweeping = big.feed(withBlob(GRID_W / 2, GRID_H / 2, 20), DT)

    expect(sweeping.energy).toBeGreaterThan(gentle.energy)
    expect(sweeping.energy).toBeLessThanOrEqual(1)
  })

  it('never reports energy above one, however violent the change', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(0), DT)
    expect(tracker.feed(still(1), DT).energy).toBe(1)
  })

  it('falls still again once the movement stops', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), DT)
    const moving = hold(tracker, [withBlob(14, 18, 9), withBlob(22, 18, 9)])
    expect(moving.present).toBe(true)
    const frozen = withBlob(22, 18, 9)
    tracker.feed(frozen, DT)
    expect(tracker.feed(frozen, DT).present).toBe(false)
  })

  it('survives a zero or absurd time step without producing NaN', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), 0)
    for (const dt of [0, -1, 1e-9, 1e6]) {
      const sample = tracker.feed(withBlob(20 + dt % 7, 18, 9), dt)
      for (const value of Object.values(sample)) {
        if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true)
      }
    }
  })

  it('recovers if the frame size changes underneath it', () => {
    const tracker = createMotionTracker()
    tracker.feed(still(), DT)
    expect(tracker.feed(new Float32Array(10).fill(0.5), DT).present).toBe(false)
    tracker.feed(still(), DT)
    expect(tracker.feed(withBlob(24, 18, 12), DT).present).toBe(true)
  })
})
