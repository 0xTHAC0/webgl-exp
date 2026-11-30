import { useMemo } from 'react'
import * as THREE from 'three'

// 5 flower types: daisy, buttercup, lavender, pink, clover
// Clover carries most of the close-to-ground detail; showier blooms remain
// deliberately sparse so the meadow reads as plants first, flowers second.
const TYPE_COUNTS = [1.2, 0.9, 0.8, 0.25, 2.5]

function flowerPatch(u, v) {
  const bands = Math.sin(u * 14.0 + v * 5.1) + Math.sin(v * 11.0 - u * 3.7)
  const center = Math.exp(-((u - 0.34) ** 2 + (v - 0.58) ** 2) * 8.0)
  return bands * 0.22 + center
}

export function useFlowerGeometry(rect, totalCount) {
  return useMemo(() => {
    const [rx, ry, rw, rh] = rect

    // Billboard quad
    const baseGeo = new THREE.PlaneGeometry(2, 2)

    const geo = new THREE.InstancedBufferGeometry()
    geo.index = baseGeo.index
    geo.attributes.position = baseGeo.attributes.position

    const posAngleSeed = new Float32Array(totalCount * 4) // wx, wy, angle, seed
    const kindData     = new Float32Array(totalCount * 4) // type, scale, opacity, variant

    let seed = 42
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }

    let placed = 0
    const patches = Array.from({ length: 30 }, () => ({
      u: 0.06 + rand() * 0.88,
      v: 0.06 + rand() * 0.88,
      radius: 0.018 + rand() * 0.052,
    }))

    // Scatter each type proportionally. Rejection sampling makes blooms form
    // loose meadow clusters rather than an evenly-spaced particle field.
    for (let t = 0; t < 5 && placed < totalCount; t++) {
      const n = Math.round(totalCount * TYPE_COUNTS[t] / TYPE_COUNTS.reduce((a, b) => a + b, 0))
      let accepted = 0
      let attempts = 0
      while (accepted < n && attempts++ < n * 12 && placed < totalCount) {
        const patch = rand() < 0.68 ? patches[Math.floor(rand() * patches.length)] : null
        const theta = rand() * Math.PI * 2
        const distance = patch ? patch.radius * Math.sqrt(rand()) : 0
        const u = patch ? patch.u + Math.cos(theta) * distance : rand()
        const v = patch ? patch.v + Math.sin(theta) * distance : rand()
        if (Math.min(u, v, 1 - u, 1 - v) < 0.025 || flowerPatch(u, v) < -0.38) continue
        const wx = rx + u * rw
        const wy = ry + v * rh

        // Scale depends on type
        let scale
        if (t === 0) scale = (0.032 + rand() * 0.021)
        else if (t === 1) scale = (0.024 + rand() * 0.014)
        else if (t === 2) scale = (0.032 + rand() * 0.020)
        else if (t === 3) scale = (0.030 + rand() * 0.020)
        else scale = (0.016 + rand() * 0.021)

        const i = placed
        posAngleSeed[i*4]   = wx
        posAngleSeed[i*4+1] = wy
        posAngleSeed[i*4+2] = rand() * Math.PI * 2
        posAngleSeed[i*4+3] = rand() // seed for petal variation

        kindData[i*4]   = t         // type
        kindData[i*4+1] = scale
        kindData[i*4+2] = 0.85 + rand() * 0.15  // opacity
        kindData[i*4+3] = rand()    // variant (phase offset for petals)

        placed++
        accepted++
      }
    }

    geo.setAttribute('aPos',  new THREE.InstancedBufferAttribute(posAngleSeed, 4))
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kindData, 4))
    geo.instanceCount = placed

    return geo
  }, [rect, totalCount])
}
