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

function writeBlade(target, index, x, y, angle, length, width, tone, opacity, stiffness, curl, batch, rand) {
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
  target.batch[index * 4] = batch.tone
  target.batch[index * 4 + 1] = batch.leafTone
  target.batch[index * 4 + 2] = batch.phase
  target.batch[index * 4 + 3] = batch.dry
}

function paletteAt(u, v, tone, variation) {
  // Broad, deterministic colour regions keep warm blades in natural patches
  // instead of distributing unrelated pixels across the field.
  const region = fieldNoise(u * 2.4 + 11.7, v * 2.1 - 4.2) + tone * 0.24
  let color
  if (region > 0.77 && variation > 0.985) color = [0.18, 0.12, 0.045] // rare dry rust
  else if (region > 0.57) color = [0.18, 0.38, 0.075] // sunlit olive
  else if (region > -0.04) color = [0.11, 0.32, 0.052] // olive
  else color = [0.065, 0.24, 0.035] // forest green
  return color.map(channel => channel * (0.92 + variation * 0.12))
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
      batch: new Float32Array(count * 4),
      palette: new Float32Array(count * 3),
    }
    const rand = makeRandom(MEADOW_SEED + (layer === 'fine' ? 0 : layer === 'tuft' ? 101 : 202))
    let placed = 0
    const emit = (u, v, angle, scale, batch) => {
      if (placed >= count) return
      const x = rx + u * rw
      const y = ry + v * rh
      if (layer === 'fine') {
        writeBlade(target, placed++, x, y, angle + (rand() - 0.5) * 1.9,
          (0.024 + rand() * 0.052) * scale, 0.0028 + rand() * 0.0031,
          batch.tone, 0.74 + rand() * 0.20, batch.stiffness * (0.92 + rand() * 0.16),
          (rand() - 0.5) * 0.12, { ...batch, leafTone: rand() }, rand)
      } else if (layer === 'tuft') {
        writeBlade(target, placed++, x, y, angle + (rand() - 0.5) * 0.28,
          (0.042 + rand() * 0.066) * scale, 0.014 + rand() * 0.013,
          Math.min(1, batch.tone * 0.72 + rand() * 0.28), 0.78 + rand() * 0.18,
          batch.stiffness * (0.90 + rand() * 0.18), (rand() - 0.5) * 0.18,
          { ...batch, leafTone: rand() }, rand)
      } else {
        writeBlade(target, placed++, x, y, angle + (rand() - 0.5) * 2.2,
          (0.027 + rand() * 0.038) * scale, 0.020 + rand() * 0.016,
          0.26 + batch.tone * 0.55, 0.56 + rand() * 0.20,
          batch.stiffness * (0.92 + rand() * 0.16), (rand() - 0.5) * 0.10,
          { ...batch, leafTone: rand() }, rand)
      }
      const i = placed - 1
      target.palette.set(batch.palette, i * 3)
    }

    // Every layer begins from a plant centre.  A cluster shares its palette,
    // wind phase and structural stiffness; only the leaves vary around it.
    const averageLeaves = layer === 'fine' ? 6 : layer === 'tuft' ? 9 : 5
    const clusterCount = Math.ceil(count / averageLeaves)
    for (let c = 0; c < clusterCount * 2 && placed < count; c++) {
        const u = 0.035 + rand() * 0.93
        const v = 0.035 + rand() * 0.93
        if (!growsHere(u, v)) continue
        const flow = rand() * Math.PI * 2
        const siblings = layer === 'fine' ? 4 + Math.floor(rand() * 6)
          : layer === 'tuft' ? 7 + Math.floor(rand() * 10)
            : 5 + Math.floor(rand() * 5)
        const radius = layer === 'fine' ? 0.003 + rand() * 0.010
          : layer === 'tuft' ? 0.006 + rand() * 0.017
            : 0.008 + rand() * 0.020
        const tone = rand()
        const batch = {
          tone,
          phase: rand(),
          dry: rand() > 0.982 ? 1 : 0,
          stiffness: (layer === 'clover' ? 1.06 : layer === 'tuft' ? 0.82 : 0.75) + rand() * 0.20,
          palette: paletteAt(u, v, tone, rand()),
        }
        for (let s = 0; s < siblings && placed < count; s++) {
          const a = rand() * Math.PI * 2
          const d = radius * Math.sqrt(rand())
          const leafAngle = flow + (s / siblings) * Math.PI * 2
            + (rand() - 0.5) * (layer === 'fine' ? 0.48 : layer === 'tuft' ? 0.24 : 0.34)
          emit(u + Math.cos(a) * d, v + Math.sin(a) * d, leafAngle, 0.80 + rand() * 0.38, batch)
        }
    }

    geometry.setAttribute('aRoot', new THREE.InstancedBufferAttribute(target.roots, 2))
    geometry.setAttribute('aDir', new THREE.InstancedBufferAttribute(target.dirs, 4))
    geometry.setAttribute('aVar', new THREE.InstancedBufferAttribute(target.vars, 4))
    geometry.setAttribute('aVar2', new THREE.InstancedBufferAttribute(target.vars2, 2))
    geometry.setAttribute('aBatch', new THREE.InstancedBufferAttribute(target.batch, 4))
    geometry.setAttribute('aPalette', new THREE.InstancedBufferAttribute(target.palette, 3))
    geometry.instanceCount = placed
    return geometry
  }, [rect, count, layer])
}

export { MEADOW_SEED }
