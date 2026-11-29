// 学习点：题库内核统一管理「内置 + 用户自建」题目、题单、知识点与发布状态，
// 导入导出与发布都走同一份 schema，避免各页面各存一份。
import { computed, reactive } from 'vue'
import { BUILTIN_QUESTIONS } from '../data/questions.js'
import { KNOWLEDGE as BUILTIN_KNOWLEDGE } from '../data/knowledge.js'
import { normalizeQuestion, validateQuestion, makeId } from '../quiz/schema.js'
import { normalizeSpec } from '../quiz/spec.js'
import {
  FRONT_BALL_ID,
  FRONT_BALL_NAME,
  canonicalModuleId,
  isLegacyBuiltinModuleId
} from '../../../../shared/quiz/balls.js'

const KEYS = {
  questions: 'bank-questions-v1',
  specs: 'bank-specs-v1',
  knowledge: 'bank-knowledge-v1',
  points: 'bank-user-points-v1',
  published: 'bank-published-v1',
  hiddenPoints: 'bank-hidden-points-v1',
  hiddenModules: 'bank-hidden-modules-v1'
}

const STORAGE_LIMIT = 2 * 1024 * 1024

function read(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null')
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

export const storageState = reactive({ over: false, confirmed: false, bytes: 0 })

function bytesWithOverride(key, serialized) {
  let total = key.length + serialized.length
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k || k === key) continue
    total += k.length + (localStorage.getItem(k) || '').length
  }
  return total * 2
}

function write(key, value, { force = false } = {}) {
  const serialized = JSON.stringify(value)
  const bytes = bytesWithOverride(key, serialized)
  storageState.bytes = bytes
  if (bytes > STORAGE_LIMIT && !storageState.confirmed && !force) {
    storageState.over = true
    return false
  }
  try {
    localStorage.setItem(key, serialized)
    return true
  } catch {
    return false
  }
}

const builtinQuestions = BUILTIN_QUESTIONS.map((q) =>
  normalizeQuestion({ ...q, module: FRONT_BALL_ID }, { source: 'builtin' })
)
const BUILTIN_POINT_IDS = new Set(
  BUILTIN_KNOWLEDGE.flatMap((m) => (m.points || []).map((p) => String(p.id)))
)

function cleanUserQuestion(raw) {
  const q = normalizeQuestion(raw, { source: 'user' })
  if (!q) return null
  q.source = 'user'
  q.module = canonicalModuleId(q.module)
  return q
}

function cleanSpec(raw) {
  const s = normalizeSpec(raw)
  if (!s.id || s.id.length < 3) s.id = makeId('spec')
  return s
}

function cleanUserPoint(raw) {
  if (!raw || !raw.id || !raw.moduleId) return null
  return {
    id: String(raw.id),
    moduleId: canonicalModuleId(raw.moduleId),
    name: String(raw.name || '未命名知识点'),
    summary: String(raw.summary || ''),
    bullets: Array.isArray(raw.bullets) ? raw.bullets.map(String) : [],
    pitfalls: Array.isArray(raw.pitfalls) ? raw.pitfalls.map(String) : [],
    snippet: String(raw.snippet || ''),
    lang: raw.lang === 'vue' ? 'vue' : 'js',
    examples: Array.isArray(raw.examples) ? raw.examples.map(String) : [],
    user: true
  }
}

const state = reactive({
  userQuestions: (read(KEYS.questions, []) || []).map(cleanUserQuestion).filter(Boolean),
  userSpecs: (read(KEYS.specs, []) || []).map(cleanSpec),
  userKnowledge: (read(KEYS.knowledge, []) || []).filter(
    (m) => m && m.moduleId && !m.builtin &&
      m.moduleId !== FRONT_BALL_ID && !isLegacyBuiltinModuleId(m.moduleId)
  ),
  userPoints: (read(KEYS.points, []) || []).map(cleanUserPoint).filter(Boolean),
  published: read(KEYS.published, {}) || {},
  hiddenPointIds: (read(KEYS.hiddenPoints, []) || []).map(String),
  hiddenModuleIds: (read(KEYS.hiddenModules, []) || []).map(String)
})

const hiddenPointSet = computed(() => new Set(state.hiddenPointIds.map(String)))
const hiddenModuleSet = computed(() => new Set(state.hiddenModuleIds.map(String)))

/** 旧版把单个内置模块删掉时记在 hiddenModules；新模型统一折算成隐藏该分类下的知识点 */
function migrateLegacyHidden() {
  let pointsChanged = false
  let modulesChanged = false
  const nextModules = []
  for (const raw of state.hiddenModuleIds) {
    const id = String(raw)
    if (isLegacyBuiltinModuleId(id)) {
      const category = BUILTIN_KNOWLEDGE.find((m) => String(m.moduleId) === id)
      for (const p of category?.points || []) {
        const pid = String(p.id)
        if (!state.hiddenPointIds.includes(pid)) {
          state.hiddenPointIds.push(pid)
          pointsChanged = true
        }
      }
      modulesChanged = true
    } else {
      nextModules.push(id)
    }
  }
  if (!modulesChanged) return
  state.hiddenModuleIds.splice(0, state.hiddenModuleIds.length, ...nextModules)
  write(KEYS.hiddenPoints, state.hiddenPointIds)
  write(KEYS.hiddenModules, state.hiddenModuleIds)
}

migrateLegacyHidden()

const builtinFrontBall = computed(() => {
  const hiddenModules = hiddenModuleSet.value
  if (hiddenModules.has(FRONT_BALL_ID)) return null
  const hiddenPoints = hiddenPointSet.value
  const points = []
  const seen = new Set()
  for (const category of BUILTIN_KNOWLEDGE) {
    const categoryId = String(category.moduleId)
    if (hiddenModules.has(categoryId)) continue
    for (const point of category.points || []) {
      const pid = String(point.id)
      if (hiddenPoints.has(pid) || seen.has(pid)) continue
      seen.add(pid)
      points.push({
        ...point,
        id: pid,
        moduleId: FRONT_BALL_ID,
        moduleName: FRONT_BALL_NAME,
        categoryId,
        categoryName: category.moduleName,
        categoryOrder: category.order,
        builtinPoint: true
      })
    }
  }
  for (const point of state.userPoints) {
    if (canonicalModuleId(point.moduleId) !== FRONT_BALL_ID) continue
    const pid = String(point.id)
    if (seen.has(pid)) continue
    seen.add(pid)
    points.push({
      ...point,
      moduleId: FRONT_BALL_ID,
      moduleName: FRONT_BALL_NAME,
      categoryId: point.categoryId || 'u',
      categoryName: point.categoryName || '自建知识点',
      categoryOrder: Number(point.categoryOrder) || 999,
      user: true
    })
  }
  return {
    moduleId: FRONT_BALL_ID,
    moduleName: FRONT_BALL_NAME,
    order: 0,
    builtin: true,
    isFront: true,
    summary: '内置前端知识：16 个分类下的知识点都在这一颗球上，可继续添加、删除或隐藏。',
    points
  }
})

const allQuestions = computed(() => {
  const hiddenPoints = hiddenPointSet.value
  const hiddenModules = hiddenModuleSet.value
  const builtinVisible = builtinQuestions.filter((q) => {
    if (hiddenModules.has(FRONT_BALL_ID)) return false
    const points = q.points || []
    return !points.length || points.some((pid) => !hiddenPoints.has(String(pid)))
  })
  return [...builtinVisible, ...state.userQuestions]
})
const allKnowledge = computed(() => {
  const balls = state.userKnowledge.filter((m) => String(m.moduleId) !== FRONT_BALL_ID)
  if (builtinFrontBall.value) balls.unshift(builtinFrontBall.value)
  return balls.sort((a, b) => (a.order || 0) - (b.order || 0))
})
const allPoints = computed(() =>
  allKnowledge.value.flatMap((m) =>
    (m.points || []).map((p) => ({ ...p, moduleId: m.moduleId, moduleName: m.moduleName, moduleOrder: m.order }))
  )
)
const stats = computed(() => {
  const byType = { choice: 0, fill: 0, short: 0, code: 0 }
  const bySource = { builtin: 0, user: 0 }
  for (const q of allQuestions.value) {
    byType[q.type] = (byType[q.type] || 0) + 1
    bySource[q.source] = (bySource[q.source] || 0) + 1
  }
  const userModulePoints = state.userKnowledge.reduce((n, m) => n + (m.points?.length || 0), 0)
  return {
    total: allQuestions.value.length,
    byType,
    bySource,
    specs: state.userSpecs.length,
    modules: allKnowledge.value.length,
    points: allPoints.value.length,
    userModules: state.userKnowledge.length,
    userPoints: state.userPoints.length + userModulePoints
  }
})

function persistQuestions(force) {
  return write(KEYS.questions, state.userQuestions, { force })
}
function persistSpecs(force) {
  return write(KEYS.specs, state.userSpecs, { force })
}
function persistKnowledge(force) {
  return write(KEYS.knowledge, state.userKnowledge, { force })
}
function persistPoints(force) {
  return write(KEYS.points, state.userPoints, { force })
}
function persistPublished(force) {
  return write(KEYS.published, state.published, { force })
}
function persistHidden(force) {
  return write(KEYS.hiddenPoints, state.hiddenPointIds, { force }) &&
    write(KEYS.hiddenModules, state.hiddenModuleIds, { force })
}

export function estimateBankBytes() {
  let bytes = 0
  for (const key of Object.values(KEYS)) {
    bytes += key.length + (localStorage.getItem(key) || '').length
  }
  return bytes * 2
}

export function confirmLargeStorage() {
  storageState.confirmed = true
  storageState.over = false
  persistQuestions(true)
  persistSpecs(true)
  persistKnowledge(true)
  persistPoints(true)
  persistPublished(true)
  persistHidden(true)
  storageState.bytes = estimateBankBytes()
}

export function findQuestion(id) {
  return allQuestions.value.find((q) => q.id === id) || null
}

export function findPoint(pointId) {
  return allPoints.value.find((p) => p.id === pointId) || null
}

export function pointOptionsOf(moduleId) {
  const mid = canonicalModuleId(moduleId)
  return allPoints.value
    .filter((p) => p.moduleId === mid)
    .map((p) => ({ value: p.id, label: `${p.id} ${p.name}` }))
}

function findPointOf(q) {
  const mid = canonicalModuleId(q.module)
  return allKnowledge.value.find((m) => String(m.moduleId) === mid)
}

function nextUserPointId(moduleId, points) {
  const taken = new Set((points || []).map((p) => String(p.id)))
  let i = 1
  let id = `${moduleId}.u${i}`
  while (taken.has(id)) id = `${moduleId}.u${++i}`
  return id
}

function uniqueModuleId() {
  const taken = new Set([FRONT_BALL_ID, ...allKnowledge.value.map((m) => String(m.moduleId))])
  let i = state.userKnowledge.length + 1
  let id = `u${i}`
  while (taken.has(id)) id = `u${++i}`
  return id
}

export function addQuestion(raw) {
  const q = cleanUserQuestion({ ...raw, id: raw?.id || makeId('u') })
  if (!q) return { ok: false, errors: ['题目为空'] }
  const errors = validateQuestion(q)
  if (!findPointOf(q)) errors.push('题目必须挂在一个已存在的知识球下')
  for (const pt of q.points) if (!findPoint(pt)) errors.push(`知识点 ${pt} 不存在`)
  if (errors.length) return { ok: false, errors }
  q.createdAt = Date.now()
  q.updatedAt = Date.now()
  const idx = state.userQuestions.findIndex((x) => x.id === q.id)
  if (idx >= 0) state.userQuestions.splice(idx, 1, q)
  else state.userQuestions.unshift(q)
  persistQuestions()
  return { ok: true, question: q }
}

export function updateQuestion(id, patch) {
  const old = state.userQuestions.find((q) => q.id === id)
  if (!old) return { ok: false, errors: ['只能编辑自建题目'] }
  const result = addQuestion({ ...old, ...patch, id })
  if (result.ok) {
    result.question.createdAt = old.createdAt
    const idx = state.userQuestions.findIndex((q) => q.id === id)
    if (idx >= 0) state.userQuestions.splice(idx, 1, result.question)
    persistQuestions()
  }
  return result
}

export function deleteQuestion(id) {
  const idx = state.userQuestions.findIndex((q) => q.id === id)
  if (idx < 0) return false
  state.userQuestions.splice(idx, 1)
  if (state.published[id]) {
    delete state.published[id]
    persistPublished()
  }
  for (const spec of state.userSpecs) {
    spec.questionIds = (spec.questionIds || []).filter((x) => x !== id)
  }
  persistQuestions()
  persistSpecs()
  return true
}

export function addSpec(raw) {
  const spec = cleanSpec({ ...raw, id: raw?.id || makeId('spec') })
  spec.updatedAt = Date.now()
  const idx = state.userSpecs.findIndex((s) => s.id === spec.id)
  if (idx >= 0) state.userSpecs.splice(idx, 1, spec)
  else state.userSpecs.unshift(spec)
  persistSpecs()
  return spec
}

export function deleteSpec(id) {
  const idx = state.userSpecs.findIndex((s) => s.id === id)
  if (idx < 0) return false
  state.userSpecs.splice(idx, 1)
  persistSpecs()
  return true
}

export function addKnowledgeModule({ moduleName, summary = '' }) {
  const name = String(moduleName || '').trim()
  if (!name) return { ok: false, error: '知识球名称不能为空' }
  if (name === FRONT_BALL_NAME) return { ok: false, error: '「前端知识」是内置知识球保留名称' }
  if (allKnowledge.value.some((m) => m.moduleName === name)) return { ok: false, error: '同名知识球已存在' }
  const module = {
    moduleId: uniqueModuleId(),
    moduleName: name,
    order: 100 + state.userKnowledge.length + 1,
    builtin: false,
    summary: String(summary || '').trim(),
    points: []
  }
  state.userKnowledge.push(module)
  persistKnowledge()
  return { ok: true, module }
}

export function updateKnowledgeModule(moduleId, { moduleName, summary } = {}) {
  const module = state.userKnowledge.find((m) => m.moduleId === String(moduleId))
  if (!module) return { ok: false, error: '只能编辑自建知识球' }
  const name = String(moduleName ?? module.moduleName).trim()
  if (!name) return { ok: false, error: '知识球名称不能为空' }
  if (name === FRONT_BALL_NAME) return { ok: false, error: '「前端知识」是内置知识球保留名称' }
  if (allKnowledge.value.some((m) => m.moduleId !== module.moduleId && m.moduleName === name)) {
    return { ok: false, error: '知识球名称已存在' }
  }
  module.moduleName = name
  if (summary !== undefined) module.summary = String(summary || '')
  persistKnowledge()
  return { ok: true, module }
}

function normalizePointFields(data, fallback) {
  const out = {
    name: String(data.name ?? fallback?.name ?? '').trim(),
    summary: String(data.summary ?? fallback?.summary ?? ''),
    bullets: (Array.isArray(data.bullets) ? data.bullets : fallback?.bullets || []).map(String).filter(Boolean).slice(0, 6),
    pitfalls: (Array.isArray(data.pitfalls) ? data.pitfalls : fallback?.pitfalls || []).map(String).filter(Boolean).slice(0, 4),
    snippet: String(data.snippet ?? fallback?.snippet ?? ''),
    lang: (data.lang ?? fallback?.lang) === 'vue' ? 'vue' : 'js'
  }
  return out
}

export function addKnowledgePoint(moduleId, data = {}) {
  const mid = canonicalModuleId(moduleId)
  const module = allKnowledge.value.find((m) => String(m.moduleId) === mid)
  if (!module) return { ok: false, error: '知识球不存在' }
  const fields = normalizePointFields(data)
  if (!fields.name) return { ok: false, error: '知识点名称不能为空' }
  if ((module.points || []).some((p) => p.name === fields.name)) return { ok: false, error: '同名知识点已存在' }

  if (module.builtin) {
    const id = nextUserPointId(mid, module.points)
    const point = { id, moduleId: mid, ...fields, examples: [], user: true }
    state.userPoints.push(point)
    persistPoints()
    return { ok: true, point }
  }

  let seq = (module.points?.length || 0) + 1
  let id = `${module.moduleId}.${seq}`
  const taken = new Set((module.points || []).map((p) => String(p.id)))
  while (taken.has(id)) id = `${module.moduleId}.${++seq}`
  const point = { id, ...fields, examples: [], user: true }
  module.points.push(point)
  persistKnowledge()
  return { ok: true, point }
}

export function updateKnowledgePoint(moduleId, pointId, data = {}) {
  const mid = canonicalModuleId(moduleId)
  const pid = String(pointId)
  const module = allKnowledge.value.find((m) => String(m.moduleId) === mid)
  if (!module) return { ok: false, error: '知识球不存在' }
  const base = (module.points || []).find((p) => String(p.id) === pid)
  if (!base) return { ok: false, error: '知识点不存在' }

  let target
  if (module.builtin) {
    target = state.userPoints.find((p) => String(p.id) === pid && canonicalModuleId(p.moduleId) === mid)
    if (!target) return { ok: false, error: '内置知识点不可编辑' }
  } else {
    target = module.points.find((p) => String(p.id) === pid)
  }
  const fields = normalizePointFields(data, target)
  if (!fields.name) return { ok: false, error: '知识点名称不能为空' }
  if ((module.points || []).some((p) => String(p.id) !== pid && p.name === fields.name)) {
    return { ok: false, error: '同名知识点已存在' }
  }
  Object.assign(target, fields)
  if (module.builtin) persistPoints()
  else persistKnowledge()
  return { ok: true, point: target }
}

function stripPointFromSpecs(pointId) {
  for (const spec of state.userSpecs) {
    spec.scope.points = (spec.scope.points || []).filter((p) => p !== pointId)
  }
  persistSpecs()
}

export function deleteKnowledgePoint(moduleId, pointId, { linked = 'block' } = {}) {
  const mid = canonicalModuleId(moduleId)
  const pid = String(pointId)
  const module = allKnowledge.value.find((m) => String(m.moduleId) === mid)
  if (!module) return { ok: false, error: '知识球不存在' }
  const linkedQuestions = state.userQuestions.filter((q) => (q.points || []).includes(pid))
  if (linkedQuestions.length && linked === 'block') {
    return { ok: false, error: `该知识点仍被 ${linkedQuestions.length} 道题引用`, linkedCount: linkedQuestions.length }
  }
  const basePoint = (module.points || []).find((p) => String(p.id) === pid)
  const isBuiltinPoint = module.builtin && basePoint && !basePoint.user
  if (isBuiltinPoint) {
    if (!state.hiddenPointIds.includes(pid)) state.hiddenPointIds.push(pid)
    persistHidden()
  } else if (module.builtin) {
    const idx = state.userPoints.findIndex((p) => String(p.id) === pid && canonicalModuleId(p.moduleId) === mid)
    if (idx < 0) return { ok: false, error: '知识点不存在' }
    state.userPoints.splice(idx, 1)
    persistPoints()
  } else {
    if (!module.points.some((p) => String(p.id) === pid)) return { ok: false, error: '知识点不存在' }
    module.points = module.points.filter((p) => String(p.id) !== pid)
    persistKnowledge()
  }
  let removedQuestions = 0
  let detached = 0
  if (linkedQuestions.length && linked === 'remove') {
    for (const q of linkedQuestions) {
      const idx = state.userQuestions.findIndex((x) => x.id === q.id)
      if (idx >= 0) state.userQuestions.splice(idx, 1)
      removedQuestions += 1
    }
    persistQuestions()
  } else if (linkedQuestions.length && linked === 'detach') {
    for (const q of linkedQuestions) {
      q.points = (q.points || []).filter((p) => p !== pid)
      q.updatedAt = Date.now()
      detached += 1
    }
    persistQuestions()
  }
  stripPointFromSpecs(pid)
  return { ok: true, removedQuestions, detached }
}

export function deleteKnowledgeModule(moduleId) {
  const mid = canonicalModuleId(moduleId)
  const module = allKnowledge.value.find((m) => String(m.moduleId) === mid)
  if (!module) return { ok: false, error: '知识球不存在' }
  if (state.userQuestions.some((q) => canonicalModuleId(q.module) === mid)) {
    return { ok: false, error: '知识球下仍有自建题目，请先迁移或删除题目' }
  }
  const pointIds = new Set((module.points || []).map((p) => String(p.id)))
  if (module.isFront) {
    for (const pid of BUILTIN_POINT_IDS) pointIds.add(pid)
    for (const point of state.userPoints) {
      if (canonicalModuleId(point.moduleId) === FRONT_BALL_ID) pointIds.add(String(point.id))
    }
  }
  if (module.builtin !== false) {
    if (!state.hiddenModuleIds.includes(mid)) state.hiddenModuleIds.push(mid)
    persistHidden()
  } else {
    const idx = state.userKnowledge.findIndex((m) => String(m.moduleId) === mid)
    if (idx < 0) return { ok: false, error: '知识球不存在' }
    state.userKnowledge.splice(idx, 1)
    persistKnowledge()
  }
  for (const spec of state.userSpecs) {
    spec.scope.modules = (spec.scope.modules || []).filter((m) => m !== mid)
    spec.scope.points = (spec.scope.points || []).filter((p) => !pointIds.has(String(p)))
  }
  persistSpecs()
  return { ok: true, hidden: module.builtin !== false }
}

/** 清空所有知识球里的知识点；知识球本身保留。 */
export function clearAllKnowledgePoints() {
  let cleared = 0
  const pointIds = new Set()
  for (const m of BUILTIN_KNOWLEDGE) {
    for (const p of m.points || []) {
      const pid = String(p.id)
      pointIds.add(pid)
      if (!state.hiddenPointIds.includes(pid)) {
        state.hiddenPointIds.push(pid)
        cleared += 1
      }
    }
  }
  cleared += state.userPoints.length
  state.userPoints.splice(0)
  for (const m of state.userKnowledge) {
    cleared += (m.points || []).length
    m.points = []
  }
  let detached = 0
  for (const q of state.userQuestions) {
    if ((q.points || []).length) {
      q.points = []
      q.updatedAt = Date.now()
      detached += 1
    }
  }
  for (const spec of state.userSpecs) spec.scope.points = []
  persistHidden()
  persistPoints()
  persistKnowledge()
  persistQuestions()
  persistSpecs()
  return { ok: true, points: cleared, detached }
}

/** 恢复被删除的内置知识点 / 内置知识球；不会恢复自建内容。 */
export function restoreBuiltinKnowledge() {
  const points = state.hiddenPointIds.length
  const modules = state.hiddenModuleIds.length
  state.hiddenPointIds.splice(0)
  state.hiddenModuleIds.splice(0)
  persistHidden()
  return { ok: true, points, modules }
}

export function linkedQuestionsOf(pointId) {
  return state.userQuestions.filter((q) => (q.points || []).includes(String(pointId)))
}

export function exportBank() {
  return {
    schemaVersion: 1,
    type: 'ai-learning-bank',
    exportedAt: new Date().toISOString(),
    knowledge: JSON.parse(JSON.stringify(state.userKnowledge)),
    userPoints: JSON.parse(JSON.stringify(state.userPoints)),
    questions: JSON.parse(JSON.stringify(state.userQuestions)),
    specs: JSON.parse(JSON.stringify(state.userSpecs)),
    hiddenPoints: [...state.hiddenPointIds],
    hiddenModules: [...state.hiddenModuleIds]
  }
}

export function inspectBank(payload) {
  let data = payload
  if (typeof payload === 'string') {
    try {
      data = JSON.parse(payload)
    } catch {
      return { ok: false, errors: ['不是合法的 JSON 文件'] }
    }
  }
  if (!data || typeof data !== 'object') return { ok: false, errors: ['导入内容为空'] }
  const arrays = ['questions', 'knowledge', 'specs']
  const present = arrays.filter((k) => Array.isArray(data[k]))
  if (!present.length) return { ok: false, errors: ['缺少 questions / knowledge / specs 数组'] }
  const errors = []
  for (const key of present) {
    if (data[key].some((x) => !x || typeof x !== 'object')) errors.push(`${key} 中存在非法条目`)
  }
  const knowledgePoints = (data.knowledge || []).reduce((n, m) => n + (Array.isArray(m.points) ? m.points.length : 0), 0)
  return {
    ok: errors.length === 0,
    errors,
    counts: {
      questions: (data.questions || []).length,
      knowledgeModules: (data.knowledge || []).filter((m) => !m.builtin).length,
      knowledgePoints: knowledgePoints + (Array.isArray(data.userPoints) ? data.userPoints.length : 0),
      specs: (data.specs || []).length
    },
    exportedAt: data.exportedAt || '',
    schemaVersion: data.schemaVersion || '未知'
  }
}

function importBankLegacy(payload, { merge = true } = {}) {
  return importBank(payload, { policy: merge ? 'overwrite' : 'keep' })
}

export function importBank(payload, { policy = 'keep' } = {}) {
  let data = payload
  if (typeof payload === 'string') {
    try {
      data = JSON.parse(payload)
    } catch {
      return { ok: false, errors: ['不是合法的 JSON'] }
    }
  }
  if (!data || (typeof data !== 'object')) return { ok: false, errors: ['导入内容为空'] }
  if (!Array.isArray(data.questions) && !Array.isArray(data.specs) && !Array.isArray(data.knowledge)) {
    return { ok: false, errors: ['缺少 questions / specs / knowledge 数组'] }
  }
  const errors = []
  const counts = { questions: 0, knowledgeModules: 0, knowledgePoints: 0, specs: 0 }
  let skipped = 0
  const moduleIdMap = new Map()
  const pointIdMap = new Map()
  const questionIdMap = new Map()
  const overwrite = policy === 'overwrite'
  const usedQuestionIds = new Set(allQuestions.value.map((q) => q.id))

  for (const pid of data.hiddenPoints || []) {
    const id = String(pid)
    if (!state.hiddenPointIds.includes(id)) state.hiddenPointIds.push(id)
  }
  for (const mid of data.hiddenModules || []) {
    const id = String(mid)
    if (isLegacyBuiltinModuleId(id)) {
      const category = BUILTIN_KNOWLEDGE.find((m) => String(m.moduleId) === id)
      for (const p of category?.points || []) {
        const pid = String(p.id)
        if (!state.hiddenPointIds.includes(pid)) state.hiddenPointIds.push(pid)
      }
      continue
    }
    if (!state.hiddenModuleIds.includes(id)) state.hiddenModuleIds.push(id)
  }
  persistHidden()

  function mapPointId(pid) {
    return String(pointIdMap.get(String(pid)) ?? pid)
  }

  function frontBall() {
    return allKnowledge.value.find((m) => String(m.moduleId) === FRONT_BALL_ID) || null
  }

  function nextFrontPointId() {
    const points = [...BUILTIN_POINT_IDS].map((id) => ({ id }))
    for (const p of state.userPoints) points.push({ id: String(p.id) })
    return nextUserPointId(FRONT_BALL_ID, points)
  }

  /** 前端知识球的补充知识点统一落到 front 球，旧内置模块 ID 只作为兼容入口 */
  function attachFrontPoint(raw, overwrite) {
    const front = frontBall()
    if (!front) return false
    const oldPid = String(raw?.id || '')
    let finalId = oldPid
    let existing = finalId
      ? state.userPoints.find((p) => String(p.id) === finalId && canonicalModuleId(p.moduleId) === FRONT_BALL_ID)
      : null
    if (!finalId || (!existing && BUILTIN_POINT_IDS.has(finalId))) {
      finalId = nextFrontPointId()
    } else if (existing && !overwrite) {
      finalId = nextFrontPointId()
      existing = null
    }
    if (existing) {
      Object.assign(existing, normalizePointFields(raw, existing))
    } else {
      const fields = normalizePointFields(raw)
      state.userPoints.push({
        id: finalId,
        moduleId: FRONT_BALL_ID,
        ...fields,
        examples: Array.isArray(raw?.examples) ? raw.examples.map(String) : [],
        user: true
      })
      counts.knowledgePoints += 1
    }
    if (oldPid) pointIdMap.set(oldPid, finalId)
    return true
  }

  function remapExampleList(list) {
    return (list || []).map((id) => questionIdMap.get(String(id)) || String(id)).filter((id) => findQuestion(id))
  }

  // 1) 自建知识球（含前端球上的补写知识点）
  for (const raw of data.knowledge || []) {
    if (!raw) continue
    const rawId = String(raw.moduleId || '')
    const rawPoints = Array.isArray(raw.points) ? raw.points : []

    if (raw.builtin || rawId === FRONT_BALL_ID || isLegacyBuiltinModuleId(rawId)) {
      for (const p of rawPoints) {
        if (!p || typeof p !== 'object') continue
        // 内置光点已经在 front 球里，只导入额外补写的知识点
        if (BUILTIN_POINT_IDS.has(String(p.id || '')) && !p.user) continue
        attachFrontPoint(p, overwrite)
      }
      persistPoints()
      continue
    }

    const existing = rawId ? allKnowledge.value.find((m) => String(m.moduleId) === rawId) : null
    let moduleId = rawId || uniqueModuleId()
    if (existing) {
      if (existing.builtin) {
        moduleId = uniqueModuleId()
      } else if (overwrite) {
        const idx = state.userKnowledge.findIndex((m) => String(m.moduleId) === rawId)
        if (idx >= 0) state.userKnowledge.splice(idx, 1)
      } else {
        moduleId = uniqueModuleId()
      }
    }
    moduleIdMap.set(rawId, moduleId)

    const module = {
      moduleId,
      moduleName: String(raw.moduleName || '未命名知识球'),
      order: 100 + state.userKnowledge.length + 1,
      builtin: false,
      summary: String(raw.summary || ''),
      points: []
    }
    const modulePointIds = new Set((allPoints.value || []).filter((p) => String(p.moduleId) === moduleId).map((p) => String(p.id)))
    rawPoints.forEach((p, i) => {
      const oldPid = String(p.id || '')
      let finalId = moduleId === rawId && oldPid ? oldPid : `${moduleId}.${i + 1}`
      if (modulePointIds.has(finalId) || (oldPid && allPoints.value.some((x) => String(x.id) === finalId && String(x.moduleId) !== moduleId))) {
        let n = i + 1
        finalId = `${moduleId}.${n}`
        while (modulePointIds.has(finalId)) finalId = `${moduleId}.${++n}`
      }
      modulePointIds.add(finalId)
      const fields = normalizePointFields(p)
      module.points.push({ id: finalId, ...fields, examples: Array.isArray(p.examples) ? p.examples.map(String) : [], user: true })
      if (oldPid) pointIdMap.set(oldPid, finalId)
      counts.knowledgePoints += 1
    })
    state.userKnowledge.push(module)
    counts.knowledgeModules += 1
  }
  persistKnowledge()
  persistPoints()

  // 2) 兼容导出文件里的 userPoints（旧内置模块 ID 统一归到 front 球）
  for (const raw of data.userPoints || []) {
    if (!raw || !raw.moduleId) continue
    const moduleId = canonicalModuleId(moduleIdMap.get(String(raw.moduleId)) ?? raw.moduleId)
    if (moduleId === FRONT_BALL_ID) {
      attachFrontPoint(raw, overwrite)
      continue
    }
    const module = allKnowledge.value.find((m) => String(m.moduleId) === moduleId)
    if (!module) continue
    const oldPid = String(raw.id || '')
    let finalId = oldPid || nextUserPointId(moduleId, module.points)
    const existing = module.points.find((x) => String(x.id) === finalId)
    if (existing) {
      const existingUser = state.userPoints.find((x) => String(x.moduleId) === moduleId && String(x.id) === finalId)
      if (overwrite && existingUser) {
        Object.assign(existingUser, normalizePointFields(raw, existingUser))
      } else {
        finalId = nextUserPointId(moduleId, module.points)
        const fields = normalizePointFields(raw)
        state.userPoints.push({ id: finalId, moduleId, ...fields, examples: [], user: true })
        counts.knowledgePoints += 1
      }
    } else {
      const fields = normalizePointFields(raw)
      module.points.push({ id: finalId, ...fields, examples: [], user: true })
      counts.knowledgePoints += 1
    }
    if (oldPid) pointIdMap.set(oldPid, finalId)
  }
  persistPoints()
  persistKnowledge()

  // 3) 题目
  for (const raw of data.questions || []) {
    if (!raw || typeof raw !== 'object') {
      errors.push('题目条目非法')
      continue
    }
    const oldId = String(raw.id || '')
    const rawModuleId = canonicalModuleId(raw.module ?? '')
    let moduleId = canonicalModuleId(moduleIdMap.get(rawModuleId) ?? rawModuleId)
    let module = allKnowledge.value.find((m) => String(m.moduleId) === moduleId)
    if (!module && moduleId && hiddenModuleSet.value.has(moduleId)) {
      errors.push(`${oldId || '题目'}：所属知识球已被删除`)
      continue
    }
    if (!module) {
      const rawId = moduleId
      moduleId = uniqueModuleId()
      module = {
        moduleId,
        moduleName: String(raw.moduleName || rawId || '导入题目').slice(0, 24),
        order: 100 + state.userKnowledge.length + 1,
        builtin: false,
        summary: '从只含题目的文件导入时自动创建',
        points: []
      }
      state.userKnowledge.push(module)
      moduleIdMap.set(rawId, moduleId)
      persistKnowledge()
      counts.knowledgeModules += 1
    }
    const points = (Array.isArray(raw.points) ? raw.points : [])
      .map(mapPointId)
      .filter((pid) => findPoint(pid))
    let id = oldId || makeId('u')
    if (usedQuestionIds.has(id)) {
      if (overwrite && state.userQuestions.some((q) => q.id === id)) {
        // 覆盖旧版，保留 id
      } else {
        id = makeId('u')
      }
    }
    const result = addQuestion({ ...raw, id, module: moduleId, points, source: 'user' })
    if (result.ok) {
      usedQuestionIds.add(result.question.id)
      if (oldId) questionIdMap.set(oldId, result.question.id)
      counts.questions += 1
    } else {
      errors.push(`${oldId || '题目'}：${result.errors.join('；')}`)
    }
  }

  // 4) 知识点例题回填映射
  let examplesChanged = false
  for (const module of allKnowledge.value) {
    for (const point of module.points || []) {
      if (!point.user && !module.user) continue
      const next = remapExampleList(point.examples)
      if (JSON.stringify(next) !== JSON.stringify(point.examples || [])) {
        point.examples = next
        examplesChanged = true
      }
    }
  }
  if (examplesChanged) {
    persistKnowledge()
    persistPoints()
  }

  // 5) 题单
  for (const raw of data.specs || []) {
    if (!raw || typeof raw !== 'object') continue
    const spec = normalizeSpec(raw)
    if (!spec.id || state.userSpecs.some((s) => s.id === spec.id)) {
      if (!spec.id) spec.id = makeId('spec')
      else if (!overwrite) spec.id = makeId('spec')
    }
    spec.scope.modules = (spec.scope.modules || []).map((m) => canonicalModuleId(moduleIdMap.get(m) ?? m))
    spec.scope.points = (spec.scope.points || []).map(mapPointId)
    spec.questionIds = (spec.questionIds || []).map((qid) => questionIdMap.get(qid) || qid).filter((qid) => findQuestion(qid))
    addSpec(spec)
    counts.specs += 1
  }

  return { ok: errors.length === 0, errors, counts, skipped }
}

export function clearUserBank() {
  state.userQuestions.splice(0)
  state.userSpecs.splice(0)
  state.userKnowledge.splice(0)
  state.userPoints.splice(0)
  for (const key of Object.keys(state.published)) delete state.published[key]
  persistQuestions(true)
  persistSpecs(true)
  persistKnowledge(true)
  persistPoints(true)
  persistPublished(true)
}

function hashText(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function questionHash(q) {
  if (!q) return ''
  const content = {
    type: q.type,
    module: q.module,
    points: q.points,
    difficulty: q.difficulty,
    stem: q.stem,
    codeBlock: q.codeBlock,
    explain: q.explain,
    options: q.options,
    answer: q.answer,
    blanks: q.blanks,
    reference: q.reference,
    keywords: q.keywords,
    minKeywords: q.minKeywords,
    language: q.language,
    starter: q.starter,
    expected: q.expected,
    tags: q.tags
  }
  return hashText(JSON.stringify(content))
}

export function isPublished(q) {
  const rec = q && state.published[q.id]
  return !!rec && rec.hash === questionHash(q)
}

export function publishedRecord(id) {
  return state.published[id] || null
}

function markPublished(questions) {
  const at = Date.now()
  for (const q of questions) state.published[q.id] = { hash: questionHash(q), at }
  persistPublished()
}

export async function publishBank({ author = '匿名学员' } = {}) {
  if (__OFFLINE__) return { ok: false, error: '离线版不联网，请使用「导出 JSON」分享' }
  const publishable = state.userQuestions.filter((q) => q.type !== 'code')
  const excludedCode = state.userQuestions.filter((q) => q.type === 'code').length
  if (!publishable.length) return { ok: false, error: '没有可发布的题目（代码题不参与联机）', excludedCode }
  const exported = exportBank()
  const payload = {
    ...exported,
    questions: JSON.parse(JSON.stringify(publishable)),
    author,
    nicknameToken: localStorage.getItem('learner-nickname-token') || ''
  }
  try {
    const res = await fetch(`${__API_BASE__}/api/bank/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, error: data.error || `服务器返回 ${res.status}`, excludedCode }
    markPublished(publishable)
    return {
      ok: true,
      counts: data.counts || {},
      published: publishable.length,
      excludedCode,
      remoteIds: data.ids || []
    }
  } catch (e) {
    return { ok: false, error: '无法连接服务器：' + (e?.message || '网络错误'), excludedCode }
  }
}

export function useBank() {
  return {
    state,
    allQuestions,
    allKnowledge,
    allPoints,
    stats,
    storageState,
    addQuestion,
    updateQuestion,
    deleteQuestion,
    addSpec,
    deleteSpec,
    addKnowledgeModule,
    updateKnowledgeModule,
    addKnowledgePoint,
    updateKnowledgePoint,
    deleteKnowledgePoint,
    deleteKnowledgeModule,
    clearAllKnowledgePoints,
    restoreBuiltinKnowledge,
    linkedQuestionsOf,
    importBank: importBankLegacy,
    importBankWithPolicy: importBank,
    inspectBank,
    exportBank,
    publishBank,
    clearUserBank,
    findQuestion,
    findPoint,
    pointOptionsOf,
    isPublished,
    publishedRecord,
    questionHash,
    estimateBankBytes,
    confirmLargeStorage
  }
}