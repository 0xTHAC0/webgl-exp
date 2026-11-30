// Instanced flower vertex shader
// position: billboard quad −1..1 each axis
// aPos: world.xy, angle, unused
// aKind: type (0-4), scale, opacity, seed

uniform vec4 uRect; // world x, y, w, h
uniform sampler2D uCut;

attribute vec4 aPos;   // world.xy, angle, seed
attribute vec4 aKind;  // type, scale, opacity, variant

varying vec2  vUv;
varying float vType;
varying float vSeed;
varying float vAlpha;
varying float vVariant;
varying float vCut;

void main() {
  float c = cos(aPos.z), s = sin(aPos.z);
  vec2 q = position.xy * aKind.y;
  vec2 rotQ = vec2(q.x*c - q.y*s, q.x*s + q.y*c);
  vec2 world = aPos.xy + rotQ;

  // World → NDC (same projection as grass)
  vec2 ndc = (world - uRect.xy) / uRect.zw * 2.0 - 1.0;

  vUv      = position.xy;
  vType    = aKind.x;
  vSeed    = aPos.w;
  vAlpha   = aKind.z;
  vVariant = aKind.w;
  vCut     = texture2D(uCut, (aPos.xy - uRect.xy) / uRect.zw).r;

  gl_Position = vec4(ndc, 0.5, 1.0);
}
