import { useRef, useMemo, useEffect, useCallback } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { useGPUFields } from '../hooks/useGPUFields'
import { useGrassGeometry } from '../hooks/useGrassGeometry'
import { useFlowerGeometry } from '../hooks/useFlowerGeometry'
import { PHASES, lerpPhase } from '../utils/phases'

import grassVert from '../shaders/grass.vert.glsl?raw'
import grassFrag from '../shaders/grass.frag.glsl?raw'
import flowerVert from '../shaders/flower.vert.glsl?raw'
import flowerFrag from '../shaders/flower.frag.glsl?raw'
import undergrowthVert from '../shaders/undergrowth.vert.glsl?raw'
import undergrowthFrag from '../shaders/undergrowth.frag.glsl?raw'

// World-space rect: [centerX, centerY, width, height]
// We use a view that covers the canvas in world units
function computeRect(w, h) {
  const aspect = w / h
  const worldH = 4
  const worldW = worldH * aspect
  return [-worldW / 2, -worldH / 2, worldW, worldH]
}

const IS_MOBILE = window.innerWidth < 760 || ('ontouchstart' in window)
const FINE_GRASS_COUNT = IS_MOBILE ? 18000 : 60000
const TUFT_COUNT = IS_MOBILE ? 4000 : 14000
const CLOVER_COUNT = IS_MOBILE ? 750 : 2500
// Flowers are an accent over the two grass layers, never a confetti field.
const FLOWER_COUNT = IS_MOBILE ? 165 : 680

function createGrassMaterial(rectVec4, layer, shadow = false) {
  return new THREE.ShaderMaterial({
    vertexShader: grassVert,
    fragmentShader: grassFrag,
    uniforms: {
      uTime: { value: 0 }, uRect: { value: rectVec4 },
      uSpring: { value: null }, uSlow: { value: null }, uWind: { value: null }, uCut: { value: null },
      uLight: { value: new THREE.Vector2(-0.5, 0.86) },
      uTint: { value: new THREE.Vector4(1, 1, 1, 1) }, uNight: { value: 0 },
      uLayer: { value: layer }, uShadow: { value: shadow ? 1 : 0 },
      uBladeFullness: { value: 0.70 }, uTipTaper: { value: 0.73 },
      uBladeWidth: { value: 0.88 }, uBladeCurl: { value: 0.38 }, uBladeBrightness: { value: 0.92 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
}

export function Meadow({ phaseIndex, locked, scytheOn, soundOn, bladeSettings }) {
  const { gl, size, setDpr } = useThree()

  const rect = useMemo(() => computeRect(size.width, size.height), [size.width, size.height])
  const rectVec4 = useMemo(() => new THREE.Vector4(...rect), [rect])

  const fields  = useGPUFields(rect)
  const fineGrassGeo = useGrassGeometry(rect, FINE_GRASS_COUNT, 'fine')
  const tuftGeo = useGrassGeometry(rect, TUFT_COUNT, 'tuft')
  const cloverGeo = useGrassGeometry(rect, CLOVER_COUNT, 'clover')
  const flowerGeo = useFlowerGeometry(rect, FLOWER_COUNT)
  const undergrowthGeo = useMemo(() => new THREE.PlaneGeometry(2, 2), [])
  const undergrowthMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: undergrowthVert,
    fragmentShader: undergrowthFrag,
    depthWrite: false,
    depthTest: false,
  }), [])

  const fineGrassMat = useMemo(() => createGrassMaterial(rectVec4, 0), [rectVec4])
  const tuftMat = useMemo(() => createGrassMaterial(rectVec4, 1), [rectVec4])
  const cloverMat = useMemo(() => createGrassMaterial(rectVec4, 2), [rectVec4])
  const fineShadowMat = useMemo(() => createGrassMaterial(rectVec4, 0, true), [rectVec4])
  const tuftShadowMat = useMemo(() => createGrassMaterial(rectVec4, 1, true), [rectVec4])
  const cloverShadowMat = useMemo(() => createGrassMaterial(rectVec4, 2, true), [rectVec4])

  // Flower material
  const flowerMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader:   flowerVert,
    fragmentShader: flowerFrag,
    uniforms: {
      uRect:  { value: rectVec4 },
      uCut:   { value: null },
      uTint:  { value: new THREE.Vector3(1, 1, 1) },
      uNight: { value: 0 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  }), [rectVec4])

  // Pointer state
  const pointerRef = useRef({ world: new THREE.Vector2(), last: new THREE.Vector2(), vel: new THREE.Vector2(), active: false, initialized: false, still: 0, angle: 0, puff: 0, puffAt: new THREE.Vector2() })
  const qualityRef = useRef({ ema: 16.7, slowFrames: 0, dpr: Math.min(window.devicePixelRatio || 1, IS_MOBILE ? 1.25 : 1.5), densityReduced: false })

  useEffect(() => {
    setDpr(qualityRef.current.dpr)
  }, [setDpr])

  // Render targets start with undefined GPU memory; clear them once so no
  // stale cut or displacement values create artificial holes in the field.
  useEffect(() => {
    for (const target of [...fields.springFBOs, ...fields.slowFBOs, fields.windFBO, ...fields.cutFBOs]) {
      gl.setRenderTarget(target)
      gl.clear()
    }
    gl.setRenderTarget(null)
  }, [fields, gl])

  const toWorld = useCallback((clientX, clientY) => {
    const bounds = gl.domElement.getBoundingClientRect()
    const nx = THREE.MathUtils.clamp((clientX - bounds.left) / bounds.width, 0, 1)
    const ny = 1 - THREE.MathUtils.clamp((clientY - bounds.top) / bounds.height, 0, 1)
    return new THREE.Vector2(
      rect[0] + nx * rect[2],
      rect[1] + ny * rect[3],
    )
  }, [gl, rect])

  useEffect(() => {
    const el = gl.domElement
    const onMove = (e) => {
      const cx = e.clientX ?? e.touches?.[0]?.clientX ?? 0
      const cy = e.clientY ?? e.touches?.[0]?.clientY ?? 0
      const w = toWorld(cx, cy)
      const p = pointerRef.current
      if (!p.initialized) {
        p.world.copy(w)
        p.last.copy(w)
        p.initialized = true
      }
      p.last.copy(p.world)
      p.world.copy(w)
      p.active = true
    }
    const onUp = () => {
      const p = pointerRef.current
      if (p.vel.length() > 0.55) {
        p.puffAt.copy(p.world)
        p.puff = 1
      }
    }
    const onLeave = () => { pointerRef.current.active = false }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('touchmove', onMove, { passive: true })
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('touchmove', onMove)
    }
  }, [gl, toWorld])

  // Phase interpolation state
  const phaseRef = useRef({ current: phaseIndex, target: phaseIndex, t: 1 })
  useEffect(() => {
    phaseRef.current.target = phaseIndex
    phaseRef.current.t = 0
  }, [phaseIndex])

  const timeRef = useRef(0)
  const cycleRef = useRef(0) // 0..1 auto cycle position

  useFrame(({ gl: renderer }, dt) => {
    const clampedDt = Math.min(dt, 0.1)
    const quality = qualityRef.current
    quality.ema += (clampedDt * 1000 - quality.ema) * 0.05
    quality.slowFrames = quality.ema > 25 ? quality.slowFrames + 1 : 0
    if (quality.slowFrames >= 45) {
      quality.slowFrames = 0
      if (quality.dpr > 1) {
        quality.dpr = Math.max(1, quality.dpr - 0.25)
        setDpr(quality.dpr)
      } else if (!quality.densityReduced) {
        quality.densityReduced = true
        for (const geometry of [fineGrassGeo, tuftGeo, cloverGeo]) {
          geometry.instanceCount = Math.floor(geometry.attributes.aRoot.count * 0.72)
        }
      }
    }
    timeRef.current += clampedDt
    const t = timeRef.current

    // Auto-cycle phase if not locked
    if (!locked) {
      cycleRef.current = (cycleRef.current + clampedDt * 0.02) % 1
    }

    // Phase interpolation
    const pr = phaseRef.current
    pr.t = Math.min(1, pr.t + clampedDt * 0.5)
    const phA = PHASES[pr.current]
    const phB = PHASES[pr.target]
    const ph  = lerpPhase(phA, phB, pr.t)
    if (pr.t >= 1) pr.current = pr.target

    // Wind direction rotates slowly
    const windAngle = t * 0.05
    const windDir   = new THREE.Vector4(Math.cos(windAngle), Math.sin(windAngle) * 0.3, 0.4, 1.0)
    fields.windUniforms.uAir.value = windDir
    fields.windUniforms.uTime.value = t
    fields.windUniforms.uNightV.value = ph.night

    // Update fireflies at night
    if (ph.night > 0.3) {
      const flies = fields.windUniforms.uFly.value
      for (let i = 0; i < 16; i++) {
        const ft = t * 0.3 + i * 1.7
        flies[i].set(
          rect[0] + rect[2] * (0.1 + 0.8 * Math.abs(Math.sin(ft * 0.4 + i))),
          rect[1] + rect[3] * (0.1 + 0.8 * Math.abs(Math.cos(ft * 0.3 + i * 0.5))),
          ph.night * (0.5 + 0.5 * Math.sin(ft * 2.1)) * 0.6,
        )
      }
    }

    // Pointer vortex
    const p = pointerRef.current
    p.vel.subVectors(p.world, p.last).divideScalar(Math.max(clampedDt, 1 / 240)).clampLength(0, 7)
    if (p.vel.lengthSq() > 0.0004) p.angle = Math.atan2(p.vel.y, p.vel.x)
    if (p.active) {
      p.still = Math.min(1, p.still + clampedDt * (p.vel.length() < 0.28 ? 4 : -5))
    } else {
      p.still = Math.max(0, p.still - clampedDt * 2)
    }
    p.puff = Math.max(0, p.puff - clampedDt / 0.45)

    // --- GPU field updates ---
    const { springFBOs, slowFBOs, windFBO, cutFBOs,
            springScene, slowScene, windScene, cutScene,
            pushUniforms, slowUniforms, cutUniforms, ortho, idx } = fields

    const i0 = idx.current % 2
    const i1 = 1 - i0

    // Wind
    renderer.setRenderTarget(windFBO)
    renderer.render(windScene, ortho)

    // Push (spring)
    pushUniforms.uPrev.value  = springFBOs[i0].texture
    pushUniforms.uDt.value    = clampedDt
    pushUniforms.uA.value.copy(p.last)
    pushUniforms.uB.value.copy(p.world)
    pushUniforms.uVel.value.copy(p.vel)
    pushUniforms.uVortex.value = THREE.MathUtils.smoothstep(p.still, 0.72, 1)
    pushUniforms.uActive.value = p.active && p.initialized ? 1 : 0
    pushUniforms.uPuff.value.set(p.puffAt.x, p.puffAt.y, p.puff)
    renderer.setRenderTarget(springFBOs[i1])
    renderer.render(springScene, ortho)

    // Slow
    slowUniforms.uPrev.value = slowFBOs[i0].texture
    slowUniforms.uDt.value   = clampedDt
    slowUniforms.uA.value.copy(p.last)
    slowUniforms.uB.value.copy(p.world)
    slowUniforms.uVel.value.copy(p.vel)
    slowUniforms.uVortex.value = THREE.MathUtils.smoothstep(p.still, 0.72, 1) * 0.45
    slowUniforms.uActive.value = p.active && p.initialized ? 1 : 0
    slowUniforms.uPuff.value.set(p.puffAt.x, p.puffAt.y, p.puff)
    renderer.setRenderTarget(slowFBOs[i1])
    renderer.render(slowScene, ortho)

    // Cut
    cutUniforms.uDt.value = clampedDt
    cutUniforms.uOn.value = scytheOn ? 1 : 0
    cutUniforms.uPrev.value = cutFBOs[i0].texture
    if (scytheOn && p.active) {
      cutUniforms.uPoseA.value.set(p.last.x, p.last.y, p.angle)
      cutUniforms.uPoseB.value.set(p.world.x, p.world.y, p.angle)
    } else {
      cutUniforms.uPoseA.value.set(-1e4, -1e4, 0)
      cutUniforms.uPoseB.value.set(-1e4, -1e4, 0)
    }
    renderer.setRenderTarget(cutFBOs[i1])
    renderer.render(cutScene, ortho)

    renderer.setRenderTarget(null)
    idx.current++

    const ni = idx.current % 2

    const lightAngle = ph.angle
    for (const material of [fineShadowMat, tuftShadowMat, cloverShadowMat, fineGrassMat, tuftMat, cloverMat]) {
      material.uniforms.uTime.value = t
      material.uniforms.uSpring.value = springFBOs[ni].texture
      material.uniforms.uSlow.value = slowFBOs[ni].texture
      material.uniforms.uWind.value = windFBO.texture
      material.uniforms.uCut.value = cutFBOs[ni].texture
      material.uniforms.uTint.value.set(ph.tint[0], ph.tint[1], ph.tint[2], 1)
      material.uniforms.uNight.value = ph.night
      material.uniforms.uLight.value.set(Math.cos(lightAngle), Math.sin(lightAngle))
      material.uniforms.uBladeFullness.value = bladeSettings.fullness
      material.uniforms.uTipTaper.value = bladeSettings.tipTaper
      material.uniforms.uBladeWidth.value = bladeSettings.width
      material.uniforms.uBladeCurl.value = bladeSettings.curl
      material.uniforms.uBladeBrightness.value = bladeSettings.brightness
    }

    // Update flower uniforms
    flowerMat.uniforms.uTint.value.set(ph.tint[0], ph.tint[1], ph.tint[2])
    flowerMat.uniforms.uNight.value = ph.night
    flowerMat.uniforms.uCut.value = cutFBOs[ni].texture

    // Keep last pointer position for next frame
    p.last.copy(p.world)
  })

  return (
    <>
      <mesh geometry={undergrowthGeo} material={undergrowthMat} renderOrder={0} frustumCulled={false} />
      <mesh geometry={fineGrassGeo} material={fineShadowMat} renderOrder={1} frustumCulled={false} />
      <mesh geometry={tuftGeo} material={tuftShadowMat} renderOrder={2} frustumCulled={false} />
      <mesh geometry={cloverGeo} material={cloverShadowMat} renderOrder={3} frustumCulled={false} />
      <mesh geometry={fineGrassGeo} material={fineGrassMat} renderOrder={4} frustumCulled={false} />
      <mesh geometry={tuftGeo} material={tuftMat} renderOrder={5} frustumCulled={false} />
      <mesh geometry={cloverGeo} material={cloverMat} renderOrder={6} frustumCulled={false} />
      <mesh geometry={flowerGeo} material={flowerMat} renderOrder={7} frustumCulled={false} />
    </>
  )
}
