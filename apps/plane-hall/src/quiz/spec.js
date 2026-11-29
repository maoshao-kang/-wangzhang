// 学习点：题单（QuizSpec）是 A / B / C 的唯一取题入口，
// 抽题顺序固定为：范围 → 题型 → 来源 → 难度 → 去重 → 排序 → 取题量。

import { makeId } from './schema.js'
import { canonicalModuleId, canonicalModuleList } from '../../../../shared/quiz/balls.js'

export const SPEC_TARGETS = ['plane', 'runner', 'practice']

export function normalizeSpec(raw = {}) {
  const scope = raw.scope || {}
  const types = Array.isArray(raw.types) ? raw.types.filter((t) => ['choice', 'fill', 'short', 'code'].includes(t)) : []
  const count = Math.max(1, Math.min(10, Number(raw.count ?? 5) || 5))
  return {
    id: raw.id || makeId('spec'),
    schemaVersion: 1,
    title: String(raw.title || ''),
    target: SPEC_TARGETS.includes(raw.target) ? raw.target : 'practice',
    scope: {
      modules: canonicalModuleList(scope.modules),
      points: Array.isArray(scope.points) ? scope.points.map(String) : []
    },
    types: types.length ? types : ['choice'],
    source: ['all', 'builtin', 'user'].includes(raw.source) ? raw.source : 'all',
    count,
    questionIds: Array.isArray(raw.questionIds) ? raw.questionIds.map(String) : [],
    difficulty: raw.difficulty === 'mixed' || [1, 2, 3].includes(Number(raw.difficulty))
      ? (raw.difficulty === 'mixed' ? 'mixed' : Number(raw.difficulty))
      : 'mixed',
    order: raw.order === 'fixed' ? 'fixed' : 'random',
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now()
  }
}

export function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function inScope(q, scope) {
  const modules = scope?.modules || []
  const points = scope?.points || []
  if (!modules.length && !points.length) return true
  if (modules.includes(canonicalModuleId(q.module))) return true
  return (q.points || []).some((p) => points.includes(String(p)))
}

/**
 * 解析题单
 * @param {object} specRaw
 * @param {Array} pool 全部题目（已规范化）
 * @returns {{questions:Array, matched:Array, available:number, missing:number, typeCount:object, sourceCount:object, error?:string}}
 */
export function resolveSpec(specRaw, pool = []) {
  const spec = normalizeSpec(specRaw)
  let matched = []

  if (spec.questionIds.length) {
    const byId = new Map(pool.map((q) => [q.id, q]))
    matched = spec.questionIds.map((id) => byId.get(id)).filter(Boolean)
  } else {
    matched = pool.filter((q) => {
      if (!inScope(q, spec.scope)) return false
      if (spec.types.length && !spec.types.includes(q.type)) return false
      if (spec.source !== 'all' && q.source !== spec.source) return false
      if (spec.difficulty !== 'mixed' && Number(q.difficulty) !== Number(spec.difficulty)) return false
      return true
    })
    const seen = new Set()
    matched = matched.filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true)))
  }

  const typeCount = {}
  const sourceCount = { builtin: 0, user: 0 }
  for (const q of matched) {
    typeCount[q.type] = (typeCount[q.type] || 0) + 1
    sourceCount[q.source] = (sourceCount[q.source] || 0) + 1
  }

  const ordered = spec.order === 'random' ? shuffle(matched) : matched
  const questions = spec.questionIds.length
    ? ordered
    : ordered.slice(0, spec.count)

  return {
    spec,
    questions,
    matched,
    available: matched.length,
    missing: spec.questionIds.length ? 0 : Math.max(0, spec.count - matched.length),
    typeCount,
    sourceCount,
    error: questions.length === 0 ? '题单为空：没有符合条件的题目' : ''
  }
}

/** 生成「变量与类型 · 5 题 · 混合题型」这类标题 */
export function describeSpec(specRaw, modules = []) {
  const spec = normalizeSpec(specRaw)
  if (spec.title) return spec.title
  const names = []
  for (const id of spec.scope.modules) {
    const m = modules.find((x) => x.moduleId === String(id))
    if (m) names.push(m.moduleName)
  }
  for (const pid of spec.scope.points) {
    for (const m of modules) {
      const p = m.points?.find((x) => x.id === pid)
      if (p) names.push(p.name)
    }
  }
  const scopeName = names.length ? names.slice(0, 2).join(' / ') : '全部知识点'
  const typeName = spec.types.length >= 3 ? '混合题型' : spec.types.map((t) => ({ choice: '选择', fill: '填空', short: '问答', code: '代码' }[t])).join('/')
  return `${scopeName} · ${spec.questionIds.length || spec.count} 题 · ${typeName}`
}

/** UTF-8 安全的 base64，用于 ?spec= 分享链接 */
export function encodeSpecBase64(spec) {
  const json = JSON.stringify(spec)
  const bytes = new TextEncoder().encode(json)
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeSpecBase64(str) {
  try {
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(b64)
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    return normalizeSpec(JSON.parse(json))
  } catch {
    return null
  }
}

/** 旧入口 ?module=1.1 → 题单 */
export function specFromLegacyQuery(query, knowledge = []) {
  const value = String(query.module || '')
  if (!value) return null
  const isPoint = knowledge.some((m) => (m.points || []).some((p) => p.id === value))
  const spec = normalizeSpec({
    title: '',
    target: 'plane',
    count: Number(query.count) || 5,
    types: ['choice', 'fill', 'short'],
    scope: isPoint ? { points: [value] } : { modules: [value] }
  })
  return spec
}

/** 服务端 / 联机发题前的清洗：绝不携带答案类字段 */
export function sanitizeQuestionForPlayer(q) {
  const copy = {
    id: q.id,
    schemaVersion: q.schemaVersion,
    source: q.source,
    module: q.module,
    points: q.points,
    type: q.type,
    difficulty: q.difficulty,
    stem: q.stem,
    codeBlock: q.codeBlock,
    options: q.options
      ? shuffle(q.options.map((o) => ({ id: o.id, text: o.text, code: !!o.code })))
      : undefined,
    blanks: q.blanks ? q.blanks.map((b) => ({ id: b.id, placeholder: b.placeholder })) : undefined,
    language: q.language,
    starter: q.starter,
    tags: q.tags
  }
  return copy
}

/** 只保留可进联机的题型 */
export function stripCodeQuestions(questions) {
  const removed = questions.filter((q) => q.type === 'code').length
  return { questions: questions.filter((q) => q.type !== 'code'), removed }
}