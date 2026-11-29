// 学习点：所有音效用 WebAudio 现场合成，不依赖外部音频文件；
// 音量设置实时生效，首次交互后才创建音频上下文，避免自动播放被拦截。
let ctx = null
let master = null
let sfxBus = null
let musicBus = null
let ambient = null
let vols = { master: 70, sfx: 80, music: 40 }

export function applyAudioSettings(values = {}) {
  vols = {
    master: Number(values.masterVolume ?? vols.master),
    sfx: Number(values.sfxVolume ?? vols.sfx),
    music: Number(values.musicVolume ?? vols.music)
  }
  if (!ctx) return
  const t = ctx.currentTime
  master.gain.setTargetAtTime((vols.master / 100) * 0.9, t, 0.05)
  sfxBus.gain.setTargetAtTime((vols.sfx / 100) * 0.9, t, 0.05)
  musicBus.gain.setTargetAtTime((vols.music / 100) * 0.16, t, 0.05)
}

export function ensureAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    return ctx
  }
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  sfxBus = ctx.createGain()
  musicBus = ctx.createGain()
  sfxBus.connect(master)
  musicBus.connect(master)
  master.connect(ctx.destination)
  applyAudioSettings()
  return ctx
}

function tone({ freq = 440, endFreq = freq, type = 'sine', dur = 0.12, vol = 0.2, delay = 0, attack = 0.005 }) {
  if (!ensureAudio() || vols.sfx <= 0) return
  const t0 = ctx.currentTime + delay
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g)
  g.connect(sfxBus)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

function noise(dur = 0.25, vol = 0.2, delay = 0) {
  if (!ensureAudio() || vols.sfx <= 0) return
  const t0 = ctx.currentTime + delay
  const len = Math.floor(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const ch = buf.getChannelData(0)
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = ctx.createBufferSource()
  src.buffer = buf
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(1600, t0)
  filter.frequency.exponentialRampToValueAtTime(180, t0 + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(vol, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(filter)
  filter.connect(g)
  g.connect(sfxBus)
  src.start(t0)
}

const SFX = {
  click: () => tone({ freq: 660, endFreq: 880, type: 'square', dur: 0.05, vol: 0.06 }),
  hover: () => tone({ freq: 520, type: 'sine', dur: 0.04, vol: 0.03 }),
  shoot: () => tone({ freq: 760, endFreq: 240, type: 'sawtooth', dur: 0.09, vol: 0.13 }),
  hit: () => {
    tone({ freq: 200, endFreq: 90, type: 'triangle', dur: 0.1, vol: 0.16 })
    noise(0.08, 0.08)
  },
  explode: () => {
    noise(0.42, 0.22)
    tone({ freq: 120, endFreq: 40, type: 'sine', dur: 0.4, vol: 0.2 })
  },
  dash: () => tone({ freq: 300, endFreq: 1200, type: 'sine', dur: 0.18, vol: 0.12 }),
  pickup: () => {
    tone({ freq: 1046, type: 'sine', dur: 0.07, vol: 0.1 })
    tone({ freq: 1568, type: 'sine', dur: 0.09, vol: 0.08, delay: 0.06 })
  },
  wrong: () => {
    tone({ freq: 220, endFreq: 160, type: 'square', dur: 0.16, vol: 0.14 })
    tone({ freq: 160, endFreq: 110, type: 'square', dur: 0.2, vol: 0.12, delay: 0.12 })
  },
  correct: () => {
    ;[523, 659, 784].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 0.16, vol: 0.12, delay: i * 0.07 }))
  },
  start: () => {
    ;[392, 523, 659, 784].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.22, vol: 0.1, delay: i * 0.09 }))
  },
  levelup: () => {
    ;[523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 0.28, vol: 0.11, delay: i * 0.08 }))
  },
  win: () => {
    ;[523, 659, 784, 1046, 1318].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.35, vol: 0.1, delay: i * 0.1 }))
  },
  lose: () => {
    ;[392, 330, 262, 196].forEach((f, i) => tone({ freq: f, type: 'sawtooth', dur: 0.3, vol: 0.07, delay: i * 0.11 }))
  },
  flip: () => tone({ freq: 180, endFreq: 620, type: 'triangle', dur: 0.16, vol: 0.12 }),
  warn: () => {
    tone({ freq: 880, type: 'square', dur: 0.07, vol: 0.06 })
    tone({ freq: 880, type: 'square', dur: 0.07, vol: 0.06, delay: 0.12 })
  },
  tick: () => tone({ freq: 1200, type: 'sine', dur: 0.03, vol: 0.03 })
}

export function playSfx(name) {
  try {
    SFX[name]?.()
  } catch {
    /* 音频失败不影响游戏 */
  }
}

const AMBIENT_FREQ = {
  plane: [55, 82.41, 110],
  hall: [49, 73.42, 98],
  runner: [58.27, 87.31, 116.54]
}

export function startAmbient(kind = 'plane') {
  if (!ensureAudio()) return
  stopAmbient()
  const freqs = AMBIENT_FREQ[kind] || AMBIENT_FREQ.plane
  const t = ctx.currentTime
  const group = []
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(0.5, t + 2.5)
  g.connect(musicBus)
  freqs.forEach((f, i) => {
    const osc = ctx.createOscillator()
    osc.type = i === 0 ? 'sine' : 'triangle'
    osc.frequency.value = f
    osc.detune.value = i * 6 - 6
    const og = ctx.createGain()
    og.gain.value = i === 0 ? 0.8 : 0.25
    osc.connect(og)
    og.connect(g)
    osc.start(t)
    group.push(osc)
  })
  const lfo = ctx.createOscillator()
  const lfoGain = ctx.createGain()
  lfo.frequency.value = 0.07
  lfoGain.gain.value = 0.18
  lfo.connect(lfoGain)
  lfoGain.connect(g.gain)
  lfo.start(t)
  group.push(lfo)
  ambient = { group, gain: g }
}

export function stopAmbient() {
  if (!ambient || !ctx) return
  const { group, gain } = ambient
  ambient = null
  const t = ctx.currentTime
  try {
    gain.gain.cancelScheduledValues(t)
    gain.gain.setTargetAtTime(0.0001, t, 0.2)
    group.forEach((osc) => osc.stop(t + 0.8))
  } catch {
    /* 已停止 */
  }
}

export function audioState() {
  return { ready: !!ctx, ...vols }
}