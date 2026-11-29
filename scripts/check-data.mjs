// 数据自检：知识点覆盖、题目字段、示例映射、判分函数
import { KNOWLEDGE, POINTS } from '../shared/knowledge/index.js'
import { BUILTIN_QUESTIONS } from '../shared/questions/index.js'
import { normalizeQuestion, validateQuestion, blankIdsFromStem } from '../apps/plane-hall/src/quiz/schema.js'
import { gradeQuestion } from '../apps/plane-hall/src/quiz/grade.js'
import { resolveSpec } from '../apps/plane-hall/src/quiz/spec.js'

let errors = 0
const fail = (msg) => {
  errors += 1
  console.log('✗ ' + msg)
}

console.log(`知识点：${KNOWLEDGE.length} 个模块，${POINTS.length} 个知识点`)
console.log(`题库：${BUILTIN_QUESTIONS.length} 道`)

if (KNOWLEDGE.length !== 16) fail(`模块数量应为 16，实际 ${KNOWLEDGE.length}`)
if (POINTS.length !== 57) fail(`知识点数量应为 57，实际 ${POINTS.length}`)

const pointIds = new Set()
for (const p of POINTS) {
  if (pointIds.has(p.id)) fail(`知识点 id 重复：${p.id}`)
  pointIds.add(p.id)
  if (!p.name || !p.summary) fail(`知识点信息不完整：${p.id}`)
  if (!Array.isArray(p.bullets) || !p.bullets.length) fail(`知识点缺少要点：${p.id}`)
  if (!Array.isArray(p.examples) || !p.examples.length) fail(`知识点缺少例题：${p.id}`)
}

const qIds = new Set()
const covered = new Set()
for (const raw of BUILTIN_QUESTIONS) {
  const q = normalizeQuestion(raw, { source: 'builtin' })
  if (qIds.has(q.id)) fail(`题目 id 重复：${q.id}`)
  qIds.add(q.id)
  const errs = validateQuestion(q)
  if (errs.length) fail(`${q.id}：${errs.join('；')}`)
  for (const pt of q.points) {
    if (!pointIds.has(pt)) fail(`${q.id} 引用了不存在的知识点 ${pt}`)
    covered.add(pt)
  }
  if (q.type === 'fill') {
    const ids = blankIdsFromStem(q.stem)
    const bIds = q.blanks.map((b) => b.id).sort((a, b) => a - b)
    if (ids.join() !== bIds.join()) fail(`${q.id} 空位编号不一致`)
  }
}

for (const p of POINTS) {
  if (!covered.has(p.id)) fail(`知识点没有题目：${p.id}`)
  for (const ex of p.examples) if (!qIds.has(ex)) fail(`知识点 ${p.id} 的例题 ${ex} 不存在`)
}
for (const q of BUILTIN_QUESTIONS) {
  if (q.source !== 'builtin') fail(`${q.id} source 应为 builtin`)
  if (q.type === 'short' ? !q.reference : !q.explain) fail(`${q.id} 缺少解析/参考答案`)
}

// 判分冒烟测试
const byId = Object.fromEntries(BUILTIN_QUESTIONS.map((q) => [q.id, normalizeQuestion(q)]))
const cases = [
  ['q-1-1', 'b', true],
  ['q-1-1', 'a', false],
  ['q-1-4', ['28', '007'], true],
  ['q-1-4', ['28', '7'], false],
  ['q-14-1', ['history', 'HASH'], true],
  ['q-4-4', 'super 调用父类构造函数，初始化 this，constructor 中必须先 super', true],
  ['q-4-4', '不知道', false],
  ['q-16-1', '{"X-Demo":"1","Authorization":"Bearer demo-token"}', true]
]
for (const [id, resp, want] of cases) {
  const r = gradeQuestion(byId[id], resp)
  if (r.correct !== want) fail(`判分冒烟失败 ${id} 期望 ${want} 实际 ${r.correct}（${r.text || ''}）`)
}

const spec = resolveSpec({ modules: ['1'], types: ['choice'], count: 2 }, BUILTIN_QUESTIONS)
if (spec.questions.length !== 2) fail(`QuizSpec 解析失败：${spec.error || spec.questions.length}`)

console.log(errors ? `\n共 ${errors} 个问题` : '\n全部通过')
process.exit(errors ? 1 : 0)