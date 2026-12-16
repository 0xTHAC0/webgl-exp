import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Model in local coordinates with the nose facing +x. Bake small markings and
// fin colours into the mesh so each animal needs only one draw call.
function animalMesh(fish) {
  const parts=[]
  function oval(x,y,z,length,width,height,angle,tint,banded=false) {
    // Sample across the body bands along the head-to-tail axis.
    const g=banded ? new T.SphereGeometry(1,12,48).rotateZ(Math.PI/2)
                   : new T.SphereGeometry(1,typeof tint==='function'?28:10,8)
    const p=g.attributes.position, colors=[]
    const color=new T.Color()
    for(let i=0;i<p.count;i++){
      const u=p.getX(i),v=p.getY(i),n=p.getZ(i)
      color.set(typeof tint==='function'?tint(u,v,n):tint)
      color.multiplyScalar(.74+.26*Math.max(0,n*.8+v*.3-u*.15))
      colors.push(color.r,color.g,color.b)
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.scale(length,width,height);g.rotateZ(angle);g.translate(x,y,z)
    parts.push(g)
  }
  if(fish){
    oval(-.23,0,.025,.12,.094,.019,0,(x)=>x<-.7?'#282338':'#ff922a')
    for(const side of [-1,1]){
      oval(.01,side*.09,.04,.097,.048,.018,-side*.54,'#ffae35')
    }
    oval(.03,0,.08,.255,.106,.09,0,(x,y)=>{
      const band=Math.min(Math.abs(x-.45-.10*y*y),Math.abs(x+.25+.15*y*y),Math.abs(x+.85))
      return band<.105?'#fff4cf':band<.235?'#231524':'#ff7620'
    },true)
    for(const side of [-1,1])oval(.204,side*.051,.135,.018,.014,.014,0,'#221b2e')
  }else{
    oval(-.02,0,.03,.247,.095,.045,0,'#ffc434')
    oval(0,0,.055,.226,.079,.061,0,(x,y)=>Math.abs(y)<.21?'#82f2ff':'#8943e7')
    for(const side of [-1,1]){
      oval(.154,side*.052,.093,.046,.012,.033,side*.48,'#ffae35')
      for(let i=0;i<4;i++){
        oval(-.12+i*.059,side*.064,.08,.036,.018,.031,-side*.62,'#ed80da')
      }
    }
  }
  const geometry=mergeGeometries(parts)
  parts.forEach(g=>g.dispose())
  const material=new T.ShaderMaterial({
    vertexColors:true,uniforms:{beat:{value:0},amplitude:{value:0}},
    vertexShader:`uniform float beat,amplitude;
      varying vec3 tint;
      void main(){
        vec3 p=position;
        float tail=1.-smoothstep(-.33,.09,p.x);
        p.y+=tail*amplitude*sin(beat+tail*1.75);
        tint=color;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`varying vec3 tint;
      void main(){gl_FragColor=vec4(tint,1.);
      #include <colorspace_fragment>
      }`
  })
  return new T.Mesh(geometry,material)
}

export function smallAnimal(scene,home,fish,phase,scale){
  const mesh=animalMesh(fish)
  mesh.scale.setScalar(scale)
  mesh.position.set(home.x,home.y,fish?.31:.085)
  scene.add(mesh)
  let clock=phase, alarm=0
  return (dt,cursor,active)=>{
    const near=active && Math.hypot(mesh.position.x-cursor.x,mesh.position.y-cursor.y)<.9
    alarm=T.MathUtils.damp(alarm,near?1:0,near?9:2,dt)
    const speed=fish?.64*(1+alarm*2.4):.15*(1-alarm*.85)
    clock+=dt*speed
    const rx=fish?.65:.25,ry=fish?.38:.18
    mesh.position.x=home.x+rx*Math.cos(clock)
    mesh.position.y=home.y+ry*Math.sin(clock*1.34)
    mesh.rotation.z=Math.atan2(ry*1.34*Math.cos(clock*1.34),-rx*Math.sin(clock))
    mesh.material.uniforms.beat.value=clock*(fish?13:6)
    mesh.material.uniforms.amplitude.value=fish?.056:.012
  }
}
