// Low woodland plants. Each patch shares one mesh, including its stems and blooms.
import * as T from 'three'
import { windGLSL, windTime, windStrength } from './wind.js'

export function plantUnderstory(scene, random, width, height, scatter, canopyLight) {
  const patches = []
  const grassSprings = []
  const tau = Math.PI * 2
  const color = new T.Color()
  const brush={value:new T.Vector2()}, brushWeight={value:0}
  function plant(u, v, kind, scale, petals, crowns) {
    const positions = [], colors = [], growth = [], indices = []
    const bladeProfiles=[], stalks=[]
    let stalkX=0, stalkY=0
    function vertex(x,y,z,pigment,flex,openX=0,openY=0,light=1) {
      if(!crowns){
        const along=T.MathUtils.clamp(flex/.65,0,1)
        const height=Math.hypot(stalkX,stalkY)
        z+=height*.48*along
        stalks.push(stalkX,stalkY,along)
      }
      positions.push(x,y,z)
      color.set(pigment).multiplyScalar(light)
      colors.push(color.r,color.g,color.b)
      growth.push(flex,openX,openY)
      return positions.length/3-1
    }
    // Two faces meet at a raised midrib. Narrow strips also serve as stems.
    function blade(x,y,z,a,len,w,curl,tones,startFlex,endFlex,bloom=false) {
      const first = positions.length/3
      const grass=kind==='grass'
      const height=grass ? len*.40 : 0
      const segments=grass?4:6
      for(let j=0;j<=segments;j++){
        const t=j/segments, angle=a+curl*t, dx=len*t*Math.cos(angle), dy=len*t*Math.sin(angle)
        // A twisted ribbon exposes a broad face near the base and a narrow tip.
        const twist=grass ? .75*Math.sin(a+3*t) : 0
        const broadLeaf=!grass && !bloom && w>.025
        const breadth=w*(.035+Math.pow(Math.sin(Math.PI*t),bloom?.54:.78))
          *(broadLeaf?1+.11*Math.sin(15*t+a):1)
        const light=grass ? .50+.60*t : bloom ? .70+.41*t : .62+.42*t
        const cup=bloom?.018*t*t : broadLeaf?.018*Math.sin(Math.PI*t):0
        for(let side=-1;side<=1;side++){
          const face=breadth*Math.cos(twist)
          const px=dx-side*face*Math.sin(angle), py=dy+side*face*Math.cos(angle)
          // Store the centerline from the root. Elongation preserves the ribbon width.
          if(grass) bladeProfiles.push(dx,dy,height*t*(1.65-.95*t),height)
          vertex(x+px,y+py,z+cup+side*breadth*Math.sin(twist)+height*t*(1.65-.95*t)+.009*t+(1-Math.abs(side))*.005,tones[side+1],
            T.MathUtils.lerp(startFlex,endFlex,t),bloom?px:0,bloom?py:0,light)
        }
        if(j>0) for(let k=0;k<2;k++){
          const i=first+3*(j-1)+k
          indices.push(i,i+3,i+1,i+1,i+3,i+4)
        }
      }
    }
    const greens=['#3c5126','#809143','#566d31']
    if(kind==='grass'){
      const lean=random()*tau
      for(let j=0;j<32;j++){
        const a=random()*tau, radius=.19*Math.sqrt(random())
        const fresh=random()>.55
        const length=.23+.44*random(), breadth=.026+.029*random(), curl=(random()-.5)*.95
        const x=radius*Math.cos(a), y=radius*Math.sin(a)
        if(j%2===1) continue
        const heading=a+.58*Math.sin(lean-a)
        const tall=length>.52
        const tone=tall && fresh ? ['#406237','#96aa63','#688951'] : fresh?['#36582f','#879e57','#598043']:greens
        // Overlapping fans share a crown. Short blades fill the shaded interior.
        blade(x,y,.001+j*.0002,heading,length*(tall?1.38:1),breadth*(tall?.82:1),curl+(tall?.22:0),tone,0,1)
        blade(x*.76,y*.76,.003+j*.0002,heading+.52,length*.78,breadth*1.15,curl+.36,
          ['#354927','#748344','#4e632e'],0,.80)
        blade(x*.48,y*.48,.005+j*.0002,heading-.62,length*.56,breadth*.90,curl-.42,
          ['#43582d','#8c9b4b','#617738'],0,.68)
      }
    } else {
      const shoots=4+Math.floor(random()*5)
      for(let j=0;j<shoots;j++){
        const a=j*2.4+random()*.55, len=.18+random()*.55
        const dx=len*Math.cos(a), dy=len*Math.sin(a)
        stalkX=dx; stalkY=dy
        const z=.002+j*.0009
        blade(0,0,z,a,len,.012,0,['#424c28','#69783d','#515834'],0,.65)
        for(let k=1;k<=4;k++){
          const t=k/5, side=k%2?1:-1
          blade(dx*t,dy*t,z+.004,a+side*(.65+random()*.43),(.17+.09*random())*(1.2-.35*t),
             .036,side*.23,greens,t*.65,t*.65)
        }
        const n=petals.count, rotation=random()*tau, petalSize=.080+.042*random()
        for(let k=0;k<n;k++)
          blade(dx,dy,z+.016,rotation+k*tau/n,petalSize,petalSize*(n===7?.29:.47),.13,petals.colors,.65,.65,true)
        const center=vertex(dx,dy,z+.034,'#eebb54',.65)
        for(let k=0;k<=8;k++){
          const a=k*tau/8
          const edge=vertex(dx+.021*Math.cos(a),dy+.021*Math.sin(a),z+.032,'#ad792c',.65)
          if(k) indices.push(center,edge-1,edge)
        }
      }
    }
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geometry.setAttribute('growth',new T.Float32BufferAttribute(growth,3))
    if(!crowns) geometry.setAttribute('stalk',new T.Float32BufferAttribute(stalks,3))
    if(crowns) geometry.setAttribute('bladeProfile',new T.Float32BufferAttribute(bladeProfiles,4))
    geometry.setIndex(indices)
    const bend={value:new T.Vector2()}, unfurl={value:0}
    const response = kind==='grass' ? [0,1.45,.43]
      : [1.85,1.75,.54]
    const gustResponse={value:new T.Vector3(...response)}
    const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{bend,unfurl,windTime,windStrength,gustResponse,brush,brushWeight,canopyLight})
      shader.vertexShader=windGLSL+'\nuniform sampler2D canopyLight;\n#ifdef USE_INSTANCING\nattribute vec4 passage;\n#endif\nattribute vec4 bladeProfile; attribute vec3 growth, stalk; uniform vec2 bend, brush; uniform float unfurl, brushWeight;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>',`
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 root=(modelMatrix*instanceMatrix[3]).xy;
          float vigor=smoothstep(.08,.36,bladeProfile.w);
          float season=clamp(windTime/mix(42.,58.,vigor),0.,1.);
          float extra=mix(.45,.70,vigor)*season*(2.-season);
          transformed.xyz+=bladeProfile.xyz*extra;
          // Split blades on opposite sides of the beetle's track, with fixed roots.
          float side=passage.z+dot(transformed.xy,passage.xy)*instanceMatrix[0].x;
          float contact=1.-smoothstep(.08,.38,abs(side));
          transformed.xy += passage.xy*clamp(side/.07,-1.,1.)*contact
                            *passage.w*growth.x*growth.x*.34;
          vec2 away=root-brush;
          float proximity=brushWeight*(1.-smoothstep(.10,1.1,length(away)));
          transformed.xy += growth.x*growth.x*proximity*.26*away/max(.18,length(away));
          float exposure=smoothstep(.07,.34,bladeProfile.w*(1.+extra)*instanceMatrix[0].x);
          transformed.xy += windAtTip(root,transformed.xy,growth.x,.42*exposure-.12)*mix(.75,1.23,exposure);
        #else
          float height=length(stalk.xy);
          float phase=dot(stalk.xy,vec2(7.1,3.8));
          vec2 force=windAtTip(modelMatrix[3].xy,stalk.xy,1.,height*.22);
          float leverage=height*stalk.z*stalk.z;
          transformed.xy+=force*leverage;
          transformed.z-=length(force)*leverage*.25;
          // Tilt the whole flower head together, then flutter the petals about their bases.
          float nod=dot(growth.yz,force);
          transformed.z-=nod*1.35;
          transformed.xy-=force*nod*.85;
          vec2 head=(modelMatrix*vec4(stalk.xy,0.,1.)).xy;
          float nearHead=brushWeight*(1.-smoothstep(.12,.95,length(head-brush)));
          float flutter=nearHead*sin(windTime*13.+phase+dot(growth.yz,vec2(24.,-16.)));
          transformed.xy+=vec2(-growth.z,growth.y)*flutter*.25;
          transformed.z+=length(growth.yz)*flutter*.36;
        #endif
        transformed.xy += bend*growth.x*growth.x + position.xy*growth.x*unfurl*.20;
        transformed.xy += growth.yz*unfurl*.65;
        #ifdef USE_INSTANCING
          vec2 world=(modelMatrix*instanceMatrix*vec4(position,1.)).xy;
        #else
          vec2 world=(modelMatrix*vec4(position,1.)).xy;
        #endif
        float sun=texture2D(canopyLight,.5+world/vec2(${width},${height})).r;
        vColor.rgb*=mix(vec3(.63,.80,.93),vec3(1.45,1.24,.94),sun);

        `)
    }
    if(crowns){
      const stand=new T.InstancedMesh(geometry,material,crowns.length)
      const transform=new T.Matrix4()
      crowns.forEach(({x,y,size},i)=>{
        transform.makeScale(size,size,size).setPosition(x,y,.017)
        stand.setMatrixAt(i,transform)
      })
      const passage=new T.InstancedBufferAttribute(new Float32Array(crowns.length*4),4)
      passage.setUsage(T.DynamicDrawUsage)
      geometry.setAttribute('passage',passage)
      grassSprings.push({crowns,passage,velocity:new Float32Array(crowns.length),active:false})
      scene.add(stand)
      return
    }
    const mesh=new T.Mesh(geometry,material)
    mesh.position.set((u-.5)*width,(.5-v)*height,.017)
    mesh.scale.set(scale,scale,1)
    scene.add(mesh)
    patches.push({mesh,bend,unfurl})
  }
  // Small, separate tussocks give each beetle nearby cover in the open moss.
  const stands=[
    [.29,.32,.89],[.64,.34,.94],[.57,.72,.88],[.15,.77,.75],[.82,.58,.79]
  ].map(([u,v,size])=>{
    const x=(u-.5)*width, y=(.5-v)*height
    const crowns=[{x,y,size}]
    for(let j=0;j<3;j++){
      const a=j*tau/3+scatter()*.62
      const r=(.22+.16*scatter())*size
      crowns.push({x:x+r*Math.cos(a),y:y+r*Math.sin(a),size:size*(.63+.19*scatter())})
    }
    return crowns
  })
  for(const crowns of stands) plant(0,0,'grass',1,null,crowns)
  const cream={count:7,colors:['#c5a77e','#fff3cd','#e8d3a5']}
  const lilac={count:5,colors:['#9976a4','#f2d2f4','#c49bd6']}
  const gold={count:5,colors:['#cf852d','#ffda75','#efa646']}
  const rose={count:5,colors:['#ac6671','#ffc7bc','#de9290']}
  const flowerBeds=[
    [.25,.41,.88,cream],[.62,.70,.87,lilac],[.86,.24,.77,cream],[.22,.85,.72,lilac],
    [.105,.61,.99,gold],[.14,.637,.67,cream],[.548,.138,.93,rose],[.582,.116,.62,rose],
    [.88,.76,.92,lilac],[.923,.726,.74,cream],[.397,.86,.91,gold],[.365,.901,.57,gold],
    [.695,.47,.71,cream],
  ]
  for(const [u,v,s,p] of flowerBeds) plant(u,v,'flowers',s,p)

  function updatePassages(dt,beetles){
    const running=beetles.filter(b=>(b.mode==='scurry' || b.mode==='peek' || b.mode==='emerge') && b.speed>.08)
    for(const bed of grassSprings){
      if(!bed.active && !running.length) continue
      const {crowns,passage,velocity}=bed
      let changed=false
      bed.active=false
      for(let i=0;i<crowns.length;i++){
        const crown=crowns[i]
        let target=0
        for(const b of running){
          const dx=crown.x-b.px, dy=crown.y-b.py
          const reach=.18+.64*crown.size
          if(dx*dx+dy*dy>=reach*reach) continue
          const nx=-Math.sin(b.dir), ny=Math.cos(b.dir)
          const along=dx*ny-dy*nx
          const pressure=(1-T.MathUtils.smoothstep(Math.abs(along),.08,reach))*
            Math.min(1,b.speed/.75)
          if(pressure<=target) continue
          target=pressure
          passage.setXYZ(i,nx,ny,dx*nx+dy*ny)
        }
        let amount=passage.getW(i)
        if(!target && amount===0 && velocity[i]===0) continue
        // Short substeps keep the damped return consistent on slower frames.
        const steps=Math.max(1,Math.ceil(dt*90)), h=dt/steps
        for(let j=0;j<steps;j++){
          velocity[i]+=((target-amount)*190-velocity[i]*17)*h
          amount+=velocity[i]*h
        }
        if(!target && Math.abs(amount)<.001 && Math.abs(velocity[i])<.012){
          amount=0
          velocity[i]=0
        }else bed.active=true
        passage.setW(i,amount)
        changed=true
      }
      if(changed) passage.needsUpdate=true
    }
  }

  function updatePlants(dt,pointer,beetles) {
    updatePassages(dt,beetles)
    if(pointer) brush.value.set(pointer.wx,pointer.wy)
    brushWeight.value+=((pointer?1:0)-brushWeight.value)*(1-Math.exp(-dt*7))
    for(const {mesh,bend,unfurl} of patches){
      const dx=pointer?mesh.position.x-pointer.wx:0, dy=pointer?mesh.position.y-pointer.wy:0
      const distance=Math.hypot(dx,dy)
      const proximity=pointer?1-T.MathUtils.smoothstep(distance,.14,1.32*mesh.scale.x):0
      const reach=.24*proximity/Math.max(.24,distance)
      const ease=1-Math.exp(-dt*(proximity?8:4))
      bend.value.x+=(dx*reach-bend.value.x)*ease
      bend.value.y+=(dy*reach-bend.value.y)*ease
      unfurl.value+=(proximity-unfurl.value)*(1-Math.exp(-dt*(proximity?2.8:3.5)))

    }
  }
  return {updatePlants, grassCrowns:stands.flat()}
}
