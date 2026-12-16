// Static world-space ground atlas. Soil and moss sample the same seeded coverage.
import * as T from 'three'
export function forestBed(width,height,W,H,coverage,random){
  const atlas=document.createElement('canvas')
  atlas.width=width;atlas.height=height
  let g=atlas.getContext('2d'), pixels=g.createImageData(width,height)
  const cellsX=192,cellsY=108,field=new Float32Array((cellsX+1)*(cellsY+1))
  for(let y=0;y<=cellsY;y++)for(let x=0;x<=cellsX;x++){
    field[y*(cellsX+1)+x]=coverage((x/cellsX-.5)*W,(.5-y/cellsY)*H)
  }
  function mossAt(x,y){
    const gx=Math.min(cellsX-.0001,Math.max(0,x/width*cellsX)),gy=Math.min(cellsY-.0001,Math.max(0,y/height*cellsY))
    const ix=Math.floor(gx),iy=Math.floor(gy),i=iy*(cellsX+1)+ix
    const t=gx-ix,b=gy-iy
    return (field[i]*(1-t)+field[i+1]*t)*(1-b)+(field[i+cellsX+1]*(1-t)+field[i+cellsX+2]*t)*b
  }

  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,c=mossAt(x,y),grain=random()**3*24-5

    pixels.data[4*i]=42-17*c+grain;pixels.data[4*i+1]=32+7*c+grain;pixels.data[4*i+2]=20-8*c+grain*.62;pixels.data[4*i+3]=255
  }
  g.putImageData(pixels,0,0)
  // Pebbles catch light on their upper left and sit in short contact shadows.
  for(let i=0;i<17000;i++){
    const x=random()*width,y=random()*height,c=mossAt(x,y)
    if(random()<c*.9)continue
    const r=.5+random()**5*4.5
    g.fillStyle='#1c180fa6';g.beginPath();g.ellipse(x+1,y+1,r*1.3,r*.84,0,0,7);g.fill()
    const light=15+random()*20
    g.fillStyle='hsl(34 17% '+light+'%)';g.beginPath();g.ellipse(x,y,r,r*.68,0,0,7);g.fill()
    g.fillStyle='#bcb29374';g.fillRect(x-r*.46,y-r*.48,r*.6,.7)
  }
  // Colonies have a common lean. Leaflets branch alternately from curved stems.
  const shoots=[]
  for(let i=0;i<44000;i++){
    const x=random()*width,y=random()*height,c=mossAt(x,y)
    if(random()>c*.97)continue
    const slope=mossAt(x+9,y+12)-mossAt(x-9,y-12)
    const crest=Math.min(1,Math.max(0,(c-.52)*1.25+slope*1.4))
    const ledge=4*Math.min(1,Math.abs(slope)*2)
    const len=4+c*(4+random()*11)+ledge,angle=1.6*Math.sin(x*.014+y*.006)+1.4*Math.cos(y*.019)+random()*2.5
    shoots.push({x,y,len,angle,tone:random()*6+crest*13+Math.min(0,slope)*8,c,crest})
  }
  // Cast all tuft shadows onto the bed before overlapping the fronds.
  g.fillStyle='rgba(12,15,4,.19)'
  for(const {x,y,len} of shoots){
    g.beginPath();g.ellipse(x+len*.21,y+len*.25,len*.48,len*.24,-.35,0,Math.PI*2);g.fill()
  }
  shoots.sort((a,b)=>a.y-b.y)
  // Draw the lower leaflets first so the upper sprays overlap across tufts.
  const canopy = document.createElement('canvas')
  canopy.width=width; canopy.height=height
  for (const tips of [false,true]) {
    g=(tips ? canopy : atlas).getContext('2d')
    for(const {x,y,len,angle,tone,c,crest} of shoots){
      g.save();g.translate(x,y);g.rotate(angle)
      if (!tips) {
      g.strokeStyle='rgba(12,20,4,.6)';g.lineWidth=2;g.beginPath();g.moveTo(0,1);g.quadraticCurveTo(2,-len*.5,0,-len);g.stroke()
      }
      for(let j=tips?2:0;j<(tips?6:2);j++){
        const t=(j+.55)/7,spine=Math.sin(t*3.14)*1.3
        for(const side of [-1,1]){
          const reach=(.11+.18*Math.sin(t*Math.PI))*len*(1-.47*t)
          const sy=-t*len+side*.35
          g.fillStyle='hsl('+(74-crest*11+side*4)+' '+(43+c*16)+'% '+(10+tone+t*(4+crest*9)-side*2.7)+'%)'
          g.beginPath();g.moveTo(spine,sy+1);g.quadraticCurveTo(spine+side*reach*.72,sy+.2,spine+side*reach,sy-len*.22)
          g.quadraticCurveTo(spine+side*reach*.32,sy-len*.15,spine,sy);g.fill()
        }
      }
      if (tips) {
      g.strokeStyle='rgba(205,202,93,'+(.09+.43*crest)+')';g.lineWidth=.65;g.beginPath();g.moveTo(.4,-len*.36);g.quadraticCurveTo(1.5,-len*.6,0,-len);g.stroke()
      }
      g.restore()
    }
  }
  const roots=new T.CanvasTexture(atlas), tips=new T.CanvasTexture(canopy)
  roots.colorSpace=tips.colorSpace=T.SRGBColorSpace
  return {roots,tips}
}

// Track only the small regions being pressed or returning to rest.
export function footfallField(width,height){
  const cols=384, rows=Math.round(cols*height/width)
  const data=new Uint8Array(cols*rows*2).fill(128)
  const map=new T.DataTexture(data,cols,rows,T.RGFormat)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  const moving=new Map()
  function press(x,y,dx,dy,weight,brushing=false){
    const cx=(x/width+.5)*cols-.5, cy=(y/height+.5)*rows-.5
    const radius=(brushing?.57:.11)*cols/width
    for(let row=Math.max(0,Math.ceil(cy-radius));row<=Math.min(rows-1,cy+radius);row++){
      for(let col=Math.max(0,Math.ceil(cx-radius));col<=Math.min(cols-1,cx+radius);col++){
        const falloff=1-((col-cx)**2+(row-cy)**2)/(radius*radius)
        if(falloff<=0) continue
        const id=row*cols+col
        let cell=moving.get(id)
        if(!cell){
          cell={x:0,y:0,vx:0,vy:0,loadX:0,loadY:0,brushX:0,brushY:0}
          moving.set(id,cell)
        }
        if(brushing){
          // Shoots part around a resting pointer and follow a moving stroke.
          const u=(col-cx)/radius, v=(row-cy)/radius
          const reach=Math.max(.23,Math.hypot(u,v))
          cell.brushX=2.35*falloff*falloff*(u/reach+.65*dx)
          cell.brushY=2.35*falloff*falloff*(v/reach+.65*dy)
        }else{
          cell.loadX+=dx*weight*falloff*falloff
          cell.loadY+=dy*weight*falloff*falloff
        }
      }
    }
  }
  function step(dt){
    if(!moving.size) return
    const steps=Math.max(1,Math.ceil(dt*120)), h=dt/steps
    for(const [id,c] of moving){
      const divisor=Math.max(1,Math.hypot(c.loadX,c.loadY))
      for(let i=0;i<steps;i++){
        c.vx+=((c.loadX/divisor+c.brushX-c.x)*370-26*c.vx)*h
        c.vy+=((c.loadY/divisor+c.brushY-c.y)*370-26*c.vy)*h
        c.x+=c.vx*h
        c.y+=c.vy*h
      }
      c.loadX=c.loadY=c.brushX=c.brushY=0
      if(Math.abs(c.x)+Math.abs(c.y)<.003 && Math.abs(c.vx)+Math.abs(c.vy)<.03){
        moving.delete(id)
        c.x=c.y=0
      }
      data[2*id]=128+Math.round(126*T.MathUtils.clamp(c.x/4,-1,1))
      data[2*id+1]=128+Math.round(126*T.MathUtils.clamp(c.y/4,-1,1))
    }
    map.needsUpdate=true
  }
  let previous=null
  function brush(pointer,dt){
    if(pointer){
      const dx=previous?pointer.wx-previous.wx:0, dy=previous?pointer.wy-previous.wy:0
      const length=Math.hypot(dx,dy)
      const scale=Math.max(.001,dt*4,length)
      // Interpolate short sweeps so the recovering shoots trace a continuous path.
      const samples=length>2 ? 1 : Math.max(1,Math.ceil(length/.20))
      for(let n=1;n<=samples;n++){
        const back=1-n/samples
        press(pointer.wx-dx*back,pointer.wy-dy*back,dx/scale,dy/scale,1,true)
      }
    }
    previous=pointer
  }
  return {map,press,brush,step}
}
