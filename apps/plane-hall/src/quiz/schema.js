// 学习点：用「一套 schema」描述四种题型，A/B/C 三个模块共用，
// 避免每个游戏各写一套字段与校验规则。

export const TYPE_LABEL = { choice: '选择', fill: '填空', short: '问答', code: '代码' }
export const TYPE_COLOR = { choice: 'cyan', fill: 'amber', short: 'green', code: 'purple' }
export const DIFF_LABEL = { 1: '基础', 2: '进阶', 3: '挑战' }
export const BLANK_RE = /\{\{(\d+)\}\}/g
const OPTION_IDS = ['a', 'b', 'c', 'd']

export function makeId(prefix = 'u') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** 从题干里解析 {{1}} {{2}} 空位编号 */
export function blankIdsFromStem(stem = '') {
  const ids = []
  let m
  BLANK_RE.lastIndex = 0
  while ((m = BLANK_RE.exec(String(stem)))) ids.push(Number(m[1]))
  return [...new Set(ids)].sort((a, b) => a - b)
}

export function blankCount(stem = '') {
  return blankIdsFromStem(stem).length
}

/** 把旧数据或手写数据规范化为统一题目对象 */
export function normalizeQuestion(raw, opts = {}) {
  if (!raw || typeof raw !== 'object') return null
  const q = { ...raw }
  q.schemaVersion = 1
  q.source = raw.source || opts.source || 'user'
  q.type = ['choice', 'fill', 'short', 'code'].includes(raw.type) ? raw.type : 'choice'
  q.id = raw.id || makeId(q.source === 'builtin' ? 'b' : 'u')
  q.module = String(raw.module ?? '')
  q.points = Array.isArray(raw.points) ? raw.points.map(String) : []
  q.difficulty = [1, 2, 3].includes(Number(raw.difficulty)) ? Number(raw.difficulty) : 2
  q.stem = String(raw.stem ?? '')
  q.codeBlock = raw.codeBlock ? String(raw.codeBlock) : ''
  q.explain = raw.explain ? String(raw.explain) : ''
  q.tags = Array.isArray(raw.tags) ? raw.tags : []
  q.author = raw.author || ''
  q.createdAt = raw.createdAt || Date.now()
  q.updatedAt = raw.updatedAt || q.createdAt

  if (q.type === 'choice') {
    const arr = Array.isArray(raw.options) ? raw.options : []
    q.options = arr.map((o, i) => {
      if (typeof o === 'string') return { id: OPTION_IDS[i] || String(i), text: o, code: false }
      return {
        id: String(o.id ?? OPTION_IDS[i] ?? i),
        text: String(o.text ?? ''),
        code: !!o.code
      }
    })
    // 兼容旧题：答案原本是下标
    if (typeof raw.answer === 'number') {
      q.answer = q.options[raw.answer] ? q.options[raw.answer].id : ''
    } else {
      q.answer = String(raw.answer ?? '')
    }
  }

  if (q.type === 'fill') {
    const stemIds = blankIdsFromStem(q.stem)
    const arr = Array.isArray(raw.blanks) ? raw.blanks : []
    q.blanks = arr.map((b, i) => ({
      id: Number(b.id ?? stemIds[i] ?? i + 1),
      accept: (Array.isArray(b.accept) ? b.accept : String(b.accept ?? '').split('|')).map((s) => String(s)).filter(Boolean),
      placeholder: b.placeholder ? String(b.placeholder) : '填这里'
    }))
    if (!q.blanks.length) q.blanks = stemIds.map((id) => ({ id, accept: [], placeholder: '填这里' }))
  }

  if (q.type === 'short') {
    q.reference = String(raw.reference ?? '')
    q.keywords = (Array.isArray(raw.keywords) ? raw.keywords : []).map(String).filter(Boolean)
    const auto = Math.ceil(q.keywords.length * 0.6) || 1
    const min = Number(raw.minKeywords ?? auto)
    q.minKeywords = Math.max(1, Math.min(q.keywords.length || 1, min))
  }

  if (q.type === 'code') {
    q.language = raw.language === 'vue' ? 'vue' : 'js'
    q.starter = String(raw.starter ?? '')
    q.expected = String(raw.expected ?? '')
    q.tests = Array.isArray(raw.tests) ? raw.tests : []
  }

  return q
}

/** 保存 / 导入前的字段校验，返回错误数组 */
export function validateQuestion(q) {
  const errors = []
  if (!q || typeof q !== 'object') return ['题目对象为空']
  if (!q.stem || !String(q.stem).trim()) errors.push('题干不能为空')
  if (!q.module) errors.push('必须选择知识球')
  if (q.type === 'choice') {
    const opts = q.options || []
    if (opts.length !== 4) errors.push('选择题必须恰好 4 个选项')
    if (opts.some((o) => !o.text || !String(o.text).trim())) errors.push('选项不能为空')
    if (!opts.some((o) => o.id === q.answer)) errors.push('必须指定一个正确选项')
  } else if (q.type === 'fill') {
    const ids = blankIdsFromStem(q.stem)
    if (!ids.length) errors.push('填空题题干至少包含 1 个 {{n}} 空位')
    if (!q.blanks || !q.blanks.length) errors.push('填空题至少需要 1 个空位答案')
    const blankIds = (q.blanks || []).map((b) => Number(b.id)).sort((a, b) => a - b)
    if (blankIds.join(',') !== ids.join(',')) errors.push('空位编号必须与题干 {{n}} 一一对应且连续')
    if ((q.blanks || []).some((b) => !b.accept || !b.accept.length)) errors.push('每个空位至少 1 个可接受答案')
  } else if (q.type === 'short') {
    if (!q.reference || !String(q.reference).trim()) errors.push('参考答案不能为空')
    if (!q.keywords || q.keywords.length < 1) errors.push('至少需要 1 个关键词')
    if (q.keywords && q.keywords.length > 5) errors.push('关键词最多 5 个')
  } else if (q.type === 'code') {
    if (!['js', 'vue'].includes(q.language)) errors.push('代码语言只能是 js 或 vue')
    if (!String(q.starter || '').trim()) errors.push('起始代码不能为空')
    if (!String(q.expected || '').trim() && !(q.tests || []).length) errors.push('期望输出或测试用例至少填一个')
  }
  return errors
}

export function createEmptyQuestion(type = 'choice', module = '') {
  const base = {
    id: makeId('u'),
    schemaVersion: 1,
    source: 'user',
    type,
    module,
    points: [],
    difficulty: 2,
    stem: '',
    codeBlock: '',
    explain: '',
    tags: [],
    author: '',
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
  if (type === 'choice') {
    base.options = OPTION_IDS.map((id) => ({ id, text: '', code: false }))
    base.answer = 'a'
  } else if (type === 'fill') {
    base.stem = '示例：{{1}} 与 {{2}} 的区别？'
    base.blanks = [
      { id: 1, accept: [], placeholder: '' },
      { id: 2, accept: [], placeholder: '' }
    ]
  } else if (type === 'short') {
    base.reference = ''
    base.keywords = []
    base.minKeywords = 1
  } else {
    base.language = 'js'
    base.starter = ''
    base.expected = ''
    base.tests = []
  }
  return normalizeQuestion(base)
}

/** 题型徽标等展示辅助 */
export function typeLabel(type) {
  return TYPE_LABEL[type] || type
}

export function diffLabel(d) {
  return DIFF_LABEL[d] || '混合'
}