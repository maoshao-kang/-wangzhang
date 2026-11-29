// 学习点：服务端复用与前端完全相同的 schema / spec / grade 代码，
// 保证联机判分、乱序抽题、字段清洗与单机练习结果一致。
import { BUILTIN_QUESTIONS } from '../shared/questions/index.js'
import { normalizeQuestion, validateQuestion } from '../apps/plane-hall/src/quiz/schema.js'
import { gradeQuestion, correctAnswerText } from '../apps/plane-hall/src/quiz/grade.js'
import {
  normalizeSpec, resolveSpec, shuffle, sanitizeQuestionForPlayer
} from '../apps/plane-hall/src/quiz/spec.js'
import { canonicalModuleId } from '../shared/quiz/balls.js'
import { store } from './store.js'

const builtinPool = BUILTIN_QUESTIONS.map((q) =>
  normalizeQuestion({ ...q, module: canonicalModuleId(q.module) }, { source: 'builtin' })
)
const ONLINE_TYPES = ['choice', 'fill', 'short']

export const PRESETS = [
  {
    id: 'preset-mixed',
    title: '内置题库 · 混合 20 题',
    spec: { title: '内置题库 · 混合 20 题', target: 'runner', types: ONLINE_TYPES, source: 'builtin', count: 20, order: 'random' }
  },
  {
    id: 'preset-basic',
    title: '内置题库 · 基础 12 题',
    spec: { title: '内置题库 · 基础 12 题', target: 'runner', types: ONLINE_TYPES, source: 'builtin', count: 12, order: 'random', difficulty: 1 }
  },
  {
    id: 'preset-advanced',
    title: '内置题库 · 挑战 10 题',
    spec: { title: '内置题库 · 挑战 10 题', target: 'runner', types: ONLINE_TYPES, source: 'builtin', count: 10, order: 'random', difficulty: 3 }
  }
]

function userPool() {
  return store
    .loadQuestions()
    .map((q) => normalizeQuestion({ ...q, module: canonicalModuleId(q.module) }, { source: 'user' }))
    .filter(Boolean)
}

export function allQuestionsForServer() {
  return [...builtinPool, ...userPool()]
}

export function getPresetSpec(id) {
  const hit = PRESETS.find((p) => p.id === id)
  return hit ? normalizeSpec({ ...hit.spec, target: 'runner' }) : null
}

export function savedSpecs() {
  return store.loadSpecs()
}

export function findSavedSpec(id) {
  const hit = store.loadSpecs().find((s) => s.id === id)
  return hit ? normalizeSpec({ ...hit.spec, id: hit.id, target: 'runner' }) : null
}

/** 服务端解析题单：代码题剔除、题量为 0 报错，返回含答案的完整题库 */
export function resolveForServer(specRaw) {
  const spec = normalizeSpec({ ...specRaw, target: 'runner' })
  const pool = allQuestionsForServer()
  const resolved = resolveSpec(spec, pool)
  const questions = resolved.questions.filter((q) => ONLINE_TYPES.includes(q.type))
  const available = resolved.matched.filter((q) => ONLINE_TYPES.includes(q.type)).length
  const removedCode = resolved.questions.length - questions.length
  const typeCount = {}
  for (const q of questions) typeCount[q.type] = (typeCount[q.type] || 0) + 1
  const userCount = questions.filter((q) => q.source === 'user').length
  const missing = spec.questionIds.length ? 0 : Math.max(0, spec.count - questions.length)

  let error = ''
  if (!questions.length) {
    error = removedCode
      ? `题单全是代码题（已剔除 ${removedCode} 道），联机至少需要 1 道选择 / 填空 / 问答题`
      : '题单为空：没有可用的选择 / 填空 / 问答题'
  }

  return {
    spec,
    questions,
    available,
    missing,
    typeCount,
    sourceCount: { builtin: questions.length - userCount, user: userCount },
    removedCode,
    error
  }
}

/** 解析 preset id / 保存的 specId / 直接 spec 对象；无 id 时用默认内置题单 */
export function resolveSpecByIdOrObject({ specId, spec, fallbackPreset = 'preset-mixed' }) {
  let raw = null
  let id = specId || fallbackPreset
  if (spec && typeof spec === 'object') {
    raw = spec
    id = 'custom'
  } else if (specId) {
    raw = getPresetSpec(specId) || findSavedSpec(specId)
    if (!raw) return { ok: false, reason: '题单不存在：请重新上传或选择内置题单' }
  } else {
    raw = getPresetSpec(fallbackPreset)
  }
  const resolved = resolveForServer(raw)
  if (resolved.error) return { ok: false, reason: resolved.error }
  return { ok: true, id, ...resolved }
}

export function specMetaOf(resolved, id) {
  return {
    id,
    title: resolved.spec.title || '未命名题单',
    count: resolved.questions.length,
    typeCount: resolved.typeCount,
    sourceCount: resolved.sourceCount,
    removedCode: resolved.removedCode,
    missing: resolved.missing
  }
}

/** 发题清洗：去掉答案类字段，选择题打乱选项但保留选项 id */
export function sanitizeForPlayer(question) {
  return sanitizeQuestionForPlayer(question)
}

export function grade(q, answer) {
  return gradeQuestion(q, answer)
}

export function answerText(q) {
  return correctAnswerText(q)
}

export { ONLINE_TYPES, normalizeSpec, normalizeQuestion, validateQuestion, shuffle }

/** 上传题单：只接受合法 spec，返回保存后的 spec 与可用题数 */
export function saveUploadedSpec(rawSpec, nickname = '') {
  const spec = normalizeSpec({ ...rawSpec, target: 'runner' })
  const types = spec.types.filter((t) => t !== 'code')
  spec.types = types.length ? types : ['choice']
  spec.title = String(spec.title || '').trim().slice(0, 40) || '我的联机题单'
  const resolved = resolveForServer(spec)
  if (resolved.error) return { ok: false, reason: resolved.error, removedCode: resolved.removedCode }
  const id = `net-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const record = {
    id,
    nickname: String(nickname || '').slice(0, 16),
    spec: { ...spec, id, createdAt: Date.now(), updatedAt: Date.now() },
    meta: specMetaOf(resolved, id),
    createdAt: Date.now()
  }
  const list = store.loadSpecs()
  // 同名同昵称覆盖旧记录，避免列表膨胀
  const next = list.filter((s) => !(s.nickname === record.nickname && s.spec.title === record.spec.title))
  next.unshift(record)
  store.saveSpecs(next.slice(0, 60))
  return { ok: true, specId: id, meta: record.meta }
}