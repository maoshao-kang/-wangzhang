// 内置题库总入口：57 道题，四种题型共用同一 schema
import choice from './choice.js'
import fill from './fill.js'
import short from './short.js'
import code from './code.js'

export const BUILTIN_QUESTIONS = [...choice, ...fill, ...short, ...code]

export const QUESTION_STATS = BUILTIN_QUESTIONS.reduce(
  (acc, q) => {
    acc.total += 1
    acc.byType[q.type] = (acc.byType[q.type] || 0) + 1
    return acc
  },
  { total: 0, byType: { choice: 0, fill: 0, short: 0, code: 0 } }
)

export default BUILTIN_QUESTIONS