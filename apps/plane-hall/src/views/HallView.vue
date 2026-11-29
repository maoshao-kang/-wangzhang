<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HallScene from '../hall/HallScene.js'
import GestureController from '../hall/GestureController.js'
import ParticleField from '../hall/ParticleField.js'
import { useBank } from '../stores/questionBank.js'
import { useProgress } from '../stores/progress.js'
import { useSettings } from '../settings/store.js'
import { fieldsOf } from '../settings/schema.js'
import { applyAudioSettings, playSfx } from '../audio.js'
import { normalizeSpec, resolveSpec } from '../quiz/spec.js'
import { gradeQuestion } from '../quiz/grade.js'
import { TYPE_LABEL } from '../quiz/schema.js'
import QuestionRenderer from '../components/QuestionRenderer.vue'
import CodeRunner from '../components/CodeRunner.vue'
import AccountNav from '../account/AccountNav.vue'
import AppModal from '../components/AppModal.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import KnowledgePointEditor from '../components/KnowledgePointEditor.vue'
import SettingsFields from '../components/SettingsFields.vue'
import { toast } from '../ui/toast.js'

const offline = __OFFLINE__
const router = useRouter()
const route = useRoute()
const bank = useBank()
const progress = useProgress()
const settings = useSettings('hall')
const values = settings.values

const { allKnowledge, allPoints, allQuestions, state: bankState } = bank

const hallRoot = ref(null)
const settingsOpen = ref(false)
const exitOpen = ref(false)
const panelOpen = ref(false)
const tab = ref('knowledge')
const activeModuleId = ref(allKnowledge.value[0]?.moduleId || '')
const activePointId = ref('')
const panelWidth = ref(480)
const hoverInfo = ref(null)
const codeSource = ref('')
const lastRun = ref(null)
const savedExampleFor = ref('')
const GESTURE_INTRO_KEY = 'hall-gesture-intro-v1'
const gestureIntroOpen = ref(false)
const gestureIntroNever = ref(false)
const gestureIntroRead = () => {
  try {
    return localStorage.getItem(GESTURE_INTRO_KEY) === '1'
  } catch {
    return false
  }
}

let scene = null
let gesture = null
let particles = null
let prevOverflow = ''
let resizeStart = null

const activeModule = computed(() => allKnowledge.value.find((m) => String(m.moduleId) === String(activeModuleId.value)) || null)
const activePoint = computed(() => (activeModule.value?.points || []).find((p) => String(p.id) === String(activePointId.value)) || null)
const modulePoints = computed(() => activeModule.value?.points || [])

// 一颗球就是一整屏：把球上的每个知识点当成一个均匀分布的节点，而不是把分类当成小球。
const scenePointModules = computed(() =>
  (activeModule.value?.points || []).map((p) => ({
    moduleId: String(p.id),
    moduleName: p.name,
    builtin: activeModule.value?.builtin !== false,
    user: !!p.user,
    categoryId: p.categoryId || '',
    categoryName: p.categoryName || '',
    categoryOrder: p.categoryOrder || 0,
    points: [p]
  }))
)
const overallStats = computed(() => progress.overall())
const overallRate = computed(() => Math.round(overallStats.value.rate * 100))

const activeModuleRate = computed(() => {
  const m = activeModule.value
  if (!m) return 0
  const stats = moduleMastery(m)
  return Math.round(stats.rate * 100)
})

function moduleMastery(m) {
  let seen = 0
  let correct = 0
  for (const p of m?.points || []) {
    const s = progress.masteryOf(p.id)
    seen += s.seen || 0
    correct += s.correct || 0
  }
  return { seen, correct, rate: seen ? correct / seen : 0 }
}

function pointMastery(p) {
  return progress.masteryOf(p.id)
}

const relatedStats = computed(() => {
  if (!activePoint.value) return { total: 0, builtin: 0, user: 0 }
  const pid = activePoint.value.id
  const qs = allQuestions.value.filter((q) => (q.points || []).includes(pid))
  return {
    total: qs.length,
    builtin: qs.filter((q) => q.source === 'builtin').length,
    user: qs.filter((q) => q.source === 'user').length
  }
})

const exampleQuestions = computed(() => {
  const p = activePoint.value
  if (!p) return []
  const out = []
  const seen = new Set()
  for (const id of p.examples || []) {
    const q = allQuestions.value.find((x) => x.id === id)
    if (q && !seen.has(q.id)) {
      out.push(q)
      seen.add(q.id)
    }
  }
  for (const q of allQuestions.value) {
    if (out.length >= 3) break
    if (!seen.has(q.id) && (q.points || []).includes(p.id)) {
      out.push(q)
      seen.add(q.id)
    }
  }
  return out.slice(0, 3)
})

const exampleReveals = reactive({})

function toggleExample(q) {
  exampleReveals[q.id] = !exampleReveals[q.id]
  playSfx('click')
}

function jumpToCodeExample(q) {
  tab.value = 'code'
  codeSource.value = q.starter || ''
  saveDraft(codeSource.value)
  playSfx('click')
}

const practice = reactive({
  active: false,
  fromSpec: false,
  sourceSpec: null,
  title: '',
  questions: [],
  index: 0,
  responses: {},
  drafts: {},
  results: {},
  revealed: {},
  done: false,
  startedAt: 0
})

const currentQuestion = computed(() => practice.questions[practice.index] || null)
const currentSubmitted = computed(() => !!(currentQuestion.value && practice.results[currentQuestion.value.id]))
const currentResult = computed(() => (currentQuestion.value ? practice.results[currentQuestion.value.id] : null))
const currentReveal = computed(() => {
  const q = currentQuestion.value
  if (!q) return false
  return !!practice.results[q.id] || !!practice.revealed[q.id]
})
const practiceSummary = computed(() => {
  const total = practice.questions.length
  let answered = 0
  let correct = 0
  for (const q of practice.questions) {
    const r = practice.results[q.id]
    if (r) {
      answered += 1
      if (r.correct) correct += 1
    }
  }
  return { total, answered, correct, rate: answered ? Math.round((correct / answered) * 100) : 0 }
})
const practiceProgress = computed(() => {
  if (!practice.questions.length) return 0
  return Math.round((practice.index / practice.questions.length) * 100)
})

function readAnswerValue(q, resp) {
  if (q.type === 'fill') {
    if (Array.isArray(resp)) return resp.map((x) => String(x ?? ''))
    if (resp && typeof resp === 'object') return (q.blanks || []).map((b) => String(resp[b.id] ?? ''))
    return (q.blanks || []).map(() => '')
  }
  if (q.type === 'choice') return String(resp ?? '')
  return String(resp ?? '')
}

const canSubmit = computed(() => {
  const q = currentQuestion.value
  if (!q || currentSubmitted.value || practice.done) return false
  const resp = practice.responses[q.id]
  if (q.type === 'fill') {
    const vals = readAnswerValue(q, resp)
    return vals.length > 0 && vals.every((v) => String(v).trim().length > 0)
  }
  if (q.type === 'choice') return !!resp
  if (q.type === 'short') return String(resp || '').trim().length > 0
  if (q.type === 'code') return String(resp || '').trim().length > 0
  return false
})

function buildPracticeQuestions() {
  const p = activePoint.value
  if (!p) return []
  const n = Number(values.practiceCount) || 3
  const attempts = [
    { scope: { points: [p.id] }, types: ['choice', 'fill', 'short'] },
    { scope: { modules: [String(activeModuleId.value)] }, types: ['choice', 'fill', 'short'] },
    { scope: { points: [p.id] }, types: ['choice', 'fill', 'short', 'code'] },
    { scope: { modules: [String(activeModuleId.value)] }, types: ['choice', 'fill', 'short', 'code'] }
  ]
  const out = []
  const seen = new Set()
  for (const attempt of attempts) {
    if (out.length >= n) break
    const spec = normalizeSpec({
      target: 'practice',
      scope: attempt.scope,
      types: attempt.types,
      source: 'all',
      count: n,
      order: 'random'
    })
    const resolved = resolveSpec(spec, allQuestions.value)
    for (const q of resolved.questions) {
      if (out.length >= n) break
      if (seen.has(q.id)) continue
      seen.add(q.id)
      out.push(q)
    }
  }
  return out
}

function resetPracticeState(questions, title) {
  practice.questions = questions
  practice.index = 0
  practice.responses = {}
  practice.drafts = {}
  practice.results = {}
  practice.revealed = {}
  practice.done = false
  practice.startedAt = Date.now()
  practice.title = title
  practice.active = true
}

function startPractice() {
  if (!activePoint.value) {
    toast('请先选择一个知识点', 'warn')
    return
  }
  const questions = buildPracticeQuestions()
  if (!questions.length) {
    toast('这个知识点暂时没有可用练习，去题库工坊出一道吧', 'warn', 3600)
    return
  }
  resetPracticeState(questions, `${activePoint.value.name} · ${questions.length} 题`)
  practice.fromSpec = false
  practice.sourceSpec = null
  tab.value = 'practice'
  panelOpen.value = true
  playSfx('click')
}

function startSpecPractice(specRaw) {
  const spec = normalizeSpec(specRaw)
  const resolved = resolveSpec(spec, allQuestions.value)
  if (!resolved.questions.length) {
    toast('题单为空，或题目已经被删除', 'warn', 3000)
    return
  }
  const first = resolved.questions[0]
  activeModuleId.value = String(first.module || allKnowledge.value[0]?.moduleId || '')
  const ball = allKnowledge.value.find((m) => String(m.moduleId) === activeModuleId.value)
  activePointId.value = String(first.points?.[0] || ball?.points?.[0]?.id || '')
  panelOpen.value = true
  tab.value = 'practice'
  resetPracticeState(resolved.questions, `${spec.title || '我的题单'} · ${resolved.questions.length} 题`)
  practice.fromSpec = true
  practice.sourceSpec = spec
  playSfx('click')
}

function restartPractice() {
  if (practice.fromSpec && practice.sourceSpec) startSpecPractice(practice.sourceSpec)
  else startPractice()
}

function endPractice() {
  practice.active = false
  practice.done = false
  practice.questions = []
  tab.value = 'knowledge'
}

function updatePracticeAnswer(v) {
  const q = currentQuestion.value
  if (!q) return
  practice.responses[q.id] = v
}

function updatePracticeDraft(v) {
  const q = currentQuestion.value
  if (!q) return
  practice.drafts[q.id] = v
}

function submitCurrent() {
  const q = currentQuestion.value
  if (!q || !canSubmit.value) return
  const response = practice.responses[q.id] ?? ''
  const result = gradeQuestion(q, response)
  practice.results[q.id] = result
  practice.revealed[q.id] = true
  progress.recordAnswer(q, response, result.correct, { source: practice.fromSpec ? 'hall-spec' : 'hall' })
  if (result.correct) playSfx('correct')
  else {
    playSfx('wrong')
    toast('答错了，已记入错题本', 'warn', 2200)
  }
  nextTick(() => scene?.refreshProgress())
}

function nextPractice() {
  if (practice.index + 1 < practice.questions.length) {
    practice.index += 1
    playSfx('click')
    return
  }
  practice.done = true
  nextTick(() => scene?.refreshProgress())
}

function revealPractice() {
  const q = currentQuestion.value
  if (q) practice.revealed[q.id] = true
}

/* 代码草稿 */
function codeKey(pointId = activePointId.value) {
  return `hall-code-draft:${pointId}`
}

function loadCodeForPoint(pointId) {
  const p = activePoint.value
  lastRun.value = null
  savedExampleFor.value = ''
  if (!pointId || !p) {
    codeSource.value = ''
    return
  }
  let draft = ''
  try {
    draft = localStorage.getItem(codeKey(pointId)) || ''
  } catch { /* ignore */ }
  codeSource.value = draft || p.snippet || ''
}

let draftTimer = 0
function saveDraft(text, key = codeKey()) {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    try {
      localStorage.setItem(key, String(text ?? ''))
    } catch { /* ignore */ }
  }, 260)
}

function onCodeInput(text) {
  codeSource.value = text
  saveDraft(text)
}

function onCodeRun(result) {
  lastRun.value = result
}

const canSaveExample = computed(() => {
  if (!lastRun.value || lastRun.value.error) return false
  const text = lastRun.value.logs?.length ? lastRun.value.logs.join('\n') : String(lastRun.value.text || '')
  return !!activePoint.value && !!text.trim()
})

function saveAsExample() {
  if (!canSaveExample.value || !activePoint.value) return
  const text = lastRun.value.logs?.length ? lastRun.value.logs.join('\n') : String(lastRun.value.text || '')
  const r = bank.addQuestion({
    type: 'code',
    module: String(activeModuleId.value),
    points: [activePoint.value.id],
    difficulty: 2,
    stem: `请完成「${activePoint.value.name}」的代码练习，运行输出与预期一致。`,
    language: activePoint.value.lang || 'js',
    starter: codeSource.value,
    expected: text,
    explain: activePoint.value.summary || '',
    tags: ['展厅另存']
  })
  if (r.ok) {
    savedExampleFor.value = activePoint.value.id
    toast('已生成代码例题并加入「我的题库」', 'success', 2800)
  } else {
    toast('保存失败：' + r.errors.join('；'), 'warn', 3600)
  }
}

/* 展台与面板 */
function handleSceneSelect(module, point) {
  const p = point || module?.points?.[0] || null
  if (!p) return
  if (!(activeModule.value?.points || []).some((x) => String(x.id) === String(p.id))) return
  activePointId.value = String(p.id)
  panelOpen.value = true
  tab.value = 'knowledge'
  practice.active = false
  closePanelHover()
  playSfx('click')
}

function selectBall(ball) {
  if (!ball) return
  const changed = String(activeModuleId.value) !== String(ball.moduleId)
  activeModuleId.value = String(ball.moduleId)
  if (changed || !(ball.points || []).some((p) => String(p.id) === String(activePointId.value))) {
    activePointId.value = String(ball.points?.[0]?.id || '')
  }
  panelOpen.value = true
  tab.value = 'knowledge'
  practice.active = false
  closePanelHover()
  playSfx('click')
}

function selectPoint(point) {
  if (!point) return
  if (activePointId.value !== point.id) {
    practice.active = false
    activePointId.value = point.id
    scene?.focusPoint(point.id)
  }
}

const pointModalOpen = ref(false)
const pointModalModule = ref(null)
const pointEditing = ref(null)
const pointDeleteTarget = ref(null)
const clearAllOpen = ref(false)

function openAddHallPoint() {
  if (!activeModule.value) {
    toast('先到题库工坊创建一颗知识球，再添加知识点', 'warn')
    return
  }
  pointModalModule.value = activeModule.value
  pointEditing.value = null
  pointModalOpen.value = true
  playSfx('click')
}

function openEditHallPoint() {
  if (!activePoint.value || !activePoint.value.user) return
  pointModalModule.value = activeModule.value
  pointEditing.value = activePoint.value
  pointModalOpen.value = true
  playSfx('click')
}

function saveHallPoint(data) {
  const module = pointModalModule.value
  if (!module) return
  const r = pointEditing.value
    ? bank.updateKnowledgePoint(module.moduleId, pointEditing.value.id, data)
    : bank.addKnowledgePoint(module.moduleId, data)
  if (!r.ok) {
    toast(r.error || '保存失败', 'warn', 3200)
    return
  }
  pointModalOpen.value = false
  activePointId.value = r.point?.id || activePointId.value
  tab.value = 'knowledge'
  toast(pointEditing.value ? '知识点已更新' : '知识点已加入这颗知识球', 'success', 3000)
  pointEditing.value = null
}

function askDeleteHallPoint() {
  if (!activePoint.value || !activeModule.value) return
  pointDeleteTarget.value = {
    module: activeModule.value,
    point: activePoint.value,
    linked: bank.linkedQuestionsOf(activePoint.value.id).length
  }
}

function confirmDeleteHallPoint() {
  const d = pointDeleteTarget.value
  if (!d) return
  const r = bank.deleteKnowledgePoint(d.module.moduleId, d.point.id, { linked: d.linked ? 'detach' : 'block' })
  if (!r.ok) {
    toast(r.error || '删除失败', 'warn', 3200)
    return
  }
  pointDeleteTarget.value = null
  const next = (activeModule.value?.points || []).find((p) => p.id !== d.point.id)
  activePointId.value = next?.id || ''
  toast(d.point.user ? '知识点已删除' : '内置知识点已隐藏，可在工坊恢复默认', 'success', 3200)
}

function askClearAllPoints() {
  if (!allPoints.value.length) {
    toast('现在没有知识点可删除', 'warn')
    return
  }
  clearAllOpen.value = true
  playSfx('click')
}

function confirmClearAllPoints() {
  const r = bank.clearAllKnowledgePoints()
  clearAllOpen.value = false
  activePointId.value = ''
  tab.value = 'knowledge'
  practice.active = false
  scene?.clearSelection()
  toast(`已清空 ${r.points} 个知识点，知识球和题目保留`, 'success', 3600)
}

function closePanel() {
  panelOpen.value = false
  practice.active = false
  scene?.clearSelection()
}

function handleHoverChange(info) {
  if (panelOpen.value) {
    hoverInfo.value = null
    return
  }
  if (!info) {
    hoverInfo.value = null
    return
  }
  hoverInfo.value = {
    ballName: activeModule.value?.moduleName || '',
    categoryName: info.point?.categoryName || '',
    pointName: info.point?.name || '',
    names: info.names || [],
    x: info.x || 0,
    y: info.y || 0
  }
}

function closePanelHover() {
  hoverInfo.value = null
}

const hoverStyle = computed(() => {
  if (!hoverInfo.value) return {}
  const w = typeof window === 'undefined' ? 1280 : window.innerWidth
  const h = typeof window === 'undefined' ? 800 : window.innerHeight
  return {
    left: `${Math.max(12, Math.min(w - 300, hoverInfo.value.x + 18))}px`,
    top: `${Math.max(80, Math.min(h - 190, hoverInfo.value.y + 18))}px`
  }
})

function startResize(e) {
  if (window.innerWidth <= 760) return
  resizeStart = { x: e.clientX, w: panelWidth.value }
  window.addEventListener('pointermove', onResizeMove)
  window.addEventListener('pointerup', stopResize)
  e.preventDefault()
}
function onResizeMove(e) {
  if (!resizeStart) return
  panelWidth.value = Math.min(520, Math.max(420, resizeStart.w + resizeStart.x - e.clientX))
}
function stopResize() {
  resizeStart = null
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', stopResize)
}

function goBank() {
  playSfx('click')
  router.push('/bank')
}

function goBankKnowledge() {
  playSfx('click')
  router.push({ path: '/bank', query: { tab: 'knowledge' } })
}

function createQuestionForPoint() {
  if (!activePoint.value) {
    toast('请先选择一个知识点', 'warn')
    return
  }
  playSfx('click')
  router.push({
    path: '/bank',
    query: { newQuestion: '1', module: activeModuleId.value, point: activePoint.value.id }
  })
}

function practiceInPlane() {
  if (!activePoint.value) return
  playSfx('click')
  router.push({ path: '/plane', query: { module: activePoint.value.id } })
}

/* 设置 */
const settingsFields = computed(() => {
  const custom = fieldsOf('hall', 'custom').filter((f) => !(offline && f.key === 'gestureEnabled'))
  return [...custom, ...fieldsOf('hall', 'av')]
})

function onSettingChange(key, value) {
  if (!settings.setField(key, value)) return
  if (key === 'gestureEnabled') {
    if (value) {
      playSfx('click')
      requestGestureStart()
    } else {
      gestureIntroOpen.value = false
      stopGesture()
    }
    return
  }
  if (key === 'reduceMotion') {
    scene?.setReduceMotion(value)
    particles?.setReducedMotion(value)
  }
  if (/Volume$|^quality$|^screenShake$|^reduceMotion$/.test(key)) applyAudioSettings(values)
  playSfx('click')
}

function resetSettings() {
  settings.reset()
  applyAudioSettings(values)
  scene?.setReduceMotion(values.reduceMotion)
  particles?.setReducedMotion(values.reduceMotion)
  stopGesture(true)
  playSfx('click')
  toast('展厅设置已恢复默认', 'success')
}

/* 手势与粒子 */
const gestureState = reactive({
  enabled: false,
  loading: false,
  failed: false,
  status: '',
  cursorVisible: false,
  x: 0.5,
  y: 0.5,
  locked: false,
  fist: 0,
  handCount: 0,
  twoHand: false,
  rotating: false,
  errorShown: false
})

const gestureVideo = ref(null)
const gestureOverlay = ref(null)
const gesturePreview = ref(null)
const particleCanvas = ref(null)

function makeGesture() {
  gesture = new GestureController({
    video: gestureVideo.value,
    overlay: gestureOverlay.value,
    preview: gesturePreview.value,
    onCursor(payload) {
      if (!payload?.visible) {
        gestureState.cursorVisible = false
        if (!gestureState.twoHand) {
          particles?.clearFocus()
          scene?.gestureLeave()
          gesture?.setTarget(null)
        }
        return
      }
      gestureState.cursorVisible = true
      gestureState.x = payload.x
      gestureState.y = payload.y
      gestureState.locked = !!payload.locked
      const snap = scene?.hoverAtScreen(payload.x, payload.y) || null
      gesture?.setTarget(snap)
      if (snap) {
        // 对准光点后粒子吸到光点上：粒子聚焦的地方就是要点击的位置。
        gestureState.x = snap.x
        gestureState.y = snap.y
        particles?.setFocus(snap.x, snap.y, {
          active: true,
          emphasis: !!payload.locked,
          strength: 1.05
        })
      } else {
        particles?.setFocus(payload.x, payload.y, {
          active: true,
          emphasis: !!payload.locked,
          strength: payload.locked ? 1.1 : 0.72
        })
      }
    },
    onFistProgress(p) {
      gestureState.fist = p
      particles?.setCharge(p)
    },
    onConfirm() {
      const hit = scene?.confirmHover()
      if (hit) particles?.burst(gestureState.x, gestureState.y, true)
      return hit
    },
    onStatus(payload) {
      gestureState.status = payload?.text || ''
    },
    onTwoHand(payload) {
      gestureState.twoHand = !!payload?.active
      gestureState.cursorVisible = false
      if (payload?.active) {
        gestureState.handCount = 2
        gesture?.setTarget(null)
        scene?.gestureTwoHand(payload)
        particles?.setTwoHand(payload)
      } else {
        scene?.endTwoHand()
        particles?.setTwoHand({ active: false })
        particles?.clearFocus()
      }
    },
    onHands(payload) {
      gestureState.handCount = payload?.count || 0
    },
    onRotate(payload) {
      gestureState.rotating = !!payload?.active
      if (payload?.active) {
        gestureState.cursorVisible = false
        particles?.clearFocus()
        gesture?.setTarget(null)
      }
      scene?.gestureRotate(payload)
    }
  })
  if (import.meta.env.DEV) {
    window.__gesture = gesture
    window.__hallScene = scene
  }
}

function requestGestureStart() {
  if (gestureState.enabled || gestureState.loading) return
  if (gestureIntroRead()) {
    startGesture()
    return
  }
  gestureIntroNever.value = false
  gestureIntroOpen.value = true
}

function confirmGestureIntro() {
  if (gestureIntroNever.value) {
    try {
      localStorage.setItem(GESTURE_INTRO_KEY, '1')
    } catch {
      /* 存储不可用时下次仍提示 */
    }
  }
  gestureIntroOpen.value = false
  startGesture()
}

function cancelGestureIntro() {
  gestureIntroOpen.value = false
  if (settings.values.gestureEnabled) settings.setField('gestureEnabled', false)
}

async function startGesture() {
  if (offline) {
    toast('离线单文件版不含手势，请使用鼠标 / 触屏', 'warn', 3200)
    return
  }
  if (gestureState.enabled || gestureState.loading) return
  gestureState.loading = true
  gestureState.fist = 0
  try {
    if (!gesture) makeGesture()
    const ok = await gesture.start()
    if (!ok) return
    gestureState.enabled = true
    gestureState.failed = false
    settings.setField('gestureEnabled', true)
    toast('手势已开启：食指伸出移动准星，捏合 / 握拳 0.5 秒选中，张开手掌旋转知识球，双手分开 / 合拢缩放。摄像头画面只在本机分析。', 'success', 5600)
  } catch (e) {
    gestureState.failed = true
    gestureState.enabled = false
    gesture?.stop()
    settings.setField('gestureEnabled', false)
    if (!gestureState.errorShown) {
      gestureState.errorShown = true
      toast('手势不可用，已切换为鼠标 / 触屏：' + (e?.message || '初始化失败'), 'warn', 5200)
    }
  } finally {
    gestureState.loading = false
    gestureState.fist = 0
  }
}

function stopGesture(silent = false) {
  gesture?.stop()
  gesture?.setTarget(null)
  gestureState.enabled = false
  gestureState.loading = false
  gestureState.cursorVisible = false
  gestureState.fist = 0
  gestureState.status = ''
  gestureState.handCount = 0
  gestureState.twoHand = false
  gestureState.rotating = false
  particles?.setTwoHand({ active: false })
  particles?.clearFocus()
  if (settings.values.gestureEnabled) settings.setField('gestureEnabled', false)
  if (!silent) toast('手势已关闭，摄像头已释放', 'success', 2200)
}

function toggleGesture() {
  playSfx('click')
  if (gestureState.enabled || gestureState.loading) stopGesture()
  else requestGestureStart()
}

function requestExit() {
  playSfx('click')
  exitOpen.value = true
}

function confirmExit() {
  exitOpen.value = false
  router.push('/')
}

function onGlobalKey(e) {
  if (e.key !== 'Escape') return
  if (settingsOpen.value || exitOpen.value) return
  if (panelOpen.value) closePanel()
}

let sceneReady = false

function makeHallScene() {
  const next = new HallScene(hallRoot.value, {
    modules: scenePointModules.value,
    ball: activeModule.value,
    pointMode: true,
    masteryOf: (pid) => progress.masteryOf(pid),
    countOf: (pid) => allQuestions.value.filter((q) => (q.points || []).includes(pid)).length,
    onSelect: handleSceneSelect,
    onHoverChange: handleHoverChange
  })
  next.setReduceMotion(values.reduceMotion)
  if (activePointId.value) next.selectModule(activePointId.value, activePointId.value)
  if (import.meta.env.DEV) window.__hallScene = next
  return next
}

function refreshHallScene() {
  if (!sceneReady || !scene) return
  const prev = {
    yaw: scene.yaw,
    pitch: scene.pitch,
    zoomFactor: scene.zoomFactor
  }
  const old = scene
  scene = null
  old.dispose()
  scene = makeHallScene()
  scene.yaw = prev.yaw
  scene.pitch = prev.pitch
  scene.zoomFactor = prev.zoomFactor
  scene.updateCamera()
}

watch(
  [allKnowledge, activeModuleId],
  () => {
    if (!sceneReady) return
    if (!allKnowledge.value.length) {
      activeModuleId.value = ''
      activePointId.value = ''
      panelOpen.value = false
      practice.active = false
    } else if (!allKnowledge.value.some((m) => String(m.moduleId) === String(activeModuleId.value))) {
      activeModuleId.value = String(allKnowledge.value[0]?.moduleId || '')
      activePointId.value = String(activeModule.value?.points?.[0]?.id || '')
      practice.active = false
    } else if (activePointId.value && !(activeModule.value?.points || []).some((p) => String(p.id) === String(activePointId.value))) {
      activePointId.value = String(activeModule.value?.points?.[0]?.id || '')
    }
    refreshHallScene()
  },
  { deep: true }
)

onMounted(async () => {
  if (values.gestureEnabled) settings.setField('gestureEnabled', false)
  prevOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', onGlobalKey)
  progress.markHallVisited()
  await nextTick()
  scene = makeHallScene()
  sceneReady = true
  particles = new ParticleField(particleCanvas.value, { reduceMotion: values.reduceMotion })
  if (import.meta.env.DEV) {
    window.__hallScene = scene
    window.__particleField = particles
  }

  if (route.query.practiceSpec) {
    const spec = bankState.userSpecs.find((s) => s.id === String(route.query.practiceSpec))
    if (spec) {
      startSpecPractice(spec)
      router.replace({ path: '/hall' })
    } else {
      toast('题单不存在，可能已在其他页面删除', 'warn', 3200)
    }
  }
})

watch(activePointId, (pid) => {
  loadCodeForPoint(pid)
  for (const key of Object.keys(exampleReveals)) delete exampleReveals[key]
  if (!pid) scene?.clearSelection()
  else scene?.selectModule(pid, pid)
})

onBeforeUnmount(() => {
  sceneReady = false
  document.body.style.overflow = prevOverflow
  window.removeEventListener('keydown', onGlobalKey)
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', stopResize)
  gesture?.stop()
  if (import.meta.env.DEV && window.__gesture === gesture) delete window.__gesture
  gesture = null
  particles?.dispose()
  particles = null
  scene?.dispose()
  scene = null
})
</script>

<template>
  <div class="hall deep-space">
    <div ref="hallRoot" class="hall-stage" aria-label="3D 知识球展厅"></div>
    <canvas ref="particleCanvas" class="particle-field" aria-hidden="true"></canvas>
    <canvas ref="gestureOverlay" class="gesture-skeleton" :class="{ on: gestureState.enabled }" aria-hidden="true"></canvas>

    <header class="hall-top">
      <div class="hall-brand">
        <span class="brand-mark">◇</span>
        <div class="brand-copy">
          <b>知识展厅</b>
          <span>3D KNOWLEDGE HALL</span>
        </div>
        <span class="tag tag-cyan">B</span>
      </div>
      <div class="hall-stats">
        <span><b>{{ allKnowledge.length }}</b> 颗知识球</span>
        <span><b>{{ allPoints.length }}</b> 光点</span>
        <span class="dim">已练 {{ overallStats.seenPoints }} · 正确率 {{ overallRate }}%</span>
      </div>
      <div class="hall-actions">
        <AccountNav next="/hall" />
        <button class="btn btn-ghost btn-sm" type="button" @click="goBank">题库工坊</button>
        <button v-if="!offline && !gestureState.failed" class="btn btn-ghost btn-sm" type="button" :disabled="gestureState.loading" @click="toggleGesture">
          {{ gestureState.loading ? '加载手势…' : gestureState.enabled ? '关闭手势' : '开启手势' }}
        </button>
        <button class="btn btn-ghost btn-sm" type="button" @click="settingsOpen = true">设置</button>
        <button class="btn btn-ghost btn-sm" type="button" @click="requestExit">退出展厅</button>
      </div>
    </header>

    <nav class="ball-shelf" aria-label="知识球架">
      <span class="bs-label">球架</span>
      <button
        v-for="(ball, i) in allKnowledge"
        :key="ball.moduleId"
        type="button"
        class="bs-ball"
        :class="{ on: String(ball.moduleId) === String(activeModuleId), mine: ball.builtin === false }"
        @click="selectBall(ball)"
      >
        <span class="bs-index">{{ String(i + 1).padStart(2, '0') }}</span>
        <span class="bs-name">{{ ball.moduleName }}</span>
        <span class="bs-count">{{ (ball.points || []).length }}</span>
      </button>
      <button type="button" class="bs-add" @click="goBankKnowledge">＋ 管理球</button>
    </nav>

    <div v-if="!allKnowledge.length" class="hall-empty glass">
      <b>还没有知识球</b>
      <p>去题库工坊新建一颗球，例如 web、Python 或英语四级；知识点、题目和代码可以分开添加。</p>
      <button class="btn btn-primary btn-sm" type="button" @click="goBankKnowledge">去题库工坊</button>
    </div>
    <div v-else-if="activeModule && !modulePoints.length && !panelOpen" class="hall-empty glass">
      <b>「{{ activeModule.moduleName }}」还没有知识点</b>
      <p>这颗球可以先只放知识点，题目和代码之后再加。</p>
      <button class="btn btn-primary btn-sm" type="button" @click="openAddHallPoint">+ 添加知识点</button>
    </div>

    <div class="hall-tip">
      <span>拖拽 360° 旋转知识球</span><i>·</i>
      <span>滚轮 / 双指 / 双手缩放</span><i>·</i>
      <span>悬停 0.4s 看知识点</span><i>·</i>
      <span>点击光点，或用食指把粒子聚焦后捏合选中</span>
    </div>

    <div v-if="hoverInfo" class="hall-hover glass" :style="hoverStyle">
      <div class="hh-kicker">{{ hoverInfo.pointName ? '知识点光点' : '知识球' }}</div>
      <div class="hh-title">{{ hoverInfo.pointName || hoverInfo.ballName }}</div>
      <div class="hh-sub" v-if="hoverInfo.pointName">{{ hoverInfo.categoryName || hoverInfo.ballName }}</div>
      <ol v-else class="hh-list">
        <li v-for="n in hoverInfo.names" :key="n">{{ n }}</li>
      </ol>
      <div class="hh-hint">点击进入 · 食指瞄准，捏合 / 握拳选中</div>
    </div>

    <div class="gesture-pip" :class="{ on: gestureState.enabled }">
      <div class="gesture-preview">
        <video ref="gestureVideo" class="gesture-video" muted playsinline autoplay></video>
        <canvas ref="gesturePreview" class="gesture-preview-canvas" aria-hidden="true"></canvas>
      </div>
      <div class="pgi-row">
        <span class="live-dot"></span>
        {{ gestureState.twoHand ? '双手缩放中 · 本地分析' : gestureState.rotating ? '旋转知识球中 · 本地分析' : gestureState.handCount ? `已锁定 ${gestureState.handCount} 只手 · 本地分析` : '等待手掌 · 本地分析' }}
      </div>
      <div class="pgi-hint">{{ gestureState.status || '食指瞄准 · 捏合 / 握拳选中 · 张开手掌旋转 · 双手分合缩放' }}</div>
    </div>

    <aside v-if="panelOpen" class="hall-panel" :style="{ width: panelWidth + 'px' }">
      <div class="panel-resizer" title="拖动调整面板宽度" @pointerdown="startResize"></div>
      <header class="panel-head">
        <div class="ph-main">
          <div class="ph-kicker">
            {{ activeModule ? '知识球' : '侧滑面板' }}
            <span v-if="activeModule && activeModule.builtin === false" class="tag tag-my">我的知识球</span>
            <span v-else-if="activeModule" class="tag tag-cyan">内置</span>
          </div>
          <h2>{{ activeModule?.moduleName || '知识详情' }}</h2>
          <div class="ph-meta" v-if="activeModule">
            <span>{{ modulePoints.length }} 个知识点</span>
            <span>掌握度 <b>{{ activeModuleRate }}%</b></span>
            <span v-if="activeModule.summary" class="ph-summary">{{ activeModule.summary }}</span>
          </div>
        </div>
        <div class="panel-head-actions">
          <button class="btn btn-ghost btn-sm" type="button" @click="openAddHallPoint">+ 知识点</button>
          <button class="btn btn-danger btn-sm" type="button" @click="askClearAllPoints">全部删除</button>
          <button class="icon-btn" type="button" aria-label="关闭面板" @click="closePanel">✕</button>
        </div>
      </header>

      <div class="tabs panel-tabs">
        <button type="button" :class="{ active: tab === 'knowledge' }" @click="tab = 'knowledge'">知识点</button>
        <button type="button" :class="{ active: tab === 'examples' }" @click="tab = 'examples'">例题</button>
        <button type="button" :class="{ active: tab === 'practice' }" @click="tab = 'practice'">练习</button>
        <button type="button" :class="{ active: tab === 'code' }" @click="tab = 'code'">代码</button>
      </div>

      <div class="panel-body">
        <template v-if="tab === 'knowledge'">
          <div v-if="modulePoints.length" class="point-chips">
            <button
              v-for="p in modulePoints"
              :key="p.id"
              type="button"
              class="point-chip"
              :class="{ on: String(p.id) === String(activePointId), mine: p.user }"
              @click="selectPoint(p)"
            >
              <span class="pc-dot" :class="{ good: pointMastery(p).rate >= 0.8 && pointMastery(p).seen, warn: pointMastery(p).seen && pointMastery(p).rate < 0.8 }"></span>
              {{ p.name }}
            </button>
          </div>
          <div v-if="activePoint" class="point-detail">
            <div class="pd-head">
              <div>
                <div class="pd-kicker">{{ activePoint.categoryName || '自建知识点' }} · 知识点</div>
                <h3>{{ activePoint.name }}</h3>
              </div>
              <span class="tag" :class="activePoint.user ? 'tag-my' : 'tag-cyan'">{{ activePoint.user ? '我的' : '内置' }}</span>
            </div>
            <div class="pd-metrics">
              <span>掌握度 <b>{{ Math.round(pointMastery(activePoint).rate * 100) }}%</b></span>
              <span>作答 {{ pointMastery(activePoint).seen }} 次</span>
              <span>关联题目 {{ relatedStats.total }} 道（内置 {{ relatedStats.builtin }} / 我的 {{ relatedStats.user }}）</span>
            </div>
            <p class="pd-summary">{{ activePoint.summary || '这个知识点还没有一句话定义。' }}</p>
            <div class="pd-section">
              <div class="section-title">要点</div>
              <ul class="pd-list">
                <li v-for="(b, i) in activePoint.bullets || []" :key="i">{{ b }}</li>
                <li v-if="!(activePoint.bullets || []).length" class="dim">暂无要点，去题库工坊补充。</li>
              </ul>
            </div>
            <div class="pd-section">
              <div class="section-title warn-title">常见坑</div>
              <ol class="pd-pitfalls">
                <li v-for="(b, i) in activePoint.pitfalls || []" :key="i">{{ b }}</li>
                <li v-if="!(activePoint.pitfalls || []).length" class="dim">暂无易错点记录。</li>
              </ol>
            </div>
            <div class="pd-links">
              <button class="btn btn-ghost btn-sm" type="button" @click="practiceInPlane">用这个知识点开飞机 →</button>
              <button v-if="activePoint.user" class="btn btn-ghost btn-sm" type="button" @click="openEditHallPoint">编辑</button>
              <button class="btn btn-danger btn-sm" type="button" @click="askDeleteHallPoint">删除这个知识点</button>
            </div>
          </div>
          <div v-else class="empty-note">
            <p>这颗知识球还没有知识点。可以直接在这里添加，知识点、题目、代码彼此独立，先只加知识点也可以。</p>
            <button class="btn btn-primary btn-sm" type="button" @click="openAddHallPoint">+ 添加知识点</button>
          </div>
        </template>

        <template v-else-if="tab === 'examples'">
          <div class="tab-head">
            <div>
              <div class="pd-kicker">例题</div>
              <h3>{{ activePoint?.name || '知识点例题' }}</h3>
            </div>
            <span class="tag tag-dim">最多展示 3 道</span>
          </div>
          <div v-if="exampleQuestions.length" class="example-list">
            <article v-for="(q, i) in exampleQuestions" :key="q.id" class="example-item">
              <div class="ex-head">
                <span class="tag" :class="q.type === 'code' ? 'tag-green' : q.type === 'fill' ? 'tag-amber' : 'tag-cyan'">{{ TYPE_LABEL[q.type] }}</span>
                <span class="tag tag-dim">{{ q.id }}</span>
                <span class="ex-index">例题 {{ i + 1 }}</span>
              </div>
              <QuestionRenderer
                :question="q"
                :model-value="''"
                :reveal="!!exampleReveals[q.id]"
                disabled
                compact
                :code-timeout="q.language === 'vue' ? values.vueTimeout : values.jsTimeout"
              />
              <div class="ex-actions">
                <button class="btn btn-ghost btn-sm" type="button" @click="toggleExample(q)">
                  {{ exampleReveals[q.id] ? '收起解析' : '看解析' }}
                </button>
                <button v-if="q.type === 'code'" class="btn btn-ghost btn-sm" type="button" @click="jumpToCodeExample(q)">跳到代码 tab →</button>
              </div>
            </article>
          </div>
          <div v-else class="empty-state">
            <p>这个知识点还没有例题。</p>
            <button class="btn btn-amber btn-sm" type="button" @click="createQuestionForPoint">去出一道 →</button>
          </div>
        </template>

        <template v-else-if="tab === 'practice'">
          <div v-if="!practice.active" class="practice-intro">
            <div class="pd-kicker">随堂练习</div>
            <h3>{{ activePoint?.name || '知识点练习' }}</h3>
            <p>按设置生成 {{ values.practiceCount }} 道题，优先本知识点，不足时从同一颗知识球补充；提交后立即判分，答错进错题本。</p>
            <div class="practice-tags">
              <span class="tag tag-cyan">选择 / 填空 / 问答</span>
              <span class="tag tag-dim">无倒计时</span>
              <span class="tag tag-dim">可反复重做</span>
            </div>
            <button class="btn btn-primary" type="button" :disabled="!activePoint" @click="startPractice">练习这个知识点</button>
            <p class="hint">练习数量可在「设置」里调整（3–10）。</p>
          </div>

          <template v-else>
            <div class="practice-head">
              <div>
                <div class="pd-kicker">{{ practice.fromSpec ? '题单练习' : '随堂练习' }}</div>
                <h3>{{ practice.title }}</h3>
              </div>
              <span class="practice-count">{{ Math.min(practice.index + 1, practice.questions.length) }} / {{ practice.questions.length }}</span>
            </div>
            <div class="practice-bar"><i :style="{ width: practiceProgress + '%' }"></i></div>

            <template v-if="!practice.done && currentQuestion">
              <QuestionRenderer
                :key="currentQuestion.id"
                :question="currentQuestion"
                :model-value="practice.responses[currentQuestion.id] ?? (currentQuestion.type === 'fill' ? [] : '')"
                :draft-code="practice.drafts[currentQuestion.id] || ''"
                :reveal="currentReveal"
                :index="practice.index + 1"
                :total="practice.questions.length"
                :compact="true"
                :code-timeout="currentQuestion.language === 'vue' ? values.vueTimeout : values.jsTimeout"
                @update:model-value="updatePracticeAnswer"
                @update:draft-code="updatePracticeDraft"
              />
              <div v-if="currentSubmitted" class="practice-feedback" :class="{ bad: !currentResult?.correct }">
                <b>{{ currentResult?.correct ? '✓ 回答正确' : '✕ 回答错误' }}</b>
                <span v-if="!currentResult?.correct">已加入错题本</span>
              </div>
              <div class="practice-actions">
                <button
                  v-if="!currentSubmitted && values.showReference && !practice.revealed[currentQuestion.id]"
                  class="btn btn-ghost btn-sm"
                  type="button"
                  @click="revealPractice"
                >看参考答案</button>
                <button v-if="!currentSubmitted" class="btn btn-primary" type="button" :disabled="!canSubmit" @click="submitCurrent">提交答案</button>
                <button v-else class="btn btn-primary" type="button" @click="nextPractice">
                  {{ practice.index + 1 >= practice.questions.length ? '查看本次结果' : '下一题' }}
                </button>
              </div>
              <p v-if="!currentSubmitted && !canSubmit" class="hint">先完成本题作答，再提交。</p>
              <p v-else-if="!currentSubmitted && currentQuestion.type === 'code'" class="hint">代码题需要先点「运行」，把输出作为答案。</p>
            </template>

            <div v-else-if="practice.done" class="practice-summary">
              <div class="ps-score">
                <b>{{ practiceSummary.rate }}<small>%</small></b>
                <span>本次正确率</span>
              </div>
              <p>答对 {{ practiceSummary.correct }} / {{ practiceSummary.answered }} 题，已写入掌握度与错题本。</p>
              <div class="ps-actions">
                <button class="btn btn-primary" type="button" @click="restartPractice">再练一组</button>
                <button class="btn btn-ghost" type="button" @click="endPractice">结束练习</button>
              </div>
            </div>
          </template>
        </template>

        <template v-else-if="tab === 'code'">
          <div class="tab-head">
            <div>
              <div class="pd-kicker">代码实验</div>
              <h3>{{ activePoint?.name || '选择知识点' }}</h3>
            </div>
            <span class="tag" :class="activePoint?.lang === 'vue' ? 'tag-green' : 'tag-cyan'">{{ activePoint?.lang === 'vue' ? 'Vue SFC' : 'JavaScript' }}</span>
          </div>
          <template v-if="activePoint">
            <p class="code-note">草稿按知识点保存在本机；沙箱禁网、禁止访问页面 DOM 与存储，超时自动终止。</p>
            <CodeRunner
              :key="activePointId"
              :code="codeSource"
              :starter="activePoint.snippet || ''"
              :language="activePoint.lang || 'js'"
              :timeout="activePoint.lang === 'vue' ? values.vueTimeout : values.jsTimeout"
              @update:code="onCodeInput"
              @run="onCodeRun"
            />
            <div class="code-actions">
              <div class="code-status">
                <span v-if="lastRun && !lastRun.error" class="green">上次运行成功 · {{ lastRun.duration }}ms</span>
                <span v-else-if="lastRun?.error" class="red">上次运行失败</span>
                <span v-else class="dim">改动会自动保存为草稿</span>
              </div>
              <button class="btn btn-amber btn-sm" type="button" :disabled="!canSaveExample" @click="saveAsExample">
                {{ savedExampleFor === activePointId ? '已存为例题' : '另存为例题' }}
              </button>
            </div>
            <p v-if="!canSaveExample" class="hint">运行成功且控制台有输出后，可以一键生成代码例题。</p>
          </template>
          <div v-else class="empty-state"><p>先从左侧选择一个知识点。</p></div>
        </template>
      </div>

      <footer class="panel-foot">
        <template v-if="practice.active">
          <button class="btn btn-ghost" type="button" @click="restartPractice">重新抽题</button>
          <button class="btn btn-ghost" type="button" @click="endPractice">结束本组</button>
        </template>
        <template v-else>
          <button class="btn btn-primary" type="button" :disabled="!activePoint" @click="startPractice">练习这个知识点</button>
          <button class="btn btn-amber" type="button" :disabled="!activePoint" @click="createQuestionForPoint">为此知识点出题</button>
        </template>
      </footer>
    </aside>

    <AppModal
      :open="gestureIntroOpen"
      title="隔空手势说明"
      subtitle="先把手放进摄像头小窗，张开手掌激活后，页面才会出现准星。"
      width="md"
      @close="cancelGestureIntro"
    >
      <div class="gesture-guide">
        <div class="gg-item">
          <span class="gg-no">01</span>
          <div><b>食指伸出</b><p>准星跟着指尖移动；靠近光点时，粒子会向目标聚拢。</p></div>
        </div>
        <div class="gg-item">
          <span class="gg-no">02</span>
          <div><b>单手握拳 / 捏合</b><p>准星吸附知识点后，保持约 0.5 秒蓄力即可选中并进入。</p></div>
        </div>
        <div class="gg-item">
          <span class="gg-no">03</span>
          <div><b>张开手掌挥动</b><p>左右或上下移动手掌，整颗知识球会跟着旋转。</p></div>
        </div>
        <div class="gg-item">
          <span class="gg-no">04</span>
          <div><b>双手分开 / 合拢</b><p>改变双手掌距，可以扩大或缩小页面中的知识球。</p></div>
        </div>
        <div class="gg-item">
          <span class="gg-no">05</span>
          <div><b>双手一起移动</b><p>保持双手距离时平移，可同时旋转视角。</p></div>
        </div>
      </div>
      <p class="gg-privacy">摄像头画面只在浏览器本地分析，不上传、不录制；页面只显示准星与粒子聚焦，不显示手部骨架。</p>
      <label class="gg-never">
        <input v-model="gestureIntroNever" type="checkbox" />
        <span>不再提示，下次点击手势后直接开始</span>
      </label>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="cancelGestureIntro">先不用</button>
        <button class="btn btn-primary" type="button" @click="confirmGestureIntro">开始手势</button>
      </template>
    </AppModal>

    <AppModal
      :open="settingsOpen"
      title="展厅设置"
      subtitle="改完在下一次练习 / 下一次运行时生效；题目与进度不受影响。"
      width="md"
      @close="settingsOpen = false"
    >
      <p v-if="offline" class="setting-note">离线单文件版不加载手势与联机；所有内容仍可用鼠标 / 触屏浏览。</p>
      <p v-else-if="gestureState.failed" class="setting-note warn">手势初始化失败，已自动退回鼠标 / 触屏。</p>
      <SettingsFields :fields="settingsFields" :values="values" @change="onSettingChange" />
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="resetSettings">恢复默认设置</button>
        <button class="btn btn-primary" type="button" @click="settingsOpen = false">完成</button>
      </template>
    </AppModal>

    <ConfirmDialog
      :open="exitOpen"
      title="退出展厅？"
      message="退出后将停止 3D 渲染并释放摄像头；浏览记录、掌握度与错题本会保留。"
      confirm-text="退出展厅"
      cancel-text="继续浏览"
      @confirm="confirmExit"
      @cancel="exitOpen = false"
    />

    <KnowledgePointEditor
      :open="pointModalOpen"
      :module="pointModalModule"
      :point="pointEditing"
      @close="pointModalOpen = false"
      @save="saveHallPoint"
    />

    <ConfirmDialog
      :open="!!pointDeleteTarget"
      title="删除知识点？"
      :message="pointDeleteTarget
        ? `将删除「${pointDeleteTarget.point.name}」。${pointDeleteTarget.point.user ? '这是自建知识点。' : '这是内置知识点，删除后会隐藏，可在题库工坊恢复默认。'}${pointDeleteTarget.linked ? ` 关联的 ${pointDeleteTarget.linked} 道自建题会保留，但会摘除这个知识点引用。` : ''}`
        : ''"
      confirm-text="删除"
      danger
      @confirm="confirmDeleteHallPoint"
      @cancel="pointDeleteTarget = null"
    />

    <ConfirmDialog
      :open="clearAllOpen"
      title="全部删除知识点？"
      message="会清空所有知识球里的知识点；知识球、题目和代码会保留，自建题与知识点的关联会被摘除。内置知识点之后可以在题库工坊用「恢复默认」找回。"
      confirm-text="全部删除"
      danger
      @confirm="confirmClearAllPoints"
      @cancel="clearAllOpen = false"
    />
  </div>
</template>

<style scoped>
.hall { position: relative; width: 100%; height: 100vh; overflow: hidden; }
.hall-stage { position: absolute; inset: 0; z-index: 1; }
.hall-stage :deep(canvas) { display: block; cursor: grab; }
.hall-stage :deep(canvas):active { cursor: grabbing; }

.particle-field {
  position: fixed;
  inset: 0;
  z-index: 8;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.gesture-skeleton {
  position: fixed;
  inset: 0;
  z-index: 29;
  width: 100%;
  height: 100%;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.25s ease;
}
.gesture-skeleton.on { opacity: 1; }

.hall-top {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 14px clamp(16px, 3vw, 34px);
  background: linear-gradient(180deg, rgba(4, 10, 19, 0.92), rgba(4, 10, 19, 0.45) 68%, transparent);
  pointer-events: none;
}
.hall-top > * { pointer-events: auto; }
.hall-brand { display: flex; align-items: center; gap: 10px; min-width: 210px; }
.brand-mark {
  width: 38px; height: 38px;
  display: grid; place-items: center;
  color: #ffb84d;
  border: 1px solid rgba(255, 184, 77, 0.45);
  border-radius: 10px;
  background: rgba(255, 184, 77, 0.06);
  font-size: 20px;
}
.brand-copy { display: flex; flex-direction: column; line-height: 1.2; }
.brand-copy b { font-size: 15px; letter-spacing: 0.12em; color: #f2fbff; }
.brand-copy span { font-size: 8px; letter-spacing: 0.2em; color: #55708a; margin-top: 3px; }
.hall-stats { display: flex; align-items: center; gap: 14px; flex: 1; min-width: 0; font-size: 11px; color: #8fa8bd; flex-wrap: wrap; }
.hall-stats b { font-family: var(--mono, monospace); color: #57f2ff; font-size: 14px; }
.hall-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }

.ball-shelf {
  position: absolute;
  top: 78px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: min(780px, calc(100vw - 32px));
  padding: 6px 8px;
  border: 1px solid rgba(87, 242, 255, 0.16);
  border-radius: 12px;
  background: rgba(4, 12, 22, 0.72);
  backdrop-filter: blur(10px);
  overflow-x: auto;
  scrollbar-width: none;
}
.ball-shelf::-webkit-scrollbar { display: none; }
.bs-label {
  flex: none;
  padding: 0 4px;
  font-size: 9px;
  letter-spacing: 0.18em;
  color: #55708a;
}
.bs-ball {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: #8fa8bd;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.16s;
}
.bs-ball:hover { background: rgba(87, 242, 255, 0.06); color: #dff3ff; }
.bs-ball.on {
  border-color: rgba(87, 242, 255, 0.45);
  background: rgba(87, 242, 255, 0.1);
  color: #57f2ff;
}
.bs-ball.mine { border-style: dashed; }
.bs-index { font-family: var(--mono, monospace); font-size: 8.5px; color: #64809a; }
.bs-name { max-width: 118px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bs-count { font-family: var(--mono, monospace); font-size: 9px; color: #4f6b85; }
.bs-add {
  flex: none;
  padding: 5px 9px;
  border: 1px dashed rgba(255, 184, 77, 0.4);
  border-radius: 8px;
  background: transparent;
  color: #ffb84d;
  font: inherit;
  font-size: 10.5px;
  cursor: pointer;
}
.bs-add:hover { background: rgba(255, 184, 77, 0.08); }

.hall-empty {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 15;
  width: min(390px, calc(100vw - 32px));
  padding: 18px 20px;
  border-radius: 14px;
  transform: translate(-50%, -50%);
  text-align: center;
  border-color: rgba(87, 242, 255, 0.24);
  background: rgba(5, 15, 28, 0.9);
}
.hall-empty b { display: block; color: #eaf7ff; font-size: 14px; }
.hall-empty p { margin: 7px 0 12px; font-size: 11px; line-height: 1.75; color: #7f9ab5; }

.hall-tip {
  position: absolute;
  left: clamp(16px, 3vw, 34px);
  bottom: 20px;
  z-index: 12;
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  max-width: min(700px, calc(100vw - 32px));
  padding: 8px 12px;
  border: 1px solid rgba(87, 242, 255, 0.12);
  border-radius: 999px;
  background: rgba(4, 12, 22, 0.65);
  backdrop-filter: blur(8px);
  font-size: 10.5px;
  color: #6d8aa4;
  letter-spacing: 0.04em;
}
.hall-tip i { color: #35506a; font-style: normal; }

.hall-hover {
  position: fixed;
  z-index: 90;
  width: 270px;
  padding: 12px 14px;
  border-radius: 12px;
  pointer-events: none;
  background: rgba(5, 15, 28, 0.94);
  border-color: rgba(87, 242, 255, 0.25);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
}
.hh-kicker { font-size: 9px; letter-spacing: 0.18em; color: #57f2ff; }
.hh-title { margin-top: 4px; font-size: 14px; font-weight: 700; color: #eaf7ff; }
.hh-sub { margin-top: 2px; font-size: 11px; color: #8fa8bd; }
.hh-list { margin: 7px 0 0; padding-left: 16px; font-size: 11.5px; color: #b8cedf; line-height: 1.65; }
.hh-list li { margin-bottom: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hh-hint { margin-top: 7px; font-size: 10px; color: #64809a; }

.gesture-pip {
  position: absolute;
  left: 20px;
  top: 136px;
  z-index: 35;
  width: 184px;
  padding: 7px;
  border-radius: 12px;
  border: 1px solid rgba(255, 62, 99, 0.4);
  background: rgba(4, 11, 20, 0.88);
  backdrop-filter: blur(8px);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.38);
  opacity: 0;
  pointer-events: none;
  transform: translateY(-6px);
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.gesture-pip.on { opacity: 1; pointer-events: auto; transform: none; }
.gesture-preview { position: relative; border-radius: 7px; overflow: hidden; background: #02070d; }
.gesture-video { width: 100%; height: 120px; object-fit: cover; transform: scaleX(-1); display: block; }
.gesture-preview-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  transform: scaleX(-1);
}
.pgi-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 10px; color: #ffb3c2; }
.live-dot { width: 7px; height: 7px; border-radius: 50%; background: #ff3e63; box-shadow: 0 0 8px #ff3e63; animation: pulseGlow 1.6s ease-in-out infinite; }
.pgi-hint { margin-top: 3px; font-size: 9.5px; color: #7f9ab5; line-height: 1.55; }

.hall-panel {
  position: fixed;
  top: 76px;
  right: 14px;
  bottom: 14px;
  z-index: 30;
  min-width: 420px;
  max-width: min(520px, calc(100vw - 28px));
  display: flex;
  flex-direction: column;
  background: linear-gradient(170deg, rgba(10, 24, 41, 0.97), rgba(4, 11, 21, 0.985));
  border: 1px solid rgba(87, 242, 255, 0.24);
  border-radius: 16px;
  box-shadow: -24px 0 70px rgba(0, 0, 0, 0.45);
  animation: panelIn 0.24s cubic-bezier(0.2, 0.75, 0.3, 1);
  overflow: hidden;
}
@keyframes panelIn { from { transform: translateX(40px); opacity: 0; } to { transform: none; opacity: 1; } }
.panel-resizer {
  position: absolute;
  left: 0; top: 0; bottom: 0;
  width: 8px;
  cursor: col-resize;
  z-index: 3;
}
.panel-resizer::after {
  content: '';
  position: absolute;
  left: 2px; top: 50%;
  width: 2px; height: 46px;
  transform: translateY(-50%);
  border-radius: 2px;
  background: rgba(87, 242, 255, 0.22);
}
.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 18px 12px 22px;
  border-bottom: 1px solid rgba(87, 242, 255, 0.1);
}
.ph-main { min-width: 0; flex: 1; }
.panel-head-actions { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; justify-content: flex-end; flex: none; }
.panel-head-actions .btn { padding: 5px 8px; font-size: 10.5px; }
.ph-kicker { display: flex; align-items: center; gap: 7px; font-size: 9.5px; letter-spacing: 0.16em; color: #57f2ff; }
.panel-head h2 { margin: 4px 0 0; font-size: 19px; line-height: 1.35; color: #f0fbff; letter-spacing: 0.02em; }
.ph-meta { margin-top: 5px; display: flex; gap: 10px; flex-wrap: wrap; font-size: 10.5px; color: #7f9ab5; }
.ph-meta b { color: #ffb84d; font-family: var(--mono, monospace); }
.ph-summary { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #5f7c96; }
.panel-tabs { padding: 0 14px; flex: none; }
.panel-body { flex: 1; overflow-y: auto; padding: 16px 18px 22px 22px; }
.panel-foot {
  flex: none;
  display: flex;
  gap: 8px;
  padding: 12px 18px 14px 22px;
  border-top: 1px solid rgba(87, 242, 255, 0.1);
  background: rgba(3, 9, 17, 0.5);
}
.panel-foot .btn { flex: 1; }

.point-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 170px;
  overflow-y: auto;
  padding-right: 3px;
  margin-bottom: 16px;
}
.point-chips::-webkit-scrollbar { width: 5px; }
.point-chips::-webkit-scrollbar-thumb { background: rgba(87, 242, 255, 0.18); border-radius: 3px; }
.point-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(87, 242, 255, 0.18);
  background: transparent;
  color: #8fa8bd;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.16s;
}
.point-chip:hover { border-color: rgba(87, 242, 255, 0.45); color: #dff3ff; }
.point-chip.on { color: #57f2ff; border-color: rgba(87, 242, 255, 0.6); background: rgba(87, 242, 255, 0.08); }
.point-chip.mine { border-style: dashed; }
.pc-dot { width: 6px; height: 6px; border-radius: 50%; background: #35506a; flex: none; }
.pc-dot.good { background: #9dff6a; box-shadow: 0 0 6px rgba(157, 255, 106, 0.6); }
.pc-dot.warn { background: #ffb84d; box-shadow: 0 0 6px rgba(255, 184, 77, 0.55); }

.point-detail { animation: fadeIn 0.22s ease; }
.pd-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.pd-kicker { font-size: 9.5px; letter-spacing: 0.16em; color: #64809a; }
.point-detail h3, .tab-head h3, .practice-head h3, .practice-intro h3, .example-item h3 { margin: 3px 0 0; font-size: 17px; line-height: 1.4; color: #eaf7ff; }
.pd-metrics { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 8px 0 10px; font-size: 10.5px; color: #7f9ab5; }
.pd-metrics b { color: #ffb84d; font-family: var(--mono, monospace); }
.pd-summary { margin: 0 0 12px; font-size: 13px; line-height: 1.85; color: #b9d0e2; }
.pd-section { margin-top: 12px; }
.pd-section .section-title { margin-bottom: 7px; }
.warn-title::before { background: #ffb84d; box-shadow: 0 0 8px #ffb84d; }
.pd-list, .pd-pitfalls { margin: 0; padding-left: 17px; color: #9fb6ca; font-size: 12px; line-height: 1.8; }
.pd-list li, .pd-pitfalls li { margin-bottom: 5px; }
.pd-pitfalls li::marker { color: #ffb84d; }
.pd-links { margin-top: 16px; display: flex; gap: 8px; flex-wrap: wrap; }

.tab-head, .practice-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.tab-head .tag { flex: none; }
.empty-note, .hint { font-size: 11px; color: #64809a; line-height: 1.7; margin: 8px 0 0; }
.empty-note p { margin: 0 0 10px; }
.empty-state { padding: 34px 16px; text-align: center; border: 1px dashed rgba(87, 242, 255, 0.18); border-radius: 12px; color: #7f9ab5; font-size: 12.5px; }
.empty-state p { margin: 0 0 12px; }

.example-list { display: flex; flex-direction: column; gap: 14px; }
.example-item { border: 1px solid rgba(87, 242, 255, 0.12); border-radius: 12px; padding: 10px; background: rgba(5, 14, 26, 0.5); }
.ex-head { display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
.ex-index { margin-left: auto; font-size: 9.5px; color: #4f6b85; letter-spacing: 0.08em; }
.ex-actions { display: flex; gap: 7px; flex-wrap: wrap; margin-top: 8px; }

.practice-intro { padding: 4px 0; }
.practice-intro p { font-size: 12px; line-height: 1.8; color: #8fa8bd; }
.practice-tags { display: flex; gap: 6px; flex-wrap: wrap; margin: 12px 0 16px; }
.practice-count { font-family: var(--mono, monospace); font-size: 12px; color: #57f2ff; flex: none; }
.practice-bar { height: 3px; border-radius: 2px; background: rgba(87, 242, 255, 0.1); overflow: hidden; margin-bottom: 14px; }
.practice-bar i { display: block; height: 100%; background: linear-gradient(90deg, #57f2ff, #9dff6a); transition: width 0.25s; }
.practice-feedback {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid rgba(157, 255, 106, 0.32);
  background: rgba(157, 255, 106, 0.07);
  font-size: 12px;
  color: #bfffc2;
}
.practice-feedback.bad { border-color: rgba(255, 62, 99, 0.38); background: rgba(255, 62, 99, 0.07); color: #ffb3c2; }
.practice-feedback span { font-size: 10.5px; opacity: 0.8; }
.practice-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.practice-actions .btn { flex: 1; }
.practice-summary { text-align: center; padding: 26px 10px; }
.ps-score b { font-family: var(--mono, monospace); font-size: 46px; color: #9dff6a; line-height: 1; }
.ps-score b small { font-size: 18px; color: #64809a; }
.ps-score span { display: block; margin-top: 5px; font-size: 11px; color: #7f9ab5; }
.practice-summary p { font-size: 12px; color: #8fa8bd; line-height: 1.8; }
.ps-actions { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }

.code-note { margin: 0 0 10px; font-size: 10.5px; line-height: 1.7; color: #64809a; }
.code-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
.code-status { font-size: 10.5px; color: #7f9ab5; }

.gesture-guide { display: grid; gap: 8px; }
.gg-item {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 10px 12px;
  border: 1px solid rgba(87, 242, 255, 0.12);
  border-radius: 10px;
  background: rgba(4, 13, 24, 0.55);
}
.gg-no {
  flex: none;
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.3);
  background: rgba(87, 242, 255, 0.07);
  color: #57f2ff;
  font-family: var(--mono, monospace);
  font-size: 9px;
}
.gg-item b { display: block; font-size: 12.5px; color: #eaf7ff; }
.gg-item p { margin: 3px 0 0; font-size: 11px; line-height: 1.65; color: #8fa8bd; }
.gg-privacy { margin: 12px 0 0; font-size: 10.5px; line-height: 1.7; color: #64809a; }
.gg-never {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 13px;
  padding: 9px 11px;
  border: 1px dashed rgba(255, 184, 77, 0.28);
  border-radius: 9px;
  color: #d7c39d;
  font-size: 11px;
  cursor: pointer;
}
.gg-never input { accent-color: #ffb84d; }

.setting-note { margin: 0 0 10px; font-size: 11px; line-height: 1.7; color: #64809a; }
.setting-note.warn { color: #ffb84d; }

@media (max-width: 980px) {
  .hall-stats span:nth-child(3) { display: none; }
  .hall-actions .btn { font-size: 11px; padding: 5px 9px; }
  .hall-brand { min-width: 0; }
  .brand-copy span { display: none; }
}
@media (max-width: 760px) {
  .hall-top { flex-wrap: wrap; gap: 8px 12px; padding: 10px 12px; }
  .hall-brand { flex: 1; }
  .hall-stats { order: 3; flex-basis: 100%; gap: 12px; font-size: 10px; }
  .hall-actions { gap: 4px; }
  .hall-actions .btn { font-size: 10.5px; padding: 4px 8px; }
  .ball-shelf { top: 94px; left: 10px; right: 10px; transform: none; max-width: none; }
  .bs-name { max-width: 90px; }
  .hall-tip { font-size: 9.5px; bottom: 10px; left: 10px; right: 10px; max-width: none; justify-content: center; }
  .hall-panel {
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100% !important;
    min-width: 0;
    max-width: none;
    border-radius: 0;
    z-index: 60;
  }
  .panel-resizer { display: none; }
  .panel-head { padding: calc(14px + env(safe-area-inset-top)) 14px 10px 16px; }
  .panel-body { padding: 12px 14px 20px 16px; }
  .panel-foot { padding: 10px 14px calc(12px + env(safe-area-inset-bottom)) 16px; }
  .gesture-pip { left: 10px; top: 154px; width: 150px; }
  .gesture-video { height: 96px; }
  .hall-hover { display: none; }
}
</style>