// 学习点：单机题单独立于联机房间，存本机；开局时冻结一份题池，
// 之后在大厅或抽屉里改题单只影响下一局。
import { reactive } from 'vue'
import { normalizeSpec } from '@plane/quiz/spec.js'

const KEY = 'runner-practice-spec-v1'
const SPEC_ID = 'runner-practice'

function defaults() {
  return normalizeSpec({
    id: SPEC_ID,
    target: 'practice',
    title: '',
    types: ['choice', 'fill', 'short', 'code'],
    source: 'all',
    count: 10,
    order: 'random'
  })
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (!raw || typeof raw !== 'object') return defaults()
    return normalizeSpec({ ...(raw.spec || raw), id: SPEC_ID, target: 'practice' })
  } catch {
    return defaults()
  }
}

const state = reactive({ spec: load() })

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      schemaVersion: 1,
      spec: state.spec,
      updatedAt: Date.now()
    }))
  } catch {
    /* 存储写满时本次仍可生效 */
  }
}

export function setPracticeSpec(raw) {
  state.spec = normalizeSpec({ ...raw, id: SPEC_ID, target: 'practice' })
  persist()
  return state.spec
}

export function resetPracticeSpec() {
  state.spec = defaults()
  persist()
  return state.spec
}

export function snapshotPracticeSpec() {
  return normalizeSpec(JSON.parse(JSON.stringify(state.spec)))
}

export function usePracticeSpec() {
  return { state, setSpec: setPracticeSpec, reset: resetPracticeSpec }
}