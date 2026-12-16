import * as T from 'three'
// The camera is fixed above the pool. Bake each coloured shrimp once, with a
// separate pivoting tail so the escape kick and fan still move independently.
const skins = new Map()
function bakePart(renderer, part) {
  const bounds = new T.Box3().setFromObject(part)
  const centre = bounds.getCenter(new T.Vector3())
  const size = bounds.getSize(new T.Vector3())
  const w = size.x + .016, h = size.y + .016
  const camera = new T.OrthographicCamera(-w/2,w/2,h/2,-h/2,.01,4)
  camera.position.set(centre.x,centre.y,2)
  const scene = new T.Scene()
  scene.add(part)
  const target = new T.WebGLRenderTarget(Math.ceil(w*200), Math.ceil(h*200))
  const previousTarget=renderer.getRenderTarget(), alpha=renderer.getClearAlpha()
  renderer.setClearAlpha(0)
  renderer.setRenderTarget(target)
  renderer.render(scene,camera)
  renderer.setRenderTarget(previousTarget)
  renderer.setClearAlpha(alpha)
  const material=new T.MeshBasicMaterial({
    map:target.texture,transparent:true,depthWrite:false,blending:T.CustomBlending,
    blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
  })
  const plane=new T.Mesh(new T.PlaneGeometry(w,h),material)
  plane.position.set(centre.x,centre.y,.04)
  part.traverse(child=>{if(child.isMesh && child.geometry!==sphere)child.geometry.dispose()})
  return plane
}

const sphere = new T.SphereGeometry(1, 12, 7)
const color = (tint, opacity = 1) =>
  new T.MeshBasicMaterial({
    color: tint,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
  })
// A pigmented rim reveals the carapace against both sunlit sand and deeper water.
const shellTemplate = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { shellTint: { value: new T.Color() } },
  vertexShader: `
    varying vec3 shellNormal;
    void main(){
      shellNormal=normalMatrix*normal;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec3 shellNormal;
    uniform vec3 shellTint;
    void main(){
      vec3 n=normalize(shellNormal);
      float rim=pow(1.-max(n.z,0.),.68);
      float glint=pow(max(dot(n,normalize(vec3(-.43,.57,.78))),0.),12.);
      vec3 pigment=shellTint*mix(1.,.36,rim);
      gl_FragColor=vec4(pigment+glint*vec3(.63,.55,.44),.86+.13*rim);
      #include <colorspace_fragment>
    }`
})
const stripeEdge = color('#402039', .97),
  band = color('#fff2cc', .96),
  eye = color('#262d22'),
  ivory = color('#f2f6db', 0.68),
  shadow = color('#244942', 0.32)
function ellipsoid(parent, x, y, z, sx, sy, sz, material) {
  const mesh = new T.Mesh(sphere, material)
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  parent.add(mesh)
  return mesh
}
function filament(parent, points, radius) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  parent.add(new T.Mesh(new T.TubeGeometry(curve, 7, radius, 3, false), ivory))
}
export function shrimp(renderer, scene, x, y, angle, scale, tint, checkSubmerged, worldToUv) {
  const swimmer=new T.Group(),shade=new T.Group(),abdomen=new T.Group()
  scene.add(swimmer,shade)
  swimmer.scale.setScalar(scale)
  shade.scale.setScalar(scale)
  if(!skins.has(tint)){
    const shell=shellTemplate.clone()
    shell.uniforms.shellTint.value.set(tint)
    const body=new T.Group(),tail=new T.Group()
    ellipsoid(body, 0.12, 0, 0.03, 0.213, 0.090, 0.079, shell)
    // Offset the plum underlay toward one flank so the dorsal stripe reads at pool scale.
    ellipsoid(body,.10,-.016,.101,.122,.026,.008,stripeEdge)
    ellipsoid(body,.10,0,.105,.12,.015,.009,band)
    for (const side of [-1, 1]) {
      ellipsoid(body, 0.255, side * 0.053, 0.083, 0.024, 0.021, 0.019, eye)
      filament(
        body,
        [
          [0.24, side * 0.03, 0.06],
          [0.45, side * 0.075, 0.07],
          [0.66, side * 0.16, 0.025],
          [0.79, side * 0.23, 0.02],
        ],
        0.006,
      )
    }
    for (let i = 0; i < 6; i++) {
      const r = 0.075 - i * 0.006,
        xx = -0.075 - i * 0.065,
        yy = 0.05 * (i / 5) ** 2
      ellipsoid(tail, xx, yy, 0.032, 0.061, r, r, shell)
      ellipsoid(
        tail,
        xx - 0.035,
        yy + r * .20,
        0.032 + r * .88,
        0.018,
        r * .85,
        0.01,
        band,
      )
    }
    for (const side of [-1, 0, 1]) {
      const fin = ellipsoid(
        tail,
        -0.46,
        0.052 + side * 0.032,
        0.035,
        0.073,
        0.021,
        0.012,
        ivory,
      )
      fin.rotation.z = -side * 0.38
    }
    for (const side of [-1, 1])
      for (let i = 0; i < 5; i++)
        filament(
          body,
          [
            [0.12 - i * 0.058, side * 0.034, 0.025],
            [0.15 - i * 0.058, side * 0.085, 0.012],
            [0.1 - i * 0.064, side * 0.132, 0],
          ],
          0.004,
        )
    skins.set(tint,[bakePart(renderer,body),bakePart(renderer,tail)])
    shell.dispose()
  }
  const [bodySkin,tailSkin]=skins.get(tint)
  swimmer.add(bodySkin.clone(),abdomen)
  abdomen.add(tailSkin.clone())
  ellipsoid(shade, -0.08, 0, 0, 0.37, 0.065, 0.008, shadow)
  const home = new T.Vector2(x, y),
    position = home.clone(),
    velocity = new T.Vector2(),
    heading = new T.Vector2(Math.cos(angle), Math.sin(angle))
  const escape = new T.Vector2()
  const phase = angle + x * .91 + y * .38
  let nextKick = 1.8 + Math.abs(x * .6)
  let tailBeat = 0
  let kickCount = 0
  return {
    get pos() {
      return position.clone()
    },
    update(dt, t, cursor, active, flow) {
      escape.copy(position).sub(cursor)
      const startled = active && escape.lengthSq() < 1.65 ** 2
      if (t >= nextKick || (startled && tailBeat < .08)) {
        if (startled) {
          if (escape.lengthSq() < .0001) escape.copy(heading).negate()
          velocity.addScaledVector(escape.normalize(), 2.2)
        } else {
          const bearing = phase + kickCount * 2.39996 + .47 * Math.sin(t * .41)
          velocity.x += Math.cos(bearing) * .78
          velocity.y += Math.sin(bearing) * .78
        }
        tailBeat = 1
        nextKick = t + 2.8 + 1.2 * Math.sin(phase + ++kickCount)
      }
      tailBeat *= Math.exp(-dt * 4.1)
      velocity.x += (home.x + Math.sin(t * .31 + phase) * .58 - position.x) * dt * .66
      velocity.y += (home.y + Math.cos(t * .24 + phase) * .39 - position.y) * dt * .66
      // Shore avoidance
      if (checkSubmerged && worldToUv) {
        const uv = worldToUv(position.x, position.y)
        const D = 0.025
        const dirs = [
          [D, 0, -1, 0],
          [0, D, 0, -1],
          [-D, 0, 1, 0],
          [0, -D, 0, 1],
        ]
        for (const [du, dv, fx, fy] of dirs) {
          if (!checkSubmerged(uv.u + du, uv.v + dv)) {
            velocity.x += fx * 0.4 * dt
            velocity.y += fy * 0.4 * dt
          }
        }
      }
      velocity.x += flow.cx * dt * 1.5
      velocity.y += flow.cy * dt * 1.5
      velocity.multiplyScalar(Math.exp(-dt * 1.8))
      position.addScaledVector(velocity, dt)
      const next = worldToUv(position.x, position.y)
      if (!checkSubmerged(next.u, next.v)) {
        position.addScaledVector(velocity, -dt)
        velocity.multiplyScalar(-0.25)
      }
      if (velocity.length() > 0.09)
        heading.lerp(velocity.clone().normalize(), 1 - Math.exp(-dt * 3))
      swimmer.position.set(position.x, position.y, 0.25)
      swimmer.rotation.z = Math.atan2(heading.y, heading.x)
      abdomen.rotation.z =
        tailBeat * .64 + Math.sin(t * 4 + phase) *
        (0.045 + Math.min(0.32, velocity.length() * 0.18))
      shade.position.set(position.x - 0.09, position.y - 0.15, 0.05)
      shade.rotation.z = swimmer.rotation.z
    },
  }
}
