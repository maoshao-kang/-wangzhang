// 学习点：音效全部由 WebAudio 现场合成，不加载任何外部音频文件，离线可用。

let ctx = null
let master = null
let sfxGain = null
let enabled = true

function ensure() {
  if (ctx) return ctx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  sfxGain = ctx.createGain()
  master.gain.value = 0.7
  sfxGain.gain.value = 0.8
  sfxGain.connect(master)
  master.connect(ctx.destination)
  return ctx
}

export function setAudio({ masterVolume = 70, sfxVolume = 80, sound = true } = {}) {
  enabled = sound !== false
  ensure()
  if (!ctx) return
  master.gain.value = Math.max(0, Math.min(1, masterVolume / 100))
  sfxGain.gain.value = Math.max(0, Math.min(1, sfxVolume / 100))
}

function tone(freq, dur, { type = 'square', gain = 0.18, slide = 0, delay = 0 } = {}) {
  if (!enabled) return
  const ac = ensure()
  if (!ac) return
  if (ac.state === 'suspended') ac.resume().catch(() => {})
  const t0 = ac.currentTime + delay
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g)
  g.connect(sfxGain)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

export function playSfx(name) {
  switch (name) {
    case 'jump':
      tone(420, 0.14, { type: 'square', gain: 0.12, slide: 260 })
      break
    case 'coin':
      tone(980, 0.09, { type: 'triangle', gain: 0.14 })
      tone(1320, 0.12, { type: 'triangle', gain: 0.12, delay: 0.06 })
      break
    case 'stomp':
      tone(240, 0.12, { type: 'square', gain: 0.16, slide: -120 })
      break
    case 'correct':
      tone(660, 0.12, { type: 'triangle', gain: 0.16 })
      tone(880, 0.14, { type: 'triangle', gain: 0.15, delay: 0.1 })
      tone(1180, 0.18, { type: 'triangle', gain: 0.13, delay: 0.22 })
      break
    case 'wrong':
      tone(220, 0.18, { type: 'sawtooth', gain: 0.14, slide: -90 })
      tone(160, 0.24, { type: 'sawtooth', gain: 0.12, delay: 0.12 })
      break
    case 'hurt':
      tone(180, 0.22, { type: 'square', gain: 0.18, slide: -80 })
      break
    case 'gate':
      tone(520, 0.2, { type: 'triangle', gain: 0.14, slide: 260 })
      tone(780, 0.3, { type: 'triangle', gain: 0.12, delay: 0.14 })
      break
    case 'checkpoint':
      tone(740, 0.12, { type: 'sine', gain: 0.16 })
      tone(980, 0.2, { type: 'sine', gain: 0.14, delay: 0.1 })
      break
    case 'boss':
      tone(90, 0.4, { type: 'sawtooth', gain: 0.16, slide: -30 })
      tone(130, 0.3, { type: 'square', gain: 0.1, delay: 0.18 })
      break
    case 'clear':
      ;[523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, { type: 'triangle', gain: 0.15, delay: i * 0.13 }))
      break
    case 'click':
      tone(620, 0.06, { type: 'square', gain: 0.08 })
      break
    default:
      tone(520, 0.08, { type: 'square', gain: 0.08 })
  }
}
