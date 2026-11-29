// 学习点：设置读写集中处理，校验非法值、只影响本机对应存储键，不清进度。

import { reactive } from 'vue'
import { defaultsOf, findField, validateValue, allFields } from './schema.js'

const STORAGE_KEY = { plane: 'plane-settings', hall: 'hall-settings', runner: 'runner-settings', island: 'island-settings' }
const cache = new Map()

function read(module) {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY[module]) || 'null')
  } catch {
    return null
  }
}

export function loadSettings(module) {
  const out = defaultsOf(module)
  const saved = read(module)
  if (saved && saved.values && typeof saved.values === 'object') {
    for (const f of allFields(module)) {
      if (!(f.key in saved.values)) continue
      const r = validateValue(f, saved.values[f.key])
      if (r.ok) out[f.key] = r.value
    }
  }
  return out
}

export function saveSettings(module, values) {
  const payload = { schemaVersion: 1, module, values: { ...values }, updatedAt: Date.now() }
  try {
    localStorage.setItem(STORAGE_KEY[module], JSON.stringify(payload))
  } catch {
    /* 存储写满时静默失败，游戏仍可继续 */
  }
  return payload
}

export function getSettings(module) {
  return loadSettings(module)
}

/** 组件内共享的响应式设置（同模块多处调用拿到同一份） */
export function useSettings(module) {
  if (!cache.has(module)) {
    const state = reactive({ values: loadSettings(module) })
    cache.set(module, {
      state,
      setField(key, value) {
        const field = findField(module, key)
        const r = validateValue(field, value)
        if (!r.ok) return false
        state.values[key] = r.value
        saveSettings(module, state.values)
        return true
      },
      /** 批量写入（联机房间设置镜像用），任一字段非法则整体拒绝 */
      patch(patch) {
        const next = { ...state.values }
        for (const [k, v] of Object.entries(patch || {})) {
          const field = findField(module, k)
          const r = validateValue(field, v)
          if (!r.ok) return { ok: false, key: k }
          next[k] = r.value
        }
        Object.assign(state.values, next)
        saveSettings(module, state.values)
        return { ok: true }
      },
      reset() {
        Object.assign(state.values, defaultsOf(module))
        saveSettings(module, state.values)
      }
    })
  }
  const api = cache.get(module)
  return { values: api.state.values, setField: api.setField, patch: api.patch, reset: api.reset }
}

const AV_RX = /Volume$|^quality$|^screenShake$|^reduceMotion$/

/** 恢复默认音画：只重置音画字段，不影响题目、进度与键位 */
export function resetAudioVisual(module) {
  const values = loadSettings(module)
  for (const f of allFields(module)) {
    if (AV_RX.test(f.key)) values[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  }
  saveSettings(module, values)
  const cached = cache.get(module)
  if (cached) Object.assign(cached.state.values, values)
  return values
}