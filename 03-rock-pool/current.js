export class Current {
  width = 168
  height = 96
  constructor(mask) {
    const size = this.width * this.height
    this.h = new Float32Array(size)
    this.v = new Float32Array(size)
    this.x = new Float32Array(size)
    this.y = new Float32Array(size)
    this.tx = new Float32Array(size)
    this.ty = new Float32Array(size)
    if (mask.length !== size) throw new Error('Terrain mask dimensions differ from the current grid')
    this.mask = mask
    this.bytes = new Uint8Array(size * 4)
    for(let i=0;i<size;i++){
      this.bytes.fill(128,4*i,4*i+3)
      this.bytes[4*i+3]=mask[i]*255
    }
    this.active=null
  }
  index(u, v) {
    return (
      Math.min(this.width - 1, Math.max(0, Math.floor(u * this.width))) +
      this.width *
        Math.min(this.height - 1, Math.max(0, Math.floor(v * this.height)))
    )
  }
  stir(u, v, dx, dy) {
    if (!this.submerged(u,v)) return
    const cx = Math.floor(u * this.width),
      cy = Math.floor(v * this.height)
    const bounds=this.active ??= {left:cx,right:cx,top:cy,bottom:cy}
    bounds.left=Math.min(bounds.left,Math.max(1,cx-5))
    bounds.right=Math.max(bounds.right,Math.min(this.width-2,cx+5))
    bounds.top=Math.min(bounds.top,Math.max(1,cy-5))
    bounds.bottom=Math.max(bounds.bottom,Math.min(this.height-2,cy+5))
    for (
      let y = Math.max(1, cy - 5);
      y <= Math.min(this.height - 2, cy + 5);
      y++
    )
      for (
        let x = Math.max(1, cx - 5);
        x <= Math.min(this.width - 2, cx + 5);
        x++
      ) {
        const i = x + y * this.width
        if (!this.mask[i]) continue
        const weight = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 5)
        this.v[i] += weight * 0.16
        this.x[i] += weight * dx
        this.y[i] += weight * dy
      }
  }
  step() {
    const { width: w, height: h } = this,
      S = 2.5
    const box=this.active
    if(!box)return false
    // The height stencil can reach at most one new row or column per step.
    box.left=Math.max(1,box.left-1)
    box.right=Math.min(w-2,box.right+1)
    box.top=Math.max(1,box.top-1)
    box.bottom=Math.min(h-2,box.bottom+1)
    for(let cy=box.top;cy<=box.bottom;cy++)
      for(let cx=box.left;cx<=box.right;cx++){
        const i=cx+cy*w
        if(!this.mask[i])continue
        const lap=this.h[i-1]+this.h[i+1]+this.h[i-w]+this.h[i+w]-4*this.h[i]
        this.v[i]=(this.v[i]+lap*.31)*.975
        const vx=this.x[i], vy=this.y[i]
        if(vx===0 && vy===0){
          this.tx[i]=0
          this.ty[i]=0
          continue
        }
        const bx=Math.max(0,Math.min(w-1.001,cx-vx*S))
        const by=Math.max(0,Math.min(h-1.001,cy-vy*S))
        const x0=Math.floor(bx),y0=Math.floor(by)
        const fx=bx-x0,fy=by-y0,left=x0+y0*w
        const a=(1-fx)*(1-fy),b=fx*(1-fy),c=(1-fx)*fy,d=fx*fy
        this.tx[i]=a*this.x[left]+b*this.x[left+1]+c*this.x[left+w]+d*this.x[left+w+1]
        this.ty[i]=a*this.y[left]+b*this.y[left+1]+c*this.y[left+w]+d*this.y[left+w+1]
      }
    for(let y=box.top;y<=box.bottom;y++)
      for(let i=y*w+box.left,end=y*w+box.right;i<=end;i++){
        this.h[i] = (this.h[i] + this.v[i]) * 0.992
        if (this.mask[i]) {
          this.x[i] = this.tx[i] * 0.98
          this.y[i] = this.ty[i] * 0.98
        } else {
          this.x[i] *= 0.96
          this.y[i] *= 0.96
        }
        this.bytes[i * 4] = 128 + Math.max(-124, Math.min(124, this.h[i] * 90))
        this.bytes[i * 4 + 1] =
          128 + Math.max(-124, Math.min(124, this.x[i] * 80))
        this.bytes[i * 4 + 2] =
          128 + Math.max(-124, Math.min(124, this.y[i] * 80))
      }
    return true
  }
  submerged(u, v) {
    return u >= 0 && v >= 0 && u < 1 && v < 1 && this.mask[this.index(u,v)] === 1
  }
  sample(u, v) {
    const i = this.index(u, v)
    return { cx: this.x[i], cy: this.y[i], h: this.h[i] }
  }
}
