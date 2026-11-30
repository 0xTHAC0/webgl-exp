precision highp float;

uniform sampler2D uPrev;
uniform vec4 uRect;
uniform vec2 uA;         // pointer last frame (world)
uniform vec2 uB;         // pointer now (world)
uniform vec2 uVel;       // world units/sec
uniform float uStrength;
uniform float uRadius;
uniform float uDt;
uniform vec2 uTexel;
uniform float uVortex;   // 0..1 when pointer is still
uniform float uVRadius;
uniform vec3 uPuff;      // burst: xy pos, z freshness 1->0
uniform vec2 uPuffShape; // ring radius, push strength
uniform float uActive;
varying vec2 vUv;

vec2 target(vec2 p) {
  if (uActive < 0.5) return vec2(0.0);
  vec2 ab = uB - uA;
  float h = clamp(dot(p - uA, ab) / max(dot(ab,ab), 1e-6), 0.0, 1.0);
  vec2 d  = p - (uA + ab*h);
  float r  = length(d);
  float f  = exp(-(r*r)/(uRadius*uRadius));
  vec2 radial = r > 1e-4 ? d/r : vec2(0.0);
  float sp = length(uVel);
  vec2 drag = sp > 1e-4 ? uVel/sp * min(sp,7.0) : vec2(0.0);
  vec2 brush = (radial*0.24*f*smoothstep(0.0,0.3*uRadius,r) + drag*0.11*f) * (1.0-uVortex);

  vec2 dv = p - uB;
  float rv = length(dv);
  vec2 rad = rv > 1e-4 ? dv/rv : vec2(0.0);
  float fv = exp(-(rv*rv)/(uVRadius*uVRadius)) * smoothstep(0.0,0.22,rv);
  vec2 swirl = (vec2(-rad.y,rad.x)*0.18 - rad*0.18) * fv * uVortex;

  vec2 dp = p - uPuff.xy;
  float rp = length(dp);
  float ring = uPuffShape.x * (1.25 - uPuff.z);
  vec2 puff = (rp > 1e-4 ? dp/rp : vec2(0.0)) * uPuffShape.y * uPuff.z * exp(-pow((rp-ring)/0.5, 2.0));

  return (brush + swirl) * uStrength + puff;
}

void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  vec4 s = texture2D(uPrev, vUv);
  vec2 T = target(p);

  // Spring simulation (MODE 0)
  vec2 o = uTexel * 3.0;
  vec2 around = (
    texture2D(uPrev, vUv+vec2(o.x,0.0)).xy +
    texture2D(uPrev, vUv-vec2(o.x,0.0)).xy +
    texture2D(uPrev, vUv+vec2(0.0,o.y)).xy +
    texture2D(uPrev, vUv-vec2(0.0,o.y)).xy
  ) * 0.25;
  vec2 acc = 46.0*(T-s.xy) - 9.0*s.zw + 44.0*(around-s.xy);
  vec2 vel = s.zw + acc*uDt;
  gl_FragColor = vec4(clamp(s.xy + vel*uDt, vec2(-0.24), vec2(0.24)), vel);
}
