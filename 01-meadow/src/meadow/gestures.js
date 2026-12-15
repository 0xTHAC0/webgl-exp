// Hand gestures: hold up a fist and the meadow freezes, hold up fingers and you change tool.
//
// This is the one part of the project that needs more than arithmetic. Counting fingers from a raw picture is not
// something a frame difference can do, so it uses MediaPipe's hand landmarker, which returns 21 points per hand.
// Everything after that — deciding what a set of points means, and refusing to act on a flicker — is plain maths
// in here, and is tested as such.
//
// The cost, stated plainly: the landmarker's runtime and model are fetched from Google's CDN the first time
// gestures are switched on, about 10 MB, cached by the browser afterwards. Nothing is uploaded; the pictures are
// read on this machine, as with the motion camera. Everything else in the meadow still works with no network at
// all, and if the fetch fails the camera falls back to motion-only wind.

// The 21 landmarks, by the joints we care about. Tips and the knuckle below them, per finger.
const WRIST = 0
const MIDDLE_MCP = 9 // the knuckle the palm is measured to
const PINKY_MCP = 17
const THUMB_IP = 3
const THUMB_TIP = 4

// The four fingers that curl into the palm, by the joints that say whether they have.
const FINGERS = [
  { name: 'index', pip: 6, tip: 8 },
  { name: 'middle', pip: 10, tip: 12 },
  { name: 'ring', pip: 14, tip: 16 },
  { name: 'pinky', pip: 18, tip: 20 },
]

// A straight finger puts its tip well past its middle joint as measured from the wrist — typically half as far
// again. A curled one brings the tip back level with that joint or nearer. Halfway between is the line.
export const EXTENDED = 1.18

// The thumb does not curl into the palm, it folds across it, so reach from the wrist says nothing about it: a
// tucked thumb is still further out than its own knuckle. What does change is which side of its own joint the tip
// sits on relative to the little finger. Folded across, the tip ends up closer to the pinky knuckle than the
// joint below it; held out, further away.
export const THUMB_OUT = 1.05

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0))

// Which gesture each finger count means.
const BY_COUNT = ['fist', 'one', 'two', 'three', 'four', 'open']

/**
 * What a hand is doing, from its 21 landmarks.
 *
 * Feed it MediaPipe's world landmarks where you have them: those are in metres about the hand's own centre, so
 * distances mean the same in every direction. Image landmarks are normalised separately across the width and the
 * height, which stretches a hand held upright and moves every ratio below with it.
 *
 * Returns { gesture, fingers, extended } — the name, how many fingers are up, and which ones.
 * Anything that is not a hand comes back as { gesture: 'none' }.
 */
export function classifyHand(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return { gesture: 'none', fingers: 0, extended: [] }
  for (const point of landmarks) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return { gesture: 'none', fingers: 0, extended: [] }
    }
  }

  const wrist = landmarks[WRIST]
  const palm = dist(wrist, landmarks[MIDDLE_MCP])
  if (palm < 1e-6) return { gesture: 'fist', fingers: 0, extended: [], reach: {} }

  const extended = []
  // The measurement behind each decision, kept so ?debug can show it. Thresholds for hand shape are the kind of
  // thing that only real hands settle, and these are the numbers to settle them with.
  const reach = {}

  // The thumb, judged against the little finger's knuckle rather than the wrist.
  const pinkyKnuckle = landmarks[PINKY_MCP]
  const acrossPalm = dist(landmarks[THUMB_IP], pinkyKnuckle)
  if (acrossPalm > 1e-6) {
    reach.thumb = dist(landmarks[THUMB_TIP], pinkyKnuckle) / acrossPalm
    if (reach.thumb >= THUMB_OUT) extended.push('thumb')
  }

  for (const finger of FINGERS) {
    const knuckle = dist(wrist, landmarks[finger.pip])
    if (knuckle < 1e-6) continue
    reach[finger.name] = dist(wrist, landmarks[finger.tip]) / knuckle
    if (reach[finger.name] >= EXTENDED) extended.push(finger.name)
  }

  return { gesture: BY_COUNT[extended.length] ?? 'open', fingers: extended.length, extended, reach }
}

/**
 * Refuse to act on a flicker: a gesture has to hold for `frames` readings before it is believed. Returns the
 * settled gesture each time it is fed one, which is the previous settled gesture until the new one holds.
 */
export function createGestureSmoother(frames = 4) {
  let settled = 'none'
  let candidate = 'none'
  let seen = 0

  return {
    feed(gesture) {
      if (gesture === candidate) seen++
      else {
        candidate = gesture
        seen = 1
      }
      if (seen >= frames && candidate !== settled) settled = candidate
      return settled
    },
    get current() {
      return settled
    },
    reset() {
      settled = 'none'
      candidate = 'none'
      seen = 0
      return settled
    },
  }
}

// Where the landmarker's runtime and model come from. Overridable so a deployment can self-host both.
export const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm'
export const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

/**
 * Load the hand landmarker. Imported lazily so none of it is in the bundle a normal visit downloads, and so a
 * failure to reach the CDN is an ordinary rejected promise the caller can fall back from.
 */
export async function loadHandLandmarker({ wasmBase = WASM_BASE, modelUrl = MODEL_URL } = {}) {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const fileset = await FilesetResolver.forVisionTasks(wasmBase)
  const open = (delegate) => HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelUrl, delegate },
    runningMode: 'VIDEO',
    numHands: 1,
  })
  // The GPU delegate is the fast one but is not available everywhere, and the meadow is already using the GPU
  // hard. Falling back to the CPU costs a few milliseconds a frame and keeps gestures working.
  try {
    return await open('GPU')
  } catch {
    return open('CPU')
  }
}

/**
 * Read gestures from a playing video element.
 *
 * onGesture({ gesture, fingers, x, y, present }) fires about 20 times a second, with x and y in -0.5..0.5 across
 * the view (already mirrored) so the hand's position can drive the meadow as the motion camera does.
 *
 * Returns { stop }. Rejects if the landmarker cannot be loaded.
 */
export async function startGestureReader(video, onGesture, options = {}) {
  const landmarker = await loadHandLandmarker(options)
  const smoother = createGestureSmoother(options.holdFrames ?? 4)
  const everyMs = 1000 / (options.hz ?? 20)
  let timer = 0
  let stopped = false
  let lastStamp = -1

  const read = () => {
    if (stopped) return
    timer = window.setTimeout(read, everyMs)
    if (video.readyState < 2) return

    // The landmarker refuses a timestamp it has already seen, which happens whenever the video stalls.
    const stamp = Math.max(lastStamp + 1, Math.round(performance.now()))
    lastStamp = stamp

    let result
    try {
      result = landmarker.detectForVideo(video, stamp)
    } catch {
      return // a dropped frame is not worth tearing the whole reader down for
    }

    const hand = result?.landmarks?.[0]
    if (!hand) {
      onGesture({ gesture: smoother.feed('none'), raw: 'none', fingers: 0, extended: [], reach: {}, x: 0, y: 0, present: false })
      return
    }

    // World landmarks for the shape of the hand — metres about its own centre, so distances mean the same in
    // every direction — and image landmarks for where it is on screen.
    const shape = result.worldLandmarks?.[0] ?? hand
    const { gesture, fingers, extended, reach } = classifyHand(shape)
    const palm = hand[MIDDLE_MCP] ?? hand[WRIST]
    onGesture({
      gesture: smoother.feed(gesture),
      raw: gesture,
      fingers,
      extended,
      reach,
      // Mirrored, so the hand and the meadow move the same way, and y up to match the world.
      x: 0.5 - palm.x,
      y: 0.5 - palm.y,
      present: true,
    })
  }

  timer = window.setTimeout(read, 0)

  return {
    stop() {
      stopped = true
      clearTimeout(timer)
      try {
        landmarker.close()
      } catch {
        // Already closed, or never fully opened. Either way there is nothing left to release.
      }
    },
  }
}
