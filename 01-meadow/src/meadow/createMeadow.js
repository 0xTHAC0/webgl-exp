// The meadow engine.
//
// One orthographic, top-down three.js scene at a fixed 100 px per world unit, so plants are the same size on every
// screen. Grass blades are opaque, depth-tested ribbons that rise towards the camera, which is what keeps them crisp.
// Half-float textures carry the interaction fields:
//   wind    the weather's push over the field, plus firefly light
//   spring  pointer displacement that springs back with a little overshoot
//   slow    pointer displacement that takes its time to stand back up
//   cut     where the scythe has been, and how long until it grows back
// On the CPU there are petals knocked off flowers, cut grass clippings, critters, the scythe's swing, the weather
// and the day cycle.

import {
  CanvasTexture,
  CustomBlending,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
  ZeroFactor,
} from 'three'

import * as GLSL from './shaders.js'
import { fbm, seededRandom, simplex, smoothstep, valueNoise } from './noise.js'
import { createMeadowAudio } from './audio.js'
import {
  BLADE_LIMITS, BLADE_PRESETS, DEFAULT_BLADES, DEFAULT_SEASON, DEFAULT_SEED, PHASES, SEASONS, TOOLS,
  normaliseBlades, normaliseSeed,
} from './settings.js'

const PX_PER_UNIT = 100
const BLADES_PER_UNIT2 = 265
const FIELD_SIZE = 256
const WIND_SIZE = 128
// flowers per unit² by type: daisy, buttercup, lavender, pink, clover
const FLOWER_DENSITY = [1.15, 1.5, 0.75, 0.28, 4.2]
const MAX_PETALS = 420
const MAX_CLIPPINGS = 3000
const CUT_CELL = 0.12
const REGROW_SECONDS = 42
const SCYTHE_SIZE = 1
const SCYTHE_REST_ANGLE = Math.PI / 2 - 0.3
const WIND_LAG_SECONDS = 2.1
const DAY_SECONDS = 240
const TAU = Math.PI * 2

// The scythe blade's outline, matching SCYTHE_SHAPE: negative inside.
const BLADE_CENTRE_Y = 1.35
const BLADE_RADIUS = 1.5
const BLADE_HEEL = -0.42
const BLADE_PIVOT_X = -0.13
const BLADE_PIVOT_Y = -0.09
function bladeShape(x, y) {
  const vy = y - BLADE_CENTRE_Y
  const along = (Math.atan2(x, -vy) - BLADE_HEEL) / 0.74
  const depth = BLADE_RADIUS - Math.hypot(x, vy)
  const width = 0.125 * Math.max(0, 1 - along) ** 0.6
  return Math.max(Math.max(-depth, depth - width), Math.max(-along, along - 1) * BLADE_RADIUS * 0.74)
}

// petal colours for daisy, buttercup, lavender, pink
const PETAL_COLOURS = [
  [0.98, 0.98, 0.95],
  [1, 0.84, 0.14],
  [0.7, 0.62, 0.93],
  [0.95, 0.6, 0.76],
]

// Re-exported so callers can keep importing the meadow's settings from here.
export {
  PHASES, SEASONS, DEFAULT_BLADES, DEFAULT_SEASON, DEFAULT_SEED, BLADE_LIMITS, BLADE_PRESETS, TOOLS,
  normaliseSeed, normaliseBlades,
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))

// The weather now, and the wind it makes at a point. This mirrors `windField` in WIND_FRAG.
const air = { dx: 1, dy: 0, strength: 0.4, bands: 1 }
const windSample = { dx: 1, dy: 0, gust: 0 }
function windAt(x, y, t) {
  windSample.dx = air.dx
  windSample.dy = air.dy
  const along = x * air.dx + y * air.dy
  const across = -x * air.dy + y * air.dx
  const broad = simplex(along * 0.16 - t * 0.34, across * 0.06 + t * 0.02)
  const mid = simplex(along * 0.42 - t * 0.8 + 17.3, across * 0.2 - t * 0.05 + 17.3)
  const waves = smoothstep(-0.25, 0.75, broad * 0.75 + mid * 0.35)
  const steady = 0.72 + 0.18 * mid
  windSample.gust = air.strength * (0.1 + 0.9 * (steady + (waves - steady) * air.bands))
  return windSample
}

// A ribbon of `segments` rows: x is the side (-1..1), y runs 0 (root) to 1 (tip).
function stripGeometry(segments) {
  const positions = []
  const indices = []
  for (let i = 0; i <= segments; i++) positions.push(-1, i / segments, 0, 1, i / segments, 0)
  for (let i = 0; i < segments; i++) {
    const p = i * 2
    indices.push(p, p + 1, p + 2, p + 1, p + 3, p + 2)
  }
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return geometry
}

function quadGeometry() {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  return geometry
}

const dynamicAttribute = (count, size) =>
  new InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage)

/**
 * Grow a meadow on `canvas`, sized to `container`.
 * options.framed: the meadow sits in a watercolour frame supplied later through setMask().
 * options.onPhase(index, locked): called when the time of day changes.
 * options.seed: which meadow to grow (defaults to DEFAULT_SEED, the one that ships).
 * Returns null when WebGL is unavailable.
 */
export function createMeadow(container, canvas, options = {}) {
  let renderer
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  } catch {
    return null
  }

  let seed = normaliseSeed(options.seed)
  let season = SEASONS[options.season] ? options.season : DEFAULT_SEASON
  const coarse = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760
  const maxBlades = coarse ? 18000 : 55000
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5)
  renderer.setPixelRatio(pixelRatio)
  renderer.setClearColor(0, 0)

  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.z = 10

  // ---------------------------------------------------------------------------------------------- GPU fields

  const fieldTarget = (size) => new WebGLRenderTarget(size, size, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
  const springTargets = [fieldTarget(FIELD_SIZE), fieldTarget(FIELD_SIZE)]
  const slowTargets = [fieldTarget(FIELD_SIZE), fieldTarget(FIELD_SIZE)]
  const windTarget = fieldTarget(WIND_SIZE)
  const cutTargets = [fieldTarget(FIELD_SIZE), fieldTarget(FIELD_SIZE)]
  // the world rectangle the fields cover: min.xy, size.xy (a little larger than the view)
  const fieldRect = new Vector4(-1, -1, 2, 2)
  const uTime = { value: 14 }

  const pushUniforms = {
    uPrev: { value: null },
    uRect: { value: fieldRect },
    uA: { value: new Vector2() },
    uB: { value: new Vector2() },
    uVel: { value: new Vector2() },
    uStrength: { value: 0 },
    uRadius: { value: 0.95 },
    uDt: { value: 1 / 60 },
    uTexel: { value: new Vector2(1 / FIELD_SIZE, 1 / FIELD_SIZE) },
    uVortex: { value: 0 },
    uVRadius: { value: 1.2 },
    uPuff: { value: new Vector3() },
    uPuffShape: { value: new Vector2(1.2, 0.5) },
  }
  const fieldPass = (fragmentShader, uniforms, defines) => new ShaderMaterial({
    vertexShader: GLSL.QUAD_VERT,
    fragmentShader,
    uniforms,
    ...(defines ? { defines } : {}),
    depthTest: false,
    depthWrite: false,
  })
  const [springPass, slowPass] = [fieldPass(GLSL.PUSH_FRAG, pushUniforms, { MODE: 0 }), fieldPass(GLSL.PUSH_FRAG, pushUniforms, { MODE: 1 })]
  const uFly = { value: Array.from({ length: 16 }, () => new Vector3()) }
  const uNightV = { value: 0 }
  const uAir = { value: new Vector4(1, 0, 0.4, 1) }
  const windPass = fieldPass(GLSL.WIND_FRAG, { uTime, uRect: { value: fieldRect }, uFly, uNightV, uAir })
  const passScene = new Scene()
  const passQuad = new Mesh(new PlaneGeometry(2, 2), springPass)
  passQuad.frustumCulled = false
  passScene.add(passQuad)

  const cutUniforms = {
    uPrev: { value: null },
    uRect: { value: fieldRect },
    uPoseA: { value: new Vector3() },
    uPoseB: { value: new Vector3() },
    uSize: { value: SCYTHE_SIZE },
    uOn: { value: 0 },
    uDt: { value: 1 / 60 },
    uWater: { value: new Vector4() },
  }
  const cutPass = fieldPass(GLSL.CUT_FRAG, cutUniforms)

  // The watercolour frame in world units (min.xy, size.xy); effectively unbounded until a mask arrives.
  const frameRect = new Vector4(-1e4, -1e4, 2e4, 2e4)
  const whiteMask = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
  whiteMask.needsUpdate = true

  // ---------------------------------------------------------------------------------------------- materials

  const shared = {
    uTime,
    uRect: { value: fieldRect },
    uSpring: { value: springTargets[0].texture },
    uSlow: { value: slowTargets[0].texture },
    uWind: { value: windTarget.texture },
    uCut: { value: cutTargets[0].texture },
    uWindLag: { value: new Vector2() },
    uLight: { value: new Vector2(-0.5, 0.86) },
    uShadowLen: { value: 1 },
    uShadowAlpha: { value: 1 },
    uTint: { value: new Vector3(1, 1, 1) },
    uNight: { value: 0 },
    uNightV,
    uMask: { value: whiteMask },
    uFrame: { value: frameRect },
    uDry: { value: SEASONS[season].dry },
  }
  const material = (vertexShader, fragmentShader, settings = {}, uniforms = {}) => new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { ...shared, ...uniforms },
    side: DoubleSide,
    ...settings,
  })
  const blended = { transparent: true, depthWrite: false }

  const bladeUniforms = {
    uBladeWidth: { value: DEFAULT_BLADES.width },
    uBladeFullness: { value: DEFAULT_BLADES.fullness },
    uTipTaper: { value: DEFAULT_BLADES.tipTaper },
    uBladeCurl: { value: DEFAULT_BLADES.curl },
    uBladeBrightness: { value: DEFAULT_BLADES.brightness },
  }
  const grassMaterial = material(GLSL.GRASS_VERT, GLSL.GRASS_FRAG, {}, bladeUniforms)
  const groundMaterial = material(GLSL.GROUND_VERT, GLSL.GROUND_FRAG, { blending: NoBlending })
  const stemMaterial = material(GLSL.STEM_VERT, GLSL.STEM_FRAG)
  // Flower heads are drawn solid: alpha to coverage gives their petals soft edges without sorting.
  const flowerMaterial = material(GLSL.FLOWER_VERT, GLSL.FLOWER_FRAG, {
    alphaToCoverage: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: ZeroFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
  }, { uShadow: { value: 0 } })
  const flowerShadowMaterial = material(GLSL.FLOWER_VERT, GLSL.FLOWER_FRAG, blended, { uShadow: { value: 1 } })
  const petalMaterial = material(GLSL.PETAL_VERT, GLSL.PETAL_FRAG, blended)
  const critterMaterial = material(GLSL.CRITTER_VERT, GLSL.CRITTER_FRAG, { ...blended, depthTest: false }, { uShadow: { value: 0 } })
  const critterShadowMaterial = material(GLSL.CRITTER_VERT, GLSL.CRITTER_FRAG, { ...blended, depthTest: false }, { uShadow: { value: 1 } })
  const clippingMaterial = material(GLSL.CLIPPING_VERT, GLSL.CLIPPING_FRAG, blended)
  const uBlade = { value: new Vector4() } // where the blade cuts.xy, its angle, opacity
  const uScytheSize = { value: SCYTHE_SIZE }
  const uLift = { value: 0 }
  const scytheMaterial = material(GLSL.SCYTHE_VERT, GLSL.SCYTHE_FRAG, { ...blended, depthTest: false },
    { uBlade, uSize: uScytheSize, uLift, uShadow: { value: 0 } })
  const scytheShadowMaterial = material(GLSL.SCYTHE_VERT, GLSL.SCYTHE_FRAG, { ...blended, depthTest: false },
    { uBlade, uSize: uScytheSize, uLift, uShadow: { value: 1 } })
  const vortexCentre = { value: new Vector2() }

  // Things drawn over the meadow without clearing it: petals, critters and their shadows, clippings, the scythe.
  const overlay = new Scene()
  const critterMeshes = []
  const scytheMeshes = []
  function buildOverlay() {
    ;[petalGeometry(), critterGeometry(), critterGeometry()].forEach((geometry, i) => {
      const mesh = new Mesh(geometry, [petalMaterial, critterShadowMaterial, critterMaterial][i])
      mesh.frustumCulled = false
      mesh.renderOrder = i
      overlay.add(mesh)
      if (i) critterMeshes.push(mesh)
    })
    const clippings = new Mesh(clippingGeometry(), clippingMaterial)
    clippings.frustumCulled = false
    clippings.renderOrder = -1
    overlay.add(clippings)
    ;[scytheShadowMaterial, scytheMaterial].forEach((m, i) => {
      const mesh = new Mesh(new PlaneGeometry(2, 2), m)
      mesh.frustumCulled = false
      mesh.renderOrder = 5 + i
      overlay.add(mesh)
      scytheMeshes.push(mesh)
    })
  }
  const renderOverlay = () => {
    renderer.autoClear = false
    renderer.render(overlay, camera)
    renderer.autoClear = true
  }

  // ---------------------------------------------------------------------------------------------- the frame mask

  let maskPixels = null
  let maskWidth = 0
  let maskHeight = 0
  // How far inside the frame's painted wash a point is (0 outside, 1 well inside); 1 everywhere without a frame.
  function maskAt(x, y) {
    if (!maskPixels) return 1
    const px = Math.floor(((x - frameRect.x) / frameRect.z) * maskWidth)
    const py = Math.floor((1 - (y - frameRect.y) / frameRect.w) * maskHeight)
    return px < 0 || py < 0 || px >= maskWidth || py >= maskHeight ? 0 : maskPixels[(py * maskWidth + px) * 4 + 3] / 255
  }

  // ---------------------------------------------------------------------------------------------- layout

  let layoutMeshes = []
  let grassGeometry = null
  let grassPlaced = 0
  let grassDensity = 1
  let viewW = 0 // world units
  let viewH = 0
  // flowers, by index
  let flowerRoots = new Float32Array()
  let flowerTypes = new Uint8Array()
  let flowerPetalScale = new Float32Array() // how much knocking it takes to shed the petals
  let petalDebt = new Float32Array() // petals owed to the air, fractional
  let flowerHitAt = new Float32Array() // when it last lost petals
  let brushTaken = new Float32Array() // share knocked off during the current brush
  let brushAt = new Float32Array()
  let scythedAt = new Float32Array()
  let leanDirty = false
  let leanAttribute = null // aLean: resting head offset.xy, share of petals knocked off
  let flowerCount = 0
  // when each cut cell was last mown, so a swathe is only harvested once while it regrows
  let cutCols = 0
  let cutRows = 0
  let cutCellAt = new Float32Array()

  function buildLayout() {
    for (const mesh of layoutMeshes) {
      scene.remove(mesh)
      mesh.geometry.dispose()
    }
    layoutMeshes = []
    const add = (geometry, mat, renderOrder = 0) => {
      const mesh = new Mesh(geometry, mat)
      mesh.frustumCulled = false
      mesh.renderOrder = renderOrder
      scene.add(mesh)
      layoutMeshes.push(mesh)
      return mesh
    }
    const spanX = viewW + 0.4
    const spanY = viewH + 0.4
    const area = frameRect.z < 1e3 ? frameRect.z * frameRect.w : spanX * spanY
    const rand = seededRandom(seed)

    add(new PlaneGeometry(spanX + 2, spanY + 2), groundMaterial, -1)
    cutCols = Math.ceil(fieldRect.z / CUT_CELL)
    cutRows = Math.ceil(fieldRect.w / CUT_CELL)
    cutCellAt = new Float32Array(cutCols * cutRows).fill(-100)

    // Grass grows in tufts: blades fan out from a shared centre, sharing a height, a tone and a softness.
    const wanted = area * BLADES_PER_UNIT2
    const bladeCount = Math.round(Math.min(maxBlades, wanted))
    // with fewer blades than the area wants, make each one bigger
    const bladeScale = Math.min(1.7, Math.sqrt(wanted / bladeCount))
    const roots = new Float32Array(bladeCount * 2)
    const dirs = new Float32Array(bladeCount * 4)
    const vars = new Float32Array(bladeCount * 4)
    const vars2 = new Float32Array(bladeCount * 2)
    let placed = 0
    let attempts = bladeCount * 40
    while (placed < bladeCount && attempts-- > 0) {
      const x = (rand() - 0.5) * spanX
      const y = (rand() - 0.5) * spanY
      const inside = maskAt(x, y)
      if (inside < 0.42 + rand() * 0.2) continue
      const density = fbm(x * 0.33 + 40, y * 0.33 + 40, 3)
      if (rand() > 0.34 + 0.66 * smoothstep(0.2, 0.56, density)) continue
      const blades = Math.round(4 + rand() * 6 + density * 6)
      const height = (0.25 + 0.3 * density) * (0.75 + 0.5 * rand()) * bladeScale * (inside < 0.9 ? 1.25 : 1)
      const tone = rand() * 0.6 + density * 0.4
      const hue = valueNoise(x * 0.5, y * 0.5, 11) * 0.6 + rand() * 0.25
      const radius = (0.02 + rand() * 0.05) * bladeScale
      const spin = rand() * TAU
      for (let b = 0; b < blades && placed < bladeCount; b++, placed++) {
        const angle = spin + (b / blades) * TAU + (rand() - 0.5) * 0.9
        const cx = Math.cos(angle)
        const cy = Math.sin(angle)
        const offset = radius * Math.sqrt(rand())
        roots[placed * 2] = x + cx * offset
        roots[placed * 2 + 1] = y + cy * offset
        dirs[placed * 4] = cx
        dirs[placed * 4 + 1] = cy
        dirs[placed * 4 + 2] = height * (0.55 + 0.65 * rand()) // length
        dirs[placed * 4 + 3] = 0.32 + 0.5 * rand() // lean
        vars[placed * 4] = (0.013 + 0.013 * rand()) * bladeScale * (0.8 + 0.5 * density) // half width
        vars[placed * 4 + 1] = Math.min(1, hue + (rand() - 0.5) * 0.3)
        vars[placed * 4 + 2] = 0.6 + 0.65 * rand() // flex
        vars[placed * 4 + 3] = rand() // phase
        vars2[placed * 2] = tone
        vars2[placed * 2 + 1] = rand() * rand() * 0.9 + 0.05 // floppiness
      }
    }
    grassGeometry = stripGeometry(5)
    grassGeometry.setAttribute('aRoot', new InstancedBufferAttribute(roots, 2))
    grassGeometry.setAttribute('aDir', new InstancedBufferAttribute(dirs, 4))
    grassGeometry.setAttribute('aVar', new InstancedBufferAttribute(vars, 4))
    grassGeometry.setAttribute('aVar2', new InstancedBufferAttribute(vars2, 2))
    grassPlaced = placed
    grassGeometry.instanceCount = Math.round(placed * grassDensity)
    add(grassGeometry, grassMaterial)

    // Flowers
    const rootList = []
    const headList = []
    const rndList = []
    const leanList = []
    const typeList = []
    const petalScaleList = []
    const flowerScale = Math.min(1.35, bladeScale)
    const plant = (x, y, type, sizeMul, leanX, leanY) => {
      const s = rand()
      let height
      let radius
      let petals = 5
      if (type === 0) {
        height = 0.36 + 0.26 * s
        radius = 0.082 + 0.045 * rand()
        petals = 13 + Math.floor(rand() * 9)
      } else if (type === 1) {
        height = 0.28 + 0.24 * s
        radius = 0.048 + 0.026 * rand()
      } else if (type === 2) {
        height = 0.4 + 0.24 * s
        radius = 0.07 + 0.035 * rand()
      } else if (type === 3) {
        height = 0.34 + 0.24 * s
        radius = 0.088 + 0.04 * rand()
      } else {
        height = 0.07 + 0.11 * s
        radius = 0.07 + 0.05 * rand()
      }
      height *= flowerScale * sizeMul
      rootList.push(x, y)
      headList.push(height, radius * flowerScale * (sizeMul > 1 ? 1.15 : 1), type, rand() * TAU)
      const flex = type === 4 ? 0.25 + 0.2 * rand() : type === 2 ? 0.95 + 0.5 * rand() : type === 0 ? 0.55 + 0.4 * rand() : 0.7 + 0.5 * rand()
      rndList.push(rand(), flex, petals, rand())
      leanList.push(leanX * height, leanY * height, 0)
      typeList.push(type)
      petalScaleList.push(type === 2 ? 0.8 : (radius * flowerScale) / 0.1)
    }
    FLOWER_DENSITY.forEach((perAreaInSummer, type) => {
      const perArea = perAreaInSummer * SEASONS[season].flowers
      const count = Math.round(area * perArea * (coarse ? 0.8 : 1))
      let accepted = 0
      let tries = 0
      while (accepted < count && tries++ < count * 60) {
        const x = (rand() - 0.5) * spanX
        const y = (rand() - 0.5) * spanY
        if (maskAt(x, y) < 0.5) continue
        // each kind keeps to its own drifts
        const drift = fbm(x * 0.24 + type * 19, y * 0.24 - type * 13, 20 + type)
        if (rand() > 0.04 + 0.96 * smoothstep(0.42, 0.7, drift)) continue
        accepted++
        plant(x, y, type, 1, 0, 0)
      }
    })
    if (maskPixels) {
      // A fringe of bigger flowers along the frame's edge, leaning out over the page.
      const count = Math.round((frameRect.z + frameRect.w) * 2 * 0.75)
      let accepted = 0
      let tries = 0
      const step = 0.12
      while (accepted < count && tries++ < count * 400) {
        const x = frameRect.x + rand() * frameRect.z
        const y = frameRect.y + rand() * frameRect.w
        const inside = maskAt(x, y)
        if (inside < 0.4 || inside > 0.93) continue
        let gx = maskAt(x - step, y) - maskAt(x + step, y)
        let gy = maskAt(x, y - step) - maskAt(x, y + step)
        const g = Math.hypot(gx, gy)
        if (g < 0.02) continue
        gx /= g
        gy /= g
        accepted++
        const pick = rand()
        const lean = 0.28 + 0.22 * rand()
        plant(x, y, pick < 0.5 ? 0 : pick < 0.72 ? 3 : pick < 0.88 ? 1 : 2, 1.3, gx * lean, gy * lean)
      }
    }
    flowerCount = typeList.length
    flowerRoots = new Float32Array(rootList)
    flowerTypes = new Uint8Array(typeList)
    flowerPetalScale = new Float32Array(petalScaleList)
    petalDebt = new Float32Array(flowerCount)
    flowerHitAt = new Float32Array(flowerCount)
    brushTaken = new Float32Array(flowerCount)
    brushAt = new Float32Array(flowerCount).fill(-10)
    scythedAt = new Float32Array(flowerCount).fill(-100)
    const rootAttribute = new InstancedBufferAttribute(flowerRoots, 2)
    const headAttribute = new InstancedBufferAttribute(new Float32Array(headList), 4)
    const rndAttribute = new InstancedBufferAttribute(new Float32Array(rndList), 4)
    leanAttribute = new InstancedBufferAttribute(new Float32Array(leanList), 3)
    leanAttribute.setUsage(DynamicDrawUsage)
    const withFlowers = (geometry) => {
      geometry.setAttribute('aRoot', rootAttribute)
      geometry.setAttribute('aHead', headAttribute)
      geometry.setAttribute('aRnd', rndAttribute)
      geometry.setAttribute('aLean', leanAttribute)
      geometry.instanceCount = flowerCount
      return geometry
    }
    add(withFlowers(stripGeometry(4)), stemMaterial)
    add(withFlowers(quadGeometry()), flowerMaterial)
    add(withFlowers(quadGeometry()), flowerShadowMaterial, 2)
  }

  // ---------------------------------------------------------------------------------------------- petals in the air

  const petalPose = dynamicAttribute(MAX_PETALS, 4) // aP: position.xy, angle, how face-on
  const petalColour = dynamicAttribute(MAX_PETALS, 4) // aCol: colour, size
  const petalFx = dynamicAttribute(MAX_PETALS, 2) // aFx: opacity, lift
  // per petal: x, y, vx, vy, age, life, spin, seed
  const petals = new Float32Array(MAX_PETALS * 8)
  let nextPetal = 0
  let petalsAlive = 0
  const petalCap = coarse ? MAX_PETALS / 2 : MAX_PETALS
  function petalGeometry() {
    const geometry = quadGeometry()
    geometry.setAttribute('aP', petalPose)
    geometry.setAttribute('aCol', petalColour)
    geometry.setAttribute('aFx', petalFx)
    geometry.instanceCount = petalCap
    return geometry
  }
  function spawnPetal(x, y, vx, vy, type) {
    const i = nextPetal
    nextPetal = (nextPetal + 1) % petalCap
    const o = i * 8
    petals[o] = x
    petals[o + 1] = y
    petals[o + 2] = vx
    petals[o + 3] = vy
    petals[o + 4] = 0
    petals[o + 5] = 4.5 + Math.random() * 3.5
    petals[o + 6] = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 5)
    petals[o + 7] = Math.random()
    const colour = PETAL_COLOURS[type]
    const shade = 0.9 + Math.random() * 0.1
    petalColour.setXYZW(i, colour[0] * shade, colour[1] * shade, colour[2] * shade, type === 1 || type === 2 ? 0.026 : 0.04)
    petalColour.needsUpdate = true
    petalsAlive = Math.max(petalsAlive, 1)
  }

  // Knock `amount` of flower i's petals off, flying towards (vx, vy). A brush (`limited`) can only take part of a
  // head in one pass, and never quite all of it.
  function knockPetals(i, amount, vx, vy, now, limited) {
    if (!leanAttribute || flowerTypes[i] > 3) return
    const gone = leanAttribute.getZ(i)
    let share = amount / flowerPetalScale[i]
    if (limited) {
      if (now - brushAt[i] > 0.35) brushTaken[i] = 0
      brushAt[i] = now
      const cap = 0.95 / (flowerTypes[i] === 1 || flowerTypes[i] === 2 ? 2 : 3)
      share = Math.min(share, cap - brushTaken[i])
      if (share <= 0) return
      brushTaken[i] += share
    }
    const next = Math.min(limited ? 0.94 : 1, gone + share)
    if (next <= gone) return
    leanAttribute.setZ(i, next)
    flowerHitAt[i] = now
    leanDirty = true
    petalDebt[i] += (next - gone) * 9
    const hx = flowerRoots[i * 2] + leanAttribute.getX(i)
    const hy = flowerRoots[i * 2 + 1] + leanAttribute.getY(i)
    while (petalDebt[i] >= 1) {
      petalDebt[i]--
      const a = Math.random() * TAU
      const speed = 0.3 + Math.random() * 0.9
      const carry = flowerTypes[i] === 1 || flowerTypes[i] === 2 ? 0.6 : 0.4
      spawnPetal(hx + Math.cos(a) * 0.05, hy + Math.sin(a) * 0.05, vx * carry + Math.cos(a) * speed, vy * carry + Math.sin(a) * speed, flowerTypes[i])
    }
  }

  // Petals grow back, starting five seconds after a head was last knocked.
  function regrowPetals(dt, now) {
    if (!leanDirty || !leanAttribute) return
    leanDirty = false
    for (let i = 0; i < flowerCount; i++) {
      const gone = leanAttribute.getZ(i)
      if (gone <= 0) continue
      leanDirty = true
      if (now - flowerHitAt[i] > 5) leanAttribute.setZ(i, Math.max(0, gone - dt * 0.07))
    }
    leanAttribute.needsUpdate = true
  }

  function updatePetals(dt, now) {
    if (!petalsAlive) return
    let alive = 0
    const reach = pushUniforms.uVRadius.value * 1.15
    for (let i = 0; i < petalCap; i++) {
      const o = i * 8
      const life = petals[o + 5]
      if (life <= 0) continue
      let age = petals[o + 4] + dt
      if (age >= life) {
        petals[o + 5] = 0
        petalFx.setX(i, 0)
        continue
      }
      alive++
      const flight = life * 0.6
      const dx = petals[o] - pointer.x
      const dy = petals[o + 1] - pointer.y
      const d = Math.hypot(dx, dy)
      if (vortex > 0.25 && d < reach) {
        // caught in the vortex: carried round and drawn in
        const ux = dx / (d || 1)
        const uy = dy / (d || 1)
        const swirl = (2.4 + 3.6 * (1 - d / reach)) * vortex
        const pull = d > 0.22 ? -1.5 : 0.8
        const k = 1 - Math.exp(-dt * 5)
        petals[o + 2] += (-uy * swirl + ux * pull - petals[o + 2]) * k
        petals[o + 3] += (ux * swirl + uy * pull - petals[o + 3]) * k
        age = Math.min(age, flight * 0.5)
      } else if (age < flight) {
        const drag = Math.exp(-dt * 1.8)
        const w = windAt(petals[o], petals[o + 1], now)
        petals[o + 2] = petals[o + 2] * drag + w.dx * w.gust * 1.8 * dt
        petals[o + 3] = petals[o + 3] * drag + w.dy * w.gust * 1.8 * dt
      } else {
        petals[o + 2] = petals[o + 3] = 0
      }
      petals[o] += petals[o + 2] * dt
      petals[o + 1] += petals[o + 3] * dt
      petals[o + 4] = age
      const flown = Math.min(age, flight)
      const aloft = smoothstep(0, 0.25, age) * (1 - smoothstep(flight * 0.75, flight, age))
      const spin = petals[o + 6]
      const seed = petals[o + 7]
      petalPose.setXYZW(i, petals[o], petals[o + 1], seed * TAU + spin * flown, 1 - aloft * (1 - Math.abs(Math.cos(flown * spin * 1.7 + seed * 9))))
      petalFx.setXY(i, smoothstep(0, 0.08, age) * (1 - smoothstep(life - 1.4, life, age)), aloft)
    }
    petalsAlive = alive
    petalPose.needsUpdate = true
    petalFx.needsUpdate = true
  }

  // ---------------------------------------------------------------------------------------------- clippings

  const clippingCap = coarse ? 1200 : MAX_CLIPPINGS
  const clipPoseAttribute = dynamicAttribute(clippingCap, 4) // aC: position.xy, angle, lift
  const clipShapeAttribute = dynamicAttribute(clippingCap, 4) // aD: length, half width, tone, opacity
  const clipFxAttribute = dynamicAttribute(clippingCap, 2) // aE: dryness, edge-on
  const clipPose = clipPoseAttribute.array
  const clipShape = clipShapeAttribute.array
  const clipFx = clipFxAttribute.array
  // per clipping: x, y, vx, vy, lift, vlift, angle, spin, age, life, seed, weight
  const clips = new Float32Array(clippingCap * 12)
  let nextClip = 0
  let clipsAlive = 0
  function clippingGeometry() {
    const geometry = quadGeometry()
    geometry.setAttribute('aC', clipPoseAttribute)
    geometry.setAttribute('aD', clipShapeAttribute)
    geometry.setAttribute('aE', clipFxAttribute)
    geometry.instanceCount = clippingCap
    return geometry
  }
  function spawnClipping(x, y, vx, vy, angle) {
    const i = nextClip
    nextClip = (nextClip + 1) % clippingCap
    const o = i * 12
    clips[o] = x
    clips[o + 1] = y
    clips[o + 2] = vx
    clips[o + 3] = vy
    clips[o + 4] = 0.04
    clips[o + 5] = 0.6 + Math.random() * 0.8
    clips[o + 6] = angle
    clips[o + 7] = (Math.random() - 0.5) * 12
    clips[o + 8] = 0
    clips[o + 9] = 41 + Math.random() * 3
    clips[o + 10] = Math.random()
    clips[o + 11] = 0.7 + Math.random() * 0.6
    clipShape[i * 4] = 0.07 + Math.random() * 0.09
    clipShape[i * 4 + 1] = 0.011 + Math.random() * 0.008
    clipShape[i * 4 + 2] = Math.random()
    clipsAlive = Math.max(clipsAlive, 1)
  }

  // The gust over the field on a coarse grid, refreshed each frame, so thousands of clippings can read it cheaply.
  const GUST_CELL = 0.8
  let gustCols = 0
  let gustRows = 0
  let gustGrid = new Float32Array()
  function gustAt(x, y) {
    const gx = Math.min(gustCols - 1.001, Math.max(0, (x - fieldRect.x) / GUST_CELL))
    const gy = Math.min(gustRows - 1.001, Math.max(0, (y - fieldRect.y) / GUST_CELL))
    const ix = Math.floor(gx)
    const iy = Math.floor(gy)
    const fx = gx - ix
    const fy = gy - iy
    const a = gustGrid[iy * gustCols + ix]
    const b = gustGrid[iy * gustCols + ix + 1]
    const c = gustGrid[(iy + 1) * gustCols + ix]
    const d = gustGrid[(iy + 1) * gustCols + ix + 1]
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
  }

  function updateClippings(dt, now, pointerSpeed) {
    if (!clipsAlive) return
    const cols = Math.ceil(fieldRect.z / GUST_CELL) + 1
    const rows = Math.ceil(fieldRect.w / GUST_CELL) + 1
    if (cols !== gustCols || rows !== gustRows) {
      gustCols = cols
      gustRows = rows
      gustGrid = new Float32Array(cols * rows)
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) gustGrid[r * cols + c] = windAt(fieldRect.x + c * GUST_CELL, fieldRect.y + r * GUST_CELL, now).gust
    }
    const steadiness = 1 - air.bands
    const reach = pushUniforms.uVRadius.value * 1.1
    const brushing = pointerIn && pointerSpeed > 1.2 && vortex < 0.25
    const groundDrag = Math.exp(-dt * 4)
    const airDrag = Math.exp(-dt * 1.2)
    let alive = 0
    for (let n = 0; n < clippingCap; n++) {
      const o = n * 12
      const life = clips[o + 9]
      if (life <= 0) continue
      let age = clips[o + 8] + dt
      if (age >= life) {
        clips[o + 9] = 0
        clipShape[n * 4 + 3] = 0
        continue
      }
      alive++
      let x = clips[o]
      let y = clips[o + 1]
      let vx = clips[o + 2]
      let vy = clips[o + 3]
      let lift = clips[o + 4]
      let vlift = clips[o + 5]
      let spin = clips[o + 7]
      const weight = clips[o + 11]
      const gust = gustAt(x, y)
      const dx = x - pointer.x
      const dy = y - pointer.y
      const d = Math.hypot(dx, dy) || 1
      if (vortex > 0.25 && d < reach) {
        // lifted and whirled round the vortex
        const swirl = (2.2 + 3.4 * (1 - d / reach)) * vortex
        const pull = d > 0.25 ? -1.4 : 0.7
        const k = 1 - Math.exp(-dt * 4)
        vx += ((-dy / d) * swirl + (dx / d) * pull - vx) * k
        vy += ((dx / d) * swirl + (dy / d) * pull - vy) * k
        vlift += ((0.55 + 0.25 * clips[o + 10] - lift) * 5 - vlift) * k
        spin += (8 * vortex * (clips[o + 10] < 0.5 ? -1 : 1) - spin) * k
        age = Math.min(age, life - 4)
      } else if (lift > 0 || vlift > 0) {
        // falling back, carried by the wind
        vlift -= 6 * dt
        vx = vx * airDrag + air.dx * gust * 1.2 * dt
        vy = vy * airDrag + air.dy * gust * 1.2 * dt
      } else {
        // on the ground: a steady blow rolls the lighter ones along, and now and then flips one up
        const roll = Math.max(0, gust * steadiness * 1.15 - 0.3 * weight)
        vx = vx * groundDrag + air.dx * roll * 2.4 * dt
        vy = vy * groundDrag + air.dy * roll * 2.4 * dt
        if (roll > 0.15 && Math.random() < dt * 0.8 * roll) {
          vlift = 0.4 + Math.random() * 0.6
          spin = (Math.random() - 0.5) * 14 * roll
        }
        spin *= Math.exp(-dt * 6)
      }
      if (brushing && d < 0.32) {
        // swept along by the hand
        const k = (1 - d / 0.32) * dt * 6
        vx += (pointerVel.x * 0.35 - vx) * k
        vy += (pointerVel.y * 0.35 - vy) * k
      }
      lift += vlift * dt
      if (lift <= 0) {
        lift = 0
        vlift = vlift < -1.2 ? -vlift * 0.2 : 0
        spin *= 0.5
      }
      x += vx * dt
      y += vy * dt
      const angle = clips[o + 6] + spin * dt
      clips[o] = x
      clips[o + 1] = y
      clips[o + 2] = vx
      clips[o + 3] = vy
      clips[o + 4] = lift
      clips[o + 5] = vlift
      clips[o + 6] = angle
      clips[o + 7] = spin
      clips[o + 8] = age
      const seed = clips[o + 10]
      const aloft = Math.min(1, lift / 0.7)
      const flutter = aloft > 0 ? 0 : Math.sin(now * 6 + seed * 40) * 0.08 * smoothstep(0.35, 0.9, gust)
      clipPose[n * 4] = x
      clipPose[n * 4 + 1] = y
      clipPose[n * 4 + 2] = angle + flutter
      clipPose[n * 4 + 3] = aloft
      clipShape[n * 4 + 3] = smoothstep(0, 0.08, age) * (1 - smoothstep(life - 3, life, age)) * smoothstep(0.15, 0.45, maskAt(x, y))
      clipFx[n * 2] = smoothstep(0, life * 0.85, age)
      clipFx[n * 2 + 1] = aloft > 0 ? Math.abs(Math.sin(age * 9 + seed * 20)) * 0.8 : 0
    }
    clipsAlive = alive
    clipPoseAttribute.needsUpdate = true
    clipShapeAttribute.needsUpdate = true
    clipFxAttribute.needsUpdate = true
  }

  // ---------------------------------------------------------------------------------------------- tools

  // What the pointer is holding. 'hand' brushes the grass, 'scythe' mows it, 'gust' blows a wind from wherever it
  // is, and 'water' makes cut ground grow back in seconds. Gust and water need no new render pass: they write into
  // the push and cut fields that the pointer and the scythe already drive.
  let tool = 'hand'
  let toolOn = false // the scythe in particular, which several places below ask about by name
  let lastGustAt = -100
  let waterAmount = 0
  let frozen = false
  const bladePos = new Vector2()
  const lastBladePos = new Vector2()
  let bladeAngle = SCYTHE_REST_ANGLE
  let lastBladeAngle = SCYTHE_REST_ANGLE
  let bladeSpin = 0
  let swingSide = 1
  let stroke = 0
  let strokeIdle = 0
  let bladeLift = 0
  let strokeCuts = 0
  let shickPlayed = false
  let bladeOpacity = 0
  let inStroke = false
  let resetBlade = true
  let cutFieldUntil = -1
  let touchInput = false

  // Sweep the blade from pose A to pose B: harvest the cut cells it passes (throwing clippings forward along
  // `dir`) and take the heads off flowers in its path. Returns how many cells it cut.
  function sweepCut(ax, ay, aAngle, bx, by, bAngle, now, dirX, dirY) {
    const poses = []
    for (let i = 0; i < 8; i++) {
      const t = i / 7
      const angle = aAngle + (bAngle - aAngle) * t
      poses.push(ax + (bx - ax) * t, ay + (by - ay) * t, Math.cos(angle), Math.sin(angle))
    }
    const hits = (x, y, margin) => {
      for (let p = 0; p < 32; p += 4) {
        const dx = x - poses[p]
        const dy = y - poses[p + 1]
        const c = poses[p + 2]
        const s = poses[p + 3]
        if (bladeShape((dx * c + dy * s) / SCYTHE_SIZE + BLADE_PIVOT_X, (-dx * s + dy * c) / SCYTHE_SIZE + BLADE_PIVOT_Y) < margin) return true
      }
      return false
    }
    const reach = 0.85
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - fieldRect.x) / CUT_CELL))
    const c1 = Math.min(cutCols - 1, Math.floor((Math.max(ax, bx) + reach - fieldRect.x) / CUT_CELL))
    const r0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - fieldRect.y) / CUT_CELL))
    const r1 = Math.min(cutRows - 1, Math.floor((Math.max(ay, by) + reach - fieldRect.y) / CUT_CELL))
    const heading = Math.atan2(dirY, dirX)
    let cut = 0
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const cell = row * cutCols + col
        if (now - cutCellAt[cell] < 39) continue
        const x = fieldRect.x + (col + 0.5) * CUT_CELL
        const y = fieldRect.y + (row + 0.5) * CUT_CELL
        if (!hits(x, y, 0.05)) continue
        cutCellAt[cell] = now
        if (maskAt(x, y) < 0.5) continue
        cut++
        const density = smoothstep(0.2, 0.56, fbm(x * 0.33 + 40, y * 0.33 + 40, 3))
        const pieces = Math.random() < 0.35 + 0.65 * density ? (Math.random() < 0.3 ? 2 : 1) : 0
        for (let k = 0; k < pieces; k++) {
          const forward = 0.4 + Math.random() * 1.3
          const sideways = (Math.random() - 0.5) * 0.8
          spawnClipping(
            x + (Math.random() - 0.5) * CUT_CELL,
            y + (Math.random() - 0.5) * CUT_CELL,
            dirX * forward - dirY * sideways,
            dirY * forward + dirX * sideways,
            heading + (Math.random() - 0.5) * 1.6,
          )
        }
      }
    }
    for (let i = 0; i < flowerCount; i++) {
      if (flowerTypes[i] > 3 || now - scythedAt[i] < 39) continue
      const x = flowerRoots[i * 2]
      const y = flowerRoots[i * 2 + 1]
      if (Math.abs(x - ax) > reach + Math.abs(bx - ax) || Math.abs(y - ay) > reach + Math.abs(by - ay)) continue
      if (hits(x, y, 0.02)) {
        scythedAt[i] = now
        knockPetals(i, 99, dirX * 1.5, dirY * 1.5, now, false)
        flowerHitAt[i] = now + 16 // the head grows back with the stem, so the petals wait for it
      }
    }
    return cut
  }

  // ---------------------------------------------------------------------------------------------- critters

  const critters = []
  // Room for every critter the field can hold at once: butterflies, dragonflies, bees, fireflies and moths.
  const MAX_CRITTERS = 40
  const critterPose = dynamicAttribute(MAX_CRITTERS, 4) // aPos: position.xy, height, heading
  const critterKind = dynamicAttribute(MAX_CRITTERS, 4) // aKind: type, wings open, size, seed
  function critterGeometry() {
    const geometry = quadGeometry()
    geometry.setAttribute('aPos', critterPose)
    geometry.setAttribute('aKind', critterKind)
    geometry.instanceCount = critters.length
    return geometry
  }
  // A flower to visit, or (`away`) somewhere off the page.
  const pickTarget = (critter, away = false) => {
    if (away) {
      const a = Math.random() * TAU
      critter.tx = Math.cos(a) * (viewW * 0.5 + 1.5)
      critter.ty = Math.sin(a) * (viewH * 0.5 + 1.5)
      return
    }
    for (let tries = 0; tries < 12 && flowerCount; tries++) {
      const i = Math.floor(Math.random() * flowerCount)
      if (!(flowerTypes[i] > 3 || (leanAttribute && leanAttribute.getZ(i) > 0.6))) {
        critter.tx = flowerRoots[i * 2]
        critter.ty = flowerRoots[i * 2 + 1]
        return
      }
    }
    critter.tx = (Math.random() - 0.5) * viewW * 0.8
    critter.ty = (Math.random() - 0.5) * viewH * 0.8
  }
  function spawnCritters() {
    const make = (kind, size) => ({
      kind,
      x: (Math.random() - 0.5) * 30,
      y: (Math.random() < 0.5 ? -1 : 1) * 12,
      vx: 0,
      vy: 0,
      tx: 0,
      ty: 0,
      heading: 0,
      height: 1,
      open: 1,
      size,
      seed: Math.random(),
      state: 'fly',
      away: false,
      timer: Math.random() * 3,
    })
    // kinds: 0 butterfly, 1 dragonfly, 2 firefly, 3 bee
    for (let i = 0; i < (coarse ? 2 : 4); i++) critters.push(make(0, 0.13 + Math.random() * 0.04))
    for (let i = 0; i < (coarse ? 1 : 2); i++) critters.push(make(1, 0.2 + Math.random() * 0.04))
    for (let i = 0; i < (coarse ? 3 : 6); i++) critters.push(make(3, 0.095 + Math.random() * 0.02))
    for (let i = 0; i < (coarse ? 8 : 16); i++) critters.push(make(2, 0.09 + Math.random() * 0.05))
    // moths only come out after dark, so they cost nothing by day beyond sitting in the buffer
    for (let i = 0; i < (coarse ? 2 : 3); i++) critters.push(make(4, 0.15 + Math.random() * 0.05))
    critters.forEach((c, i) => {
      if (i < 2 || c.kind === 3) {
        c.x = (Math.random() - 0.5) * 4
        c.y = (Math.random() - 0.5) * 3
      }
      // butterflies take one colour each
      if (c.kind === 0) c.seed = (i + Math.random() * 0.2) / 4
      if (c.kind === 3) {
        c.x = (Math.random() - 0.5) * 9
        c.y = (Math.random() - 0.5) * 5
        c.state = 'rest'
        c.timer = Math.random() * 1.5
      }
    })
  }

  // How many of each kind are actually out, for the debug overlay and the tests: a critter scaled to nothing is
  // in the buffer but not in the meadow, and that is the difference worth being able to see.
  const abroadByKind = [0, 0, 0, 0, 0]

  function updateCritters(dt, now) {
    const night = phase.night
    abroadByKind.fill(0)
    const reach = pushUniforms.uVRadius.value
    let fly = 0
    critters.forEach((c, index) => {
      if (c.kind === 2) {
        // fireflies wander slow loops over the field, and only light up at night
        const s = c.seed * 40
        const homeX = Math.sin(now * 0.11 + s) * viewW * 0.42 + Math.sin(now * 0.37 + s * 1.7) * 0.6
        const homeY = Math.cos(now * 0.09 + s * 1.3) * viewH * 0.4 + Math.cos(now * 0.41 + s) * 0.5
        if (!c.placed) {
          c.x = homeX
          c.y = homeY
          c.placed = true
        }
        const dx = c.x - pointer.x
        const dy = c.y - pointer.y
        const d = Math.hypot(dx, dy) || 1
        if (vortex > 0.25 && d < reach * 1.1) {
          const swirl = (2.2 + 3 * (1 - d / reach)) * vortex
          const pull = d > 0.3 ? -1.3 : 0.6
          const k = 1 - Math.exp(-dt * 4)
          c.vx += ((-dy / d) * swirl + (dx / d) * pull - c.vx) * k
          c.vy += ((dx / d) * swirl + (dy / d) * pull - c.vy) * k
        } else {
          c.vx += ((homeX - c.x) * 0.9 - c.vx * 1.5) * dt
          c.vy += ((homeY - c.y) * 0.9 - c.vy * 1.5) * dt
          const w = windAt(c.x, c.y, now)
          c.vx += w.dx * w.gust * dt * 1.5
          c.vy += w.dy * w.gust * dt * 1.5
        }
        c.x += c.vx * dt
        c.y += c.vy * dt
        const blink = Math.max(0, Math.sin(now * (0.9 + c.seed) + s)) ** 2
        c.open = smoothstep(0.5, 1, night) * (0.3 + 0.7 * blink) * maskAt(c.x, c.y)
        critterPose.setXYZW(index, c.x, c.y, 0, 0)
        critterKind.setXYZW(index, 2, c.open, c.size, c.seed)
        // A firefly is always full size; what fades is its light, so that is what "out" means for one.
        if (c.open > 0.05) abroadByKind[2]++
        if (fly < 16) uFly.value[fly++].set(c.x, c.y, c.open)
        return
      }
      const dx = c.x - pointer.x
      const dy = c.y - pointer.y
      const d = Math.hypot(dx, dy) || 1
      const caught = vortex > 0.25 && d < reach
      const startled = !caught && pointerIn && d < 0.9
      c.timer -= dt
      if (night > 0.3) {
        // off for the night
        if (!c.away) pickTarget(c, true)
        c.away = true
        c.state = 'fly'
      } else if (c.away) {
        c.away = false
        c.state = 'fly'
        c.timer = 0
        pickTarget(c)
      } else if (c.state !== 'fly' && startled) {
        c.state = 'fly'
        c.tx = c.x + (dx / d) * 3
        c.ty = c.y + (dy / d) * 3
      } else if (c.state !== 'fly' && c.timer < 0) {
        c.state = 'fly'
        pickTarget(c)
      }
      if (caught) {
        const swirl = (2.6 + 3.2 * (1 - d / reach)) * vortex
        const pull = d > 0.35 ? -1.4 : 0.6
        c.vx += ((-dy / d) * swirl + (dx / d) * pull - c.vx) * (1 - Math.exp(-dt * 4))
        c.vy += ((dx / d) * swirl + (dy / d) * pull - c.vy) * (1 - Math.exp(-dt * 4))
        c.state = 'fly'
        c.timer = 0.4
      } else if (c.state === 'fly') {
        const tx = c.tx - c.x
        const ty = c.ty - c.y
        const dist = Math.hypot(tx, ty) || 1
        const flutters = c.kind === 0 || c.kind === 4
        const speed = flutters
          ? (c.away ? 2.6 : 0.9) + 0.5 * Math.sin(now * 2.3 + c.seed * 9)
          : c.kind === 3
            ? Math.min(c.away ? 3 : 2.1, 0.5 + dist * 2.5)
            : Math.min(5.5, 1 + dist * 3.5)
        const weave = flutters
          ? Math.sin(now * 3.1 + c.seed * 20) * 0.9
          : c.kind === 3
            ? Math.sin(now * 9 + c.seed * 20) * 0.7 * Math.min(1, dist)
            : 0
        const k = 1 - Math.exp(-dt * (flutters ? 3 : c.kind === 3 ? 6 : 9))
        c.vx += ((tx / dist) * speed - (ty / dist) * weave - c.vx) * k
        c.vy += ((ty / dist) * speed + (tx / dist) * weave - c.vy) * k
        if (dist < 0.1 && !c.away) {
          c.state = c.kind === 1 ? 'hover' : 'rest'
          c.timer = flutters ? 3 + Math.random() * 6 : c.kind === 3 ? 0.9 + Math.random() * 2 : 0.5 + Math.random() * 1.6
        } else if (c.timer < -14 && !c.away) {
          pickTarget(c)
        }
      } else {
        c.vx *= Math.exp(-dt * 8)
        c.vy *= Math.exp(-dt * 8)
        if (c.state === 'hover') {
          c.vx += Math.sin(now * 5 + c.seed * 30) * 0.4 * dt
          c.vy += Math.cos(now * 4.3 + c.seed * 17) * 0.4 * dt
        }
      }
      const w = windAt(c.x, c.y, now)
      let swayX = 0
      let swayY = 0
      if (c.state !== 'rest') {
        const drift = (c.kind === 0 || c.kind === 4) ? 0.32 : c.kind === 3 ? 0.22 : 0.1
        c.x += w.dx * w.gust * drift * dt
        c.y += w.dy * w.gust * drift * dt
      } else {
        // resting on a flower that sways
        const sway = w.gust * 0.025 * Math.sin(now * 7 + c.seed * 30)
        swayX = w.dx * sway
        swayY = w.dy * sway
      }
      c.x += c.vx * dt
      c.y += c.vy * dt
      if (Math.hypot(c.vx, c.vy) > 0.05) {
        const turn = wrapAngle(Math.atan2(c.vy, c.vx) - Math.PI / 2 - c.heading)
        c.heading += turn * (1 - Math.exp(-dt * 10))
      }
      const height = c.state === 'rest' ? 0.15 : 1
      c.height += (height - c.height) * (1 - Math.exp(-dt * 4))
      c.open = (c.kind === 0 || c.kind === 4)
        ? c.state === 'rest'
          ? (0.55 + 0.45 * Math.sin(now * 1.4 + c.seed * 9)) * (1 - 0.65 * smoothstep(0.4, 0.8, w.gust))
          : Math.abs(Math.sin(now * 13 + c.seed * 9))
        : 0.5 + 0.5 * Math.sin(now * 60 + c.seed * 9)
      critterPose.setXYZW(index, c.x + swayX, c.y + swayY, c.height, c.heading)
      // Day creatures shrink away as it gets dark; the moth does the opposite and is only out after dusk.
      const abroad = c.kind === 4 ? smoothstep(0.3, 0.75, night) : 1 - smoothstep(0.5, 0.85, night)
      if (abroad > 0.05) abroadByKind[c.kind]++
      critterKind.setXYZW(index, c.kind, c.open, c.size * (0.85 + 0.15 * c.height) * abroad, c.seed)
    })
    critterPose.needsUpdate = true
    critterKind.needsUpdate = true
  }

  // ---------------------------------------------------------------------------------------------- day cycle

  let dayPosition = PHASES[1].at
  let phaseLocked = false
  let reportedPhase = -1
  const phase = { tint: [1, 1, 1], angle: PHASES[1].angle, shadowLen: 1, shadow: 1, night: 0, cloud: 1 }

  function updatePhase(dt, snap = false) {
    if (!phaseLocked) dayPosition = (dayPosition + dt / DAY_SECONDS) % 1
    let from = PHASES.length - 1
    for (let i = 0; i < PHASES.length; i++) if (dayPosition >= PHASES[i].at) from = i
    const to = (from + 1) % PHASES.length
    const span = (PHASES[to].at - PHASES[from].at + 1) % 1
    const blend = smoothstep(0, 1, ((dayPosition - PHASES[from].at + 1) % 1) / span)
    const a = PHASES[from]
    const b = PHASES[to]
    const ease = snap ? 1 : 1 - Math.exp(-dt * 2.2)
    const approach = (current, x, y) => current + (x + (y - x) * blend - current) * ease
    for (let i = 0; i < 3; i++) phase.tint[i] = approach(phase.tint[i], a.tint[i], b.tint[i])
    phase.angle = approach(phase.angle, a.angle, b.angle)
    phase.shadowLen = approach(phase.shadowLen, a.shadowLen, b.shadowLen)
    phase.shadow = approach(phase.shadow, a.shadow, b.shadow)
    phase.night = approach(phase.night, a.night, b.night)
    phase.cloud = approach(phase.cloud, a.cloud, b.cloud)
    // The season's light sits on top of the hour's, so a golden hour in autumn is both at once.
    const year = SEASONS[season].tint
    shared.uTint.value.set(phase.tint[0] * year[0], phase.tint[1] * year[1], phase.tint[2] * year[2])
    shared.uLight.value.set(Math.cos(phase.angle), Math.sin(phase.angle))
    shared.uShadowLen.value = phase.shadowLen
    shared.uShadowAlpha.value = phase.shadow
    shared.uNight.value = phase.night
    uNightV.value = phase.night
    container.style.setProperty('--cloud', phase.cloud.toFixed(3))
    const nearest = blend < 0.5 ? from : to
    if (nearest !== reportedPhase) {
      reportedPhase = nearest
      options.onPhase?.(nearest, phaseLocked)
    }
  }

  // ---------------------------------------------------------------------------------------------- sizing

  function resize(rebuild) {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    renderer.setSize(width, height, false)
    viewW = width / PX_PER_UNIT
    viewH = height / PX_PER_UNIT
    camera.left = -viewW / 2
    camera.right = viewW / 2
    camera.top = viewH / 2
    camera.bottom = -viewH / 2
    camera.updateProjectionMatrix()
    fieldRect.set(-viewW / 2 - 0.3, -viewH / 2 - 0.3, viewW + 0.6, viewH + 0.6)
    // the canvas overhangs its container so that flowers can lean out over the frame
    const pad = Math.max(0, (width - container.clientWidth) / 2)
    if (options.framed) {
      frameRect.set(-viewW / 2 + pad / PX_PER_UNIT, -viewH / 2 + pad / PX_PER_UNIT, viewW - (pad * 2) / PX_PER_UNIT, viewH - (pad * 2) / PX_PER_UNIT)
    }
    if (rebuild) buildLayout()
  }
  let rebuildTimer = 0
  const resizeObserver = new ResizeObserver(() => {
    resize(false)
    render()
    // a framed meadow is laid out again when its new mask arrives
    if (!options.framed) {
      clearTimeout(rebuildTimer)
      rebuildTimer = window.setTimeout(() => {
        resize(true)
        render()
      }, 220)
    }
  })

  // ---------------------------------------------------------------------------------------------- pointer

  const pointer = new Vector2()
  const lastPointer = new Vector2()
  const pointerVel = new Vector2()
  const holdAnchor = new Vector2()
  const downAt = new Vector2()
  let downTime = 0
  let pointerIn = false
  let pointerReset = true
  let brush = 0
  let pointerDown = false
  let holdTime = 0
  let vortexOn = false
  let vortex = 0 // eased 0..1
  let vortexAge = 0
  let lastInteraction = performance.now()

  // Movement seen by the camera, in the same -0.5..0.5 the camera module reports. It only drives the meadow while
  // nobody is using a real pointer, so a mouse always wins over a wave.
  const motion = { on: false, x: 0, y: 0, energy: 0, dx: 0, dy: 0, present: false }
  let motionGust = 0
  let pointerEventAt = -100
  const motionDriving = () => motion.on && performance.now() - pointerEventAt > 1200

  // The arrow-key cursor, in the same -0.5..0.5. It outranks the camera, and a real pointer outranks both.
  const keyCursor = { on: false, x: 0, y: 0, down: false }
  const keyDriving = () => keyCursor.on && performance.now() - pointerEventAt > 400

  const readPointer = (event) => {
    const bounds = canvas.getBoundingClientRect()
    pointer.set(
      ((event.clientX - bounds.left) / bounds.width - 0.5) * viewW,
      (0.5 - (event.clientY - bounds.top) / bounds.height) * viewH,
    )
    touchInput = event.pointerType !== 'mouse'
    pointerEventAt = performance.now()
    lastInteraction = pointerEventAt
  }
  const onMove = (event) => {
    readPointer(event)
    if (!pointerIn) pointerReset = true
    pointerIn = true
  }
  // A ring of air bursting out from the pointer, scattering petals, clippings and critters.
  const burst = (ring, push, impulse) => {
    pushUniforms.uPuff.value.set(pointer.x, pointer.y, 1)
    pushUniforms.uPuffShape.value.set(ring, push)
    const reach = ring * 1.15
    for (let i = 0; i < petalCap; i++) {
      const o = i * 8
      const dx = petals[o] - pointer.x
      const dy = petals[o + 1] - pointer.y
      const d = Math.hypot(dx, dy) || 1
      if (petals[o + 5] <= 0 || d > reach) continue
      const s = impulse * (0.6 + Math.random() * 0.6)
      petals[o + 2] += (dx / d) * s
      petals[o + 3] += (dy / d) * s
      petals[o + 4] = 0.2
    }
    for (let i = 0; i < clippingCap; i++) {
      const o = i * 12
      if (clips[o + 9] <= 0) continue
      const dx = clips[o] - pointer.x
      const dy = clips[o + 1] - pointer.y
      const d = Math.hypot(dx, dy) || 1
      if (d > reach) continue
      const s = impulse * (0.35 + Math.random() * 0.35) * (1 - (0.5 * d) / reach)
      clips[o + 2] += (dx / d) * s
      clips[o + 3] += (dy / d) * s
      clips[o + 5] = Math.max(clips[o + 5], s * 0.3)
      clips[o + 7] += (Math.random() - 0.5) * s * 4
    }
    for (const c of critters) {
      const dx = c.x - pointer.x
      const dy = c.y - pointer.y
      const d = Math.hypot(dx, dy) || 1
      if (d > reach) continue
      c.vx += (dx / d) * impulse
      c.vy += (dy / d) * impulse
      if (c.kind !== 2) {
        c.tx = c.x + (dx / d) * 3
        c.ty = c.y + (dy / d) * 3
        c.state = 'fly'
        c.timer = 2
      }
    }
  }
  const onRelease = () => {
    if (vortexOn && vortex > 0.3) {
      // letting go of a vortex
      burst(pushUniforms.uVRadius.value, 0.5, 6)
      audio?.puff()
    } else if (pointerDown && !vortexOn && performance.now() - downTime < 400 && pointer.distanceTo(downAt) < 0.3) {
      // a click
      burst(2, 0.75, 4)
      for (let i = 0; i < flowerCount; i++) {
        const dx = flowerRoots[i * 2] - pointer.x
        const dy = flowerRoots[i * 2 + 1] - pointer.y
        const d = Math.hypot(dx, dy) || 1
        if (d <= 1.2) knockPetals(i, 0.4 * (1 - d / 1.2), (dx / d) * 2.5, (dy / d) * 2.5, uTime.value, true)
      }
      audio?.pulse()
    }
    pointerDown = false
    vortexOn = false
    holdTime = 0
  }
  const onDown = (event) => {
    onMove(event)
    pointerDown = true
    holdTime = 0
    holdAnchor.copy(pointer)
    downAt.copy(pointer)
    downTime = performance.now()
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {}
  }
  const onUp = (event) => {
    onRelease()
    if (event.pointerType !== 'mouse') pointerIn = false
  }
  const onLeave = () => {
    if (!pointerDown) pointerIn = false
  }
  const onCancel = () => {
    onRelease()
    pointerIn = false
  }
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointerleave', onLeave)
  canvas.addEventListener('pointercancel', onCancel)

  // ---------------------------------------------------------------------------------------------- weather

  let audio = null
  let soundOn = false
  // the weather runs through this loop: rolling waves, lulls, and now and then one steady blow
  const WEATHER = ['waves', 'lull', 'waves', 'lull', 'blow', 'lull']
  let weatherIndex = WEATHER.length - 1
  let weatherLeft = 2 + Math.random()
  let windAngle = Math.random() * TAU
  let windHeading = windAngle
  let lastVortexAt = -100
  const heard = { level: 0, pan: 0, blow: 0 }
  let heardStrength = 0.38

  function nextWeather() {
    weatherIndex = (weatherIndex + 1) % WEATHER.length
    const kind = WEATHER[weatherIndex]
    weatherLeft = kind === 'waves' ? 6 + Math.random() * 4 : 4 + Math.random()
    if (kind !== 'lull') windHeading = Math.random() * TAU
  }

  function updateWeather(dt, now) {
    if (vortex > 0.05) lastVortexAt = now
    // the air stills round a held vortex
    const stilled = now - lastVortexAt < 1
    if (!stilled && (weatherLeft -= dt) <= 0) nextWeather()
    const nightCalm = smoothstep(0.3, 1, phase.night)
    const kind = WEATHER[weatherIndex] === 'blow' && nightCalm > 0.5 ? 'lull' : WEATHER[weatherIndex]
    if (kind === 'lull') windHeading += Math.sin(now * 0.13) * 0.06 * dt
    let strength = kind === 'waves' ? 1 : kind === 'blow' ? 1 * (0.82 + 0.18 * Math.sin(now * 1.1) * Math.sin(now * 0.4)) : 0.38
    const bands = kind === 'blow' ? 0.12 : 1
    if (stilled) strength = 0.18
    strength *= 1 - 0.84 * nightCalm
    // A wave at the camera raises a gust of its own, on top of whatever the weather is doing, and leans the wind
    // the way the hand went. It builds fast and falls away slowly, so the field keeps moving after you stop.
    if (motionDriving()) {
      const want = motion.present ? Math.min(1, motion.energy * 1.4) : 0
      motionGust += (want - motionGust) * (1 - Math.exp(-dt * (want > motionGust ? 4.5 : 0.7)))
      const travel = Math.hypot(motion.dx, motion.dy)
      if (motion.present && travel > 0.35) {
        windHeading += wrapAngle(Math.atan2(motion.dy, motion.dx) - windHeading) * (1 - Math.exp(-dt * 2.2 * motionGust))
      }
      strength = Math.min(1.7, strength + motionGust * 1.05)
    } else if (motionGust > 1e-3) {
      motionGust += (0 - motionGust) * (1 - Math.exp(-dt * 0.7))
      strength = Math.min(1.7, strength + motionGust * 1.05)
    }
    air.strength += (strength - air.strength) * (1 - Math.exp(-dt * (stilled ? 2.5 : 0.9)))
    air.bands += (bands - air.bands) * (1 - Math.exp(-dt * 0.7))
    windAngle += wrapAngle(windHeading - windAngle) * (1 - Math.exp(-dt * 0.6))
    air.dx = Math.cos(windAngle)
    air.dy = Math.sin(windAngle)
    uAir.value.set(air.dx, air.dy, air.strength, air.bands)

    // what the ears get: how gusty it is over the field, and to which side
    let total = 0
    let moment = 0
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        const x = ((i + 0.5) / 4 - 0.5) * viewW
        const g = windAt(x, ((j + 0.5) / 3 - 0.5) * viewH, now).gust
        total += g
        moment += g * x
      }
    }
    const settled = smoothstep(0.6, 0.15, Math.abs(wrapAngle(windHeading - windAngle)))
    const calm = Math.min(air.strength, 0.38 * (1 - 0.84 * nightCalm))
    const target = stilled ? air.strength : calm + (air.strength - calm) * settled
    heardStrength += (target - heardStrength) * (1 - Math.exp(-dt * (target > heardStrength ? 1.25 : stilled ? 2.5 : 0.9)))
    const share = air.strength > 1e-4 ? Math.min(1.2, heardStrength / air.strength) : 0
    heard.level = (total / 12) * share
    heard.pan = total > 1e-4 ? Math.max(-1, Math.min(1, (moment / total / (viewW / 2)) * 2)) : 0
    heard.blow = Math.min(1, (heardStrength * (1 - air.bands)) / 0.88) * settled
  }

  // ---------------------------------------------------------------------------------------------- frame loop

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frameId = 0
  let lastFrame = 0
  let visible = true
  let slowFrames = 0
  let framesSeen = 0
  let frameMs = 16
  let qualitySteps = 0
  let skipFrame = false

  function runPass(pass, target) {
    passQuad.material = pass
    renderer.setRenderTarget(target)
    renderer.render(passScene, camera)
  }

  function updateInteraction(dt, now) {
    // The arrow-key cursor is a finger too, down to holding space to press and hold for a vortex.
    if (keyDriving()) {
      if (!pointerIn) pointerReset = true
      pointerIn = true
      pointer.set(keyCursor.x * viewW, keyCursor.y * viewH)
      lastInteraction = performance.now()
      if (keyCursor.down && !pointerDown) {
        pointerDown = true
        holdTime = 0
        holdAnchor.copy(pointer)
        downAt.copy(pointer)
        downTime = performance.now()
      } else if (!keyCursor.down && pointerDown) {
        onRelease()
      }
    } else if (motionDriving()) {
      if (motion.present) {
        if (!pointerIn) pointerReset = true
        pointerIn = true
        pointer.set(motion.x * viewW, motion.y * viewH)
        lastInteraction = performance.now()
      } else {
        pointerIn = false
      }
    }
    if (pointerReset) {
      lastPointer.copy(pointer)
      pointerVel.set(0, 0)
      pointerReset = false
      resetBlade = true
    }
    pointerVel.x += ((pointer.x - lastPointer.x) / dt - pointerVel.x) * 0.3
    pointerVel.y += ((pointer.y - lastPointer.y) / dt - pointerVel.y) * 0.3
    const speed = pointerVel.length()
    brush += (+pointerIn - brush) * (1 - Math.exp(-dt * (pointerIn ? 14 : 5)))
    // held still for a moment: a vortex
    if (pointerDown && !vortexOn) {
      if (pointer.distanceTo(holdAnchor) > 0.3) {
        holdTime = 0
        holdAnchor.copy(pointer)
      } else if ((holdTime += dt) > 0.4) {
        vortexOn = true
        vortexAge = 0
      }
    }
    vortex += (+vortexOn - vortex) * (1 - Math.exp(-dt * (vortexOn ? 3 : 6)))
    if (vortexOn) vortexAge += dt
    const widest = Math.max(1.7, Math.min(viewW, viewH) * 0.3)
    if (vortexOn || vortex < 0.02) pushUniforms.uVRadius.value = 1.1 + (widest - 1.1) * smoothstep(0, 3, vortexAge)
    pushUniforms.uVortex.value = vortex
    if (vortexOn) vortexCentre.value.copy(pointer)
    const puff = pushUniforms.uPuff.value
    puff.z = Math.max(0, puff.z - dt * 1.6)
    pushUniforms.uA.value.copy(lastPointer)
    pushUniforms.uB.value.copy(pointer)
    pushUniforms.uVel.value.copy(pointerVel)
    // The gust tool widens the push and leans on it hard, so the pointer blows the grass flat instead of parting
    // it; it reuses the push field exactly as the hand does, with a bigger radius and more weight behind it.
    const gusting = tool === 'gust' && pointerIn
    pushUniforms.uRadius.value += ((gusting ? 2.4 : 0.95) - pushUniforms.uRadius.value) * (1 - Math.exp(-dt * 6))
    pushUniforms.uStrength.value = brush * (toolOn ? 0.5 : gusting ? 2.6 : 1)
    pushUniforms.uDt.value = dt
    lastPointer.copy(pointer)
    if (gusting && pointerDown && now - lastGustAt > 0.45) {
      lastGustAt = now
      burst(2.6, 0.85, 5)
      audio?.puff()
    }

    // Watering: cut ground soaks and comes back in seconds rather than the best part of a minute.
    const watering = tool === 'water' && pointerIn
    waterAmount += ((watering ? (pointerDown ? 1 : 0.45) : 0) - waterAmount) * (1 - Math.exp(-dt * 7))
    cutUniforms.uWater.value.set(pointer.x, pointer.y, 0.85, waterAmount < 0.01 ? 0 : waterAmount)

    // The scythe: held a little above a finger so it can be seen. It swings on a spring towards its side's rest
    // angle plus however far into a stroke it is, and cuts only while sweeping forward along its own edge.
    bladePos.set(pointer.x, pointer.y + (touchInput ? 0.6 : 0))
    if (resetBlade) {
      lastBladePos.copy(bladePos)
      lastBladeAngle = bladeAngle
      inStroke = false
      stroke = 0
      resetBlade = false
    }
    const mowing = toolOn && pointerIn && !vortexOn && vortex < 0.3 && cutCols > 0
    const sideRest = swingSide > 0 ? SCYTHE_REST_ANGLE : SCYTHE_REST_ANGLE - Math.PI
    let sweep = pointerVel.x * -Math.sin(sideRest) + pointerVel.y * Math.cos(sideRest)
    if (mowing && sweep < -1.2) {
      // swinging back the other way: change sides
      swingSide = -swingSide
      sweep = -sweep
      inStroke = false
    }
    const rest = swingSide > 0 ? SCYTHE_REST_ANGLE : SCYTHE_REST_ANGLE - Math.PI
    let swing = 0
    if (mowing && sweep > 0.8) {
      if (!inStroke) {
        inStroke = true
        stroke = 0
        strokeCuts = 0
        shickPlayed = false
        audio?.swoosh(Math.min(1, sweep / 9), false)
      }
      strokeIdle = 0
      stroke += sweep * dt
      swing = swingSide * (Math.min(1.2, stroke * 1.1) - 0.6 + Math.min(0.3, sweep * 0.03))
    } else if ((strokeIdle += dt) > 0.12) {
      inStroke = false
    }
    if (inStroke && !(sweep > 0.8)) swing = swingSide * (Math.min(1.2, stroke * 1.1) - 0.6)
    const goal = rest + swing
    const off = wrapAngle(goal - bladeAngle)
    bladeSpin += (140 * off - 13 * bladeSpin) * dt
    bladeAngle += bladeSpin * dt
    const edgeSpeed = pointerVel.x * -Math.sin(bladeAngle) + pointerVel.y * Math.cos(bladeAngle)
    const cutting = mowing && edgeSpeed > 0.8 && Math.abs(off) < 0.9
    bladeLift += ((mowing && speed > 0.6 && !cutting ? 1 : 0) - bladeLift) * (1 - Math.exp(-dt * 10))
    cutUniforms.uOn.value = 0
    let cut = 0
    if (cutting) {
      cut = sweepCut(lastBladePos.x, lastBladePos.y, lastBladeAngle, bladePos.x, bladePos.y, bladeAngle, now, pointerVel.x / speed, pointerVel.y / speed)
      cutUniforms.uPoseA.value.set(lastBladePos.x, lastBladePos.y, lastBladeAngle)
      cutUniforms.uPoseB.value.set(bladePos.x, bladePos.y, bladeAngle)
      cutUniforms.uOn.value = 1
      cutFieldUntil = now + REGROW_SECONDS + 6
    }
    strokeCuts += cut
    if (inStroke && !shickPlayed && strokeCuts >= 3 && sweep > 2.5 && stroke > 0.3) {
      shickPlayed = true
      audio?.shick(Math.min(1, 0.35 + cut / dt / 300) * Math.min(1, 0.4 + sweep / 8))
    }
    lastBladePos.copy(bladePos)
    lastBladeAngle = bladeAngle
    bladeOpacity += ((toolOn && pointerIn ? (vortex > 0.3 ? 0.35 : 1) : 0) - bladeOpacity) * (1 - Math.exp(-dt * 12))
    uBlade.value.set(bladePos.x, bladePos.y, bladeAngle, bladeOpacity)
    uLift.value = bladeLift
    for (const mesh of scytheMeshes) mesh.visible = bladeOpacity > 0.01

    // a quick hand, or a vortex, shakes petals loose
    if (leanAttribute && pointerIn && (speed > 1.2 || vortex > 0.5)) {
      const whirl = vortex > 0.5
      const reach = whirl ? pushUniforms.uVRadius.value * 1.05 : 0.5
      const amount = whirl ? dt * 0.6 * vortex : speed * dt * 0.75 * Math.min(1.6, Math.max(0.5, speed / 4))
      for (let i = 0; i < flowerCount; i++) {
        const dx = flowerRoots[i * 2] - pointer.x
        const dy = flowerRoots[i * 2 + 1] - pointer.y
        const d2 = dx * dx + dy * dy
        if (d2 > reach * reach) continue
        const near = 1 - Math.sqrt(d2) / reach
        if (whirl) {
          const d = Math.sqrt(d2) || 1
          knockPetals(i, amount * (0.55 + 0.45 * near), (-dy / d) * 3, (dx / d) * 3, now, false)
        } else {
          knockPetals(i, amount * near, pointerVel.x, pointerVel.y, now, true)
        }
      }
    }

    regrowPetals(dt, now)
    updateWeather(dt, now)
    runPass(windPass, windTarget)
    for (const [targets, pass, name] of [[springTargets, springPass, 'uSpring'], [slowTargets, slowPass, 'uSlow']]) {
      pushUniforms.uPrev.value = targets[0].texture
      runPass(pass, targets[1])
      targets.reverse()
      shared[name].value = targets[0].texture
    }
    // the cut field only needs stepping while something is still growing back
    if (now < cutFieldUntil) {
      cutUniforms.uPrev.value = cutTargets[0].texture
      cutUniforms.uDt.value = dt
      runPass(cutPass, cutTargets[1])
      cutTargets.reverse()
      shared.uCut.value = cutTargets[0].texture
    }
    renderer.setRenderTarget(null)
    shared.uWindLag.value.set(air.dx * WIND_LAG_SECONDS, air.dy * WIND_LAG_SECONDS)
    audio?.update({
      air: 0,
      gust: heard.level,
      pan: heard.pan,
      blow: heard.blow,
      brush: pointerIn ? speed * brush : 0,
      vortex,
      night: phase.night,
      cutPan: Math.max(-1, Math.min(1, bladePos.x / (viewW / 2))),
    })
  }

  // A held vortex smears the picture round itself.
  let swirlTarget = null
  const swirlUniforms = {
    uScene: { value: null },
    uCentre: { value: new Vector2() },
    uAspect: { value: 1 },
    uReach: { value: 0.3 },
    uAmount: { value: 0 },
  }
  const swirlPass = fieldPass(GLSL.SWIRL_FRAG, swirlUniforms)
  swirlPass.blending = NoBlending
  const drawingSize = new Vector2()

  function render() {
    if (vortex < 0.03 || reducedMotion.matches) {
      renderer.render(scene, camera)
      renderOverlay()
      return
    }
    renderer.getDrawingBufferSize(drawingSize)
    if (!swirlTarget || swirlTarget.width !== drawingSize.x || swirlTarget.height !== drawingSize.y) {
      swirlTarget?.dispose()
      swirlTarget = new WebGLRenderTarget(drawingSize.x, drawingSize.y, { samples: 2 })
      swirlUniforms.uScene.value = swirlTarget.texture
    }
    renderer.setRenderTarget(swirlTarget)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    const centre = vortexCentre.value
    swirlUniforms.uCentre.value.set(centre.x / viewW + 0.5, centre.y / viewH + 0.5)
    swirlUniforms.uAspect.value = viewW / viewH
    swirlUniforms.uReach.value = pushUniforms.uVRadius.value / viewH
    swirlUniforms.uAmount.value = vortex
    passQuad.material = swirlPass
    renderer.render(passScene, camera)
    renderOverlay()
  }

  function frame(timestamp) {
    frameId = requestAnimationFrame(frame)
    // Frozen: the clock stops. Nothing advances — not the day, the weather, the grass, the critters or the
    // petals in mid-air — but the meadow keeps being drawn, so it holds exactly as it was.
    if (frozen) {
      lastFrame = timestamp
      render()
      return
    }
    // left alone for half a minute, run at half rate
    const idle = timestamp - lastInteraction > 3e4 && vortex < 0.02
    if (idle && (skipFrame = !skipFrame)) return
    const elapsed = lastFrame ? timestamp - lastFrame : 16
    lastFrame = timestamp
    const dt = Math.min(1 / 24, Math.max(1 / 240, elapsed / 1000))
    uTime.value += dt
    updatePhase(dt)
    updateInteraction(dt, uTime.value)
    updatePetals(dt, uTime.value)
    updateClippings(dt, uTime.value, pointerVel.length())
    updateCritters(dt, uTime.value)
    render()
    if (!idle) {
      // a device that keeps missing frames gets fewer pixels, then fewer blades
      framesSeen++
      frameMs += (elapsed - frameMs) * 0.05
      if (framesSeen > 45 && frameMs > 25) slowFrames++
      else slowFrames = Math.max(0, slowFrames - 1)
      if (slowFrames > 50 && qualitySteps < 4) {
        qualitySteps++
        slowFrames = 0
        framesSeen = 0
        if (pixelRatio > 1.01) {
          pixelRatio = Math.max(1, pixelRatio - 0.5)
          renderer.setPixelRatio(pixelRatio)
          resize(false)
        } else if (grassGeometry) {
          grassDensity *= 0.72
          grassGeometry.instanceCount = Math.round(grassPlaced * grassDensity)
        }
      }
    }
  }

  // With reduced motion: one still frame at midday.
  function renderStill() {
    uTime.value = 14
    dayPosition = PHASES[1].at
    updatePhase(0, true)
    const w = windAt(0, 0, uTime.value)
    shared.uWindLag.value.set(w.dx * WIND_LAG_SECONDS, w.dy * WIND_LAG_SECONDS)
    runPass(windPass, windTarget)
    renderer.setRenderTarget(null)
    for (const mesh of critterMeshes) mesh.visible = false
    for (const mesh of scytheMeshes) mesh.visible = false
    render()
  }

  function restart() {
    cancelAnimationFrame(frameId)
    frameId = 0
    if (reducedMotion.matches) {
      renderStill()
    } else {
      for (const mesh of critterMeshes) mesh.visible = true
      if (visible && !document.hidden) {
        lastFrame = 0
        frameId = requestAnimationFrame(frame)
      }
    }
  }

  const intersection = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting
    restart()
  })
  const onVisibility = () => restart()
  const onContextLost = (event) => {
    event.preventDefault()
    cancelAnimationFrame(frameId)
  }
  const onContextRestored = () => restart()
  // a site-wide theme switch jumps to night or day
  const onThemeChange = (event) => {
    dayPosition = PHASES[event.detail === 'dark' ? 4 : 1].at
    phaseLocked = false
    options.onPhase?.(reportedPhase, phaseLocked)
  }

  spawnCritters()
  buildOverlay()
  updatePhase(0, true)
  resize(!options.framed)
  resizeObserver.observe(canvas)
  intersection.observe(container)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('themechange', onThemeChange)
  reducedMotion.addEventListener('change', restart)
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)
  restart()

  return {
    // The frame's watercolour wash, as a canvas the size of the container: its alpha decides where things grow.
    setMask(maskCanvas) {
      const ctx = maskCanvas.getContext('2d')
      if (!ctx) return
      maskWidth = maskCanvas.width
      maskHeight = maskCanvas.height
      maskPixels = ctx.getImageData(0, 0, maskWidth, maskHeight).data
      if (shared.uMask.value !== whiteMask) shared.uMask.value.dispose()
      const texture = new CanvasTexture(maskCanvas)
      texture.minFilter = texture.magFilter = LinearFilter
      texture.generateMipmaps = false
      shared.uMask.value = texture
      resize(true)
      if (reducedMotion.matches) renderStill()
    },
    // Jump to a time of day; `lock` holds it there.
    setPhase(index, lock = false) {
      if (reducedMotion.matches) return
      dayPosition = PHASES[index].at
      phaseLocked = lock
      lastInteraction = performance.now()
      options.onPhase?.(index, phaseLocked)
    },
    /**
     * Pick up a tool: one of TOOLS — 'hand', 'scythe', 'gust' or 'water'. `true` and `false` still mean the
     * scythe and the hand, so the older call still works.
     */
    setTool(next) {
      const wanted = next === true ? 'scythe' : next === false ? 'hand' : next
      if (!TOOLS.includes(wanted)) return tool
      if (wanted === 'scythe' && tool !== 'scythe') audio?.draw()
      tool = wanted
      toolOn = tool === 'scythe'
      // The gust's wider push and the water's soak both ease back on their own in updateInteraction, rather than
      // being cut off here: a watered patch drying out over a moment looks right, and a snap does not.
      resetBlade = true
      lastInteraction = performance.now()
      return tool
    },
    getTool: () => tool,
    /**
     * Move the meadow through the year: an index into SEASONS. The light and the dried grass change at once;
     * the flowers have to be laid out again, since how many come up is decided when they are placed.
     */
    setSeason(index) {
      if (!SEASONS[index] || index === season) return season
      season = index
      shared.uDry.value = SEASONS[season].dry
      buildLayout()
      updatePhase(0, true)
      render()
      return season
    },
    getSeason: () => season,
    // Stop the clock, or start it again. Everything holds where it is; the meadow carries on being drawn.
    setFrozen(on) {
      frozen = !!on
      lastInteraction = performance.now()
      return frozen
    },
    /**
     * A snapshot of what the engine is doing right now, for the debug overlay and the tests. Read-only, and every
     * number here is one the engine was already keeping, so asking costs nothing.
     */
    stats: () => ({
      seed,
      fps: frameMs > 0 ? 1000 / frameMs : 0,
      frameMs,
      pixelRatio,
      blades: grassGeometry ? grassGeometry.instanceCount : 0,
      bladesPlaced: grassPlaced,
      flowers: flowerCount,
      critters: critters.length,
      // out right now, by kind: butterfly, dragonfly, firefly, bee, moth
      crittersAbroad: abroadByKind.slice(),
      petals: petalCap,
      qualitySteps,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      wind: { angle: windAngle, strength: air.strength, bands: air.bands, gust: heard.level },
      motion: { on: motion.on, driving: motionDriving(), present: motion.present, energy: motion.energy, gust: motionGust },
      keyboard: { on: keyCursor.on, driving: keyDriving(), down: keyCursor.down, x: keyCursor.x, y: keyCursor.y },
      phase: { position: dayPosition, index: reportedPhase, locked: phaseLocked, night: phase.night },
      season: { index: season, name: SEASONS[season].name, dry: shared.uDry.value },
      tool: { name: tool, on: toolOn, vortex, water: waterAmount },
      frozen,
      view: { w: viewW, h: viewH },
    }),
    /**
     * A PNG of the meadow as it stands, as a data URL, rendered at `scale` times the screen's own pixel ratio.
     *
     * The canvas is created without preserveDrawingBuffer, because keeping every frame around costs memory for
     * nothing. So the frame is drawn and read in the same turn, before the browser composites and clears it.
     * The scale is capped at what the GPU will actually give us.
     */
    poster(scale = 2) {
      const want = Math.max(1, Math.min(4, scale)) * Math.min(window.devicePixelRatio || 1, 2)
      const longest = Math.max(canvas.clientWidth, canvas.clientHeight)
      const limit = (renderer.capabilities.maxTextureSize || 4096) / Math.max(1, longest)
      const ratio = Math.max(1, Math.min(want, limit))

      const before = pixelRatio
      try {
        pixelRatio = ratio
        renderer.setPixelRatio(ratio)
        resize(false)
        render()
        return canvas.toDataURL('image/png')
      } finally {
        pixelRatio = before
        renderer.setPixelRatio(before)
        resize(false)
        render()
      }
    },
    /**
     * Drive the meadow from the arrow-key cursor (see keyboardPointer.js), or null when the keyboard lets go.
     * A sample is { x, y, down }, with x and y in -0.5..0.5 across the view.
     */
    setKeyPointer(sample) {
      if (!sample) {
        keyCursor.on = false
        keyCursor.down = false
        if (pointerDown) onRelease()
        pointerIn = false
        return
      }
      keyCursor.on = true
      keyCursor.x = sample.x
      keyCursor.y = sample.y
      keyCursor.down = sample.down
    },
    /**
     * Feed the meadow movement seen by the camera (see camera.js), or null to stop listening to it.
     * A sample is { x, y, present, energy, dx, dy }, with x and y in -0.5..0.5 across the view.
     * Movement only drives the meadow while no real pointer is in use, so a mouse always wins.
     */
    setMotion(sample) {
      if (!sample) {
        motion.on = false
        motion.present = false
        if (!pointerIn) return
        pointerIn = false
        return
      }
      motion.on = true
      motion.x = sample.x
      motion.y = sample.y
      motion.energy = sample.energy
      motion.dx = sample.dx
      motion.dy = sample.dy
      motion.present = sample.present
    },
    // Grow a different meadow. Accepts a number or a word; returns the seed actually used.
    setSeed(value) {
      const next = normaliseSeed(value)
      if (next === seed) return seed
      seed = next
      buildLayout()
      render()
      return seed
    },
    getSeed: () => seed,
    // Tune the grass blades live. Settings left out go back to their DEFAULT_BLADES value.
    setBlades(settings) {
      const { width, fullness, tipTaper, curl, brightness } = normaliseBlades(settings)
      bladeUniforms.uBladeWidth.value = width
      bladeUniforms.uBladeFullness.value = fullness
      bladeUniforms.uTipTaper.value = tipTaper
      bladeUniforms.uBladeCurl.value = curl
      bladeUniforms.uBladeBrightness.value = brightness
      if (reducedMotion.matches) render()
    },
    // Returns false when the browser has no audio.
    setSound(on) {
      if (on && !audio) audio = createMeadowAudio()
      if (!audio) return false
      soundOn = on
      audio.setOn(soundOn)
      return true
    },
    dispose() {
      cancelAnimationFrame(frameId)
      clearTimeout(rebuildTimer)
      resizeObserver.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('themechange', onThemeChange)
      reducedMotion.removeEventListener('change', restart)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('pointercancel', onCancel)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      audio?.dispose()
      for (const mesh of layoutMeshes) mesh.geometry.dispose()
      for (const mesh of overlay.children) mesh.geometry.dispose()
      passQuad.geometry.dispose()
      for (const target of [...springTargets, ...slowTargets, ...cutTargets, windTarget]) target.dispose()
      swirlTarget?.dispose()
      swirlPass.dispose()
      if (shared.uMask.value !== whiteMask) shared.uMask.value.dispose()
      whiteMask.dispose()
      for (const m of [grassMaterial, groundMaterial, stemMaterial, flowerMaterial, flowerShadowMaterial, petalMaterial,
        critterMaterial, critterShadowMaterial, clippingMaterial, scytheMaterial, scytheShadowMaterial, windPass, cutPass,
        springPass, slowPass]) m.dispose()
      renderer.dispose()
    },
  }
}
