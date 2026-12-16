import * as T from 'three'

// A shared round-ended tube provides the silhouette for every polyp.
// Colony-local offsets, lean and pigment are supplied per instance.
export function createCoral(colonies, random, waterField, clock, poolSize, bankCurrent) {
  // From the overhead camera each stem is only a few pixels wide. A strip
  // spans its projected cross-section; the fragment shader rounds its surface.
  const geometry=new T.InstancedBufferGeometry()
  const vertices=[],indices=[]
  const rings=[[0,.65],[.42,1],[.79,.90],[.92,.79],[.98,.52],[1,.12]]
  for(const [i,[t,radius]] of rings.entries()){
    vertices.push(-1,t,radius,1,t,radius)
    if(i){const k=2*i-2;indices.push(k,k+1,k+2,k+1,k+3,k+2)}
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setIndex(indices)
  const roots = [], forms = [], pigments = []
  for (const {x, y, spread, count, color, direction} of colonies) {
    const tint = new T.Color(color)
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996 + random() * .2
      const r = Math.sqrt((i + random()) / count)
      const edge = spread * r * (1 + .16 * Math.sin(3*a + direction))
      const dx = edge * Math.cos(a), dy = edge * Math.sin(a) * .66
      roots.push(x + dx, y + dy, .14)
      const lean = direction + .68*Math.sin(a - direction) + .62*(random()-.5)
      forms.push(.033 + .028*random(), .37 + .37*random() + .12*(1-r), lean, random()*6.28)
      const shade = .66 + .47*random()
      pigments.push(tint.r*shade, tint.g*shade, tint.b*shade)
    }
  }
  for (const [name, values, size] of [['root',roots,3], ['form',forms,4], ['pigment',pigments,3]]) {
    geometry.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(values),size))
  }
  geometry.instanceCount = roots.length / 3

  const bends=new T.InstancedBufferAttribute(new Float32Array(geometry.instanceCount*2),2)
  bends.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('bankBend',bends)
  const upload=()=>{bends.needsUpdate=true}
  for(let i=0;i<geometry.instanceCount;i++){
    bankCurrent.bind(roots[i*3],roots[i*3+1],.22,(x,y)=>bends.setXY(i,x,y),upload)
  }

  const material = new T.ShaderMaterial({
    uniforms: { field:{value:waterField}, clock, poolSize:{value:poolSize} },
    vertexShader: `
      attribute vec3 root,pigment;
      attribute vec4 form;
      uniform sampler2D field;
      uniform vec2 poolSize;
      uniform float clock;
      attribute vec2 bankBend;
      varying vec3 tissue;
      varying float crossSection;
      void main(){
        float t=position.y;
        vec2 axis=vec2(cos(form.z),sin(form.z));
        vec2 side=vec2(-axis.y,axis.x);
        vec2 flow=(texture2D(field,.5+root.xy/poolSize).gb*255.-128.)/80.;
        float sway=sin(clock*1.13+dot(root.xy,vec2(1.4,.8))+t*1.9+form.w*.23);
        float bend=.58*t*t+.10*sin(t*3.14159);
        vec2 centre=root.xy+axis*(form.y*bend)+side*(form.y*.16*t*t*sway)+flow*.25*t*t;
        centre+=t*t*bankBend*.24;
        crossSection=position.x;
        vec2 xy=centre+form.x*(side*position.x*position.z+axis*(t-.5));
        vec3 point=vec3(xy,root.z+form.y*t);
        float diffuse=.78+.16*dot(side,vec2(-.74,.67))*position.x;
        float pearl=smoothstep(.79,1.,t)*.84;
        tissue=mix(pigment*(.48+.68*t),mix(pigment,vec3(.95,.91,.98),.78),pearl)*diffuse;
        // Use the fixed per-stem phase to keep the same sparse group of pearl tips.
        float litTip=smoothstep(5.55,5.90,form.w)*smoothstep(.90,.985,t);
        tissue+=vec3(.25,.235,.20)*litTip*length(bankBend);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`,
    fragmentShader: `varying vec3 tissue;
      varying float crossSection;
      void main(){gl_FragColor=vec4(tissue*(.70+.35*sqrt(max(0.,1.-crossSection*crossSection))),1.);
      #include <colorspace_fragment>
      }`,
    side:T.DoubleSide,
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.frustumCulled=false
  return mesh
}
