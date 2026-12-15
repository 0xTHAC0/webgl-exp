// Wave at the meadow and the grass moves.
//
// The camera watches for movement and nothing else: each frame is shrunk to a thumbnail, compared with the one
// before it, and thrown away. What comes out is three numbers — where the movement is, how much of it there is, and
// which way it is going — which the engine feeds into the same wind and push fields a pointer drives. No model, no
// network, no dependency: the picture never leaves the page and is never stored.
//
// This is the floor the camera always has. Reading hands (gestures.js) needs a model fetched over the network and
// a hand actually in frame; movement needs neither, so it is what the camera falls back to when the landmarker
// cannot be loaded, and what drives the wind whenever no hand is being read.

export const GRID_W = 48 // the thumbnail every frame is shrunk to; small enough that the comparison is trivial
export const GRID_H = 36
const SAMPLE_HZ = 30
const MOVED = 0.055 // per-cell luma change that counts as movement, 0..1
const LIVE_CELLS = 5 // fewer moving cells than this is noise, not a wave

const STILL = { x: 0, y: 0, present: false, energy: 0, dx: 0, dy: 0 }

/**
 * The part that decides what movement means, kept apart from the camera so it can be fed frames from anywhere.
 *
 * feed(luma, dt) takes one GRID_W × GRID_H frame of brightness in 0..1 and returns the sample described on
 * startMotionCamera. The first frame has nothing to compare against and always reads as still.
 */
export function createMotionTracker() {
  let previous = null
  let smoothX = 0
  let smoothY = 0
  let lastX = 0
  let lastY = 0
  let started = false

  return {
    feed(luma, dt) {
      if (!previous || previous.length !== luma.length) {
        previous = Float32Array.from(luma)
        return { ...STILL, x: smoothX, y: smoothY }
      }

      // Where did the picture change, and by how much?
      let weight = 0
      let sumX = 0
      let sumY = 0
      let cells = 0
      for (let y = 0; y < GRID_H; y++) {
        for (let x = 0; x < GRID_W; x++) {
          const i = y * GRID_W + x
          const diff = Math.abs(luma[i] - previous[i])
          if (diff < MOVED) continue
          cells++
          weight += diff
          sumX += diff * x
          sumY += diff * y
        }
      }
      previous.set(luma)

      if (cells < LIVE_CELLS || weight <= 0) {
        // Let it fall away rather than snapping back, so the wind dies down instead of stopping dead.
        started = false
        return { ...STILL, x: smoothX, y: smoothY }
      }

      // Centre of the movement, in -0.5..0.5 with y up to match world space.
      const cx = sumX / weight / (GRID_W - 1) - 0.5
      const cy = 0.5 - sumY / weight / (GRID_H - 1)

      // A wave is a big fast change, a slow lean a small one. Normalising by the frame keeps this independent of
      // how far away somebody is standing.
      const energy = Math.min(1, (weight / (GRID_W * GRID_H)) * 11)

      // Ease the centre so a flicker in one corner cannot teleport the gust across the field.
      const k = started ? 1 - Math.exp(-Math.max(1e-4, dt) * 9) : 1
      smoothX += (cx - smoothX) * k
      smoothY += (cy - smoothY) * k
      const step = Math.max(1e-4, dt)
      const sample = {
        x: smoothX,
        y: smoothY,
        present: true,
        energy,
        dx: started ? (smoothX - lastX) / step : 0,
        dy: started ? (smoothY - lastY) / step : 0,
      }
      lastX = smoothX
      lastY = smoothY
      started = true
      return sample
    },
  }
}

/**
 * Watch the camera for movement and report it.
 *
 * onSample({ x, y, present, energy, dx, dy }) is called about 30 times a second:
 *   x, y     where the movement is, -0.5..0.5 across the view, already mirrored so it feels like a mirror
 *   present  whether there is any movement worth reacting to
 *   energy   how much movement, 0..1
 *   dx, dy   which way it is travelling, in the same units per second
 *
 * Returns { stop } — always call it; it releases the camera. Rejects if permission is refused or there is no camera.
 */
export async function startMotionCamera(onSample) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera API')

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
    audio: false,
  })

  const video = document.createElement('video')
  video.playsInline = true
  video.muted = true
  video.srcObject = stream
  try {
    await video.play()
  } catch (error) {
    for (const track of stream.getTracks()) track.stop()
    throw error
  }

  const canvas = document.createElement('canvas')
  canvas.width = GRID_W
  canvas.height = GRID_H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  const tracker = createMotionTracker()
  const luma = new Float32Array(GRID_W * GRID_H)
  let timer = 0
  let stopped = false
  let lastAt = performance.now()

  const sample = () => {
    if (stopped) return
    timer = window.setTimeout(sample, 1000 / SAMPLE_HZ)
    if (video.readyState < 2) return

    const now = performance.now()
    const dt = Math.min(0.2, Math.max(1 / 240, (now - lastAt) / 1000))
    lastAt = now

    // Mirrored, so moving your hand to your right moves the wind to the right of the screen.
    ctx.save()
    ctx.translate(GRID_W, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(video, 0, 0, GRID_W, GRID_H)
    ctx.restore()
    const { data } = ctx.getImageData(0, 0, GRID_W, GRID_H)

    for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
      luma[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) / 255
    }

    onSample(tracker.feed(luma, dt))
  }

  timer = window.setTimeout(sample, 0)

  return {
    stop() {
      stopped = true
      clearTimeout(timer)
      for (const track of stream.getTracks()) track.stop()
      video.srcObject = null
    },
    // The live picture, for a preview the viewer can see. Nothing else reads it.
    video,
  }
}
