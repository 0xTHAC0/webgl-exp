import { useMemo } from 'react'
import * as THREE from 'three'

const SEGS = 7
const MEADOW_SEED = 20261116

function makeRandom(seed = MEADOW_SEED) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function fieldNoise(x, y) {
  return Math.sin(x * 1.73 + y * 2.41) * 0.5 + Math.sin(x * 4.13 - y * 1.87) * 0.25
}

function growsHere(u, v) {
  const edge = Math.min(u, v, 1 - u, 1 - v)
  const ragged = 0.018 + Math.abs(fieldNoise(u * 4.7, v * 5.3)) * 0.026
  return edge > ragged && fieldNoise(u * 6.1, v * 5.7) > -0.94
}

function buildBladeStrip() {
  const positions = []
  const indices = []
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS
    positions.push(-1, t * 2 - 1, 0, 1, t * 2 - 1, 0)
  }
  for (let i = 0; i < SEGS; i++) {
    const p = i * 2
    indices.push(p, p + 1, p + 2, p + 1, p + 3, p + 2)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return geometry
}

function writeBlade(target, index, x, y, angle, length, width, tone, opacity, stiffness, curl, rand) {
  target.roots[index * 2] = x
  target.roots[index * 2 + 1] = y
  target.dirs[index * 4] = Math.cos(angle)
  target.dirs[index * 4 + 1] = Math.sin(angle)
  target.dirs[index * 4 + 2] = angle
  target.dirs[index * 4 + 3] = rand()
  target.vars[index * 4] = length
  target.vars[index * 4 + 1] = width
  target.vars[index * 4 + 2] = tone
  target.vars[index * 4 + 3] = opacity
  target.vars2[index * 2] = stiffness
  target.vars2[index * 2 + 1] = curl
}

function paletteAt(u, v, tone, rand) {
  // Broad, deterministic colour regions keep warm blades in natural patches
  // instead of distributing unrelated pixels across the field.
  const region = fieldNoise(u * 2.4 + 11.7, v * 2.1 - 4.2) + tone * 0.24
  let color
  if (region > 0.77 && rand() > 0.96) color = [0.13, 0.08, 0.032] // rare dry rust
  else if (region > 0.57) color = [0.14, 0.29, 0.045] // sunlit olive
  else if (region > -0.04) color = [0.09, 0.25, 0.04] // olive
  else color = [0.04, 0.16, 0.025] // forest green
  const variation = 0.88 + rand() * 0.16
  return color.map(channel => channel * variation)
}

export function useGrassGeometry(rect, count, layer = 'fine') {
  return useMemo(() => {
    const [rx, ry, rw, rh] = rect
    const base = buildBladeStrip()
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.index = base.index
    geometry.attributes.position = base.attributes.position
    const target = {
      roots: new Float32Array(count * 2), dirs: new Float32Array(count * 4),
      vars: new Float32Array(count * 4), vars2: new Float32Array(count * 2),
      palette: new Float32Array(count * 3),
    }
    const rand = makeRandom(MEADOW_SEED + (layer === 'fine' ? 0 : layer === 'tuft' ? 101 : 202))
    let placed = 0
    const emit = (u, v, angle, scale, clusterTone = rand()) => {
      if (placed >= count || !growsHere(u, v)) return
      const x = rx + u * rw
      const y = ry + v * rh
      const palette = paletteAt(u, v, clusterTone, rand)
      if (layer === 'fine') {
        writeBlade(target, placed++, x, y, angle + (rand() - 0.5) * 1.9,
          (0.027 + rand() * 0.065) * scale, 0.0022 + rand() * 0.0029,
          clusterTone, 0.74 + rand() * 0.20, 0.72 + rand() * 0.28, (rand() - 0.5) * 0.22, rand)
      } else if (layer === 'tuft') {
        writeBlade(target, placed++, x, y, angle + (rand() - 0.5) * 0.28,
          (0.055 + rand() * 0.095) * scale, 0.009 + rand() * 0.010,
          Math.min(1, clusterTone * 0.72 + rand() * 0.28), 0.68 + rand() * 0.22,
          0.78 + rand() * 0.25, (rand() - 0.5) * 0.42, rand)
      } else {
        writeBlade(target, placed++, x, y, angle + (rand() - 0.5) * 2.2,
          (0.036 + rand() * 0.052) * scale, 0.010 + rand() * 0.010,
          0.26 + clusterTone * 0.55, 0.56 + rand() * 0.20,
          1.05 + rand() * 0.22, (rand() - 0.5) * 0.65, rand)
      }
      const i = placed - 1
      target.palette.set(palette, i * 3)
    }

    if (layer === 'fine') {
      for (let attempts = count * 3; attempts-- > 0 && placed < count;) {
        emit(rand(), rand(), rand() * Math.PI * 2, 0.88 + rand() * 0.24)
      }
    } else {
      const clusterCount = layer === 'tuft' ? Math.ceil(count / 7) : Math.ceil(count / 5)
      for (let c = 0; c < clusterCount && placed < count; c++) {
        const u = 0.035 + rand() * 0.93
        const v = 0.035 + rand() * 0.93
        const flow = rand() * Math.PI * 2
        const siblings = layer === 'tuft' ? 5 + Math.floor(rand() * 5) : 3 + Math.floor(rand() * 5)
        const radius = layer === 'tuft' ? 0.006 + rand() * 0.017 : 0.008 + rand() * 0.020
        const tone = rand()
        for (let s = 0; s < siblings && placed < count; s++) {
          const a = rand() * Math.PI * 2
          const d = radius * Math.sqrt(rand())
          const leafAngle = layer === 'tuft'
            ? flow + (s / siblings) * Math.PI * 2 + (rand() - 0.5) * 0.42
            : flow
          emit(u + Math.cos(a) * d, v + Math.sin(a) * d, leafAngle, 0.80 + rand() * 0.38, tone)
        }
      }
    }

    geometry.setAttribute('aRoot', new THREE.InstancedBufferAttribute(target.roots, 2))
    geometry.setAttribute('aDir', new THREE.InstancedBufferAttribute(target.dirs, 4))
    geometry.setAttribute('aVar', new THREE.InstancedBufferAttribute(target.vars, 4))
    geometry.setAttribute('aVar2', new THREE.InstancedBufferAttribute(target.vars2, 2))
    geometry.setAttribute('aPalette', new THREE.InstancedBufferAttribute(target.palette, 3))
    geometry.instanceCount = placed
    return geometry
  }, [rect, count, layer])
}

export { MEADOW_SEED }
