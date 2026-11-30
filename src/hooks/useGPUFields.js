import { useMemo, useRef } from 'react'
import * as THREE from 'three'

import windFrag from '../shaders/wind.frag.glsl?raw'
import pushFrag from '../shaders/push.frag.glsl?raw'
import slowFrag from '../shaders/slow.frag.glsl?raw'
import cutFrag  from '../shaders/cut.frag.glsl?raw'
import quadVert from '../shaders/quad.vert.glsl?raw'

const FBO_SIZE   = 256
const SLOW_SIZE  = 256
const WIND_SIZE  = 128
const CUT_SIZE   = 256

function makeFBO(size, type = THREE.FloatType) {
  return new THREE.WebGLRenderTarget(size, size, {
    type,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  })
}

function makeQuadMesh(fragShader, uniforms) {
  const geo = new THREE.PlaneGeometry(2, 2)
  const mat = new THREE.ShaderMaterial({
    vertexShader: quadVert,
    fragmentShader: fragShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  return mesh
}

export function useGPUFields(rect) {
  const springFBOs = useMemo(() => [makeFBO(FBO_SIZE), makeFBO(FBO_SIZE)], [])
  const slowFBOs   = useMemo(() => [makeFBO(FBO_SIZE), makeFBO(FBO_SIZE)], [])
  const windFBO    = useMemo(() => makeFBO(WIND_SIZE),  [])
  const cutFBOs    = useMemo(() => [makeFBO(CUT_SIZE),  makeFBO(CUT_SIZE)],  [])

  const pushUniforms = useMemo(() => ({
    uPrev:      { value: null },
    uRect:      { value: new THREE.Vector4(...rect) },
    uA:         { value: new THREE.Vector2() },
    uB:         { value: new THREE.Vector2() },
    uVel:       { value: new THREE.Vector2() },
    uStrength:  { value: 0.46 },
    uRadius:    { value: 0.68 },
    uDt:        { value: 1 / 60 },
    uTexel:     { value: new THREE.Vector2(1 / FBO_SIZE, 1 / FBO_SIZE) },
    uVortex:    { value: 0 },
    uVRadius:   { value: 1.2 },
    uPuff:      { value: new THREE.Vector3() },
    uPuffShape: { value: new THREE.Vector2(1.2, 0.5) },
    uActive:    { value: 0 },
  }), [rect])

  const slowUniforms = useMemo(() => ({
    uPrev:      { value: null },
    uRect:      { value: new THREE.Vector4(...rect) },
    uA:         { value: new THREE.Vector2() },
    uB:         { value: new THREE.Vector2() },
    uVel:       { value: new THREE.Vector2() },
    uStrength:  { value: 0.24 },
    uRadius:    { value: 0.94 },
    uDt:        { value: 1 / 60 },
    uTexel:     { value: new THREE.Vector2(1 / SLOW_SIZE, 1 / SLOW_SIZE) },
    uVortex:    { value: 0 },
    uVRadius:   { value: 1.6 },
    uPuff:      { value: new THREE.Vector3() },
    uPuffShape: { value: new THREE.Vector2(1.5, 0.3) },
    uActive:    { value: 0 },
  }), [rect])

  const windUniforms = useMemo(() => ({
    uTime:   { value: 0 },
    uRect:   { value: new THREE.Vector4(...rect) },
    uAir:    { value: new THREE.Vector4(1, 0, 0.4, 1) },
    uFly:    { value: Array.from({ length: 16 }, () => new THREE.Vector3()) },
    uNightV: { value: 0 },
  }), [rect])

  const cutUniforms = useMemo(() => ({
    uPrev:  { value: null },
    uRect:  { value: new THREE.Vector4(...rect) },
    uPoseA: { value: new THREE.Vector3(-1e4, -1e4, 0) },
    uPoseB: { value: new THREE.Vector3(-1e4, -1e4, 0) },
    uSize:  { value: 1 },
    uOn:    { value: 0 },
    uDt:    { value: 1 / 60 },
  }), [rect])

  const springScene = useMemo(() => {
    const scene = new THREE.Scene()
    scene.add(makeQuadMesh(pushFrag, pushUniforms))
    return scene
  }, [pushUniforms])

  const slowScene = useMemo(() => {
    const scene = new THREE.Scene()
    scene.add(makeQuadMesh(slowFrag, slowUniforms))
    return scene
  }, [slowUniforms])

  const windScene = useMemo(() => {
    const scene = new THREE.Scene()
    scene.add(makeQuadMesh(windFrag, windUniforms))
    return scene
  }, [windUniforms])

  const cutScene = useMemo(() => {
    const scene = new THREE.Scene()
    scene.add(makeQuadMesh(cutFrag, cutUniforms))
    return scene
  }, [cutUniforms])

  const ortho = useMemo(() => {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
    cam.position.z = 1
    return cam
  }, [])

  const idx = useRef(0)

  return {
    springFBOs, slowFBOs, windFBO, cutFBOs,
    springScene, slowScene, windScene, cutScene,
    pushUniforms, slowUniforms, windUniforms, cutUniforms,
    ortho, idx,
    textures: {
      get spring() { return springFBOs[idx.current % 2].texture },
      get slow()   { return slowFBOs[idx.current % 2].texture },
      get wind()   { return windFBO.texture },
      get cut()    { return cutFBOs[idx.current % 2].texture },
    },
  }
}
