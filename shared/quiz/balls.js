// 知识球口径：一颗完整球是一个知识球，球面光点才是知识点。
// 内置前端知识合并为 front 球；旧数据里的 1–16 模块 ID 只作为分类信息兼容。
import { KNOWLEDGE } from '../knowledge/index.js'

export const FRONT_BALL_ID = 'front'
export const FRONT_BALL_NAME = '前端知识'

const LEGACY_BUILTIN_MODULE_IDS = new Set(KNOWLEDGE.map((m) => String(m.moduleId)))

export function isLegacyBuiltinModuleId(id) {
  return LEGACY_BUILTIN_MODULE_IDS.has(String(id ?? ''))
}

export function canonicalModuleId(id) {
  const value = String(id ?? '')
  return LEGACY_BUILTIN_MODULE_IDS.has(value) ? FRONT_BALL_ID : value
}

export function canonicalModuleList(list) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(list) ? list : []) {
    const id = canonicalModuleId(raw)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export function builtinCategoryOfModuleId(id) {
  return KNOWLEDGE.find((m) => String(m.moduleId) === String(id)) || null
}
