// The meadow's sound, synthesized from noise: wind beds that follow the weather, a rustle under the pointer, the hum
// of a held vortex, crickets at night, and one-shots for the scythe and for bursts of air.

// A loopable noise buffer. `brown` integrates the noise into a deep rumble. The last 50 ms cross-fade into the start
// so the loop has no click.
function noiseBuffer(context, seconds, brown) {
  const length = Math.floor(context.sampleRate * seconds)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.5
    } else {
      data[i] = white
    }
  }
  crossfadeLoop(context, data, length)
  return buffer
}

// Pink noise (Paul Kellet's filter), for the airy layers.
function pinkBuffer(context, seconds) {
  const length = Math.floor(context.sampleRate * seconds)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    b0 = 0.99886 * b0 + white * 0.0555179
    b1 = 0.99332 * b1 + white * 0.0750759
    b2 = 0.969 * b2 + white * 0.153852
    b3 = 0.8665 * b3 + white * 0.3104856
    b4 = 0.55 * b4 + white * 0.5329522
    b5 = -0.7616 * b5 - white * 0.016898
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
    b6 = white * 0.115926
  }
  crossfadeLoop(context, data, length)
  return buffer
}

function crossfadeLoop(context, data, length) {
  const fade = Math.floor(context.sampleRate * 0.05)
  for (let i = 0; i < fade; i++) {
    const t = i / fade
    data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t
  }
}

export function createMeadowAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return null
  let ctx
  try {
    ctx = new AudioContextClass()
  } catch {
    return null
  }

  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)

  const loop = (buffer, offset = 0) => {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.start(0, offset)
    return source
  }
  const filter = (type, frequency, q) => {
    const node = ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = frequency
    if (q !== undefined) node.Q.value = q
    return node
  }
  const silentGain = () => {
    const node = ctx.createGain()
    node.gain.value = 0
    return node
  }
  const panner = () => (ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain())

  const brown = noiseBuffer(ctx, 4, true)

  // A low bed of air under everything.
  const airFilter = filter('lowpass', 220, 0.4)
  const airGain = silentGain()
  loop(brown, 1.7).connect(airFilter).connect(airGain).connect(master)

  // Gusts, panned to where across the field the wind is strongest.
  const gustPan = panner()
  gustPan.connect(master)
  const gustFilter = filter('lowpass', 260, 0.5)
  const gustGain = silentGain()
  loop(brown).connect(gustFilter).connect(gustGain).connect(gustPan)
  const gustHissBand = filter('bandpass', 1500, 0.45)
  const gustHissLow = filter('lowpass', 3000)
  const gustHissGain = silentGain()
  loop(pinkBuffer(ctx, 3.3)).connect(gustHissBand).connect(gustHissLow).connect(gustHissGain).connect(gustPan)

  // A steady blow: a deep roar, a mid body and a hiss on top.
  const roarFilter = filter('lowpass', 110, 0.7)
  const roarGain = silentGain()
  loop(brown, 0.6).connect(roarFilter).connect(roarGain).connect(master)
  const bodyFilter = filter('lowpass', 400, 0.9)
  const bodyGain = silentGain()
  loop(brown, 2.9).connect(bodyFilter).connect(bodyGain).connect(master)
  const hissBand = filter('bandpass', 1000, 0.5)
  const hissLow = filter('lowpass', 2400)
  const hissGain = silentGain()
  loop(pinkBuffer(ctx, 3.7)).connect(hissBand).connect(hissLow).connect(hissGain).connect(master)

  // The rustle of grass under a moving hand.
  const brushBand = filter('bandpass', 1100, 0.45)
  const brushLow = filter('lowpass', 2400, 0.3)
  const brushGain = silentGain()
  loop(pinkBuffer(ctx, 3)).connect(brushBand).connect(brushLow).connect(brushGain).connect(master)
  let lastBrush = 0
  let lastBlow = 0

  // The scythe's one-shots are panned to where the blade is.
  const cutPan = panner()
  cutPan.connect(master)
  const shickNoise = (() => {
    const length = Math.floor(ctx.sampleRate * 0.4)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
    return buffer
  })()
  const swooshNoise = pinkBuffer(ctx, 1.5)

  // A held vortex: a low, slowly beating whirl.
  const vortexFilter = filter('bandpass', 180, 0.6)
  const vortexGain = silentGain()
  const vortexBeat = ctx.createGain()
  vortexBeat.gain.value = 1
  const vortexLfo = ctx.createOscillator()
  vortexLfo.frequency.value = 1.5
  const vortexLfoDepth = ctx.createGain()
  vortexLfoDepth.gain.value = 0.14
  vortexLfo.connect(vortexLfoDepth).connect(vortexBeat.gain)
  vortexLfo.start()
  loop(brown, 2).connect(vortexFilter).connect(vortexBeat).connect(vortexGain).connect(master)

  // Crickets at night: a tone gated by a looped pattern of chirps, one each side.
  const cricketGain = silentGain()
  cricketGain.connect(master)
  const cricket = (frequency, period, chirps, pan) => {
    const length = Math.floor(ctx.sampleRate * period)
    const pattern = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = pattern.getChannelData(0)
    const chirp = Math.floor(ctx.sampleRate * 0.024)
    for (let c = 0; c < chirps; c++) {
      for (let i = 0; i < chirp; i++) data[c * chirp * 2 + i] = Math.sin((i / chirp) * Math.PI) ** 2
    }
    const tone = ctx.createOscillator()
    tone.frequency.value = frequency
    const gate = ctx.createGain()
    gate.gain.value = 0
    loop(pattern, Math.random() * period).connect(gate.gain)
    const voice = tone.connect(gate)
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      voice.connect(p).connect(cricketGain)
    } else {
      voice.connect(cricketGain)
    }
    tone.start()
  }
  cricket(4350, 0.71, 4, -0.5)
  cricket(4720, 0.93, 3, 0.55)

  // The scythe being drawn is a recorded sample; without it the gesture is simply silent.
  let drawSample = null
  let drawLoading = null
  const loadDraw = () => (drawLoading ??= fetch(`${import.meta.env.BASE_URL}meadow/scythe-draw.mp3`)
    .then((response) => {
      if (!response.ok) throw new Error('missing sample')
      return response.arrayBuffer()
    })
    .then((data) => ctx.decodeAudioData(data))
    .then((buffer) => (drawSample = buffer))
    .catch(() => null))

  let on = false
  const glide = (param, value, time = 0.2) => param.setTargetAtTime(value, ctx.currentTime, time)

  // A swell of filtered rumble, for a released vortex or a click.
  const burst = (from, peak, to, rise, swell, length, gain) => {
    const now = ctx.currentTime
    const source = ctx.createBufferSource()
    source.buffer = brown
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.Q.value = 0.5
    band.frequency.setValueAtTime(from, now)
    band.frequency.exponentialRampToValueAtTime(peak, now + rise)
    band.frequency.exponentialRampToValueAtTime(to, now + length - 0.1)
    const env = ctx.createGain()
    env.gain.setValueAtTime(1e-4, now)
    env.gain.exponentialRampToValueAtTime(gain, now + swell)
    env.gain.exponentialRampToValueAtTime(1e-4, now + length)
    source.connect(band).connect(env).connect(master)
    source.start(now, Math.random() * 2)
    source.stop(now + length + 0.05)
  }

  return {
    update({ air, gust, pan, blow, brush, vortex, night, cutPan: bladePan }) {
      if (!on) return
      const blowTime = blow > lastBlow ? 0.5 : 0.8
      lastBlow = blow
      glide(roarGain.gain, 0.5 * blow, blowTime)
      glide(bodyFilter.frequency, 320 + 650 * blow, blowTime)
      glide(bodyGain.gain, 0.75 * blow ** 1.2, blowTime)
      glide(hissBand.frequency, 800 + 500 * blow, blowTime)
      glide(hissGain.gain, 0.14 * blow * blow, blowTime)
      glide(airGain.gain, (0.025 + 0.12 * air) * (1 - 0.5 * night), 0.6)
      glide(gustFilter.frequency, 200 + 700 * gust, 0.25)
      glide(gustGain.gain, 0.7 * gust ** 1.4, 0.25)
      glide(gustHissGain.gain, 0.16 * gust * gust, 0.25)
      if (gustPan.pan) glide(gustPan.pan, pan * 0.8, 0.3)
      const rustle = 1 - Math.exp(-brush / 4.5)
      glide(brushGain.gain, 0.2 * rustle, rustle > lastBrush ? 0.14 : 0.3)
      glide(brushBand.frequency, 900 + 500 * rustle, 0.2)
      lastBrush = rustle
      glide(vortexFilter.frequency, 170 + 300 * vortex, 0.5)
      glide(vortexGain.gain, 0.38 * vortex * vortex, 0.35)
      glide(cricketGain.gain, (0.03 * Math.max(0, night - 0.35)) / 0.65, 0.8)
      if (cutPan.pan) glide(cutPan.pan, bladePan * 0.7, 0.05)
    },
    // a click on the meadow
    pulse() {
      if (on) burst(260, 700, 240, 0.3, 0.2, 1.3, 0.4)
    },
    // a held vortex let go
    puff() {
      if (on) burst(240, 620, 200, 0.4, 0.28, 1.8, 0.45)
    },
    // the blade sweeping through the air; `strength` 0..1
    swoosh(strength, quiet) {
      if (!on) return
      const now = ctx.currentTime
      const length = 0.42 - 0.12 * strength
      const source = ctx.createBufferSource()
      source.buffer = swooshNoise
      const high = filter('highpass', 1100)
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.Q.value = 0.8
      const low = 2000
      const peak = 3400 + 1200 * strength
      band.frequency.setValueAtTime(low, now)
      band.frequency.exponentialRampToValueAtTime(peak, now + length * 0.35)
      band.frequency.exponentialRampToValueAtTime(low * 0.9, now + length)
      const env = ctx.createGain()
      const level = (quiet ? 0.05 : 0.2) * (0.4 + 0.6 * strength)
      env.gain.setValueAtTime(1e-4, now)
      env.gain.exponentialRampToValueAtTime(level, now + length * 0.3)
      env.gain.exponentialRampToValueAtTime(1e-4, now + length)
      source.connect(high).connect(band).connect(env).connect(cutPan)
      source.start(now, Math.random())
      source.stop(now + length + 0.02)
    },
    // the blade going through a swathe of grass; `strength` 0..1
    shick(strength) {
      if (!on) return
      const now = ctx.currentTime
      const source = ctx.createBufferSource()
      source.buffer = shickNoise
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.Q.value = 1.4
      band.frequency.setValueAtTime(3600, now)
      band.frequency.exponentialRampToValueAtTime(5600, now + 0.05)
      const env = ctx.createGain()
      const level = 0.24 * (0.45 + 0.55 * strength)
      env.gain.setValueAtTime(1e-4, now)
      env.gain.exponentialRampToValueAtTime(level, now + 0.004)
      env.gain.exponentialRampToValueAtTime(level * 0.25, now + 0.025)
      env.gain.exponentialRampToValueAtTime(1e-4, now + 0.06)
      source.connect(band).connect(env).connect(cutPan)
      source.start(now, Math.random() * 0.3)
      source.stop(now + 0.07)
      // the ring of the steel
      for (const [frequency, gain] of [[6230, 0.022], [8340, 0.012]]) {
        const tone = ctx.createOscillator()
        tone.frequency.value = frequency * (0.98 + Math.random() * 0.04)
        const ring = ctx.createGain()
        ring.gain.setValueAtTime(0, now)
        ring.gain.linearRampToValueAtTime(gain * (0.5 + 0.5 * strength), now + 0.003)
        ring.gain.setTargetAtTime(0, now + 0.003, 0.035)
        tone.connect(ring).connect(cutPan)
        tone.start(now)
        tone.stop(now + 0.2)
      }
    },
    // the scythe taken up
    draw() {
      if (!on) return
      const asked = ctx.currentTime
      const play = (buffer) => {
        if (!buffer || !on || ctx.currentTime - asked > 0.4) return
        const source = ctx.createBufferSource()
        source.buffer = buffer
        const gain = ctx.createGain()
        gain.gain.value = 1.1
        source.connect(gain).connect(master)
        source.start()
      }
      if (drawSample) play(drawSample)
      else loadDraw().then(play)
    },
    setOn(value) {
      on = value
      if (value) {
        ctx.resume()
        loadDraw()
      }
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setTargetAtTime(value ? 0.55 : 0, ctx.currentTime, value ? 0.6 : 0.15)
      if (!value) window.setTimeout(() => !on && void ctx.suspend(), 700)
    },
    dispose() {
      ctx.close()
    },
  }
}
