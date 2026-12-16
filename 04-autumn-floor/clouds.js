// A seamless cloud mask projected onto the orthographic scene. The soft edge
// and the smaller scallops share a velocity so each shadow keeps its shape.
import * as T from 'three'

export function addCloudShadows(scene,width,height,random){
  const sky=new T.HemisphereLight(0xfff2ce,0x486746,1.5)
  const sun=new T.DirectionalLight(0xffe4ad,2.6)
  sun.name='Sunlight'
  sun.position.set(-4,5,7)
  const moon=new T.DirectionalLight(0xc6ddff,0)
  moon.name='Moonlight'
  moon.position.set(5,2,6)
  scene.add(sky,sun,moon)

  const resolution=128
  const pixels=new Uint8Array(resolution*resolution)
  const layers=[4,8,16].map(n=>({
    n, values:Float32Array.from({length:n*n},()=>random())
  }))
  function noise({n,values},u,v){
    const x=u*n,y=v*n,i=Math.floor(x),j=Math.floor(y)
    const tx=T.MathUtils.smootherstep(x-i,0,1),ty=T.MathUtils.smootherstep(y-j,0,1)
    const sample=(a,b)=>values[(b%n)*n+a%n]
    return T.MathUtils.lerp(T.MathUtils.lerp(sample(i,j),sample(i+1,j),tx),
      T.MathUtils.lerp(sample(i,j+1),sample(i+1,j+1),tx),ty)
  }
  for(let y=0;y<resolution;y++)for(let x=0;x<resolution;x++){
    const u=x/resolution,v=y/resolution
    pixels[y*resolution+x]=255*(.66*noise(layers[0],u,v)+.25*noise(layers[1],u,v)+.09*noise(layers[2],u,v))
  }
  const map=new T.DataTexture(pixels,resolution,resolution,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const offset=new T.Vector2(.21,.38)
  const material=new T.ShaderMaterial({
    uniforms:{cloudMask:{value:map},offset:{value:offset},night:{value:0}},
    transparent:true,premultipliedAlpha:true,blending:T.MultiplyBlending,depthWrite:false,depthTest:false,
    vertexShader:`varying vec2 field;
      void main(){
        field=position.xy/24.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec2 field;
      uniform sampler2D cloudMask;
      uniform vec2 offset;
      uniform float night;
      void main(){
        float shade=smoothstep(.34,.67,texture2D(cloudMask,field-offset).r);
        vec3 daylight=mix(vec3(1.,.99,.95),vec3(.72,.79,.86),shade);
        vec3 moonlight=mix(vec3(.43,.55,.73),vec3(.20,.28,.42),shade);
        gl_FragColor=vec4(mix(daylight,moonlight,night),1.);
      }`
  })
  const projection=new T.Mesh(new T.PlaneGeometry(width,height),material)
  projection.name='Cloud shadows'
  projection.renderOrder=10
  scene.add(projection)
  // Match the repeat wrapping and linear texel filtering of the projected mask.
  function gapAt(x,y){
    const u=(x/24-offset.x)*resolution-.5, v=(y/24-offset.y)*resolution-.5
    const i=Math.floor(u), j=Math.floor(v), wrap=resolution-1
    const sample=(a,b)=>pixels[(b&wrap)*resolution+(a&wrap)]
    const lower=T.MathUtils.lerp(sample(i,j),sample(i+1,j),u-i)
    const upper=T.MathUtils.lerp(sample(i,j+1),sample(i+1,j+1),u-i)
    return 1-T.MathUtils.smoothstep(T.MathUtils.lerp(lower,upper,v-j)/255,.34,.67)
  }
  function drift(dt,night){
    sun.intensity=2.6*(1-night)
    moon.intensity=1.65*night
    sky.intensity=1.5-.65*night
    material.uniforms.night.value=night
    offset.x=(offset.x+.010*dt)%1
    offset.y=(offset.y+.0035*dt)%1
  }
  return {drift,gapAt}
}
