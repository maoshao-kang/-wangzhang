// 学习点：音效全部用 WebAudio 现场合成，不加载外部音频文件；
// 音量跟随「设置 · 音画」实时变化。
let ctx = null
let master = null
let sfxGain = null
let volumes = { master: 70, sfx: 80, music: 40 }

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
    master = ctx.createGain()
    sfxGain = ctx.createGain()
    sfxGain.connect(master)
    master.connect(ctx.destination)
    applyVolumes()
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

function applyVolumes() {
  if (!master) return
  master.gain.value = Math.max(0, Math.min(1, volumes.master / 100))
  sfxGain.gain.value = Math.max(0, Math.min(1, volumes.sfx / 100))
}

export function setAudioVolumes(next = {}) {
  volumes = { ...volumes, ...next }
  applyVolumes()
}

function tone(freq, start, dur, type = 'sine', gain = 0.2, slide = 0) {
  if (!ensure()) return
  const t0 = ctx.currentTime + start
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur)
  g.gain.setValueAtTime(gain, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g)
  g.connect(sfxGain)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

export function unlockAudio() {
  ensure()
}

export function playSfx(name) {
  if (!ctx) return
  switch (name) {
    case 'flip':
      tone(320, 0, 0.12, 'triangle', 0.12, 120)
      break
    case 'chip':
      tone(880, 0, 0.07, 'sine', 0.1)
      tone(1320, 0.05, 0.08, 'sine', 0.08)
      break
    case 'skill':
      tone(520, 0, 0.12, 'triangle', 0.14)
      tone(780, 0.1, 0.18, 'sine', 0.12)
      break
    case 'checkpoint':
      tone(440, 0, 0.1, 'sine', 0.12)
      tone(660, 0.09, 0.16, 'sine', 0.12)
      break
    case 'death':
      tone(160, 0, 0.4, 'sawtooth', 0.2, -90)
      break
    case 'correct':
      tone(660, 0, 0.1, 'sine', 0.15)
      tone(990, 0.09, 0.2, 'sine', 0.13)
      break
    case 'wrong':
      tone(220, 0, 0.22, 'square', 0.12, -80)
      break
    case 'click':
      tone(520, 0, 0.05, 'triangle', 0.08)
      break
    case 'finish':
      tone(523, 0, 0.12, 'triangle', 0.12)
      tone(659, 0.12, 0.12, 'triangle', 0.12)
      tone(784, 0.24, 0.24, 'triangle', 0.13)
      break
    default:
      break
  }
}