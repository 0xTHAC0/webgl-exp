precision highp float;

uniform float uTime;
uniform vec4 uRect;   // world-space bounds: x, y, w, h
uniform vec4 uAir;    // wind direction.xy, strength, bands (1=rolling, 0=steady)
uniform vec3 uFly[16];// firefly position.xy, brightness
uniform float uNightV;
varying vec2 vUv;

vec3 m289(vec3 x) { return x - floor(x * (1.0/289.0)) * 289.0; }
vec2 m289v(vec2 x) { return x - floor(x * (1.0/289.0)) * 289.0; }
vec3 permute(vec3 x) { return m289(((x*34.0)+1.0)*x); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187,0.366025403784439,-0.577350269189626,0.024390243902439);
  vec2 i  = floor(v + dot(v,C.yy));
  vec2 x0 = v - i + dot(i,C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0,0.0) : vec2(0.0,1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = m289v(i);
  vec3 p = permute(permute(i.y+vec3(0.0,i1.y,1.0))+i.x+vec3(0.0,i1.x,1.0));
  vec3 m = max(0.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.0);
  m = m*m; m = m*m;
  vec3 xv = 2.0*fract(p*C.www)-1.0;
  vec3 h = abs(xv)-0.5;
  vec3 ox = floor(xv+0.5);
  vec3 a0 = xv-ox;
  m *= 1.79284291400159 - 0.85373472095314*(a0*a0+h*h);
  vec3 g;
  g.x  = a0.x *x0.x  + h.x *x0.y;
  g.yz = a0.yz*x12.xz + h.yz*x12.yw;
  return 130.0*dot(m,g);
}

vec3 windField(vec2 p, float t) {
  vec2 d = uAir.xy;
  vec2 n = vec2(-d.y, d.x);
  float along  = dot(p, d);
  float across = dot(p, n);
  float broad  = snoise(vec2(along*0.16 - t*0.34, across*0.06 + t*0.02));
  float mid    = snoise(vec2(along*0.42 - t*0.80 + 17.3, across*0.2 - t*0.05 + 17.3));
  float waves  = smoothstep(-0.25, 0.75, broad*0.75 + mid*0.35);
  float steady = 0.72 + 0.18*mid;
  float s      = uAir.z * (0.1 + 0.9*mix(steady, waves, uAir.w));
  float turb   = snoise(p*0.8 + vec2(t*0.5, -t*0.37));
  return vec3(d*s + n*turb*0.22*(0.35+s), s);
}

void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  float glow = 0.0;
  if (uNightV >= 0.3) {
    for (int i = 0; i < 16; i++) {
      vec2 d = p - uFly[i].xy;
      glow += uFly[i].z * exp(-dot(d,d) * 2.6);
    }
  }
  gl_FragColor = vec4(windField(p, uTime), glow);
}
