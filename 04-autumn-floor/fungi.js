// Stylized forest fungi. Each colony reuses two fruiting bodies: a mature
// parent and a pin growing where the leading spore from its flush settles.
import * as T from 'three'
import { advectSpore } from './wind.js'

const tau=Math.PI*2
const smooth=T.MathUtils.smoothstep
const forms=[
  {name:'Scarlet parasol',cap:'#e73c28',rim:'#fd7751',gill:'#ffd7a8',stem:'#edceaa',height:.20,spots:true},
  {name:'Jade bell',cap:'#239c93',rim:'#8edbc0',gill:'#a2ffc6',stem:'#a1cfab',height:.34,glow:true},
  {name:'Honey chanterelle',cap:'#bb7218',rim:'#ffc95d',gill:'#edab40',stem:'#e9b753',height:.16,fluted:true},
  {name:'Rose fan',cap:'#d07765',rim:'#ffaf8c',gill:'#ffc0aa',stem:'#dfb99e',height:.13,fan:true},
]

const profile=[[.01,-.05],[.44,-.062],[.83,-.035],[1,0],[.97,.033],
    [.83,.10],[.60,.18],[.34,.225],[.01,.24]]

function capGeometry(form){
  // Start at the underside, turn at the lip, then close across the crown.
  const vertices=[],colors=[],indices=[]
  const dark=new T.Color(form.cap),light=new T.Color(form.rim),gill=new T.Color(form.gill)
  const pigment=new T.Color()
  for(let ring=0;ring<profile.length;ring++){
    for(let j=0;j<=96;j++){
      const a=tau*j/96,[r,z]=profile[ring]
      const ribs=Math.cos(a*24+.42*Math.sin(a*3))
      const wave=Math.sin(5*a+.45)+.38*Math.cos(9*a)
      const radius=.27*r*(1+(form.fluted?.10:.027)*wave)
      const x=radius*Math.cos(a),y=radius*Math.sin(a)*(form.fan?.67:1)
      let h=z*form.height/.24+r*r*wave*(form.fluted?.022:.006)
      if(ring<3) h+=.012*r*ribs
      if(form.fluted) h-=.17*(1-r)
      vertices.push(x,y,h)
      if(ring<3) pigment.copy(gill).multiplyScalar(.68+.32*ribs)
      else pigment.copy(dark).lerp(light,r*r*.85).multiplyScalar(.91+(form.fan?.26:.09)*ribs*r)
      colors.push(pigment.r,pigment.g,pigment.b)
      if(ring && j){
        const i=ring*97+j
        indices.push(i-98,i-97,i,i-98,i,i-1)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(indices);g.computeVertexNormals()
  return g
}

function glowTexture(){
  const c=document.createElement('canvas')
  c.width=c.height=64
  const g=c.getContext('2d'),r=g.createRadialGradient(32,32,0,32,32,32)
  for(const [stop,alpha] of [[0,1],[.10,.92],[.23,.43],[.53,.12],[1,0]])
    r.addColorStop(stop,'rgba(255,255,255,'+alpha+')')
  g.fillStyle=r;g.fillRect(0,0,64,64)
  return new T.CanvasTexture(c)
}

export function spawnForestLife(scene,W,H,random,gapAt,mossTips){
  const haloMap=glowTexture(), colonies=[], fireflies=[]
  const patchGeometry=new T.PlaneGeometry(.96,.96)
  function landingPatch(){
    const material=new T.ShaderMaterial({
      uniforms:{tips:{value:mossTips},bedSize:{value:new T.Vector2(W,H)},strength:{value:0}},
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:`uniform vec2 bedSize;
        varying vec2 bedUv,patchUv;
        void main(){
          vec4 world=modelMatrix*vec4(position,1.);
          bedUv=.5+world.xy/bedSize;
          patchUv=uv*2.-1.;
          gl_Position=projectionMatrix*viewMatrix*world;
        }`,
      fragmentShader:`uniform sampler2D tips;
        uniform float strength;
        varying vec2 bedUv,patchUv;
        void main(){
          vec4 moss=texture2D(tips,bedUv);
          float tuft=moss.a*smoothstep(.02,.22,moss.g);
          float falloff=1.-smoothstep(.03,1.,length(patchUv));
          gl_FragColor=vec4(.39,.88,.58,strength*falloff*falloff*(.18+.82*tuft));
        }`
    })
    const patch=new T.Mesh(patchGeometry,material)
    patch.name='Spore landing on moss'
    patch.visible=false
    scene.add(patch)
    return patch
  }
  function lightMoss(patch,site,elapsed,growth,night,time){
    const wasVisible=patch.visible
    const strength=smooth(elapsed,0,.18)*(1-growth)*(.16+.74*night)
    patch.visible=strength>.002
    patch.material.uniforms.strength.value=strength
    patch.position.set(site.x,site.y,-.009)
    if(!wasVisible && patch.visible && night>.35){
      let nearest=null, distance=Infinity
      for(const insect of fireflies){
        if(insect.visit || !insect.fly.visible)continue
        const p=insect.fly.position, d=Math.hypot(p.x-site.x,p.y-site.y)
        if(d<distance){nearest=insect;distance=d}
      }
      if(nearest){
        const p=nearest.fly.position
        nearest.visit={patch,start:time,angle:Math.atan2(p.y-site.y,p.x-site.x),release:null}
      }
    }
  }
  const layouts=[[.415,.53,0,1],[.75,.30,1,.92],[.69,.09,2,.95],[.29,.68,3,1.02],
    [.54,.55,1,.82],[.39,.50,0,.62],[.79,.32,1,.57],[.33,.72,3,.68],[.72,.13,2,.60]]
  const assets=forms.map(f=>({
    cap:capGeometry(f),
    stem:new T.MeshStandardMaterial({color:f.stem,roughness:.65})
  }))
  const stalk=new T.LatheGeometry([new T.Vector2(.059,0),new T.Vector2(.045,.07),
    new T.Vector2(.027,.21),new T.Vector2(.034,.34)],12)
  const wart=new T.SphereGeometry(1,8,5), ivory=new T.MeshStandardMaterial({color:0xffedd0})
  function fruit(f,asset){
    const group=new T.Group(), stem=new T.Mesh(stalk,asset.stem)
    stem.rotation.x=Math.PI/2
    group.add(stem)
    const cap=new T.Mesh(asset.cap,new T.MeshPhysicalMaterial({vertexColors:true,side:T.DoubleSide,
      roughness:f.glow?.26:.65,clearcoat:.0001,clearcoatRoughness:.22}))
    cap.position.z=.34
    group.userData.cap=cap
    group.add(cap)
    if(f.spots) for(let j=0;j<13;j++){
      const a=j*2.4, r=.89*Math.sqrt((j+.5)/13), d=.27*r
      const spot=new T.Mesh(wart,ivory)
      const top=profile.slice(3)
      const outer=top.findIndex((p,k)=>k<top.length-1 && r>=top[k+1][0])
      const [r0,h0]=top[outer],[r1,h1]=top[outer+1]
      const surface=T.MathUtils.lerp(h0,h1,(r-r0)/(r1-r0))*f.height/.24
      spot.position.set(d*Math.cos(a),d*Math.sin(a),surface+.008)
      spot.scale.set(.022+.006*Math.sin(a),.022,.012)
      cap.add(spot)
    }
    if(f.glow){
      // The luminous gills and their halo sit above the night lighting pass.
      const rim=new T.Mesh(asset.cap,new T.MeshBasicMaterial({color:0x8affbc,
        vertexColors:true,side:T.DoubleSide,transparent:true,opacity:0,
        blending:T.AdditiveBlending,depthWrite:false}))
      rim.renderOrder=11;cap.add(rim)
      const halo=new T.Sprite(new T.SpriteMaterial({map:haloMap,color:0x76efb2,
        transparent:true,blending:T.AdditiveBlending,depthWrite:false}))
      halo.position.set(0,0,.34);halo.scale.setScalar(1.16);halo.renderOrder=12
      group.add(halo);group.userData.lights=[rim.material,halo.material]
    }
    group.name=f.name
    scene.add(group)
    return group
  }
  for(const [u,v,type,size] of layouts){
    colonies.push({x:(u-.5)*W,y:(.5-v)*H,size,seed:random()*tau,
      offset:.18+.53*random(),period:22+random()*9,
      bodies:[fruit(forms[type],assets[type]),fruit(forms[type],assets[type])]})
  }
  const capOwners=new Map()
  const capTargets=[]
  for(const [i,c] of colonies.entries()){
    const form=layouts[i][2]
    c.naturalPatch=landingPatch()
    c.hoverPatch=landingPatch()
    c.sprout=fruit(forms[form],assets[form])
    c.sprout.visible=false
    c.puffStart=-Infinity
    for(const body of [...c.bodies,c.sprout]){
      const cap=body.userData.cap
      capOwners.set(cap,c)
      capTargets.push(cap)
    }
  }
  const ray=new T.Raycaster(),rayOrigin=new T.Vector3(),down=new T.Vector3(0,0,-1)
  let previousCap=null
  function site(c,generation){
    const a=c.seed+generation*2.39996
    return {x:c.x+.52*Math.cos(a),y:c.y+.43*Math.sin(a)}
  }
  const perFlush=11
  const sporePositions=new Float32Array(colonies.length*perFlush*2*3)
  const spores=new T.BufferGeometry()
  const points=new T.BufferAttribute(sporePositions,3).setUsage(T.DynamicDrawUsage)
  spores.setAttribute('position',points)
  const colors=new T.BufferAttribute(new Float32Array(sporePositions.length),3).setUsage(T.DynamicDrawUsage)
  spores.setAttribute('color',colors)
  const amber=new T.Color(0xffd49b),silver=new T.Color(0xdff5ff),tint=new T.Color()
  const guideGold=new T.Color(0xffedaa)
  const dust=new T.Points(spores,new T.PointsMaterial({map:haloMap,vertexColors:true,size:3.5,
    sizeAttenuation:false,transparent:true,opacity:.86,depthWrite:false}))
  dust.name='Drifting spores';dust.frustumCulled=false;scene.add(dust)
  for(const c of colonies){
    const tracer=new T.Sprite(new T.SpriteMaterial({map:haloMap,color:0xffedaa,
      transparent:true,depthWrite:false}))
    tracer.name='Windborne spore';tracer.visible=false;tracer.renderOrder=12
    scene.add(tracer);c.tracer=tracer
  }

  function brushCaps(pointer,t){
    let cap=null
    if(pointer){
      ray.set(rayOrigin.set(pointer.wx,pointer.wy,8),down)
      cap=ray.intersectObjects(capTargets,false).find(hit=>hit.object.parent.visible)?.object
    }
    if(cap && cap!==previousCap){
      const c=capOwners.get(cap)
      if(t-c.puffStart>12){
        cap.getWorldPosition(c.tracer.position)
        c.tracer.position.z+=.08
        c.puffStart=t
      }
    }
    previousCap=cap
  }

  for(let i=0;i<16;i++){
    const fly=new T.Sprite(new T.SpriteMaterial({map:haloMap,color:i%3?0xf6e674:0xc6ff93,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
    fly.name='Firefly';fly.renderOrder=12;scene.add(fly)
    fireflies.push({fly,x:(random()-.5)*W*.86,y:(random()-.5)*H*.80,phase:random()*tau,rate:.65+random()*.55})
  }
  return function updateLife(t,night,pointer,dt){
    brushCaps(pointer,t)
    let count=0
    for(const c of colonies){
      const clock=t/c.period+c.offset, generation=Math.floor(clock), age=clock-generation
      const from=site(c,generation),to=site(c,generation+1)
      lightMoss(c.naturalPatch,to,(age-.81)*c.period,smooth(age,.81,1),night,t)
      for(let k=0;k<2;k++){
        const body=c.bodies[(generation+k)%2],p=k?to:from
        // A pin appears at landing (.81), then continues across the generation boundary.
        const size=k?.33*smooth(age,.81,1):(.33+.67*smooth(age,0,.35))*(1-smooth(age,.80,.995))
        body.visible=size>.012
        body.position.set(p.x,p.y,.01)
        body.scale.setScalar(size*c.size)
        body.rotation.z=c.seed+(generation+k)*.63
        const lights=body.userData.lights
        if(lights){lights[0].opacity=.67*night;lights[1].opacity=.49*night}
      }
      for(let j=0;j<perFlush;j++){
        const flight=(age-.62-j*.003)/.19
        if(flight<0 || flight>1)continue
        const spread=j===0?0:.20*Math.sin(j*2.4)
        const arc=Math.sin(Math.PI*flight)
        points.setXYZ(count++,T.MathUtils.lerp(from.x,to.x+spread,flight)+arc*.16*Math.sin(c.seed+j+flight*4),
          T.MathUtils.lerp(from.y,to.y+spread*.8,flight)+arc*(.17+spread),.015+(1-flight)*.36+arc*.25)
      }
    }
    for(const c of colonies){
      const age=t-c.puffStart, flight=2.8
      if(age>12)continue
      const tracer=c.tracer, p=tracer.position
      if(age<flight){
        if(age>0) advectSpore(p,t,Math.min(dt,age))
        const u=age/flight, arc=Math.sin(Math.PI*u)
        p.z=.035+.41*(1-u)+.24*arc
        tracer.visible=true
        const gleam=night*(.28+.72*gapAt(p.x,p.y))*(.6+.4*Math.cos(age*5+c.seed))
        tracer.material.color.copy(guideGold).lerp(silver,night*.82+gleam*.18)
        tracer.scale.setScalar(.13+.025*Math.sin(age*7)+.10*gleam)
        tracer.material.opacity=.93
        for(let j=1;j<perFlush;j++){
          const a=c.seed+j*2.4
          const spread=(.045+.022*j)*Math.min(1,age*3)
          points.setXYZ(count++,p.x+spread*Math.cos(a)-u*.025*j,
            p.y+spread*Math.sin(a+age*.5),p.z+arc*.06*Math.sin(a))
        }
      }else{
        // The tracked particle's final XY is also the base of the new stem.
        const growth=smooth(age,flight,flight+2)
        lightMoss(c.hoverPatch,p,age-flight,growth,night,t)
        const size=c.size*.82*growth*(1-smooth(age,9,11.8))
        c.sprout.visible=size>.008
        c.sprout.position.set(p.x,p.y,.01)
        c.sprout.scale.setScalar(size)
        const lights=c.sprout.userData.lights
        if(lights){lights[0].opacity=.67*night;lights[1].opacity=.49*night}
        tracer.visible=age<flight+.7
        tracer.material.opacity=1-smooth(age,flight,flight+.7)
      }
    }
    for(const cap of capTargets){
      const body=cap.parent
      if(body.visible) cap.material.clearcoat=.0001+.9999*night*gapAt(body.position.x,body.position.y)
    }
    for(let i=0;i<count;i++){
      const x=points.getX(i),y=points.getY(i)
      const glint=night*gapAt(x,y)*(.5+.5*Math.sin(t*4+x*19+y*11))
      tint.copy(amber).lerp(silver,night*.62+glint*.38).multiplyScalar(1+glint*1.8)
      colors.setXYZ(i,tint.r,tint.g,tint.b)
    }
    dust.material.size=3.5+night*1.8
    spores.setDrawRange(0,count);points.needsUpdate=true;colors.needsUpdate=true
    for(const insect of fireflies){
      const {fly,x,y,phase,rate,visit}=insect
      fly.visible=night>.015
      if(!fly.visible){insect.visit=null;continue}
      const a=t*rate
      fly.position.set(x+.55*Math.sin(a*.63+phase)+.16*Math.sin(a*1.42),
        y+.34*Math.sin(a*.81+phase)+.18*Math.cos(a*.38),.62+.12*Math.sin(a))
      let attraction=0
      if(visit){
        const age=t-visit.start
        const glow=visit.patch.material.uniforms.strength.value
        if(visit.release===null && age>.6 && glow<.20)visit.release=t
        const departure=visit.release===null?0:smooth(t,visit.release,visit.release+1.15)
        attraction=smooth(age,0,.72)*(1-departure)
        const angle=visit.angle+Math.min(1.4,Math.max(0,age-.63))*4.7
        const p=fly.position, center=visit.patch.position
        p.x+=attraction*(center.x+.34*Math.cos(angle)-p.x)
        p.y+=attraction*(center.y+.27*Math.sin(angle)-p.y)
        p.z+=attraction*(.52+.05*Math.sin(angle)-p.z)
        if(departure===1)insect.visit=null
      }
      const pulse=(.5+.5*Math.sin(a*2.7+phase))**3
      fly.material.opacity=night*(.07+.93*pulse+.30*attraction*(1-pulse))
      fly.scale.setScalar(.14+.20*pulse)
    }
  }
}
