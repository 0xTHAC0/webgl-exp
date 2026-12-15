import { describe, expect, it } from 'vitest'
import { classifyHand, createGestureSmoother } from '../src/meadow/gestures.js'
import { GESTURE_ACTIONS, TOOLS, gestureAction } from '../src/meadow/settings.js'

// Reading fingers off 21 landmarks is ordinary geometry, so it is tested as such: build a hand with chosen
// fingers straight and the rest curled, and check what comes back. No camera and no model involved.

const FINGER_ORDER = ['thumb', 'index', 'middle', 'ring', 'pinky']

/**
 * A hand built the way MediaPipe numbers one, with the chosen fingers straight and the rest curled.
 *
 * The thumb is modelled the way a real thumb moves, because that is where the first attempt at this went wrong:
 * it does not curl down into the palm like the fingers, it folds sideways across it. Held out, it sits away from
 * the little finger; tucked, its tip comes across towards the pinky knuckle, while staying as far from the wrist
 * as ever. A model that curls the thumb like a finger would let a broken classifier pass.
 */
function hand(extended = [], { spread = 0.08, rotate = 0, scale = 1 } = {}) {
  const points = new Array(21)

  const place = (index, across, along) => {
    const x = (across * Math.cos(rotate) - along * Math.sin(rotate)) * scale
    const y = (across * Math.sin(rotate) + along * Math.cos(rotate)) * scale
    points[index] = { x, y, z: 0 }
  }

  place(0, 0, 0) // wrist

  // Thumb: out to the left of the palm, or folded across it to the right.
  const thumbOut = extended.includes('thumb')
  place(1, -0.1, 0.1) // cmc
  place(2, -0.17, 0.2) // mcp
  place(3, thumbOut ? -0.3 : -0.04, thumbOut ? 0.3 : 0.3) // ip
  place(4, thumbOut ? -0.42 : 0.12, thumbOut ? 0.42 : 0.33) // tip, across the palm when tucked

  // The four fingers, curling down towards the palm when not held up.
  ;['index', 'middle', 'ring', 'pinky'].forEach((name, i) => {
    const across = (i - 1) * spread
    const up = extended.includes(name)
    const base = 5 + i * 4
    place(base, across, 0.5) // mcp — the knuckle row
    place(base + 1, across, 0.68) // pip
    place(base + 2, across, up ? 0.86 : 0.6) // dip
    place(base + 3, across, up ? 1.0 : 0.45) // tip, back level with the knuckles when curled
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

  // The hands above are drawn with fingers either straight out or fully curled, which leaves a wide gap either
  // side of the line and lets any threshold between about 0.9 and 1.3 pass. That gap is where the bug lived: a
  // threshold set too low counts a half-curled finger as up, which is what made every fist read as "one". These
  // place the tips at a chosen reach instead, so the line itself is pinned rather than the easy cases.
  const handAtReach = (reach) => {
    const points = hand([])
    for (const [pip, tip] of [[6, 8], [10, 12], [14, 16], [18, 20]]) {
      const wrist = points[0]
      const dx = points[pip].x - wrist.x
      const dy = points[pip].y - wrist.y
      points[tip] = { x: wrist.x + dx * reach, y: wrist.y + dy * reach, z: 0 }
    }
    return points
  }

  it('measures the reach the hands are built to, so the cases below mean what they say', () => {
    for (const reach of [1.05, 1.1, 1.3, 1.4]) {
      const read = classifyHand(handAtReach(reach))
      for (const finger of ['index', 'middle', 'ring', 'pinky']) {
        expect(read.reach[finger], `${finger} at reach ${reach}`).toBeCloseTo(reach, 6)
      }
    }
  })

  it('does not count a half-curled finger as held up', () => {
    // A finger bent at the knuckle still reaches past its own middle joint. It is not being held up.
    for (const reach of [1.0, 1.05, 1.1]) {
      const read = classifyHand(handAtReach(reach))
      expect(read.gesture, `reach ${reach}`).toBe('fist')
      expect(read.fingers, `reach ${reach}`).toBe(0)
    }
  })

  it('counts a finger that is actually straight', () => {
    for (const reach of [1.3, 1.4]) {
      const read = classifyHand(handAtReach(reach))
      expect(read.gesture, `reach ${reach}`).toBe('four')
      expect(read.fingers, `reach ${reach}`).toBe(4)
    }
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

  it('gives every gesture something of its own to do', () => {
    // One finger and an open hand were both "the hand", which made the open hand a gesture with no effect.
    const seen = new Set()
    for (const [name, action] of Object.entries(GESTURE_ACTIONS)) {
      const effect = JSON.stringify([action.tool ?? null, !!action.freeze, action.once ?? null])
      expect(seen.has(effect), `${name} does the same as an earlier gesture`).toBe(false)
      seen.add(effect)
    }
  })

  it('sends the open palm on to the next hour rather than picking up a tool', () => {
    const palm = gestureAction('open', { tool: 'scythe', frozen: false })
    expect(palm.trigger).toBe('nextPhase')
    // It leaves whatever is being held alone: it is about the sky, not the hands.
    expect(palm.tool).toBe('scythe')
  })

  it('only fires a one-shot for the gesture that has one', () => {
    for (const name of ['fist', 'one', 'two', 'three', 'four']) {
      expect(gestureAction(name).trigger, name).toBe(null)
    }
  })

  it('lets the clock run again for anything that is not a fist', () => {
    for (const name of ['one', 'two', 'three', 'four', 'open']) {
      expect(gestureAction(name, { tool: 'hand', frozen: true }).frozen, name).toBe(false)
    }
  })

  it('changes nothing for no hand or an unknown gesture', () => {
    const current = { tool: 'water', frozen: true }
    const unchanged = { ...current, trigger: null }
    expect(gestureAction('none', current)).toEqual(unchanged)
    expect(gestureAction('shaka', current)).toEqual(unchanged)
    expect(gestureAction(undefined, current)).toEqual(unchanged)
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
