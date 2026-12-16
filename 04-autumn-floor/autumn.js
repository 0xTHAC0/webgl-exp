import * as T from 'three'
import { spawnForestLife } from './fungi.js'
import { addCloudShadows } from './clouds.js'
import { plantUnderstory } from './understory.js'
import { windTime, windStrength } from './wind.js'
import { forestBed, footfallField } from './moss.js'

// ─── Renderer & Camera ───────────────────────────────────────────────────────

const canvas = document.querySelector('canvas')
const renderer = new T.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))

const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
camera.position.z = 10

const scene = new T.Scene()

const WW = 16.72,
  WH = 9.41
function onResize() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    scale = Math.min(WW / w, WH / h)
  renderer.setSize(w, h, false)
  camera.left = (-w * scale) / 2
  camera.right = -camera.left
  camera.top = (h * scale) / 2
  camera.bottom = -camera.top
  camera.updateProjectionMatrix()
}


// ─── Procedural Ground ────────────────────────────────────────────────────────

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

const SEED = 20261116

function vnCPU(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py)
  const fx = px - ix, fy = py - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const h = (x, y) => { const v = Math.sin(x * 127.34 + y * 311.21) * 43758.5453; return v - Math.floor(v) }
  return h(ix, iy) * (1 - ux) * (1 - uy) + h(ix + 1, iy) * ux * (1 - uy) + h(ix, iy + 1) * (1 - ux) * uy + h(ix + 1, iy + 1) * ux * uy
}

function fbmCPU(px, py) {
  let v = 0, a = 0.5, x = px, y = py
  for (let i = 0; i < 5; i++) { v += vnCPU(x, y) * a; x = x * 2.03 + 1.73; y = y * 2.03 + 0.68; a *= 0.5 }
  return v
}

function mossCovCPU(wx, wy) {
  const wx2 = wx * 0.42, wy2 = wy * 0.42
  const warpX = fbmCPU(wx2 + 1.3, wy2 + 2.7) * 1.4
  const warpY = fbmCPU(wx2 + 5.1, wy2 + 3.4) * 1.4
  const banks = fbmCPU(wx * 0.55 + warpX, wy * 0.55 + warpY)
  // A winding trough separates adjoining cushions. Smaller colonies occupy
  // the old strip of bare ground on the far side of that trough.
  const relief = Math.abs(banks - 0.34 + 0.06 * (fbmCPU(wx * 2.3, wy * 2.3) - 0.5))
  return 1 - Math.exp(-Math.pow(relief / 0.073, 1.65))
}

// Red stores filtered skylight, green the contact light reaching the moss.
function forestLight(crowns){
  const w=256,h=144, data=new Uint8Array(w*h*2)
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const wx=((x+.5)/w-.5)*WW, wy=((y+.5)/h-.5)*WH
    const light=fbmCPU(.46*wx+.18*wy+5.7,.68*wy+3.4)
    const i=2*(y*w+x)
    data[i]=255*T.MathUtils.smoothstep(light,.33,.66)
    data[i+1]=255
  }
  for(const {x,y,size} of crowns){
    const cx=((x+.10*size)/WW+.5)*w, cy=((y-.11*size)/WH+.5)*h
    const r=.73*size*w/WW
    for(let j=Math.max(0,Math.floor(cy-r));j<Math.min(h,cy+r);j++)
      for(let i=Math.max(0,Math.floor(cx-r));i<Math.min(w,cx+r);i++){
        const falloff=Math.max(0,1-((i+.5-cx)**2+(j+.5-cy)**2)/(r*r))
        const k=2*(j*w+i)+1
        data[k]=Math.max(128,data[k]*(1-.30*falloff*falloff))
      }
  }
  const map=new T.DataTexture(data,w,h,T.RGFormat)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

function buildGround(lightMap) {
  const {roots,tips}=forestBed(1672,941,WW,WH,mossCovCPU,mulberry32(SEED))
  const material=new T.ShaderMaterial({
    uniforms:{
      lightMap:{value:lightMap},roots:{value:roots},tips:{value:tips},footfalls:{value:footfalls.map},
      tipTravel:{value:new T.Vector2(.088/WW,.088/WH)}
    },
    vertexShader:`varying vec2 bedUv;
      void main(){bedUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 bedUv;
      uniform sampler2D roots,tips,footfalls,lightMap;
      uniform vec2 tipTravel;
      void main(){
        vec2 lean=(texture2D(footfalls,bedUv).rg*255.-128.)/126.;
        vec4 canopy=texture2D(tips,bedUv-lean*tipTravel);
        // A brush bends the canopy farther than a footfall. Pick out the
        // exposed yellow-green leaflets as they tilt towards the upper-left light.
        float brushed=smoothstep(.29,.61,length(lean));
        float facing=clamp(.74+dot(lean,vec2(-.58,.45)),.42,1.);
        float crest=smoothstep(.032,.18,canopy.g);
        canopy.rgb+=vec3(.22,.19,.052)*crest*brushed*facing;
        gl_FragColor=vec4(mix(texture2D(roots,bedUv).rgb,canopy.rgb,canopy.a),1.);
        vec2 lighting=texture2D(lightMap,bedUv).rg;
        gl_FragColor.rgb*=lighting.g*mix(vec3(.60,.75,.88),vec3(1.52,1.23,.91),lighting.r);
        #include <colorspace_fragment>
      }`
  })
  const ground=new T.Mesh(new T.PlaneGeometry(WW,WH),material)
  ground.position.z=-.012
  scene.add(ground)

  // 3. Branching roots
  const rootMat = new T.MeshBasicMaterial({ color: 0x180e08 })
  const rng2 = mulberry32(SEED + 7)
  for (let r = 0; r < 18; r++) {
    const sx = (rng2() - 0.5) * WW * 0.82
    const sy = (rng2() - 0.5) * WH * 0.82
    if (mossCovCPU(sx, sy) > 0.35) continue
    const dir = rng2() * Math.PI * 2
    const len = 0.28 + rng2() * 0.72
    const p0 = new T.Vector3(sx, sy, 0)
    const pc = new T.Vector3(sx + Math.cos(dir + 0.4) * len * 0.5, sy + Math.sin(dir + 0.4) * len * 0.5, 0)
    const p1 = new T.Vector3(sx + Math.cos(dir) * len, sy + Math.sin(dir) * len, 0)
    const curve = new T.QuadraticBezierCurve3(p0, pc, p1)
    scene.add(new T.Mesh(new T.TubeGeometry(curve, 8, 0.0035, 4, false), rootMat))
    if (rng2() > 0.45) {
      const bDir = dir + (rng2() - 0.5) * 1.1
      const bLen = len * 0.38
      const mid = curve.getPoint(0.45)
      const bEnd = new T.Vector3(mid.x + Math.cos(bDir) * bLen, mid.y + Math.sin(bDir) * bLen, 0)
      const bCtrl = new T.Vector3((mid.x + bEnd.x) / 2 + (rng2() - 0.5) * 0.1, (mid.y + bEnd.y) / 2 + (rng2() - 0.5) * 0.1, 0)
      scene.add(new T.Mesh(new T.TubeGeometry(new T.QuadraticBezierCurve3(mid, bCtrl, bEnd), 5, 0.002, 4, false), rootMat))
    }
  }
  for (const rc of rootContacts) {
    const angle = rng2() * Math.PI * 2
    const len = 0.12 + rng2() * 0.18
    const rcp0 = new T.Vector3(rc.x, rc.y, 0)
    const rcpc = new T.Vector3(rc.x + Math.cos(angle) * len * 0.5, rc.y + Math.sin(angle) * len * 0.5, 0)
    const rcp1 = new T.Vector3(rc.x + Math.cos(angle) * len, rc.y + Math.sin(angle) * len, 0)
    scene.add(new T.Mesh(new T.TubeGeometry(new T.QuadraticBezierCurve3(rcp0, rcpc, rcp1), 5, 0.0025, 4, false), rootMat))
  }

  return tips
}
// Low exposed root crossing the moss below the upper-right mushroom cluster.
const rootContacts = Array.from({length: 7}, (_, i) => ({
  x: (.57 + i * .012 - .5) * WW, y: (.5 - .078 - i * .006) * WH, r: .035
}))
const beetles = []
const shellGeometry = new T.SphereGeometry(1, 20, 14)

function createBeetleMesh(beetle, shell, patch, collar, size) {
  const group = new T.Group()

  const legColor = 0x251c13
  const geometry = shellGeometry
  function segment(x, y, z, w, h, d, tint) {
    const mesh = new T.Mesh(
      geometry,
      new T.MeshPhysicalMaterial({
        color: tint,
        metalness: 0.42,
        roughness: 0.24,
        clearcoat: 0.78,
      }),
    )
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    group.add(mesh)
    return mesh
  }
  beetle.antennae=[]
  const feelerMaterial=new T.MeshBasicMaterial({color:0x544035})
  const tipMaterial=new T.MeshBasicMaterial({color:0xffdb97})
  for (const side of [-1, 1]) {
    const wing = segment(
      side * 0.0078,
      -0.014,
      0.008,
      0.0097,
      0.021,
      0.009,
      shell,
    )
    wing.rotation.z = side * 0.065
    // Mark the curved elytra in shell coordinates so the patches follow the wings.
    wing.material.onBeforeCompile = shader => {
      shader.uniforms.patchColor = {value:new T.Color(patch)}
      shader.uniforms.wingSide = {value:side}
      shader.vertexShader = 'varying vec2 shellPoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n shellPoint = position.xy;')
      shader.fragmentShader = 'varying vec2 shellPoint; uniform vec3 patchColor; uniform float wingSide;\n'
        + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec2 p = vec2(shellPoint.x*wingSide, shellPoint.y);
          float shoulder = length((p-vec2(.13,.40))/vec2(.66,.29));
          float spot = length((p-vec2(.28,-.34))/vec2(.41,.22));
          float marking = 1.-smoothstep(.83,1.08,min(shoulder,spot));
          diffuseColor.rgb = mix(diffuseColor.rgb, patchColor, marking);
          diffuseColor.rgb *= mix(.37,1.,smoothstep(-.82,-.45,p.x));
        `)
    }
    const feeler=new T.Group()
    feeler.position.set(side*.005,.025,.008)
    const tip=new T.Vector3(side*.019,.024,.005)
    const curve=new T.QuadraticBezierCurve3(new T.Vector3(),
      new T.Vector3(side*.008,.019,.010),tip)
    feeler.add(new T.Mesh(new T.TubeGeometry(curve,8,.00125,5,false),feelerMaterial))
    const club=new T.Mesh(shellGeometry,tipMaterial)
    club.position.copy(tip)
    club.scale.set(.0021,.0032,.0021)
    feeler.add(club)
    group.add(feeler)
    beetle.antennae.push({feeler,side})
  }
  segment(0, 0.009, 0.009, 0.014, 0.012, 0.008, collar)
  segment(0, 0.023, 0.007, 0.009, 0.008, 0.007, 0x233a30)
  // Legs — 3 each side, stored as LineSegments points
  const legMat = new T.LineBasicMaterial({ color: legColor })
  beetle.legs = []
  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? 1 : -1
    for (let li = 0; li < 3; li++) {
      const baseY = (li - 1) * 0.012 - 0.005
      const pts = [
        new T.Vector3(sx * 0.018, baseY, 0.001),
        new T.Vector3(sx * 0.03, baseY - 0.008, 0.001),
        new T.Vector3(sx * 0.038, baseY - 0.016, 0.001),
      ]
      const geo = new T.BufferGeometry().setFromPoints(pts)
      const line = new T.Line(geo, legMat)
      group.add(line)
      beetle.legs.push({ line, side, li, pts, baseY, sx })
    }
  }

  group.position.set(beetle.px, beetle.py, 0.06)
  group.scale.set(9*size, 12*size, 3.8*size)
  beetle.mesh = group
  scene.add(group)
}

function initBeetles() {
  const forms = [
    [.66,.43,.57,0x008bc5,0x51f6d6,0x185ba9],
    [.30,.22,.53,0xdb3541,0xffc239,0x9a2547],
    [.55,.83,.59,0x7941d8,0xf89bd7,0x4531a1],
  ]
  forms.forEach(([u,v,size,shell,patch,collar],i)=>{
    const beetle = {px:(u-.5)*WW,py:(.5-v)*WH,dir:.91+i*2.27,
      walkSpeed:.12+i*.022,desiredDir:.91+i*2.27,mode:"walk",timer:.8+i*.55,
      speed:0,refuge:null,hideout:null,alert:false,legs:[],phase:i*2.4,
      scarlet:i===1,previousExit:null,probePhase:i*2.4,probeAmount:0}
    createBeetleMesh(beetle,shell,patch,collar,size)
    beetles.push(beetle)
  })
}

function chooseRefuge(beetle,pointer){
  let best=null, lowest=Infinity
  const ax=beetle.px-pointer.wx, ay=beetle.py-pointer.wy
  const separation=Math.max(.001,Math.hypot(ax,ay))
  for(const crown of grassCrowns){
    const dx=crown.x-beetle.px, dy=crown.y-beetle.py
    const distance=Math.hypot(dx,dy)
    if(distance<.9 || crown.size<.63 || Math.abs(crown.x)>WW*.46 || Math.abs(crown.y)>WH*.46) continue
    const away=(dx*ax+dy*ay)/(distance*separation)
    const cost=distance+1.8*(1-away)-.45*crown.size
    if(cost<lowest){best=crown; lowest=cost}
  }
  return best
}

// Probe outward from cover. Stop just inside the last blades to peek,
// then continue along the same path to a clear piece of the moss bed.
function mossExit(beetle){
  const back=Math.atan2(beetle.startY-beetle.py,beetle.startX-beetle.px)
  let best=null, bestScore=-Infinity
  for(let ray=0;ray<20;ray++){
    const angle=back+ray*Math.PI/10, dx=Math.cos(angle), dy=Math.sin(angle)
    let lastCover=0
    for(let r=.18;r<5;r+=.18){
      const x=beetle.px+r*dx, y=beetle.py+r*dy
      if(Math.abs(x)>WW*.46 || Math.abs(y)>WH*.46) break
      if(grassCrowns.some(c=>Math.hypot(c.x-x,c.y-y)<.64*c.size+.14)){
        lastCover=r
        continue
      }
      if(r-lastCover<.50) continue
      const moss=mossCovCPU(x,y)
      const edge=Math.max(.16,lastCover-.08)
      const peekX=beetle.px+edge*dx, peekY=beetle.py+edge*dy
      let score=2*moss-.42*r+.45*Math.cos(angle-back)
      if(beetle.previousExit){
        const fromOldGap=Math.hypot(peekX-beetle.previousExit.peekX,peekY-beetle.previousExit.peekY)
        const fromScare=Math.hypot(peekX-beetle.startX,peekY-beetle.startY)
        // Prefer a gap at least a body length away from both the last
        // planned exit and the place where the pointer interrupted the peek.
        score+=10*Math.min(.85,fromOldGap,fromScare)
      }
      if(score>bestScore){
        bestScore=score
        best={peekX,peekY,x,y}
      }
      if(moss>.65) break
    }
  }
  return best
}

const footPosition=new T.Vector3()

function updateBeetle(beetle,dt,pointer) {
  const nearby=pointer ? Math.hypot(pointer.wx-beetle.px,pointer.wy-beetle.py) : Infinity
  if(nearby>1.35) beetle.alert=false
  if(nearby<.90 && !beetle.alert && !beetle.refuge && beetle.mode!=='shelter'){
    const returning=beetle.exit && beetle.hideout
    beetle.refuge=returning ? beetle.hideout : chooseRefuge(beetle,pointer)
    if(beetle.refuge){
      beetle.previousExit=beetle.scarlet && returning ? beetle.exit : null
      beetle.startX=beetle.px
      beetle.startY=beetle.py
      beetle.exit=null
      beetle.alert=true
      beetle.mode=returning?'scurry':'startle'
      beetle.timer=returning?0:.16
      beetle.speed=0
    }
  }

  beetle.timer-=dt
  if(beetle.refuge){
    const dx=beetle.refuge.x-beetle.px, dy=beetle.refuge.y-beetle.py
    beetle.desiredDir=Math.atan2(dy,dx)
    if(beetle.mode==='startle' && beetle.timer<=0) beetle.mode='scurry'
    if(Math.hypot(dx,dy)<.035){
      beetle.mode='shelter'
      beetle.hideout=beetle.refuge
      beetle.refuge=null
      beetle.speed=0
      beetle.timer=beetle.previousExit ? 2.8 : 1.2+Math.random()*.9
    }
  }else if(beetle.mode==='shelter'){
    const atEntrance=pointer && Math.hypot(pointer.wx-beetle.startX,pointer.wy-beetle.startY)<1.1
    if(atEntrance || nearby<1.35) beetle.timer=beetle.previousExit ? 2.8 : .55
    else if(beetle.timer<=0){
      beetle.exit=mossExit(beetle)
      beetle.mode=beetle.exit?'peek':'walk'
      beetle.timer=2
    }
  }else if(beetle.mode==='peek' || beetle.mode==='emerge'){
    const peeking=beetle.mode==='peek', exit=beetle.exit
    const dx=(peeking?exit.peekX:exit.x)-beetle.px
    const dy=(peeking?exit.peekY:exit.y)-beetle.py
    beetle.desiredDir=Math.atan2(dy,dx)
    if(Math.hypot(dx,dy)<.045){
      beetle.speed=0
      beetle.mode=peeking?'watch':'walk'
      if(!peeking) beetle.exit=null
      beetle.timer=peeking?1.15:1.8
    }
  }else if(beetle.timer<=0){
    if(beetle.mode==='watch') beetle.mode='emerge'
    else if(beetle.mode==='walk'){
      beetle.mode='pause'
      beetle.timer=.45+Math.random()*.9
      beetle.desiredDir+=(Math.random()-.5)*2.6
    }else{
      beetle.mode='walk'
      beetle.timer=1.5+Math.random()*2.5
    }
  }
  const error=beetle.desiredDir-beetle.dir
  const turn=Math.atan2(Math.sin(error),Math.cos(error))
  const turnRate=beetle.refuge?10:2.8
  beetle.dir+=T.MathUtils.clamp(turn,-turnRate*dt,turnRate*dt)
  const pace={scurry:1.8,peek:.48,emerge:.52,walk:beetle.walkSpeed}[beetle.mode] ?? 0
  const target=pace*Math.max(0,Math.cos(turn))
  beetle.speed+=(target-beetle.speed)*(1-Math.exp(-dt*12))
  const x=beetle.px+Math.cos(beetle.dir)*beetle.speed*dt
  const y=beetle.py+Math.sin(beetle.dir)*beetle.speed*dt
  beetle.px=T.MathUtils.clamp(x,-WW*.46,WW*.46)
  beetle.py=T.MathUtils.clamp(y,-WH*.46,WH*.46)
  if(x!==beetle.px || y!==beetle.py) beetle.desiredDir=Math.atan2(-y,-x)
  beetle.phase+=dt*Math.min(27,beetle.speed*34)
  // Sample the air in alternating sweeps, independent of the walking gait.
  const probing=beetle.mode==='peek' || beetle.mode==='watch'
  beetle.probeAmount+=((probing && !reducedMotion.matches ? 1 : 0)-beetle.probeAmount)*(1-Math.exp(-12*dt))
  beetle.probePhase+=dt*6.4
  for(const {feeler,side} of beetle.antennae){
    const wave=Math.sin(beetle.probePhase+side*1.1)
    feeler.rotation.z=side*beetle.probeAmount*(.16+.57*wave)
    feeler.rotation.x=beetle.probeAmount*(.20+.30*Math.cos(beetle.probePhase+side*1.1))
  }
  beetle.mesh.position.set(beetle.px, beetle.py, .06)
  // Rotate body in direction of travel
  beetle.mesh.rotation.y = .09*Math.min(1,beetle.speed*5)*Math.sin(beetle.phase)
  beetle.mesh.rotation.z = beetle.dir - Math.PI / 2
  beetle.mesh.updateMatrixWorld()
  // Leg animation (tripod gait)
  for (let i = 0; i < beetle.legs.length; i++) {
    const lg = beetle.legs[i]
    const phase = lg.side === 0 ? 0 : Math.PI
    const liftPhase = beetle.phase + (lg.li * Math.PI) / 3 + phase
    const lift = 0.01 * Math.max(0, Math.sin(liftPhase))
    const swing = 0.007 * Math.sin(liftPhase * 0.5)

    lg.pts[0].x=lg.sx*(.018+swing*.5)
    lg.pts[1].x=lg.sx*(.03+swing)
    lg.pts[1].z=.001+lift
    lg.pts[2].x=lg.sx*(.038+swing*.5)
    lg.pts[2].z=.001+lift*.85
    lg.pts[2].y=lg.baseY-.016+.005*Math.cos(liftPhase)
    lg.line.geometry.setFromPoints(lg.pts)
    const planted=Math.max(0,-Math.sin(liftPhase))
    if(planted>0 && beetle.speed>.014 && !reducedMotion.matches){
      footPosition.copy(lg.pts[2]).applyMatrix4(beetle.mesh.matrixWorld)
      const x=footPosition.x-beetle.px, y=footPosition.y-beetle.py
      const length=Math.max(.001,Math.hypot(x,y))
      footfalls.press(footPosition.x,footPosition.y,x/length,y/length,
        planted*Math.min(1,beetle.speed/.12))
    }
  }


}

// ─── Pointer Input ────────────────────────────────────────────────────────────

function toWorld(e) {
  const rect = canvas.getBoundingClientRect()
  const nx = (e.clientX - rect.left) / rect.width // 0..1
  const ny = (e.clientY - rect.top) / rect.height // 0..1
  return {
    wx: (nx - 0.5) * 2 * camera.right,
    wy: (0.5 - ny) * 2 * camera.top,
  }
}

let hoverPoint = null
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

function brushPlants(event) {
  hoverPoint = toWorld(event)
  document.querySelector('p').classList.add('used')
}
canvas.addEventListener('pointermove', brushPlants)
canvas.addEventListener('pointerdown', brushPlants)
canvas.addEventListener('pointerleave', () => { hoverPoint = null })
canvas.addEventListener('pointercancel', () => { hoverPoint = null })
canvas.addEventListener('pointerup', event => {
  if (event.pointerType !== 'mouse') hoverPoint = null
})

let lastTime = performance.now()/1000
document.addEventListener('visibilitychange', () => {
  hoverPoint = null
  lastTime = performance.now()/1000
})
function loop(now) {
  requestAnimationFrame(loop)
  const t=now/1000, dt=Math.min(.067,t-lastTime)
  lastTime=t
  windStrength.value=reducedMotion.matches ? 0 : 1
  windTime.value+=dt
  const pointer=reducedMotion.matches ? null : hoverPoint
  for(const beetle of beetles) updateBeetle(beetle,dt,pointer)
  footfalls.brush(pointer,dt)
  footfalls.step(dt)
  updatePlants(dt,pointer,reducedMotion.matches ? [] : beetles)
  const cycle=(windTime.value%60)/60
  const night=T.MathUtils.smoothstep(cycle,.20,.43)*(1-T.MathUtils.smoothstep(cycle,.68,.96))
  clouds.drift(reducedMotion.matches?0:dt,night)
  updateLife(windTime.value,night,pointer,dt)
  renderer.render(scene,camera)
}

onResize()
const footfalls=footfallField(WW,WH)
const canopyLight={value:null}
const {updatePlants,grassCrowns}=plantUnderstory(scene,mulberry32(SEED+29),WW,WH,mulberry32(SEED+41),canopyLight)
canopyLight.value=forestLight(grassCrowns)
const mossTips=buildGround(canopyLight.value)
initBeetles()
const clouds=addCloudShadows(scene,WW,WH,mulberry32(SEED+53))
const updateLife=spawnForestLife(scene,WW,WH,mulberry32(SEED+60),clouds.gapAt,mossTips)
window.addEventListener('resize',onResize)
requestAnimationFrame(loop)
