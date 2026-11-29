// 学习点：单机规则与联机规则共用同一份 schema，但单独落在本机存储里，
// 不依赖服务器，也不会把单机偏好带进联机房间。
import { reactive } from 'vue'
import { fieldsOf, validateValue } from '@plane/settings/schema.js'

const KEY = 'runner-practice'

export const RULE_FIELDS = fieldsOf('runner', 'custom').filter((f) => f.scope === 'room')
export const BOT_FIELDS = fieldsOf('runner', 'practice')
const ALL_FIELDS = [...RULE_FIELDS, ...BOT_FIELDS]

function defaults() {
  const out = {}
  for (const f of ALL_FIELDS) out[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  return out
}

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || 'null')
    return data && typeof data === 'object' && data.values ? data.values : null
  } catch {
    return null
  }
}

function load() {
  const out = defaults()
  const saved = read()
  if (!saved) return out
  for (const f of ALL_FIELDS) {
    if (!(f.key in saved)) continue
    const r = validateValue(f, saved[f.key])
    if (r.ok) out[f.key] = r.value
  }
  return out
}

const state = reactive({ values: load() })

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      schemaVersion: 1,
      values: state.values,
      updatedAt: Date.now()
    }))
  } catch {
    /* 存储写满时静默失败，本局仍可继续 */
  }
}

function setField(key, value) {
  const field = ALL_FIELDS.find((f) => f.key === key)
  const r = validateValue(field, value)
  if (!r.ok) return false
  state.values[key] = r.value
  persist()
  return true
}

function patch(values = {}) {
  const next = { ...state.values }
  for (const [k, v] of Object.entries(values)) {
    const field = ALL_FIELDS.find((f) => f.key === k)
    const r = validateValue(field, v)
    if (!r.ok) return { ok: false, key: k }
    next[k] = r.value
  }
  Object.assign(state.values, next)
  persist()
  return { ok: true }
}

function reset() {
  Object.assign(state.values, defaults())
  persist()
}

/** 冻结一份本局配置，后续调设置不会改到已经开始的比赛 */
export function snapshotPractice() {
  const out = {}
  for (const f of ALL_FIELDS) {
    const v = state.values[f.key]
    out[f.key] = Array.isArray(v) ? [...v] : v
  }
  return out
}

/** 只把玩法差异标成「自定义规则」，调整人机不触发 */
export function practiceCustomized() {
  const base = defaults()
  return RULE_FIELDS.some((f) => JSON.stringify(state.values[f.key]) !== JSON.stringify(base[f.key]))
}

export function difficultyLabel(value) {
  const field = BOT_FIELDS.find((f) => f.key === 'botDifficulty')
  return field?.options?.find((o) => o.value === value)?.label || '普通'
}

export function usePractice() {
  return { values: state.values, setField, patch, reset }
}