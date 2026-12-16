import * as T from 'three'

// A drag launches a short bend and a weaker return stroke along the planting line.
export function createBankCurrent(lines) {
  const banks = lines.map(([start,end]) => {
    const axis = new T.Vector2().subVectors(end,start)
    const length = axis.length()
    axis.divideScalar(length)
    return {start,axis,length,pulses:[],last:-Infinity}
  })
  const samples=[]
  const afterUpdate=new Set()
  function bind(x,y,delay,write,onUpdate){
    let nearest, along, best=Infinity
    for(const bank of banks){
      const dx=x-bank.start.x,dy=y-bank.start.y
      const s=T.MathUtils.clamp(dx*bank.axis.x+dy*bank.axis.y,0,bank.length)
      const distance=Math.hypot(dx-s*bank.axis.x,dy-s*bank.axis.y)
      if(distance<best){nearest=bank;along=s;best=distance}
    }
    samples.push({bank:nearest,along,delay,write})
    if(onUpdate)afterUpdate.add(onUpdate)
  }
  let active=false
  function stir(point,dx,dy,time) {
    const travel=Math.hypot(dx,dy)
    if(travel<.008)return
    for(const bank of banks){
      const x=point.x-bank.start.x,y=point.y-bank.start.y
      const along=T.MathUtils.clamp(x*bank.axis.x+y*bank.axis.y,0,bank.length)
      const offset=Math.hypot(x-along*bank.axis.x,y-along*bank.axis.y)
      if(offset>1.65 || time-bank.last<.65)continue
      const projection=dx*bank.axis.x+dy*bank.axis.y
      bank.pulses.push({along,time,sign:projection<0?-1:1,
        strength:(.55+.45*Math.min(1,travel/.18))*(1-T.MathUtils.smoothstep(offset,.8,1.65))})
      bank.last=time
      active=true
    }
  }
  function update(time) {
    if(!active)return
    active=false
    for(const bank of banks){
      bank.pulses=bank.pulses.filter(p=>time-p.time<3.5)
      active ||= bank.pulses.length>0
    }
    for(const {bank,along,delay,write} of samples){
      let value=0
      for(const p of bank.pulses){
        const distance=Math.abs(along-p.along)
        const phase=(time-p.time-distance/4.4-delay)/.68
        if(phase<=0 || phase>=1)continue
        const envelope=Math.sin(Math.PI*phase)
        value+=p.sign*p.strength*Math.exp(-distance*.17)*envelope*envelope*Math.sin(phase*2*Math.PI+.55)
      }
      value=T.MathUtils.clamp(value,-1,1)
      write(value*bank.axis.x,value*bank.axis.y)
    }
    for(const notify of afterUpdate)notify()
  }
  return {stir,update,bind}
}
