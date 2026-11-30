import { useEffect, useRef } from 'react'

// A quiet, self-contained wind bed. It intentionally uses no sampled assets so
// the scene remains original and works offline.
export function useAmbientAudio(enabled) {
  const audioRef = useRef(null)

  useEffect(() => {
    if (!enabled) {
      audioRef.current?.gain.gain.setTargetAtTime(0.0001, audioRef.current.context.currentTime, 0.08)
      return
    }

    if (!audioRef.current) {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      if (!AudioContext) return
      const context = new AudioContext()
      const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
      const samples = buffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1

      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 720
      filter.Q.value = 0.55
      const gain = context.createGain()
      gain.gain.value = 0.0001
      const lfo = context.createOscillator()
      const lfoGain = context.createGain()
      lfo.frequency.value = 0.075
      lfoGain.gain.value = 0.012
      lfo.connect(lfoGain).connect(gain.gain)
      source.connect(filter).connect(gain).connect(context.destination)
      source.start()
      lfo.start()
      audioRef.current = { context, source, lfo, gain }
    }

    const audio = audioRef.current
    audio.context.resume()
    audio.gain.gain.setTargetAtTime(0.028, audio.context.currentTime, 0.25)

    return () => {}
  }, [enabled])

  useEffect(() => () => {
    const audio = audioRef.current
    if (!audio) return
    audio.source.stop()
    audio.lfo.stop()
    audio.context.close()
    audioRef.current = null
  }, [])
}
