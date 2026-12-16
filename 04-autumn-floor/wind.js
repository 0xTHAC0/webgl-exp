export const windTime = { value: 0 }
export const windStrength = { value: 1 }

const frontX = .095, frontY = .035, frontDelay = .86, gustPeriod = 6.8
const crosswind = .26, crosswindVariation = .11, directionRate = .83

// Airborne spores follow the same travelling front as the rooted vegetation.
export function advectSpore(position, time, dt) {
  const age = ((time - frontX*position.x - frontY*position.y - frontDelay) % gustPeriod + gustPeriod) % gustPeriod
  const gust = Math.min(1, age/.44) * Math.max(0, Math.min(1, (1.5-age)/.92))
  const distance = (.38 + .54*gust) * windStrength.value * dt
  position.x += distance
  position.y += distance * (crosswind + crosswindVariation*Math.sin(time*directionRate))
}

// One wind front crosses the bed. Stiffer plants take longer to load and release.
export const windGLSL = `
uniform float windTime, windStrength;
uniform vec3 gustResponse; // arrival delay, release duration, tip travel
vec2 windAtTip(vec2 rootPos, vec2 local, float flex, float lead) {
  float front = ${frontX}*rootPos.x + ${frontY}*rootPos.y + ${frontDelay};
  float age = mod(windTime + lead - front - gustResponse.x, ${gustPeriod});
  float push = smoothstep(0., .44, age)*(1.-smoothstep(.58, gustResponse.y, age));
  float release = max(0., age-.63);
  float recoil = sin(release*7.)*exp(-release*2.8)*smoothstep(.0,.3,release);
  float load = (push + .28*recoil)*gustResponse.z*windStrength;

  // The tips stream downwind and narrow sideways as the fan folds together.
  vec2 downwind = normalize(vec2(1., ${crosswind} + ${crosswindVariation}*sin(windTime*${directionRate})));
  vec2 across = vec2(-downwind.y, downwind.x);
  float flutter = sin(windTime*12. + dot(local,vec2(7.,9.)));
  return load*flex*flex*(downwind + across*(.11*flutter-dot(local,across)*1.2));
}
`
