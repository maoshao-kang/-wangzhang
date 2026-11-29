// 学习点：判题只有这一份实现，飞机大战 / 展厅练习 / 联机跑酷全部调用这里。
// 服务端也直接复用本文件，保证「客户端练习」与「服务端判分」结果一致。

/** 规范化填空题答案：去首尾空格、合并空格、全角转半角、小写、去尾部标点 */
export function normalizeAnswerText(input) {
  return String(input ?? '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s。．.，,；;：:！!？?、~～…"'”’）)】\]]+$/g, '')
    .replace(/^[\s"'“‘（(【\[]+/g, '')
}

export function normalizeCodeOutput(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 关键词匹配：中文按子串，纯英文/数字按单词边界 */
export function hasKeyword(text, keyword) {
  const hay = String(text ?? '').toLowerCase()
  const kw = String(keyword ?? '').trim().toLowerCase()
  if (!kw) return false
  if (/^[a-z0-9][a-z0-9 ._$-]*$/i.test(kw)) {
    try {
      return new RegExp(`(^|[^a-z0-9])${escapeRegExp(kw)}([^a-z0-9]|$)`, 'i').test(hay)
    } catch {
      return hay.includes(kw)
    }
  }
  return hay.includes(kw)
}

/** 取用户对某空的作答（兼容对象与数组两种提交格式） */
function readBlank(response, id, index) {
  if (Array.isArray(response)) return response[index] ?? ''
  if (response && typeof response === 'object') return response[id] ?? response[String(id)] ?? ''
  return ''
}

/**
 * 统一判题入口
 * @param {object} q 规范化后的题目
 * @param {any} response choice: 选项 id；fill: {1:'答案'}；short: 文本；code: 运行输出
 * @returns {{correct:boolean, expected:string, blanks?:Array, matched?:string[], covered?:number}}
 */
export function gradeQuestion(q, response) {
  if (!q) return { correct: false, expected: '' }

  if (q.type === 'choice') {
    const ans = typeof response === 'object' && response ? response.answer ?? response.choice : response
    const correct = String(ans ?? '') === String(q.answer ?? '')
    const opt = (q.options || []).find((o) => o.id === q.answer)
    return { correct, expected: opt ? opt.text : '' }
  }

  if (q.type === 'fill') {
    const blanks = (q.blanks || []).map((b, i) => {
      const user = normalizeAnswerText(readBlank(response, b.id, i))
      const ok = user.length > 0 && (b.accept || []).some((a) => normalizeAnswerText(a) === user)
      return { id: b.id, user, ok, accept: b.accept || [] }
    })
    const correct = blanks.length > 0 && blanks.every((b) => b.ok)
    const expected = blanks.map((b) => b.accept[0] ?? '').join(' ｜ ')
    return { correct, expected, blanks }
  }

  if (q.type === 'short') {
    const text = String(response ?? '')
    const matched = (q.keywords || []).filter((k) => hasKeyword(text, k))
    const need = Math.max(1, Number(q.minKeywords) || Math.ceil((q.keywords || []).length * 0.6))
    return {
      correct: matched.length >= need,
      expected: q.reference || '',
      matched,
      covered: matched.length,
      need
    }
  }

  if (q.type === 'code') {
    const correct = normalizeCodeOutput(response) === normalizeCodeOutput(q.expected)
    return { correct, expected: q.expected || '' }
  }

  return { correct: false, expected: '' }
}

/** 给玩家看的「正确答案」文本 */
export function correctAnswerText(q) {
  if (!q) return ''
  if (q.type === 'choice') {
    const opt = (q.options || []).find((o) => o.id === q.answer)
    return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : ''
  }
  if (q.type === 'fill') return (q.blanks || []).map((b) => b.accept?.[0] ?? '').join(' ｜ ')
  if (q.type === 'short') return q.reference || ''
  if (q.type === 'code') return q.expected || ''
  return ''
}

/** 把用户作答整理为可记录的字符串（错题本用） */
export function answerTextOf(q, response) {
  if (q?.type === 'choice') {
    const opt = (q.options || []).find((o) => o.id === response)
    return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : String(response ?? '（未作答）')
  }
  if (q?.type === 'fill') {
    return (q.blanks || [])
      .map((b, i) => `{{${b.id}}} ${String(readBlank(response, b.id, i) || '（空）')}`)
      .join('；')
  }
  if (q?.type === 'short') return String(response ?? '').slice(0, 300) || '（未作答）'
  if (q?.type === 'code') return String(response ?? '').slice(0, 300) || '（未运行）'
  return ''
}