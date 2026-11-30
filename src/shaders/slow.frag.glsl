precision highp float;

uniform sampler2D uPrev;
uniform vec4 uRect;
uniform vec2 uA;
uniform vec2 uB;
uniform vec2 uVel;
uniform float uStrength;
uniform float uRadius;
uniform float uDt;
uniform vec2 uTexel;
uniform float uVortex;
uniform float uVRadius;
uniform vec3 uPuff;
uniform vec2 uPuffShape;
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
  vec2 brush = (radial*0.34*f*smoothstep(0.0,0.3*uRadius,r) + drag*0.075*f) * (1.0-uVortex);

  vec2 dv = p - uB;
  float rv = length(dv);
  vec2 rad = rv > 1e-4 ? dv/rv : vec2(0.0);
  float fv = exp(-(rv*rv)/(uVRadius*uVRadius)) * smoothstep(0.0,0.22,rv);
  vec2 swirl = (vec2(-rad.y,rad.x)*0.62 - rad*0.7) * fv * uVortex;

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

  // Slower tracking (MODE 1)
  float rate = length(T) > length(s.xy) ? 8.0 : 1.15;
  gl_FragColor = vec4(clamp(s.xy + (T-s.xy)*(1.0-exp(-uDt*rate)), vec2(-0.16), vec2(0.16)), 0.0, 1.0);
}
