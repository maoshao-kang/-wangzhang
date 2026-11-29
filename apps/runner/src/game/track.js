// 学习点：关卡由「种子 + 难度」确定性生成，同一局所有玩家共用相同主题与速度，
// 障碍密度、翻转频率随关卡提升，第 5 关约为第 1 关的 1.6 倍速。

export const THEMES = [
  { name: '近地轨道', sky: 0x071426, fog: 0x0a1e38, accent: 0x57f2ff, accent2: 0xffb84d, star: 0x9fe8ff },
  { name: '陨石带', sky: 0x120b18, fog: 0x241226, accent: 0xff9f6b, accent2: 0xffd07a, star: 0xffc2a1 },
  { name: '数据洪流', sky: 0x03151c, fog: 0x06242e, accent: 0x57ffd2, accent2: 0x5ea8ff, star: 0x98ffe9 },
  { name: '量子回廊', sky: 0x0c0a20, fog: 0x161233, accent: 0xb28bff, accent2: 0x57f2ff, star: 0xd8c4ff },
  { name: 'AI 核心', sky: 0x1a0712, fog: 0x2a0d1d, accent: 0xff5e7a, accent2: 0xffb84d, star: 0xffb8c6 }
]

export function speedOf(level) {
  // 第 1 关 10.5，第 5 关 16.5（约 1.57 倍）；第 10 关 24
  return 9 + Math.min(10, Math.max(1, level)) * 1.5
}

export function lengthOf(level) {
  return 780 + (Math.min(10, Math.max(1, level)) - 1) * 60
}

export function themeOf(level) {
  return THEMES[(Math.max(1, level) - 1) % THEMES.length]
}

export function mulberry32(seed) {
  let a = seed >>> 0
  return function rng() {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const OBSTACLE_WIDTH = { spike: 0.95, laser: 0.5, saw: 1.3, drone: 1.15, spikeball: 1.6, gap: 2.4 }

export function generateLevel(level, seed = 1, config = {}) {
  const rng = mulberry32((seed + level * 7919) >>> 0)
  const theme = themeOf(level)
  const speed = speedOf(level)
  const length = lengthOf(level)
  const diff = Math.min(1, (level - 1) / 8)

  const obstacles = []
  let d = 38
  let lastLane = 'top'
  while (d < length - 22) {
    const roll = rng()
    let type = 'spike'
    if (roll > 0.8) type = 'drone'
    else if (roll > 0.66) type = 'spikeball'
    else if (roll > 0.5) type = 'saw'
    else if (roll > 0.38) type = 'laser'
    else if (roll > 0.28) type = 'gap'
    const lane = rng() < 0.5 ? 'top' : 'bottom'
    obstacles.push({
      id: `o-${d.toFixed(1)}-${lane}`,
      type,
      lane,
      d,
      w: OBSTACLE_WIDTH[type],
      phase: rng() * Math.PI * 2,
      spin: (0.8 + rng() * 1.6) * (rng() < 0.5 ? -1 : 1)
    })
    lastLane = lane
    // 另一条跑道再放一枚，但沿轨道错开 3.8 单位以上，保证可以翻面躲开
    if (rng() < 0.24 + diff * 0.18) {
      const other = lane === 'top' ? 'bottom' : 'top'
      const d2 = d + 4 + rng() * 2
      if (d2 < length - 22) {
        const type2 = ['spike', 'saw', 'laser', 'spikeball'][Math.floor(rng() * 4)]
        obstacles.push({
          id: `o-${d2.toFixed(1)}-${other}`,
          type: type2,
          lane: other,
          d: d2,
          w: OBSTACLE_WIDTH[type2],
          phase: rng() * Math.PI * 2,
          spin: (1 + rng()) * (rng() < 0.5 ? -1 : 1)
        })
      }
    }
    d += 11 + rng() * 6 - diff * 2.5
    if (lastLane === lane && d < 9) d = 9
  }

  const chips = []
  for (let cd = 52; cd < length - 24; cd += 7 + rng() * 5) {
    if (rng() < 0.62) {
      const lane = rng() < 0.5 ? 'top' : 'bottom'
      const n = rng() < 0.32 ? 5 : 1
      for (let i = 0; i < n; i++) {
        chips.push({
          id: `c-${cd.toFixed(1)}-${lane}-${i}`,
          d: cd + i * 0.8,
          lane,
          offset: n > 1 ? (i - (n - 1) / 2) * 0.26 : 0,
          collected: false
        })
      }
    }
  }

  const skillTypes = Array.isArray(config.skillTypes) && config.skillTypes.length ? config.skillTypes : ['shield', 'slow', 'magnet']
  const density = Math.max(0, Math.min(3, Number(config.skillDensity ?? 1)))
  const skillCount = Math.round(density * 3)
  const skills = []
  for (let i = 0; i < skillCount; i++) {
    const sd = 110 + ((i + 0.5) / Math.max(1, skillCount)) * (length - 190) + rng() * 16
    if (sd > length - 30) continue
    skills.push({
      id: `s-${i}-${sd.toFixed(1)}`,
      d: sd,
      lane: rng() < 0.5 ? 'top' : 'bottom',
      type: skillTypes[Math.floor(rng() * skillTypes.length)],
      taken: false
    })
  }

  const checkpoints = [
    { index: 1, d: Math.round(length * 0.34), passed: false },
    { index: 2, d: Math.round(length * 0.68), passed: false }
  ]

  return {
    level,
    seed,
    theme,
    speed,
    length,
    obstacles: obstacles.sort((a, b) => a.d - b.d),
    chips: chips.sort((a, b) => a.d - b.d),
    skills,
    checkpoints,
    finish: length
  }
}