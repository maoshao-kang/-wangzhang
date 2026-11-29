// 学习点：5 套关卡模板是纯 JSON 数据，背景图只做视觉层，碰撞完全由 platforms / hazardZones 决定。
// 坐标约定：1 单位 ≈ 1 个角色身高；platform.x / y 是左下角，player.x 是脚底中心，player.y 是脚底。
import { KNOWLEDGE } from '@shared/knowledge/index.js'

// 内置模板按分类取知识点，避免合并成一颗前端球后每关都抽到全部 57 个知识点。
const pointsOfModules = (ids) => {
  const wanted = new Set((ids || []).map(String))
  return KNOWLEDGE.filter((m) => wanted.has(String(m.moduleId)))
    .flatMap((m) => (m.points || []).map((p) => String(p.id)))
}
const scopeOfModules = (ids) => ({ modules: [], points: pointsOfModules(ids) })

export const LEVEL_WIDTH_MIN = 60
export const LEVEL_WIDTH_MAX = 160
export const PLATFORM_LIMIT = 200

export const CHARACTER_LIMITS = {
  maxHp: { min: 1, max: 5, step: 1, default: 3, unit: '心' },
  jumpHeight: { min: 1.2, max: 4.5, step: 0.1, default: 2.5, unit: '格' },
  moveSpeed: { min: 3, max: 9, step: 0.5, default: 6, unit: '格/秒' }
}

const GRAVITY_ABS = 18

function clampNumber(value, min, max, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}

export function characterStats(level) {
  const rules = level?.rules || {}
  return {
    maxHp: Math.round(clampNumber(rules.maxHp, 1, 5, 3)),
    jumpHeight: Math.round(clampNumber(rules.jumpHeight, 1.2, 4.5, 2.5) * 10) / 10,
    moveSpeed: Math.round(clampNumber(rules.moveSpeed, 3, 9, 6) * 2) / 2
  }
}

/** 由关卡参数推导跳跃初速与平地满速可跨距离，编辑器和可达性检查共用 */
export function characterProfile(level) {
  const stats = characterStats(level)
  const jumpSpeed = Math.sqrt(2 * GRAVITY_ABS * stats.jumpHeight)
  const airTime = (2 * jumpSpeed) / GRAVITY_ABS
  return { ...stats, jumpSpeed, airTime, maxGap: stats.moveSpeed * airTime }
}

const coinLine = (x1, y1, x2, y2, n) =>
  Array.from({ length: n }, (_, i) => ({
    x: Number((x1 + ((x2 - x1) * i) / Math.max(1, n - 1)).toFixed(2)),
    y: Number((y1 + ((y2 - y1) * i) / Math.max(1, n - 1)).toFixed(2))
  }))

const coinArc = (x, y, w, n) =>
  Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1)
    return { x: Number((x + w * t).toFixed(2)), y: Number((y + Math.sin(t * Math.PI) * 1.5).toFixed(2)) }
  })

const book = (id, x, y, modules, types = ['choice', 'fill', 'short', 'code']) => ({
  triggerId: id,
  x,
  y,
  triggerType: 'bookBlock',
  questionConfig: { scope: scopeOfModules(modules), questionType: types, count: 1, customQuestionList: null },
  onCorrect: 'unlock_gate + score+100 + hp+1',
  onWrong: 'hp-1, respawn_checkpoint'
})

const gate = (id, x, y, modules) => ({
  triggerId: id,
  x,
  y,
  triggerType: 'gate',
  questionConfig: { scope: scopeOfModules(modules), questionType: ['choice', 'fill', 'short', 'code'], count: 1, customQuestionList: null },
  onCorrect: 'open_gate',
  onWrong: 'hp-1, retry'
})

export const DEFAULT_LEVELS = [
  {
    levelId: 'island-01',
    levelName: '知识草原',
    chapter: '第一章',
    difficulty: 1,
    theme: 'grass',
    bgImage: 'levels/01-grass.webp',
    parTime: 150,
    width: 96,
    playerStart: { x: 3, y: 3.2 },
    checkpoints: [
      { x: 37, y: 3.2, id: 'cp1' },
      { x: 67, y: 3.2, id: 'cp2' }
    ],
    platforms: [
      { x: 0, y: 0, w: 30, h: 3.2, type: 'ground' },
      { x: 36, y: 0, w: 24, h: 3.2, type: 'ground' },
      { x: 66, y: 0, w: 30, h: 3.2, type: 'ground' },
      { x: 12, y: 5.2, w: 8, h: 0.6, type: 'floating' },
      { x: 22, y: 6.6, w: 7, h: 0.6, type: 'oneway' },
      { x: 42, y: 5.4, w: 9, h: 0.6, type: 'floating' },
      { x: 52, y: 7.2, w: 8, h: 0.6, type: 'oneway' },
      { x: 70, y: 5.4, w: 9, h: 0.6, type: 'floating' },
      { x: 80, y: 7.2, w: 8, h: 0.6, type: 'oneway' }
    ],
    hazardZones: [
      { x: 30, y: 0, w: 6, h: 2.6, type: 'water' },
      { x: 60, y: 0, w: 6, h: 2.6, type: 'water' }
    ],
    questionTriggers: [
      book('qt1', 14, 6.1, ['1', '2']),
      book('qt2', 48, 6.3, ['1', '2', '3']),
      gate('finishGate', 92, 3.2, ['1', '2', '3'])
    ],
    enemies: [],
    mechanisms: [],
    gates: [],
    boss: null,
    endPoint: { x: 93, y: 3.2, id: 'finishGate' },
    coins: [
      ...coinLine(6, 4.2, 11, 4.2, 5),
      ...coinArc(12, 6.1, 8, 5),
      ...coinLine(38, 4.2, 44, 4.2, 4),
      ...coinArc(42, 6.3, 9, 5),
      ...coinLine(68, 4.2, 78, 4.2, 6),
      ...coinArc(70, 6.4, 9, 4),
      ...coinLine(84, 4.2, 90, 4.2, 4)
    ],
    rules: { maxHp: 3, respawnAtCheckpoint: true, allowInfiniteHp: false },
    questionSpec: { modules: [], points: pointsOfModules(['1', '2', '3']), types: ['choice', 'fill', 'short', 'code'], count: 3 }
  },
  {
    levelId: 'island-02',
    levelName: '水晶瀑布',
    chapter: '第二章',
    difficulty: 2,
    theme: 'crystal',
    bgImage: 'levels/02-crystal.webp',
    parTime: 180,
    width: 112,
    playerStart: { x: 3, y: 3 },
    checkpoints: [
      { x: 40, y: 3, id: 'cp1' },
      { x: 66, y: 3, id: 'cp2' }
    ],
    platforms: [
      { x: 0, y: 0, w: 22, h: 3, type: 'ground' },
      { x: 32, y: 0, w: 18, h: 3, type: 'ground' },
      { x: 60, y: 0, w: 20, h: 3, type: 'ground' },
      { x: 90, y: 0, w: 22, h: 3, type: 'ground' },
      { x: 8, y: 5, w: 8, h: 0.6, type: 'floating' },
      { x: 24, y: 6, w: 6, h: 0.6, type: 'oneway' },
      { x: 34, y: 5.2, w: 8, h: 0.6, type: 'floating' },
      { x: 45, y: 7.2, w: 6, h: 0.6, type: 'oneway' },
      { x: 52, y: 5.4, w: 6, h: 0.6, type: 'oneway' },
      { x: 62, y: 6.4, w: 8, h: 0.6, type: 'floating' },
      { x: 74, y: 4.8, w: 6, h: 0.6, type: 'oneway' },
      { x: 82, y: 6, w: 6, h: 0.6, type: 'oneway' },
      { x: 94, y: 5.2, w: 8, h: 0.6, type: 'floating' },
      { x: 102, y: 6.4, w: 7, h: 0.6, type: 'oneway' }
    ],
    hazardZones: [
      { x: 22, y: 0, w: 10, h: 2.8, type: 'water' },
      { x: 50, y: 0, w: 10, h: 2.8, type: 'water' },
      { x: 80, y: 0, w: 10, h: 2.8, type: 'water' }
    ],
    questionTriggers: [
      book('qt1', 10, 5.9, ['3', '4']),
      book('qt2', 38, 6.1, ['4', '5']),
      book('qt3', 72, 5.4, ['5', '6']),
      gate('finishGate', 108, 3, ['3', '4', '5', '6'])
    ],
    enemies: [
      { x: 14, y: 3, type: 'crawler', patrol: { min: 5, max: 20 } },
      { x: 43, y: 3, type: 'crawler', patrol: { min: 34, max: 48 } },
      { x: 66, y: 3, type: 'bouncer' },
      { x: 72, y: 3, type: 'crawler', patrol: { min: 62, max: 78 } },
      { x: 98, y: 3, type: 'crawler', patrol: { min: 92, max: 106 } },
      { x: 100, y: 3, type: 'elite', patrol: { min: 91, max: 104 } }
    ],
    mechanisms: [
      { id: 'm1', type: 'movingPlatform', x: 52, y: 3.4, w: 6, h: 0.5, moveAxis: 'y', range: 2.4, speed: 1.1 }
    ],
    gates: [],
    boss: null,
    endPoint: { x: 109, y: 3, id: 'finishGate' },
    coins: [
      ...coinLine(5, 4, 20, 4, 6),
      ...coinArc(8, 5.8, 8, 4),
      ...coinArc(24, 6.8, 6, 4),
      ...coinLine(34, 4.2, 47, 4.2, 5),
      ...coinArc(45, 8, 6, 4),
      ...coinArc(52, 6.2, 6, 4),
      ...coinLine(62, 4.2, 78, 4.2, 5),
      ...coinArc(74, 5.6, 6, 3),
      ...coinLine(90, 4, 104, 4, 5),
      ...coinArc(102, 7.2, 7, 3)
    ],
    rules: { maxHp: 3, respawnAtCheckpoint: true, allowInfiniteHp: false },
    questionSpec: { modules: [], points: pointsOfModules(['3', '4', '5', '6']), types: ['choice', 'fill', 'short', 'code'], count: 4 }
  },
  {
    levelId: 'island-03',
    levelName: '云端遗迹',
    chapter: '第三章',
    difficulty: 3,
    theme: 'cloud',
    bgImage: 'levels/03-cloud.webp',
    parTime: 200,
    width: 128,
    playerStart: { x: 3, y: 3.6 },
    checkpoints: [
      { x: 30, y: 6.6, id: 'cp1' },
      { x: 74, y: 8, id: 'cp2' }
    ],
    platforms: [
      { x: 0, y: 2.6, w: 13, h: 1, type: 'cloud' },
      { x: 16, y: 4, w: 9, h: 1, type: 'cloud' },
      { x: 28, y: 5.6, w: 8, h: 1, type: 'cloud' },
      { x: 39, y: 4.2, w: 8, h: 1, type: 'cloud' },
      { x: 49, y: 6.4, w: 9, h: 1, type: 'cloud' },
      { x: 61, y: 5.2, w: 8, h: 1, type: 'cloud' },
      { x: 72, y: 7, w: 8, h: 1, type: 'cloud' },
      { x: 83, y: 5.4, w: 9, h: 1, type: 'cloud' },
      { x: 95, y: 7.2, w: 8, h: 1, type: 'cloud' },
      { x: 107, y: 5.4, w: 9, h: 1, type: 'cloud' },
      { x: 119, y: 3.2, w: 9, h: 1, type: 'cloud' }
    ],
    hazardZones: [],
    questionTriggers: [
      book('qt1', 18, 5.2, ['6', '7']),
      book('qt2', 51, 7.6, ['7', '8']),
      book('qt3', 98, 8.4, ['8', '9']),
      gate('finishGate', 124, 3.2, ['6', '7', '8', '9'])
    ],
    enemies: [
      { x: 34, y: 8, type: 'flyer', range: 5 },
      { x: 68, y: 9, type: 'flyer', range: 6 },
      { x: 100, y: 10, type: 'flyer', range: 5 },
      { x: 44, y: 5.2, type: 'crawler', patrol: { min: 40, max: 46 } }
    ],
    mechanisms: [
      { id: 'w1', type: 'wind', x: 39, y: 4.5, w: 20, h: 8, force: 4.5 },
      { id: 'w2', type: 'wind', x: 95, y: 5.5, w: 16, h: 7, force: -3.5 }
    ],
    gates: [{ id: 'midGate', x: 56.5, y: 5.2, w: 1.1, h: 4.6, unlock: 'qt2' }],
    boss: null,
    endPoint: { x: 125, y: 3.2, id: 'finishGate' },
    coins: [
      ...coinArc(2, 4.2, 10, 4),
      ...coinArc(16, 5.6, 9, 4),
      ...coinArc(28, 7.2, 8, 4),
      ...coinArc(39, 5.8, 8, 3),
      ...coinArc(49, 8, 9, 4),
      ...coinArc(61, 6.8, 8, 3),
      ...coinArc(72, 8.6, 8, 4),
      ...coinArc(83, 7, 9, 3),
      ...coinArc(95, 8.8, 8, 4),
      ...coinArc(107, 7, 9, 3),
      ...coinArc(119, 4.8, 9, 4)
    ],
    rules: { maxHp: 3, respawnAtCheckpoint: true, allowInfiniteHp: false },
    questionSpec: { modules: [], points: pointsOfModules(['6', '7', '8', '9']), types: ['choice', 'fill', 'short', 'code'], count: 4 }
  },
  {
    levelId: 'island-04',
    levelName: '熔岩机关',
    chapter: '第四章',
    difficulty: 4,
    theme: 'lava',
    bgImage: 'levels/04-lava.webp',
    parTime: 210,
    width: 118,
    playerStart: { x: 3, y: 3 },
    checkpoints: [
      { x: 27, y: 3, id: 'cp1' },
      { x: 72, y: 3, id: 'cp2' }
    ],
    platforms: [
      { x: 0, y: 0, w: 18, h: 3, type: 'ground' },
      { x: 26, y: 0, w: 16, h: 3, type: 'ground' },
      { x: 50, y: 0, w: 12, h: 3, type: 'ground' },
      { x: 70, y: 0, w: 18, h: 3, type: 'ground' },
      { x: 96, y: 0, w: 22, h: 3, type: 'ground' },
      { x: 8, y: 4.6, w: 7, h: 0.6, type: 'floating' },
      { x: 30, y: 5.4, w: 7, h: 0.6, type: 'oneway' },
      { x: 42, y: 6.2, w: 6, h: 0.6, type: 'oneway' },
      { x: 54, y: 4.6, w: 6, h: 0.6, type: 'floating' },
      { x: 66, y: 6.4, w: 6, h: 0.6, type: 'oneway' },
      { x: 74, y: 5, w: 7, h: 0.6, type: 'floating' },
      { x: 84, y: 6.6, w: 6, h: 0.6, type: 'oneway' },
      { x: 100, y: 5.2, w: 7, h: 0.6, type: 'floating' },
      { x: 108, y: 6.6, w: 7, h: 0.6, type: 'oneway' }
    ],
    hazardZones: [
      { x: 18, y: 0, w: 8, h: 2.8, type: 'lava' },
      { x: 42, y: 0, w: 8, h: 2.8, type: 'lava' },
      { x: 62, y: 0, w: 8, h: 2.8, type: 'lava' },
      { x: 88, y: 0, w: 8, h: 2.8, type: 'lava' },
      { x: 50, y: 0, w: 20, h: 1.1, type: 'lava', rising: { to: 2.6, speed: 0.18 } }
    ],
    questionTriggers: [
      book('qt1', 10, 5.5, ['9', '10']),
      book('qt2', 56, 5.5, ['10', '11']),
      book('qt3', 102, 6.1, ['11', '12']),
      gate('finishGate', 114, 3, ['9', '10', '11', '12'])
    ],
    enemies: [
      { x: 12, y: 3, type: 'crawler', patrol: { min: 5, max: 16 } },
      { x: 32, y: 3, type: 'bouncer' },
      { x: 58, y: 3, type: 'crawler', patrol: { min: 52, max: 60 } },
      { x: 68, y: 3, type: 'bouncer' },
      { x: 76, y: 3, type: 'crawler', patrol: { min: 72, max: 86 } },
      { x: 100, y: 3, type: 'elite', patrol: { min: 98, max: 108 } },
      { x: 104, y: 6, type: 'flyer', range: 4 }
    ],
    mechanisms: [
      { id: 'm1', type: 'movingPlatform', x: 43, y: 3.2, w: 6, h: 0.5, moveAxis: 'y', range: 2, speed: 1.4 },
      { id: 'g1', type: 'gear', x: 64, y: 3.2, w: 2.8, h: 2.8, speed: 1.6 },
      { id: 'g2', type: 'gear', x: 90, y: 4.2, w: 3.2, h: 3.2, speed: -1.2 }
    ],
    gates: [],
    boss: null,
    endPoint: { x: 115, y: 3, id: 'finishGate' },
    coins: [
      ...coinLine(5, 4, 14, 4, 4),
      ...coinArc(8, 5.4, 7, 3),
      ...coinArc(30, 6.2, 7, 3),
      ...coinArc(42, 7, 6, 3),
      ...coinLine(52, 4, 58, 4, 3),
      ...coinArc(66, 7.2, 6, 3),
      ...coinArc(74, 5.8, 7, 3),
      ...coinLine(96, 4, 106, 4, 4),
      ...coinArc(100, 6, 7, 3),
      ...coinArc(108, 7.4, 7, 3)
    ],
    rules: { maxHp: 3, respawnAtCheckpoint: true, allowInfiniteHp: false },
    questionSpec: { modules: [], points: pointsOfModules(['9', '10', '11', '12']), types: ['choice', 'fill', 'short', 'code'], count: 4 }
  },
  {
    levelId: 'island-05',
    levelName: '星核城堡',
    chapter: '终章',
    difficulty: 5,
    theme: 'starcore',
    bgImage: 'levels/05-starcore.webp',
    parTime: 240,
    width: 100,
    playerStart: { x: 3, y: 3 },
    checkpoints: [
      { x: 31, y: 3, id: 'cp1' },
      { x: 56, y: 3, id: 'cp2' }
    ],
    platforms: [
      { x: 0, y: 0, w: 24, h: 3, type: 'ground' },
      { x: 30, y: 0, w: 18, h: 3, type: 'ground' },
      { x: 54, y: 0, w: 16, h: 3, type: 'ground' },
      { x: 76, y: 0, w: 24, h: 3, type: 'ground' },
      { x: 8, y: 5, w: 7, h: 0.6, type: 'floating' },
      { x: 18, y: 6.6, w: 6, h: 0.6, type: 'oneway' },
      { x: 32, y: 5.2, w: 7, h: 0.6, type: 'floating' },
      { x: 42, y: 6.8, w: 6, h: 0.6, type: 'oneway' },
      { x: 56, y: 5.4, w: 8, h: 0.6, type: 'floating' },
      { x: 66, y: 7, w: 6, h: 0.6, type: 'oneway' },
      { x: 80, y: 5.6, w: 7, h: 0.6, type: 'floating' },
      { x: 88, y: 7.2, w: 6, h: 0.6, type: 'oneway' }
    ],
    hazardZones: [
      { x: 24, y: 0, w: 6, h: 2.8, type: 'lava' },
      { x: 48, y: 0, w: 6, h: 2.8, type: 'lava' },
      { x: 70, y: 0, w: 6, h: 2.8, type: 'lava' }
    ],
    questionTriggers: [
      book('qt1', 10, 6.1, ['13', '14']),
      book('qt2', 58, 6.5, ['14', '15']),
      {
        triggerId: 'boss',
        x: 63,
        y: 6.4,
        triggerType: 'boss',
        questionConfig: { scope: scopeOfModules(['13', '14', '15', '16']), questionType: ['choice', 'fill', 'short', 'code'], count: 3, customQuestionList: null },
        onCorrect: 'boss_damage',
        onWrong: 'boss_attack, hp-1'
      }
    ],
    enemies: [
      { x: 36, y: 3, type: 'crawler', patrol: { min: 31, max: 46 } },
      { x: 46, y: 8, type: 'flyer', range: 5 },
      { x: 60, y: 3, type: 'bouncer' },
      { x: 80, y: 3, type: 'crawler', patrol: { min: 77, max: 90 } }
    ],
    mechanisms: [
      { id: 'm1', type: 'movingPlatform', x: 24.5, y: 3.2, w: 6, h: 0.5, moveAxis: 'y', range: 2.2, speed: 1.2 }
    ],
    gates: [{ id: 'bossGate', x: 71.5, y: 3, w: 1.1, h: 5, unlock: 'boss' }],
    boss: {
      x: 82,
      y: 8.5,
      name: '错题吞噬者',
      phases: 3,
      triggerId: 'boss',
      arena: { minX: 56, maxX: 99 }
    },
    endPoint: { x: 96, y: 3, id: 'finishGate' },
    coins: [
      ...coinLine(5, 4, 20, 4, 6),
      ...coinArc(8, 5.8, 7, 4),
      ...coinArc(18, 7.4, 6, 3),
      ...coinLine(32, 4, 44, 4, 4),
      ...coinArc(42, 7.6, 6, 3),
      ...coinLine(56, 4, 66, 4, 4),
      ...coinArc(66, 7.8, 6, 3),
      ...coinLine(78, 4, 92, 4, 5),
      ...coinArc(88, 7.8, 6, 3)
    ],
    rules: { maxHp: 3, respawnAtCheckpoint: true, allowInfiniteHp: false },
    questionSpec: { modules: [], points: pointsOfModules(['13', '14', '15', '16']), types: ['choice', 'fill', 'short', 'code'], count: 5 }
  }
]

export function cloneLevel(level) {
  return JSON.parse(JSON.stringify(level))
}

export function defaultLevel(levelId) {
  const hit = DEFAULT_LEVELS.find((l) => l.levelId === levelId)
  return hit ? cloneLevel(hit) : null
}

export function levelWidth(level) {
  const right = Math.max(
    ...(level.platforms || []).map((p) => p.x + p.w),
    level.endPoint?.x || 0,
    ...(level.hazardZones || []).map((h) => h.x + h.w)
  )
  return Math.max(level.width || 0, right + 4, LEVEL_WIDTH_MIN)
}

/** 题目总数：gate 默认 1 题；Boss 关的终点门在 Boss 击败后自动开启，不再答题 */
export function questionPlan(level) {
  const plan = []
  for (const t of level.questionTriggers || []) {
    const count = t.triggerType === 'boss' ? Number(t.questionConfig?.count) || 3 : 1
    for (let i = 0; i < count; i++) plan.push({ triggerId: t.triggerId, phase: i, triggerType: t.triggerType })
  }
  return plan
}

export function normalizeLevel(raw) {
  const level = cloneLevel(raw || {})
  level.levelId = String(level.levelId || `custom-${Date.now().toString(36)}`)
  level.levelName = String(level.levelName || '未命名关卡').slice(0, 24)
  level.theme = ['grass', 'crystal', 'cloud', 'lava', 'starcore'].includes(level.theme) ? level.theme : 'grass'
  level.bgImage = String(level.bgImage || '')
  level.parTime = Math.max(30, Number(level.parTime) || 150)
  level.playerStart = level.playerStart || { x: 3, y: 3 }
  level.checkpoints = Array.isArray(level.checkpoints) ? level.checkpoints : []
  level.platforms = (Array.isArray(level.platforms) ? level.platforms : [])
    .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
    .slice(0, PLATFORM_LIMIT)
    .map((p) => ({
      x: Number(p.x),
      y: Number(p.y),
      w: Math.max(1, Number(p.w) || 4),
      h: Math.max(0.4, Number(p.h) || 0.6),
      type: ['ground', 'floating', 'oneway', 'cloud', 'gear'].includes(p.type) ? p.type : 'floating'
    }))
  level.hazardZones = (Array.isArray(level.hazardZones) ? level.hazardZones : []).map((h) => ({
    x: Number(h.x) || 0,
    y: Number(h.y) || 0,
    w: Math.max(1, Number(h.w) || 4),
    h: Math.max(0.4, Number(h.h) || 2),
    type: ['water', 'lava', 'void'].includes(h.type) ? h.type : 'lava',
    rising: h.rising ? { to: Number(h.rising.to) || 2.5, speed: Number(h.rising.speed) || 0.2 } : null
  }))
  level.questionTriggers = (Array.isArray(level.questionTriggers) ? level.questionTriggers : []).map((t, i) => {
    const type = ['bookBlock', 'gate', 'boss', 'enemy'].includes(t.triggerType) ? t.triggerType : 'bookBlock'
    const rawMotion = t.motion && typeof t.motion === 'object' ? t.motion : null
    const motion = rawMotion && ['x', 'y'].includes(rawMotion.axis) && Number(rawMotion.range) > 0 && Number(rawMotion.speed) > 0
      ? {
          axis: rawMotion.axis,
          range: Math.round(Math.max(0.5, Math.min(12, Number(rawMotion.range))) * 10) / 10,
          speed: Math.round(Math.max(0.2, Math.min(4, Number(rawMotion.speed))) * 10) / 10
        }
      : null
    const fallbackMode = type === 'bookBlock' ? 'bump' : type === 'enemy' ? 'touch' : type === 'boss' ? 'auto' : 'interact'
    const allowedModes = type === 'gate' ? ['touch', 'interact'] : ['bump', 'touch', 'interact']
    return {
      triggerId: String(t.triggerId || `qt${i + 1}`),
      x: Number(t.x) || 0,
      y: Number(t.y) || 0,
      triggerType: type,
      triggerMode:
        type === 'enemy'
          ? 'touch'
          : type === 'boss'
            ? 'auto'
            : allowedModes.includes(t.triggerMode)
              ? t.triggerMode
              : fallbackMode,
      motion: type === 'bookBlock' || type === 'enemy' ? motion : null,
      enemyType: ['crawler', 'bouncer', 'flyer', 'elite'].includes(t.enemyType) ? t.enemyType : 'crawler',
      questionConfig: {
        scope: t.questionConfig?.scope || { modules: [], points: [] },
        questionType: t.questionConfig?.questionType || ['choice', 'fill', 'short', 'code'],
        count: Math.max(1, Math.min(3, Number(t.questionConfig?.count) || 1)),
        customQuestionList: Array.isArray(t.questionConfig?.customQuestionList)
          ? t.questionConfig.customQuestionList.map(String).filter(Boolean).slice(0, 20)
          : null
      },
      onCorrect: String(t.onCorrect || ''),
      onWrong: String(t.onWrong || '')
    }
  })
  level.enemies = (Array.isArray(level.enemies) ? level.enemies : []).map((e) => ({
    x: Number(e.x) || 0,
    y: Number(e.y) || 0,
    type: ['crawler', 'bouncer', 'flyer', 'elite'].includes(e.type) ? e.type : 'crawler',
    patrol: e.patrol ? { min: Number(e.patrol.min) || 0, max: Number(e.patrol.max) || 0 } : null,
    range: Number(e.range) || 4
  }))
  level.mechanisms = (Array.isArray(level.mechanisms) ? level.mechanisms : []).map((m, i) => ({
    id: String(m.id || `m${i + 1}`),
    type: ['movingPlatform', 'gear', 'wind'].includes(m.type) ? m.type : 'movingPlatform',
    x: Number(m.x) || 0,
    y: Number(m.y) || 0,
    w: Math.max(1, Number(m.w) || 4),
    h: Math.max(0.5, Number(m.h) || 0.5),
    moveAxis: m.moveAxis === 'x' ? 'x' : 'y',
    range: Number(m.range) || 2,
    speed: Number(m.speed) || 1,
    force: Number(m.force) || 4
  }))
  level.gates = (Array.isArray(level.gates) ? level.gates : []).map((g) => ({
    id: String(g.id || 'gate'),
    x: Number(g.x) || 0,
    y: Number(g.y) || 0,
    w: Math.max(0.6, Number(g.w) || 1),
    h: Math.max(2, Number(g.h) || 4),
    unlock: String(g.unlock || '')
  }))
  level.coins = (Array.isArray(level.coins) ? level.coins : []).map((c) => ({ x: Number(c.x) || 0, y: Number(c.y) || 0 }))
  level.width = Math.max(level.width || 0, levelWidth(level))
  const rawRules = level.rules && typeof level.rules === 'object' ? level.rules : {}
  const stats = characterStats({ rules: rawRules })
  level.rules = {
    ...rawRules,
    ...stats,
    respawnAtCheckpoint: rawRules.respawnAtCheckpoint !== false,
    allowInfiniteHp: !!rawRules.allowInfiniteHp
  }
  level.endPoint = level.endPoint || { x: level.width - 4, y: 3, id: 'finishGate' }
  level.boss = level.boss || null
  level.questionSpec = level.questionSpec || { modules: [], types: ['choice', 'fill', 'short', 'code'], count: questionPlan(level).length }
  return level
}

/** 按关卡角色参数检查可达性：用跳跃初速与移动速度计算每段平台的最远水平距离 */
export function checkReachable(level) {
  const surfaces = (level.platforms || []).map((p) => ({ ...p, top: p.y + p.h }))
  if (!surfaces.length) return { ok: false, reason: '没有平台' }
  const start = level.playerStart || { x: 0, y: 0 }
  const startSurface = surfaces.find((p) => start.x >= p.x - 0.6 && start.x <= p.x + p.w + 0.6 && Math.abs(start.y - p.top) < 1.2)
  if (!startSurface) return { ok: false, reason: '出生点不在任何平台上' }
  const end = level.endPoint || { x: 0, y: 0 }
  const endSurface = surfaces.find((p) => end.x >= p.x - 1 && end.x <= p.x + p.w + 1)
  if (!endSurface) return { ok: false, reason: '终点不在任何平台上' }
  const profile = characterProfile(level)
  const v = profile.jumpSpeed
  const maxRise = profile.jumpHeight + 0.3
  const seen = new Set([startSurface])
  const queue = [startSurface]
  while (queue.length) {
    const cur = queue.shift()
    for (const next of surfaces) {
      if (seen.has(next)) continue
      const dx = Math.max(0, Math.max(next.x - (cur.x + cur.w), cur.x - (next.x + next.w)))
      const dy = next.top - cur.top
      if (dy > maxRise || dy < -12) continue
      const rise = Math.max(0, dy)
      const disc = v * v - 2 * GRAVITY_ABS * rise
      if (disc < 0) continue
      const airTime = (v + Math.sqrt(disc)) / GRAVITY_ABS
      if (dx <= profile.moveSpeed * airTime + 0.35) {
        seen.add(next)
        queue.push(next)
      }
    }
  }
  if (!seen.has(endSurface)) {
    return {
      ok: false,
      reason: `终点不可达：当前可跳 ${profile.jumpHeight.toFixed(1)} 格高、平地可跨约 ${profile.maxGap.toFixed(1)} 格，请缩短平台间距或提高角色跳跃 / 速度`
    }
  }
  if (!(level.questionTriggers || []).some((t) => t.triggerType === 'bookBlock' || t.triggerType === 'enemy')) {
    return { ok: false, reason: '至少需要 1 个书页方块或答题怪物' }
  }
  return { ok: true }
}
