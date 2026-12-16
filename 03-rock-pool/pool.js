import { smallAnimal } from './small-fauna.js'
import { createBankCurrent } from './bank-current.js'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Current } from './current.js'
import { createCoral } from './coral.js'
import { shrimp } from './shrimp.js'

const W = 16.72, H = 9.41
const canvas = document.querySelector('canvas')
const renderer = new T.WebGLRenderer({ canvas, antialias: false })
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
const scene = new T.Scene()
const camera = new T.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.01, 20)
camera.position.z = 8

// ── PRNG & noise ─────────────────────────────────────────────────────────────
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
const rng = mulberry32(20261116)

function vnoise2(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py)
  const fx = px - ix, fy = py - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  function h(x, y) { const r = mulberry32((x * 73856093) ^ (y * 19349663)); return r() }
  return (
    h(ix, iy) * (1 - ux) * (1 - uy) +
    h(ix + 1, iy) * ux * (1 - uy) +
    h(ix, iy + 1) * (1 - ux) * uy +
    h(ix + 1, iy + 1) * ux * uy
  )
}

function fbmCPU(px, py) {
  let v = 0, a = 0.5, freq = 1
  for (let i = 0; i < 4; i++) {
    v += vnoise2(px * freq + 1.3 * i, py * freq + 0.7 * i) * a
    freq *= 2.1; a *= 0.5
  }
  return v
}

// ── Terrain heightfield ───────────────────────────────────────────────────────
const TW = 168, TH = 96
const heightBytes = new Uint8Array(TW * TH)
const maskArr = new Uint8Array(TW * TH)

// The whole view is submerged. A sandy shelf slopes into the deeper channel.
for (let cy=0;cy<TH;cy++) for(let cx=0;cx<TW;cx++){
    const u=(cx+.5)/TW,v=(cy+.5)/TH
    const channel = Math.exp(-(((u-.80)*2.8)**2 + ((v-.77)*2.1)**2))
    const h = -.21-.53*channel-.22*fbmCPU(u*5,v*3)+.06*Math.sin(u*9+v*4)
    const i = cx + cy * TW
    heightBytes[i] = Math.round(Math.max(0, Math.min(255, (h + 1) * 0.5 * 255)))
    maskArr[i] = h < 0 ? 1 : 0
}

const heightTex = new T.DataTexture(heightBytes, TW, TH, T.RedFormat)
heightTex.minFilter = heightTex.magFilter = T.LinearFilter
heightTex.needsUpdate = true

// ── Current simulation (pass procedural mask) ─────────────────────────────────
const water = new Current(maskArr)

// ── Terrain ShaderMaterial ────────────────────────────────────────────────────
const terrainVert = `uniform sampler2D u_height;varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy,texture2D(u_height,uv).r*2.-1.,1.);}`;
const terrainFrag = `
uniform sampler2D u_height;
uniform sampler2D bankSilhouette;
varying vec2 vUv;

float hash(vec2 p){p=fract(p*vec2(127.34,311.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float valueNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=valueNoise(p)*a;p=p*2.1+vec2(1.3,.7);a*=.5;}return v;}

vec3 sandColor(vec2 uv, float depth){
  float shelf=1.-smoothstep(.40,.72,depth);
  float deposits=smoothstep(.26,.74,fbm(uv*vec2(10.,6.)));
  vec3 shellSand=mix(vec3(.89,.57,.30),vec3(.98,.80,.57),deposits);
  vec3 col=mix(vec3(.78,.71,.55),shellSand,shelf);
  col+=(fbm(uv*320.)-.5)*.08;
  vec2 dune=uv*vec2(30.,18.);
  float ripple=sin(dune.y*3.2+dune.x*.76+3.*sin(dune.x*.33)+fbm(uv*18.)*4.);
  col+=vec3(.065,.049,.023)*ripple*(.35+.65*fbm(dune*.32));
  // Grain centres, sizes and mineral colours vary independently across the bed.
  vec2 grainUV=uv*vec2(556.,313.);
  vec2 cell=floor(grainUV);
  vec2 offset=.22*vec2(hash(cell+12.),hash(cell+23.))+.39;
  vec2 delta=fract(grainUV)-offset;
  float grain=1.-smoothstep(.09,.35,length(delta)*mix(.85,1.4,hash(cell+37.)));
  float mineral=hash(cell+53.);
  float pocket=fbm(uv*vec2(48.,27.));
  col*=1.+(.22*hash(uv*1871.)-.11);
  col=mix(col,vec3(.13,.105,.067),grain*smoothstep(.66,.94,mineral)*(.30+.95*pocket));
  col=mix(col,vec3(.94,.85,.66),grain*(1.-smoothstep(.06,.20,mineral))*.7);
  col*=1.-.12*depth;
  return col;
}
void main(){
  float h=texture2D(u_height,vUv).r*2.-1.;
  vec3 col=sandColor(vUv,-h);
  // Filter the overhead silhouettes once, while baking the sand. The sun is
  // above-left, so shadows fall towards increasing x and decreasing world y.
  vec2 penumbra=vec2(.11/16.72,.11/9.41);
  vec2 footprint=vUv-vec2(.13/16.72,-.17/9.41);
  float shade=0.,weights=0.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    vec2 offset=vec2(float(i),float(j));
    float weight=exp(-dot(offset,offset)*.5);
    shade+=weight*texture2D(bankSilhouette,footprint+offset*penumbra).a;
    weights+=weight;
  }
  col*=1.-shade/weights*vec3(.55,.48,.39);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;

const terrainMesh = new T.Mesh(
  new T.PlaneGeometry(W, H),
  new T.ShaderMaterial({
    uniforms: { u_height: { value: heightTex }, bankSilhouette: { value: null } },
    vertexShader: terrainVert,
    fragmentShader: terrainFrag,
  })
)
terrainMesh.position.z = 0
scene.add(new T.HemisphereLight(0xfff3cb,0x436968,1.4))
const sun=new T.DirectionalLight(0xffedc3,2.3)
sun.position.set(-4,5,7)
scene.add(sun)

// ── Helpers ───────────────────────────────────────────────────────────────────
function uvToWorld(u, v) { return { x: (u - 0.5) * W, y: (0.5 - v) * H } }
function worldToUv(wx, wy) { return { u: wx / W + 0.5, v: wy / H + 0.5 } }

// ── Sea lettuce ───────────────────────────────────────────────────────────────
const TAU = Math.PI * 2
const middleGreens = {
  olive: [new T.Color('#708330'), new T.Color('#d2e950')],
  emerald: [new T.Color('#146248'), new T.Color('#58d57a')],
  seaGreen: [new T.Color('#176d68'), new T.Color('#76dcaa')],
}
const lettucePatches = [
  // Upper-left bank fans down from the top edge.
  { u: .008, v: .37, count: 7, angle: 1.75 },
  { u: .064, v: .19, count: 4, angle: 1.20 },
  { u: .174, v: .09, count: 6, angle: 1.06 },
  { u: .30, v: -.012, count: 4, angle: 1.14 },
  { u: .08, v: .018, count: 4, angle: .85 },
  { u: .165, v: .01, count: 13, angle: 1.34, grass: true },
  // Lower bank curves up the right edge, leaving a diagonal of open sand.
  { u: .46, v: .998, count: 7, angle: 2.01 },
  { u: .674, v: .978, count: 6, angle: 2.55 },
  { u: .82, v: .884, count: 6, angle: 1.98 },
  { u: .98, v: .74, count: 4, angle: -2.54 },
  { u: .91, v: .81, count: 15, angle: -2.32, grass: true },
  { u: .60, v: .981, count: 10, angle: 2.65, grass: true },
  // Broken beds across the shallows leave pockets of sand between the shoots.
  { u: .205, v: .50, count: 14, angle: 1.1, spread: .61, length: .66, palette: middleGreens.olive },
  { u: .336, v: .567, count: 10, angle: .76, spread: .52, length: .47, palette: middleGreens.olive },
  { u: .46, v: .35, count: 17, angle: 1.09, spread: .77, length: .64, palette: middleGreens.emerald },
  { u: .56, v: .427, count: 9, angle: 1.24, spread: .48, length: .45, palette: middleGreens.emerald },
  { u: .565, v: .67, count: 16, angle: 2.16, spread: .74, length: .62, palette: middleGreens.seaGreen },
  { u: .70, v: .52, count: 11, angle: 1.98, spread: .53, length: .59, palette: middleGreens.seaGreen },
]
// ── Current field DataTexture ─────────────────────────────────────────────────
const field = new T.DataTexture(water.bytes, water.width, water.height)
field.minFilter = field.magFilter = T.LinearFilter
field.needsUpdate = true

const bankPoint=(u,v)=>new T.Vector2((u-.5)*W,(.5-v)*H)
const bankCurrent=createBankCurrent([
  [bankPoint(.004,.35),bankPoint(.34,.015)],
  [bankPoint(.44,.99),bankPoint(.99,.73)],
])
const frondTime={value:0}
const frondMaterial=new T.ShaderMaterial({
  uniforms:{field:{value:field},time:frondTime,bankBend:{value:new T.Vector2()}},
  vertexShader:`
    uniform sampler2D field;
    uniform float time;
    attribute float flex;
    attribute vec2 crossBlade;
    uniform vec2 bankBend;
    varying vec3 pigment;
    #ifdef ALGAE_MAP
      varying vec2 plantUv;
    #else
      varying vec2 edgeLight;
    #endif
    void main(){
      vec4 world=modelMatrix*vec4(position,1.);
      vec2 flow=(texture2D(field,.5+world.xy/vec2(16.72,9.41)).gb*255.-128.)/80.;
      vec2 root=modelMatrix[3].xy;
      float tide=dot(root,vec2(.69,.41))-time*1.28;
      vec2 local=vec2(dot(position.xy,crossBlade),dot(position.xy,vec2(-crossBlade.y,crossBlade.x)));
      float fold=tide+local.y*3.9+local.x*2.3+crossBlade.x;
      world.xy+=flex*(flow*.67+vec2(.16,.078)*sin(tide+local.y*1.6)
                      +crossBlade*(.085*sin(fold)+local.x*.37*cos(fold)));
      #ifdef ALGAE_MAP
        world.xy+=flex*bankBend*.42;
      #else
        world.xy+=flex*bankBend*.54;
      #endif
      world.z+=flex*.12*cos(fold);
      #ifdef ALGAE_MAP
        plantUv=uv;
        pigment=vec3(1.+flex*.19*cos(fold));
      #else
        pigment=color*(1.+flex*.19*cos(fold));
        // The curled outer margin turns into the same upper-left light as the sand.
        float facing=dot(crossBlade,vec2(-.62,.78));
        edgeLight.x=(uv.x*2.-1.)*(facing<0.?-1.:1.);
        edgeLight.y=length(bankBend)*sqrt(flex)*(.45+.55*abs(facing))
                    *smoothstep(-.65,.75,cos(fold));
      #endif
      gl_Position=projectionMatrix*viewMatrix*world;
    }`,
  fragmentShader:`varying vec3 pigment;
    varying vec2 edgeLight;
    void main(){
      float gleam=smoothstep(.53,.98,edgeLight.x)*edgeLight.y;
      gl_FragColor=vec4(pigment+gleam*vec3(.25,.22,.105),.91);
    #include <colorspace_fragment>
    }`,
  vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true
})
const organisms = []

for (const patch of lettucePatches) {
  const wp = uvToWorld(patch.u, patch.v)
  const ribbons = []
  for (let f = 0; f < patch.count; f++) {
    const fw = patch.grass ? .040 + rng()*.047 : .12 + rng() * .17
    const fh = (patch.grass ? .45 + rng()*.93 : 1.2 + rng() * 1.42) * (patch.length ?? 1)
    const phase = rng() * TAU
    const lime = .5+.5*Math.sin(phase+patch.u*7)
    const fineBlade = patch.grass || patch.spread
    const geo = new T.PlaneGeometry(fw, fh, fineBlade ? 2 : 4, fineBlade ? 12 : 28)
    const pos = geo.attributes.position
    const leafColors=[],flex=[]
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i) / (fw / 2)
      const t=T.MathUtils.clamp(.5-pos.getY(i)/fh,0,1)
      flex.push(t*t)
      // Rotate the ribbon cross-section along its length to expose each fold.
      const width = .11 + .89 * Math.sin(t * Math.PI) ** .64
      const twist = 1.21 * Math.sin(phase + t * 11)
      const side = nx * fw * .5 * width * (1 + .13 * Math.sin(t * 32 + phase))
      const curl = t * (.19 * Math.sin(t * 9 + phase) + .18 * Math.sin(t * 4 + phase))
      pos.setXYZ(i, curl + side * Math.cos(twist), -fh*t, .09 + side*Math.sin(twist))
      const illumination = .53 + .37*Math.cos(twist-.75) + .12*(1-nx*nx)
      if (patch.palette) {
        const [stem, tip] = patch.palette
        const litEdge = Math.max(0, nx * Math.sin(twist))
        const blend = Math.min(1, .56*t*t + .34*litEdge + .10*lime)
        for (const channel of ['r','g','b']) {
          leafColors.push(T.MathUtils.lerp(stem[channel],tip[channel],blend)*illumination)
        }
      } else {
        leafColors.push((.07+.55*lime+.08*t)*illumination,
                        (.58+.25*lime)*illumination,.015+.067*(1-lime))
      }
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(leafColors,3))
    pos.needsUpdate = true
    geo.setAttribute('flex',new T.Float32BufferAttribute(flex,1))
    const angleOff = (f / (patch.count - 1) - .5) * 1.13 + .14 * Math.sin(phase)
    const bearing = patch.angle + angleOff
    geo.rotateZ(bearing)
    if (patch.spread) {
      const radius = patch.spread * Math.sqrt(rng())
      geo.translate(radius * Math.cos(phase), radius * .65 * Math.sin(phase), 0)
    }
    const axes = new Float32Array(pos.count*2)
    for(let i=0;i<pos.count;i++){
      axes[2*i]=Math.cos(bearing)
      axes[2*i+1]=Math.sin(bearing)
    }
    geo.setAttribute('crossBlade',new T.BufferAttribute(axes,2))
    ribbons.push(geo)
  }
  const mesh = new T.Mesh(mergeGeometries(ribbons),frondMaterial)
  const bend = new T.Vector2()
  if (!patch.spread) bankCurrent.bind(wp.x,wp.y,0,(x,y)=>bend.set(x,y))
  mesh.onBeforeRender=()=>{
    frondMaterial.uniforms.bankBend.value.copy(bend)
    frondMaterial.uniformsNeedUpdate=true
  }
  mesh.position.set(wp.x,wp.y,.14)
  scene.add(mesh)
  ribbons.forEach(ribbon=>ribbon.dispose())
}

// Feathered red algae grow in smaller tufts between the longer green blades.
function redAlgae(u,v,bearing,size,seed,onBank=true) {
  const random=mulberry32(seed)
  const extent=1.35*size
  const image=document.createElement('canvas')
  image.width=image.height=384
  const ink=image.getContext('2d')
  const pixels=image.width/(2*extent)
  ink.setTransform(pixels,0,0,-pixels,image.width/2,image.height/2)
  // Bake the individual pinnae into a transparent, locally generated pigment map.
  function blade(x,y,angle,length,width,curve,leaf) {
    const steps=leaf ? 6 : 14, spine=[], left=[], right=[]
    const startX=x,startY=y,tint=random()
    for(let i=0;i<=steps;i++){
      const t=i/steps,heading=angle+curve*t
      if(i){x+=Math.cos(heading)*length/steps;y+=Math.sin(heading)*length/steps}
      if(!leaf)spine.push({x,y,heading,t})
      const radius=width*(leaf ? .04+.96*Math.sin(Math.PI*t)**.74 : 1-.92*t)
      const dx=radius*Math.sin(heading),dy=radius*Math.cos(heading)
      left.push([x-dx,y+dy]);right.push([x+dx,y-dy])
    }
    const gradient=ink.createLinearGradient(startX,startY,x,y)
    gradient.addColorStop(0,leaf?'#a22b50':'#862844')
    gradient.addColorStop(.55,leaf?'#d54867':'#ac3651')
    gradient.addColorStop(1,tint>.48?'#ff8894':'#ed657c')
    ink.fillStyle=gradient
    ink.beginPath()
    ink.moveTo(...left[0])
    for(const point of left.slice(1))ink.lineTo(...point)
    for(const point of right.reverse())ink.lineTo(...point)
    ink.closePath();ink.fill()
    return spine
  }
  for(let i=0;i<7;i++){
    const angle=bearing+(i/6-.5)*2.32+.13*(random()-.5)
    const length=size*(.62+.44*random())
    const spine=blade(0,0,angle,length,.025*size,(random()-.5)*1.22,false)
    for(const {x,y,heading,t} of spine.slice(2,-1)){
      for(const side of [-1,1]){
        const reach=length*(.055+.17*Math.sin(Math.PI*t)**.78)*(.83+.33*random())
        blade(x,y,heading+side*(.72+.22*random()),reach,size*(.006+.015*Math.sin(Math.PI*t)),
              -side*(.38+.29*random()),true)
      }
    }
  }
  const map=new T.CanvasTexture(image)
  map.colorSpace=T.SRGBColorSpace
  const material=frondMaterial.clone()
  material.uniforms.field.value=field
  material.uniforms.time=frondTime
  material.uniforms.pigments={value:map}
  material.vertexColors=false
  material.defines={ALGAE_MAP:1}
  material.fragmentShader=`uniform sampler2D pigments;
    varying vec2 plantUv;
    varying vec3 pigment;
    void main(){
      vec4 dye=texture2D(pigments,plantUv);
      gl_FragColor=vec4(dye.rgb*pigment,dye.a*.97);
      #include <colorspace_fragment>
    }`
  const geo=new T.PlaneGeometry(extent*2,extent*2,12,12)
  const positions=geo.attributes.position,flex=[],axes=[]
  for(let i=0;i<positions.count;i++){
    const dist=Math.hypot(positions.getX(i),positions.getY(i))/size
    flex.push(Math.min(1.3,dist)**1.5)
    axes.push(Math.cos(bearing),Math.sin(bearing))
  }
  geo.setAttribute('flex',new T.Float32BufferAttribute(flex,1))
  geo.setAttribute('crossBlade',new T.Float32BufferAttribute(axes,2))
  const mesh=new T.Mesh(geo,material),root=uvToWorld(u,v)
  if(onBank) bankCurrent.bind(root.x,root.y,.11,(x,y)=>material.uniforms.bankBend.value.set(x,y))
  mesh.position.set(root.x,root.y,.15)
  scene.add(mesh)
}
redAlgae(.015,.29,.85,1.32,223)
redAlgae(.32,.023,-.32,1.02,224)
redAlgae(.75,.995,1.67,1.72,225)
redAlgae(.965,.75,2.36,1.14,226)
redAlgae(.53,.982,1.34,1.16,227)
redAlgae(.67,.899,.45,.96,228)
redAlgae(.111,.074,-.64,.78,229)
redAlgae(.872,.87,2.32,.89,230)
redAlgae(.30,.52,.8,.77,231,false)
redAlgae(.498,.362,-.48,.61,232,false)
redAlgae(.63,.65,2.15,.89,233,false)

// ── Anemones ──────────────────────────────────────────────────────────────────
const anemonePositions = [
  {u:.117,v:.256}, {u:.275,v:.094}, {u:.626,v:.925},
  {u:.824,v:.887}, {u:.955,v:.708},
]

// Each vertex carries its distance along a tentacle and across its rounded profile.
// The bend grows from the anchored base, so the outer tips curl first.
function tentacleCrown(seed) {
  const random = mulberry32(seed)
  const positions = [], profiles = [], shapes = [], indices = []
  const segments = 7
  for (let i = 0; i < 60; i++) {
    const inner = i >= 36
    const bearing = i * 2.39996 + random() * .19
    const reach = (inner ? .12 : .21) + random() * .105
    const radius = (inner ? .055 : .079) + random() * .017
    const thickness = .019 + random() * .010
    const phase = random() * TAU
    const base = positions.length / 3
    for (let j = 0; j <= segments + 1; j++) {
      for (const side of [-1, 1]) {
        positions.push(radius * Math.cos(bearing), radius * Math.sin(bearing), inner ? .073 : .036)
        // The final row extends one tip radius beyond the shaft for a semicircular cap.
        profiles.push(Math.min(j, segments) / segments + (j > segments ? 1 : 0), side, thickness)
        shapes.push(bearing, reach, phase)
      }
      if (j === segments + 1) continue
      const n = base + j * 2
      indices.push(n, n+1, n+2, n+1, n+3, n+2)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('profile', new T.Float32BufferAttribute(profiles, 3))
  geo.setAttribute('shape', new T.Float32BufferAttribute(shapes, 3))
  geo.setIndex(indices)
  geo.boundingSphere = new T.Sphere(new T.Vector3(), .48)

  const material = new T.ShaderMaterial({
    uniforms: { clock: {value:0}, curl: {value:0}, current: {value:new T.Vector2()} },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: `
      uniform float clock,curl;
      uniform vec2 current;
      attribute vec3 profile,shape;
      varying vec2 section;
      varying float tip,warmth;
      void main(){
        tip=min(profile.x,1.);
        section=vec2(profile.y,max(0.,profile.x-1.));
        warmth=.5+.5*sin(shape.z);
        float wave=.46*sin(clock*1.5+shape.z-tip*2.6)+.28*sin(clock*.73+shape.x);
        float bend=wave+curl*(1.85+.55*warmth)*(sin(shape.z)>0.?1.:-1.);
        float mid=shape.x+.5*bend*tip;
        float tangent=shape.x+bend*tip;
        float halfArc=.5*bend*tip;
        float arcScale=abs(halfArc)<.001?1.:sin(halfArc)/halfArc;
        vec2 centre=position.xy+shape.y*tip*arcScale*(1.-.33*curl*tip)*vec2(cos(mid),sin(mid));
        centre+=tip*tip*current*.055;
        float width=profile.z*mix(1.,.8,smoothstep(.1,.85,tip));
        centre+=width*section.y*vec2(cos(tangent),sin(tangent));
        vec2 xy=centre+width*profile.y*vec2(-sin(tangent),cos(tangent));
        float z=position.z+.043*sin(tip*2.5)+.049*curl*tip+(1.-abs(section.x))*width;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(xy,z,1.);
      }`,
    fragmentShader: `
      varying vec2 section;
      varying float tip,warmth;
      void main(){
        float radius=length(section);
        float coverage=1.-smoothstep(1.-min(fwidth(radius),.42),1.,radius);
        float thickness=sqrt(max(0.,1.-radius*radius));
        vec3 rose=mix(vec3(.84,.20,.30),vec3(.98,.38,.44),warmth);
        vec3 blush=mix(rose,vec3(1.,.64,.68),tip*.68);
        float sheen=.12*exp(-9.*dot(section-vec2(-.32,0.),section-vec2(-.32,0.)));
        gl_FragColor=vec4(blush*(.84+.16*thickness)+sheen,coverage*(.32+.46*thickness));
        #include <colorspace_fragment>
      }`
  })
  return new T.Mesh(geo,material)
}

const oralDisc = new T.ShaderMaterial({
  vertexShader: `varying vec2 xy;
    void main(){xy=position.xy/.096;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec2 xy;
    void main(){
      float r=length(xy);
      float pleat=.5+.5*cos(atan(xy.y,xy.x)*22.+3.*r);
      vec3 col=mix(vec3(.57,.15,.18),vec3(.96,.42,.41),(.35+.4*pleat)*(1.-.55*r));
      float mouth=length(xy*vec2(1.,2.6));
      col=mix(col,vec3(.27,.053,.07),1.-smoothstep(.11,.27,mouth));
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`
})
for (const [i, ap] of anemonePositions.entries()) {
  const wp = uvToWorld(ap.u, ap.v)
  const group = new T.Group()
  group.position.set(wp.x,wp.y,.16)
  group.scale.setScalar(2.14+.15*Math.sin(i*2.4))
  scene.add(group)
  const disc = new T.Mesh(new T.CircleGeometry(.096,36),oralDisc)
  disc.position.z=.089
  const crown=tentacleCrown(5401+i)
  group.add(disc,crown)
  const uniforms=crown.material.uniforms
  organisms.push({
    mesh:group,
    update(dt,t,near) {
      const flow=water.sample(ap.u,1-ap.v)
      const strength=Math.min(1,Math.hypot(flow.cx,flow.cy))
      const target=Math.max(near,strength*.62)
      uniforms.clock.value=t+i
      uniforms.curl.value=T.MathUtils.damp(uniforms.curl.value,target,target>uniforms.curl.value?12:1.9,dt)
      uniforms.current.value.set(flow.cx,flow.cy).clampLength(0,1.4)
    },
  })
}

// Dense, pearl-tipped colonies around the open swimming area.
scene.add(createCoral([
  { ...uvToWorld(.082,.156),spread:.86,count:108,color:0x5158e5,direction:1.04 },
  { ...uvToWorld(.57,.914),spread:.92,count:116,color:0xc664f1,direction:2.23 },
  { ...uvToWorld(.207,.113),spread:1.02,count:132,color:0x20c9b0,direction:-.67 },
  { ...uvToWorld(.789,.846),spread:.73,count:87,color:0xff8a43,direction:.85 },
], mulberry32(731),field,frondTime,new T.Vector2(W,H),bankCurrent))

// Capture only the rooted organisms. Shrimp retain their moving shadows.
const shadowTarget=new T.WebGLRenderTarget(418,235)
const clearAlpha=renderer.getClearAlpha()
renderer.setClearAlpha(0)
renderer.setRenderTarget(shadowTarget)
renderer.render(scene,camera)
renderer.setClearAlpha(clearAlpha)
terrainMesh.material.uniforms.bankSilhouette.value=shadowTarget.texture

const sandScene=new T.Scene()
sandScene.add(terrainMesh)
const bedTarget=new T.WebGLRenderTarget(1672,941)
renderer.setRenderTarget(bedTarget)
renderer.render(sandScene,camera)
renderer.setRenderTarget(null)
shadowTarget.dispose()
terrainMesh.material.dispose()
terrainMesh.geometry.dispose()
renderer.setClearColor(0,0)

// ── Shrimp ────────────────────────────────────────────────────────────────────
const shellColors=[0xfd5436,0xf49b27,0xc53d86]
const animals = [
  [0.29, 0.295, 0.32], [0.412, 0.445, -0.17], [0.54, 0.4, 3.5],
  [0.28, 0.56, 0.43], [0.49, 0.57, -0.45], [0.39, 0.71, 0.36],
].map(([u, v, a],i) =>
  shrimp(renderer,scene, (u - 0.5) * W, (0.5 - v) * H, a, .62+.025*(i%3), shellColors[i%3],
    (u, v) => water.submerged(u, v), worldToUv)
)

const bankAnimals=[
  smallAnimal(scene,uvToWorld(.14,.24),true,.7,.91),
  smallAnimal(scene,uvToWorld(.69,.82),true,3.1,.78),
  smallAnimal(scene,uvToWorld(.245,.165),false,2.1,.97),
  smallAnimal(scene,uvToWorld(.565,.825),false,4.4,.86),
]

// ── Water surface shader (second pass) ────────────────────────────────────────
const target = new T.WebGLRenderTarget(1, 1)
const uniforms = {
  bed:{value:bedTarget.texture}, picture: { value: target.texture },
  field: { value: field },
  span: { value: new T.Vector2() },
  centre: { value: new T.Vector2(0.5, 0.5) },
  time: { value: 0 },
}
const surface = new T.Scene(), screenCamera = new T.Camera()
// Interpolate the slowly varying optical fields across the full viewport.
const opticsGrid=new T.PlaneGeometry(2,2,96,54)
const bedOptics=new T.BufferAttribute(new Float32Array(opticsGrid.attributes.uv.count*4),4)
opticsGrid.setAttribute('bedOptics',bedOptics)
surface.add(new T.Mesh(opticsGrid, new T.ShaderMaterial({
  uniforms,
  depthTest: false,
  depthWrite: false,
  vertexShader: `
uniform sampler2D field;
attribute vec4 bedOptics;
uniform vec2 span,centre;
uniform float time;
varying vec2 sampleUv;
varying vec3 modulation,scatter;

// Estimate how a curved surface concentrates a footprint of sun on the sand.
float sunFocus(vec2 uv,float t,float depth){
  vec2 m=uv*vec2(1.777,1.);
  vec2 warp=vec2(sin(m.y*9.4+t*.27),cos(m.x*8.1-t*.23));
  vec2 k=m+.046*warp;
  vec3 phase=vec3(dot(k,vec2(34.,19.))+t*.84,
                  dot(k,vec2(-16.,40.))-t*.67,
                  dot(k,vec2(11.,52.))+t*.95+1.3*sin(k.x*10.));
  vec3 curvature=cos(phase)*vec3(.39,.28,.17)*(.72+.55*depth);
  // Components of the refracted footprint's local scale along x and y.
  float xx=dot(curvature,vec3(.76,.14,.04));
  float yy=dot(curvature,vec3(.24,.86,.96));
  float xy=dot(curvature,vec3(.43,-.34,.20));
  float area=(1.-xx)*(1.-yy)-xy*xy;
  return clamp(1./max(.40,area)-1.,-.38,1.35);
}
void main(){
  vec2 q=(uv-.5)*span+centre;
  vec2 cell=vec2(1./168.,1./96.);
  vec4 f=texture2D(field,q);
  float wet=smoothstep(.15,.85,f.a);
  float hL=texture2D(field,q-vec2(cell.x,0.)).r-0.50196;
  float hR=texture2D(field,q+vec2(cell.x,0.)).r-0.50196;
  float hD=texture2D(field,q-vec2(0.,cell.y)).r-0.50196;
  float hU=texture2D(field,q+vec2(0.,cell.y)).r-0.50196;
  vec2 slope=vec2(hL-hR,hD-hU)*.018;
  vec2 drift=vec2(sin(q.x*53.+q.y*41.+time),cos(q.x*38.-q.y*22.+time*.8))*.00054;
  sampleUv=uv+wet*(drift+slope)/span;
  float hC=f.r-0.50196;float lap=(hL+hR+hD+hU)*0.25-hC;
  float waveCaustic=max(0.,lap*3.5);
  float depth=bedOptics.a;
  float focus=sunFocus(q+slope*2.8,time,depth);
  vec3 light=vec3(1.)+(focus*.24+waveCaustic*.32)*vec3(1.,.84,.48);
  vec3 transmission=bedOptics.rgb;
  modulation=light*transmission;
  scatter=vec3(.008,.055,.052)*(1.-transmission);
  gl_Position=vec4(position.xy,0.,1.);
}`,
  fragmentShader: `
uniform sampler2D picture,bed;
uniform vec2 span,centre;
varying vec2 sampleUv;
varying vec3 modulation,scatter;
void main(){
  vec4 creatures=texture2D(picture,sampleUv);
  vec3 sand=texture2D(bed,(sampleUv-.5)*span+centre).rgb;
  gl_FragColor=vec4((creatures.rgb+sand*(1.-creatures.a))*modulation+scatter,1.);
  #include <colorspace_fragment>
}`,
})))

// Depth and colour absorption at each optical vertex change only when the crop changes.
function updateBedOptics(){
  const uv=opticsGrid.attributes.uv, span=uniforms.span.value, centre=uniforms.centre.value
  for(let i=0;i<uv.count;i++){
    const x=T.MathUtils.clamp(((uv.getX(i)-.5)*span.x+centre.x)*TW-.5,0,TW-1)
    const y=T.MathUtils.clamp(((uv.getY(i)-.5)*span.y+centre.y)*TH-.5,0,TH-1)
    const left=Math.floor(x),right=Math.min(TW-1,left+1)
    const lower=Math.floor(y)*TW,upper=Math.min(TH-1,Math.floor(y)+1)*TW
    const lo=T.MathUtils.lerp(heightBytes[lower+left],heightBytes[lower+right],x-left)
    const hi=T.MathUtils.lerp(heightBytes[upper+left],heightBytes[upper+right],x-left)
    const depth=Math.max(0,1-2*T.MathUtils.lerp(lo,hi,y-Math.floor(y))/255)
    const red=T.MathUtils.lerp(1.7,3.75,T.MathUtils.smoothstep(depth,.34,.72))
    const d=-depth*depth
    bedOptics.setXYZW(i,Math.exp(d*red),Math.exp(d*1.02),Math.exp(d*.74),depth)
  }
  bedOptics.needsUpdate=true
}

// ── Resize ────────────────────────────────────────────────────────────────────
let needsRedraw=true
function resize() {
  needsRedraw=true
  const w = canvas.clientWidth, h = canvas.clientHeight
  const s = Math.min(W / w, H / h)
  camera.left = (-w * s) / 2; camera.right = -camera.left
  camera.top = (h * s) / 2; camera.bottom = -camera.top
  camera.updateProjectionMatrix()
  camera.position.x = -(W - 2 * camera.right) * 0.35
  uniforms.centre.value.x = 0.5 + camera.position.x / W
  uniforms.span.value.set((w * s) / W, (h * s) / H)
  updateBedOptics()
  renderer.setSize(w, h, false)
  const size = renderer.getDrawingBufferSize(new T.Vector2())
  target.setSize(Math.max(1,Math.round(size.x*.72)),Math.max(1,Math.round(size.y*.72)))
}
resize()
window.addEventListener('resize', resize)

// ── Input ─────────────────────────────────────────────────────────────────────
const cursor = new T.Vector2()
let pointer = null, last = null, impulse = 0
function toUv(x, y) { return { u: x / W + 0.5, v: y / H + 0.5 } }

function gesture(e) {
  const r = canvas.getBoundingClientRect()
  cursor.set(
    ((e.clientX - r.left) / r.width - 0.5) * 2 * camera.right + camera.position.x,
    (0.5 - (e.clientY - r.top) / r.height) * 2 * camera.top,
  )
  const { u, v } = toUv(cursor.x, cursor.y)
  const du = last ? u - last.u : 0, dv = last ? v - last.v : 0
  bankCurrent.stir(cursor,du*W,dv*H,time)
  const steps = Math.max(1, Math.ceil(Math.hypot(du * 168, dv * 96) / 2))
  for (let i = 1; i <= steps; i++)
    water.stir(u - du * (1 - i / steps), v - dv * (1 - i / steps),
      T.MathUtils.clamp((du * 32) / steps, -1, 1), T.MathUtils.clamp((dv * 32) / steps, -1, 1))
  last = { u, v }
  impulse = water.submerged(u, v) ? 0.28 : 0
  document.querySelector('p').classList.add('used')
}
canvas.onpointerdown = (e) => { if (pointer !== null) return; pointer = e.pointerId; if (e.isTrusted) canvas.setPointerCapture(pointer); gesture(e) }
canvas.onpointermove = (e) => { if (e.pointerId === pointer) gesture(e) }
function release() { pointer = null; last = null; impulse = 0 }
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = (e) => { if (e.pointerId === pointer) release() }
canvas.onkeydown = (e) => {
  const dirs = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1], ' ': [0, 0] }
  if (!dirs[e.key]) return
  e.preventDefault()
  const [dx, dy] = dirs[e.key]
  cursor.x = T.MathUtils.clamp(cursor.x + dx * 0.18, camera.left + camera.position.x, camera.right + camera.position.x)
  cursor.y = T.MathUtils.clamp(cursor.y + dy * 0.18, camera.bottom, camera.top)
  const { u, v } = toUv(cursor.x, cursor.y)
  water.stir(u, v, dx * 0.5, dy * 0.5)
  impulse = 0.28
  document.querySelector('p').classList.add('used')
}

// ── Simulation ────────────────────────────────────────────────────────────────
let previous = performance.now(), acc = 0, time = 0, lastDrawTime = -1
document.addEventListener('visibilitychange', () => { release(); previous = performance.now(); acc = 0 })

function simulate(dt) {
  if(water.step())field.needsUpdate=true
  time += dt
  impulse = Math.max(0, impulse - dt)
  for (const move of bankAnimals) move(dt,cursor,impulse>0)
  for (const animal of animals) {
    const pos = animal.pos, uv = toUv(pos.x, pos.y)
    const flow = water.sample(uv.u, uv.v)
    animal.update(dt, time, cursor, impulse > 0, flow)
  }
  for (const org of organisms) {
    const distance = Math.hypot(org.mesh.position.x-cursor.x,org.mesh.position.y-cursor.y)
    const near = impulse > 0 ? 1-T.MathUtils.smoothstep(distance,.35,1.45) : 0
    org.update(dt,time,near)
  }
}

renderer.setAnimationLoop((now) => {
  acc = Math.min(acc + Math.max(0, (now - previous) / 1000), 0.1)
  previous = now
  while (acc + 1e-9 >= 1 / 60) { simulate(1 / 60); acc -= 1 / 60 }
  // Every visible animation uses this fixed-step clock. A faster display can
  // request the same pose twice; retain the previous canvas on those callbacks.
  if(time===lastDrawTime && !needsRedraw)return
  needsRedraw=false
  lastDrawTime=time
  bankCurrent.update(time)
  frondTime.value = uniforms.time.value = time

  renderer.setRenderTarget(target)
  renderer.render(scene, camera)
  renderer.setRenderTarget(null)
  renderer.render(surface, screenCamera)
})
