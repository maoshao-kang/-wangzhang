// 学习点：房间规则白名单 + 范围校验，服务端绝不信任客户端传来的任意字段。
export const ROOM_DEFAULTS = {
  levelTimeLimit: 90,
  lives: 3,
  infiniteLives: false,
  levelsPerMatch: 5,
  skillDensity: 1,
  skillTypes: ['shield', 'slow', 'magnet'],
  questionTimeChoice: 20,
  questionTimeFill: 20,
  questionTimeShort: 30,
  knowledgeGate: false
}

export const SKILL_TYPES = ['shield', 'slow', 'magnet', 'star']

export const ROOM_FIELDS = [
  { key: 'levelTimeLimit', label: '每关时限（秒）', type: 'range', min: 0, max: 180, step: 30, apply: 'live' },
  { key: 'lives', label: '生命数', type: 'range', min: 1, max: 5, step: 1, apply: 'nextLevel' },
  { key: 'infiniteLives', label: '无限生命', type: 'toggle', apply: 'live' },
  { key: 'levelsPerMatch', label: '每组关卡数', type: 'range', min: 1, max: 10, step: 1, apply: 'nextLevel' },
  { key: 'skillDensity', label: '技能密度', type: 'range', min: 0, max: 3, step: 1, apply: 'live' },
  { key: 'skillTypes', label: '技能类型', type: 'multi', options: SKILL_TYPES, apply: 'live' },
  { key: 'questionTimeChoice', label: '选择题时限（秒）', type: 'range', min: 10, max: 30, step: 1, apply: 'nextQuestion' },
  { key: 'questionTimeFill', label: '填空题时限（秒）', type: 'range', min: 10, max: 30, step: 1, apply: 'nextQuestion' },
  { key: 'questionTimeShort', label: '问答题时限（秒）', type: 'range', min: 15, max: 45, step: 1, apply: 'nextQuestion' },
  { key: 'knowledgeGate', label: '知识门（终点答题）', type: 'toggle', apply: 'live' }
]

export function defaultRoomConfig() {
  return { ...ROOM_DEFAULTS, skillTypes: [...ROOM_DEFAULTS.skillTypes] }
}

function intIn(v, min, max) {
  const n = Number(v)
  return Number.isInteger(n) && n >= min && n <= max
}

/** 校验单个字段；未知字段、越界值一律拒绝，不做静默截断 */
export function validateRoomField(key, value) {
  switch (key) {
    case 'levelTimeLimit':
      // C8：0 = 不限时，其余只能 30–180
      return { ok: value === 0 || intIn(value, 30, 180) }
    case 'lives':
      return { ok: intIn(value, 1, 5) }
    case 'infiniteLives':
      return { ok: typeof value === 'boolean' }
    case 'levelsPerMatch':
      return { ok: intIn(value, 1, 10) }
    case 'skillDensity':
      return { ok: intIn(value, 0, 3) }
    case 'skillTypes':
      return {
        ok: Array.isArray(value) && value.every((v) => SKILL_TYPES.includes(v)) && new Set(value).size === value.length
      }
    case 'questionTimeChoice':
      return { ok: intIn(value, 10, 30) }
    case 'questionTimeFill':
      return { ok: intIn(value, 10, 30) }
    case 'questionTimeShort':
      return { ok: intIn(value, 15, 45) }
    case 'knowledgeGate':
      return { ok: typeof value === 'boolean' }
    default:
      return { ok: false }
  }
}

/** 合并 patch，返回新配置与改动列表；任一非法则整体拒绝 */
export function applyRoomPatch(current, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, reason: '设置格式不正确' }
  }
  const keys = Object.keys(patch)
  if (!keys.length) return { ok: false, reason: '没有需要修改的字段' }
  if (keys.length > 20) return { ok: false, reason: '一次修改的字段过多' }

  const next = { ...current, skillTypes: [...current.skillTypes] }
  const changed = []
  for (const key of keys) {
    const check = validateRoomField(key, patch[key])
    if (!check.ok) {
      const field = ROOM_FIELDS.find((f) => f.key === key)
      return { ok: false, reason: `「${field?.label || key}」的取值不合法` }
    }
    const before = current[key]
    const after = key === 'skillTypes' ? [...new Set(patch[key])] : patch[key]
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      changed.push({ key, before, after })
      next[key] = after
    }
  }
  if (!changed.length) return { ok: true, config: current, changed: [] }
  return { ok: true, config: next, changed }
}

export function isDefaultConfig(config) {
  return JSON.stringify(normalizeConfig(config)) === JSON.stringify(defaultRoomConfig())
}

export function normalizeConfig(raw = {}) {
  const out = defaultRoomConfig()
  for (const f of ROOM_FIELDS) {
    if (!(f.key in raw)) continue
    const r = validateRoomField(f.key, raw[f.key])
    if (r.ok) out[f.key] = f.key === 'skillTypes' ? [...new Set(raw[f.key])] : raw[f.key]
  }
  return out
}

export function questionTimeOf(config, type) {
  if (type === 'choice') return config.questionTimeChoice
  if (type === 'fill') return config.questionTimeFill
  if (type === 'short') return config.questionTimeShort
  return 20
}