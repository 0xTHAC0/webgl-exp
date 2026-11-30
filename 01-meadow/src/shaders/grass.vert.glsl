uniform float uTime;
uniform vec4 uRect;
uniform sampler2D uSpring;
uniform sampler2D uSlow;
uniform sampler2D uWind;
uniform sampler2D uCut;
uniform vec2 uLight;
uniform vec4 uTint;
uniform float uNight;
uniform float uLayer;
uniform float uShadow;
uniform float uBladeFullness;
uniform float uTipTaper;
uniform float uBladeWidth;
uniform float uBladeCurl;
uniform float uBladeBrightness;

attribute vec2 aRoot;
attribute vec4 aDir;
attribute vec4 aVar;
attribute vec2 aVar2;
attribute vec4 aBatch;
attribute vec3 aPalette;

varying vec3 vColor;
varying float vAlpha;
varying vec2 vLocalUv;
varying vec3 vBladeData;

vec2 worldToUv(vec2 p) { return (p - uRect.xy) / uRect.zw; }

void main() {
  float along = position.y * 0.5 + 0.5;
  float across = position.x;
  vec2 uv = worldToUv(aRoot);
  vec4 fast = texture2D(uSpring, uv);
  vec4 slow = texture2D(uSlow, uv);
  vec4 wind = texture2D(uWind, uv);
  vec4 cutState = texture2D(uCut, uv);
  float cut = cutState.r;
  float stiffness = aVar2.x;
  float layerResponse = mix(0.70, 1.0, smoothstep(0.2, 0.8, uLayer));
  vec2 motion = (fast.xy * 0.72 + slow.xy * 0.42 + wind.xy * 0.24) * layerResponse / stiffness;
  vec2 collapse = cutState.ba * cut * mix(0.06, 0.28, along);

  float flex = smoothstep(0.10, 0.98, along);
  // Leaves from one plant share a wind phase but each retains a tiny lag.
  flex *= flex * (0.83 + 0.17 * sin((aBatch.z + aDir.w * 0.14) * 6.283 + uTime * 1.8));
  float height = aVar.x * (1.0 - cut * 0.58);
  float lance = pow(max(0.0, 1.0 - along), uBladeFullness);
  lance *= 1.0 - smoothstep(uTipTaper, 1.0, along) * 0.74;
  float rootFlare = mix(0.62, 1.0, smoothstep(0.0, 0.18, along));
  float width = aVar.y * lance * rootFlare * uBladeWidth;
  vec2 axis = aDir.xy;
  vec2 side = vec2(-axis.y, axis.x);
  float ribbonCurve = aVar2.y * uBladeCurl * sin(along * 3.14159) * (0.25 + 0.75 * along) * height;
  vec2 plant = aRoot + axis * along * height + side * (across * width + ribbonCurve) + (motion + collapse) * flex;

  if (uShadow > 0.5) plant -= uLight * height * (0.10 + 0.22 * along);

  float tone = mix(aVar.z, aBatch.x, 0.62);
  vec3 fineGreen = mix(aPalette * 0.80, aPalette * 1.40, tone);
  vec3 tuftGreen = mix(aPalette * 1.05, aPalette * 1.80, tone);
  vec3 cloverGreen = mix(aPalette * 0.90, aPalette * 1.45, tone);
  vec3 green = uLayer < 0.5 ? fineGreen : uLayer < 1.5 ? tuftGreen : cloverGreen;
  green *= mix(0.93, 1.07, aBatch.y);
  green = mix(green, green * vec3(1.12, 0.75, 0.37), aBatch.w * 0.34);
  green *= uTint.rgb * uBladeBrightness;
  green = mix(green, green * vec3(0.3, 0.45, 0.6), uNight * 0.7);
  if (uShadow > 0.5) green = vec3(0.008, 0.040, 0.009);

  vColor = green;
  vAlpha = aVar.w * (1.0 - cut * 0.90) * (uShadow > 0.5 ? 0.20 : 1.0);
  vLocalUv = vec2(along, across);
  vBladeData = vec3(aBatch.y, aDir.w, aBatch.w);
  vec2 ndc = (plant - uRect.xy) / uRect.zw * 2.0 - 1.0;
  gl_Position = vec4(ndc, uShadow > 0.5 ? -0.2 : 0.0, 1.0);
}
