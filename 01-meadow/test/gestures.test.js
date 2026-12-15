import { describe, expect, it } from 'vitest'
import { classifyHand, createGestureSmoother } from '../src/meadow/gestures.js'
import { GESTURE_ACTIONS, TOOLS, gestureAction } from '../src/meadow/settings.js'

// Reading fingers off 21 landmarks is ordinary geometry, so it is tested as such: build a hand with chosen
// fingers straight and the rest curled, and check what comes back. No camera and no model involved.

const FINGER_ORDER = ['thumb', 'index', 'middle', 'ring', 'pinky']

// A hand pointing up the screen from a wrist at the origin. A straight finger reaches well past its knuckle; a
// curled one stops short of it, which is what a real curled finger does.
function hand(extended = [], { spread = 0.08, rotate = 0 } = {}) {
  const points = new Array(21)
  points[0] = { x: 0, y: 0, z: 0 }

  const place = (index, across, along) => {
    const x = across * Math.cos(rotate) - along * Math.sin(rotate)
    const y = across * Math.sin(rotate) + along * Math.cos(rotate)
    points[index] = { x, y, z: 0 }
  }

  FINGER_ORDER.forEach((name, i) => {
    const across = (i - 2) * spread
    const up = extended.includes(name)
    const base = 4 * i + 1
    const knuckleAt = 0.5
    // mcp, pip, dip, tip — the tip beyond the knuckle when straight, short of it when curled
    place(base, across, 0.25)
    place(base + 1, across, knuckleAt)
    place(base + 2, across, up ? 0.72 : 0.42)
    place(base + 3, across, up ? 0.95 : 0.3)
  })

  return points
}

describe('classifyHand', () => {
  it('counts no fingers on a fist', () => {
    const read = classifyHand(hand([]))
    expect(read.gesture).toBe('fist')
    expect(read.fingers).toBe(0)
  })

  it('counts every finger on an open hand', () => {
    const read = classifyHand(hand(FINGER_ORDER))
    expect(read.gesture).toBe('open')
    expect(read.fingers).toBe(5)
  })

  it('counts one, two, three and four', () => {
    expect(classifyHand(hand(['index'])).gesture).toBe('one')
    expect(classifyHand(hand(['index', 'middle'])).gesture).toBe('two')
    expect(classifyHand(hand(['index', 'middle', 'ring'])).gesture).toBe('three')
    expect(classifyHand(hand(['index', 'middle', 'ring', 'pinky'])).gesture).toBe('four')
  })

  it('says which fingers are up, not just how many', () => {
    const read = classifyHand(hand(['index', 'pinky']))
    expect(read.extended.sort()).toEqual(['index', 'pinky'])
  })

  it('reads the same hand held at an angle', () => {
    // Everything is measured from the wrist, so turning the hand must not change the count.
    for (const rotate of [0, 0.6, 1.4, -1.1, Math.PI / 2, Math.PI]) {
      expect(classifyHand(hand(['index', 'middle'], { rotate })).gesture, `rotated ${rotate}`).toBe('two')
    }
  })

  it('reads the same hand at any distance from the camera', () => {
    const near = classifyHand(hand(['index', 'middle', 'ring']))
    const far = classifyHand(hand(['index', 'middle', 'ring']).map((p) => ({ x: p.x * 0.2, y: p.y * 0.2, z: 0 })))
    expect(far.gesture).toBe(near.gesture)
  })

  it('reads the same hand moved away from the origin', () => {
    const shifted = hand(['index']).map((p) => ({ x: p.x + 3.5, y: p.y - 2, z: 0 }))
    expect(classifyHand(shifted).gesture).toBe('one')
  })

  it('refuses anything that is not a hand', () => {
    for (const input of [null, undefined, [], [{ x: 0, y: 0 }], 'hand', 42, new Array(21).fill(null)]) {
      expect(classifyHand(input).gesture).toBe('none')
    }
  })

  it('refuses landmarks with a NaN in them rather than guessing', () => {
    const broken = hand(['index'])
    broken[8] = { x: NaN, y: 0.5, z: 0 }
    expect(classifyHand(broken).gesture).toBe('none')
  })

  it('survives every landmark sitting on the wrist', () => {
    const collapsed = new Array(21).fill(null).map(() => ({ x: 0, y: 0, z: 0 }))
    const read = classifyHand(collapsed)
    expect(read.gesture).toBe('fist')
    expect(Number.isFinite(read.fingers)).toBe(true)
  })
})

describe('createGestureSmoother', () => {
  it('does not believe a gesture until it has held', () => {
    const smoother = createGestureSmoother(3)
    expect(smoother.feed('two')).toBe('none')
    expect(smoother.feed('two')).toBe('none')
    expect(smoother.feed('two')).toBe('two')
  })

  it('ignores a single frame of something else', () => {
    const smoother = createGestureSmoother(3)
    for (let i = 0; i < 4; i++) smoother.feed('open')
    expect(smoother.current).toBe('open')
    expect(smoother.feed('fist')).toBe('open')
    expect(smoother.feed('open')).toBe('open')
    expect(smoother.current).toBe('open')
  })

  it('changes once the new gesture holds', () => {
    const smoother = createGestureSmoother(2)
    smoother.feed('open')
    smoother.feed('open')
    expect(smoother.feed('fist')).toBe('open')
    expect(smoother.feed('fist')).toBe('fist')
  })

  it('holds the last gesture while the hand flickers in and out', () => {
    const smoother = createGestureSmoother(4)
    for (let i = 0; i < 5; i++) smoother.feed('three')
    expect(smoother.feed('none')).toBe('three')
    expect(smoother.feed('three')).toBe('three')
    expect(smoother.feed('none')).toBe('three')
  })

  it('goes back to nothing when reset', () => {
    const smoother = createGestureSmoother(1)
    smoother.feed('fist')
    expect(smoother.current).toBe('fist')
    expect(smoother.reset()).toBe('none')
  })
})

describe('gestureAction', () => {
  it('stops time on a fist and starts it again on anything else', () => {
    expect(gestureAction('fist', { tool: 'hand', frozen: false }).frozen).toBe(true)
    expect(gestureAction('open', { tool: 'hand', frozen: true }).frozen).toBe(false)
  })

  it('leaves the tool alone while frozen, so a fist does not also change tool', () => {
    expect(gestureAction('fist', { tool: 'scythe', frozen: false }).tool).toBe('scythe')
  })

  it('counts fingers onto tools', () => {
    expect(gestureAction('one').tool).toBe('hand')
    expect(gestureAction('two').tool).toBe('scythe')
    expect(gestureAction('three').tool).toBe('gust')
    expect(gestureAction('four').tool).toBe('water')
  })

  it('changes nothing for no hand or an unknown gesture', () => {
    const current = { tool: 'water', frozen: true }
    expect(gestureAction('none', current)).toEqual(current)
    expect(gestureAction('shaka', current)).toEqual(current)
    expect(gestureAction(undefined, current)).toEqual(current)
  })

  it('only ever names a tool the engine actually has', () => {
    for (const action of Object.values(GESTURE_ACTIONS)) {
      if (action.tool) expect(TOOLS).toContain(action.tool)
    }
  })

  it('gives every gesture a label for the on-screen list', () => {
    for (const [name, action] of Object.entries(GESTURE_ACTIONS)) {
      expect(action.label, name).toBeTruthy()
    }
  })
})
