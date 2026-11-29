// 学习点：掌握度与错题本集中记录，三个游戏共用；
// 错题保留题目快照，原题被删除后仍可重做。
import { computed, reactive } from 'vue'
import { correctAnswerText, answerTextOf } from '../quiz/grade.js'

const KEY = 'progress-v1'

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (!data || typeof data !== 'object') return null
    return data
  } catch {
    return null
  }
}

const saved = load()
const state = reactive({
  wrong: Array.isArray(saved?.wrong) ? saved.wrong : [],
  points: saved?.points && typeof saved.points === 'object' ? saved.points : {},
  totals: saved?.totals && typeof saved.totals === 'object' ? saved.totals : { attempts: 0, correct: 0 },
  records: saved?.records && typeof saved.records === 'object' ? saved.records : { planeBest: 0, runnerBest: 0, hallVisited: 0 },
  updatedAt: saved?.updatedAt || 0
})

let timer = 0
function persist() {
  state.updatedAt = Date.now()
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        wrong: state.wrong,
        points: state.points,
        totals: state.totals,
        records: state.records,
        updatedAt: state.updatedAt
      }))
    } catch {
      /* 容量不足时保留内存状态 */
    }
  }, 120)
}

function bumpPoint(pointId, correct) {
  const cur = state.points[pointId] || { seen: 0, correct: 0, lastAt: 0 }
  cur.seen += 1
  if (correct) cur.correct += 1
  cur.lastAt = Date.now()
  state.points[pointId] = cur
}

export function recordAnswer(question, response, correct, meta = {}) {
  if (!question) return
  state.totals.attempts += 1
  if (correct) state.totals.correct += 1
  const points = question.points?.length ? question.points : []
  for (const pt of points) bumpPoint(pt, correct)

  const qid = question.id
  const idx = state.wrong.findIndex((w) => w.qid === qid)
  if (!correct) {
    const entry = {
      qid,
      questionId: qid,
      module: String(question.module || ''),
      points: [...points],
      point: points[0] || '',
      type: question.type,
      stem: question.stem,
      userAnswer: answerTextOf(question, response),
      correctAnswer: correctAnswerText(question),
      count: idx >= 0 ? state.wrong[idx].count + 1 : 1,
      firstAt: idx >= 0 ? state.wrong[idx].firstAt : Date.now(),
      lastAt: Date.now(),
      source: meta.source || '',
      masteredAt: 0,
      snapshot: JSON.parse(JSON.stringify(question))
    }
    if (idx >= 0) state.wrong.splice(idx, 1, entry)
    else state.wrong.unshift(entry)
  } else if (idx >= 0) {
    // 答对后保留记录但标记已经会了，避免同一题反复扰乱复习
    state.wrong[idx].masteredAt = Date.now()
    state.wrong[idx].lastAt = Date.now()
  }
  persist()
}

export function markMastered(qid, done = true) {
  const item = state.wrong.find((w) => w.qid === qid)
  if (!item) return
  item.masteredAt = done ? Date.now() : 0
  persist()
}

export function removeWrong(qid) {
  const idx = state.wrong.findIndex((w) => w.qid === qid)
  if (idx >= 0) {
    state.wrong.splice(idx, 1)
    persist()
  }
}

export function clearWrong() {
  state.wrong.splice(0)
  persist()
}

export function masteryOf(pointId) {
  const p = state.points[pointId]
  if (!p || !p.seen) return { seen: 0, correct: 0, rate: 0 }
  return { seen: p.seen, correct: p.correct, rate: p.correct / p.seen }
}

export function overall() {
  const entries = Object.values(state.points)
  const seen = entries.filter((p) => p.seen > 0).length
  const correct = entries.reduce((s, p) => s + p.correct, 0)
  const attempts = entries.reduce((s, p) => s + p.seen, 0)
  return { seenPoints: seen, rate: attempts ? correct / attempts : 0, attempts, correct }
}

export function recordPlane(score) {
  if (score > (state.records.planeBest || 0)) {
    state.records.planeBest = Math.round(score)
    persist()
  }
}

export function recordRunner(score) {
  if (score > (state.records.runnerBest || 0)) {
    state.records.runnerBest = Math.round(score)
    persist()
  }
}

export function markHallVisited() {
  state.records.hallVisited = (state.records.hallVisited || 0) + 1
  persist()
}

export const wrongList = computed(() =>
  [...state.wrong].sort((a, b) => Number(!!a.masteredAt) - Number(!!b.masteredAt) || b.lastAt - a.lastAt)
)

export const wrongCount = computed(() => state.wrong.filter((w) => !w.masteredAt).length)

export function useProgress() {
  return {
    state,
    wrongList,
    wrongCount,
    recordAnswer,
    markMastered,
    removeWrong,
    clearWrong,
    masteryOf,
    overall,
    recordPlane,
    recordRunner,
    markHallVisited
  }
}