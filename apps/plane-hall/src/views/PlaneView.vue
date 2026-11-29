<script setup>
// 学习点：Vue 层只做「状态展示 + 面板」，游戏循环与 Three.js 全在 PlaneGame；
// 题目作答统一走 grade.js，结果写入 progress 错题本。
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import PlaneGame, { computeBossHp } from '../game/PlaneGame.js'
import { TYPE_LABEL, DIFF_LABEL } from '../quiz/schema.js'
import {
  normalizeSpec, resolveSpec, describeSpec, decodeSpecBase64, specFromLegacyQuery
} from '../quiz/spec.js'
import { correctAnswerText } from '../quiz/grade.js'
import { useBank } from '../stores/questionBank.js'
import { useProgress } from '../stores/progress.js'
import { useSettings, resetAudioVisual } from '../settings/store.js'
import { fieldsOf } from '../settings/schema.js'
import { useKeybindings, hintOf } from '../settings/keybindings.js'
import {
  applyAudioSettings, ensureAudio, playSfx, startAmbient, stopAmbient
} from '../audio.js'
import { toast } from '../ui/toast.js'
import AppModal from '../components/AppModal.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import SettingsFields from '../components/SettingsFields.vue'
import KeybindingsPanel from '../components/KeybindingsPanel.vue'
import QuizBuilder from '../components/QuizBuilder.vue'
import QuestionRenderer from '../components/QuestionRenderer.vue'

const SPEC_KEY = 'plane-spec-v1'
const router = useRouter()
const route = useRoute()

const bank = useBank()
const progress = useProgress()
const settings = useSettings('plane')
const kb = useKeybindings('plane')

const customFields = fieldsOf('plane', 'custom')
const avFields = fieldsOf('plane', 'av')
const playablePool = computed(() => bank.allQuestions.value.filter((q) => q.type !== 'code'))

const mountEl = ref(null)
const gameRef = shallowRef(null)
const initError = ref('')
const phase = ref('ready')
const sessionLabel = ref('')
const drawer = ref('')
const settingTab = ref('av')
const returnToPause = ref(false)
const pauseOpen = ref(false)
const exitOpen = ref(false)
const exitTarget = ref('/')
const pendingNext = ref(null)
const allowLeave = ref(false)
const result = ref(null)
const resultVisible = ref(false)
const sessionWrong = ref(0)
const currentQ = ref(null)
const terminalOpen = ref(false)
const terminalEl = ref(null)
const answerValue = ref('')
const feedback = ref(null)
const hurtOn = ref(false)
const savedSpecId = ref('')

const hud = reactive({
  hp: 100, maxHp: 100, shield: 0, shieldMax: 60, score: 0, combo: 0, maxCombo: 0,
  bossHp: 25, bossMax: 25, phase: 1, answered: 0, correct: 0, total: 0,
  qRemain: 20, qDuration: 20, questionActive: false, state: 'idle', paused: false,
  kills: 0, elapsed: 0, dashCd: 0, dashReady: true
})
const qInfo = reactive({ index: 0, total: 0, duration: 20 })

let feedbackTimer = 0
let hurtTimer = 0

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n))
}

function fitPlaneSpec(raw) {
  const spec = normalizeSpec({ ...raw, target: 'plane' })
  const types = spec.types.filter((t) => t !== 'code')
  spec.types = types.length ? types : ['choice']
  return spec
}

function readSavedSpec() {
  try {
    const data = JSON.parse(localStorage.getItem(SPEC_KEY) || 'null')
    return data && typeof data === 'object' ? fitPlaneSpec(data) : null
  } catch {
    return null
  }
}

function readInitialSpec() {
  if (route.query.spec) {
    const raw = String(route.query.spec)
    const saved = bank.state.userSpecs.find((s) => s.id === raw)
    if (saved) {
      savedSpecId.value = saved.id
      return fitPlaneSpec(saved)
    }
    const decoded = decodeSpecBase64(raw)
    if (decoded) return fitPlaneSpec(decoded)
    toast('题单不存在或分享链接无效，已使用本机题单', 'warn')
  }
  if (route.query.module) {
    const legacy = specFromLegacyQuery(route.query, bank.allKnowledge.value)
    if (legacy) return fitPlaneSpec(legacy)
  }
  return readSavedSpec() || makeDefaultSpec()
}

function makeDefaultSpec() {
  return normalizeSpec({
    target: 'plane',
    types: ['choice', 'fill', 'short'],
    source: 'all',
    order: 'random',
    count: settings.values.questionCount
  })
}

const spec = ref(readInitialSpec())
if (bank.state.userSpecs.some((s) => s.id === spec.value.id)) savedSpecId.value = spec.value.id
const resolvedPreview = computed(() => resolveSpec(spec.value, playablePool.value))
const fixedMode = computed(() => spec.value.questionIds.length > 0)
const canStart = computed(() => resolvedPreview.value.questions.length > 0)
const previewBossHp = computed(() => {
  const n = resolvedPreview.value.questions.length
  return n ? computeBossHp(n, settings.values.bossHpRate) : 0
})
const bossHitsNeeded = computed(() => (previewBossHp.value ? Math.ceil(previewBossHp.value / 25) : 0))
const bossImpossible = computed(() =>
  canStart.value && bossHitsNeeded.value > resolvedPreview.value.questions.length
)
const questionTimerText = computed(() => {
  const v = settings.values
  return `选择 ${v.questionTimeChoice} 秒 · 填空 ${v.questionTimeFill} 秒 · 问答 ${v.questionTimeShort} 秒`
})
const ruleSummary = computed(() => {
  const v = settings.values
  return `词核强度 ${v.bossHpRate}% · 生命 ${v.playerHP} · 敌机 ${v.enemyDensity} · 弹幕 ${v.bulletDensity} · 速度 ${Number(v.gameSpeed).toFixed(2)}× · 掉落 ${v.dropRate}%`
})
const initialQuestionTime = computed(() =>
  Number(settings.values.questionTimeChoice) || 20
)
const sceneTitle = computed(() => spec.value.title || describeSpec(spec.value, bank.allKnowledge.value))
const scopeText = computed(() => {
  const names = []
  for (const id of spec.value.scope.modules) {
    const m = bank.allKnowledge.value.find((x) => String(x.moduleId) === String(id))
    if (m) names.push(m.moduleName)
  }
  for (const id of spec.value.scope.points) {
    const p = bank.findPoint(id)
    if (p) names.push(p.name)
  }
  if (!names.length) return '全部知识球'
  return names.slice(0, 3).join(' / ') + (names.length > 3 ? ` 等 ${names.length} 项` : '')
})
const previewTypeText = computed(() => {
  const counts = resolvedPreview.value.typeCount
  const parts = ['choice', 'fill', 'short'].filter((t) => counts[t]).map((t) => `${TYPE_LABEL[t]} ${counts[t]}`)
  return parts.length ? parts.join(' · ') : '—'
})
const missingWarning = computed(() => !fixedMode.value && resolvedPreview.value.missing > 0)
const bestScore = computed(() => progress.state.records.planeBest || 0)
const wrongListRef = progress.wrongList
const wrongCountRef = progress.wrongCount
const difficultyHelp = computed(() => ({
  1: '简单：开局 40 护盾，敌方弹速更慢',
  2: '标准：少量护盾，词核半血进入狂暴',
  3: '挑战：无护盾，弹速更快，狂暴更早'
}[settings.values.difficulty] || ''))
const hintMove = computed(() =>
  ['moveUp', 'moveLeft', 'moveDown', 'moveRight']
    .map((a) => hintOf(kb.bindings, a, '—').split(' / ')[0])
    .join(' ')
)
const hintAttack = computed(() => hintOf(kb.bindings, 'attack', '—'))
const hintDash = computed(() => hintOf(kb.bindings, 'dash', '—'))
const hintPause = computed(() => hintOf(kb.bindings, 'pause', '—'))
const hintCustom = computed(() => hintOf(kb.bindings, 'custom', '—'))
const hintSubmit = computed(() => hintOf(kb.bindings, 'submit', '回车'))

const hpPct = computed(() => (hud.maxHp ? clamp((hud.hp / hud.maxHp) * 100, 0, 100) : 0))
const shieldPct = computed(() => (hud.shieldMax ? clamp((hud.shield / hud.shieldMax) * 100, 0, 100) : 0))
const bossPct = computed(() => (hud.bossMax ? clamp((hud.bossHp / hud.bossMax) * 100, 0, 100) : 0))
const timerPct = computed(() => (hud.qDuration ? clamp((hud.qRemain / hud.qDuration) * 100, 0, 100) : 0))
const currentTypeLabel = computed(() => (currentQ.value ? TYPE_LABEL[currentQ.value.type] : ''))
const accuracyPct = computed(() =>
  hud.answered ? Math.round((hud.correct / hud.answered) * 100) : 0
)
const lowHp = computed(() => phase.value === 'running' && hud.hp > 0 && hud.maxHp > 0 && hud.hp / hud.maxHp < 0.3)
const starsText = computed(() => {
  const s = clamp(Number(result.value?.stars) || 0, 0, 3)
  return '★'.repeat(s) + '☆'.repeat(3 - s)
})
const resultAccuracy = computed(() =>
  result.value ? Math.round((result.value.accuracy || 0) * 100) : 0
)
const resultTime = computed(() => {
  const sec = Math.round(result.value?.duration || 0)
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
})
const drawerTitle = computed(() => ({ custom: '自定义规则', settings: '设置', wrong: '错题本' }[drawer.value] || ''))
const savedSpecs = computed(() => bank.state.userSpecs)

watch(
  spec,
  (value) => {
    try {
      localStorage.setItem(SPEC_KEY, JSON.stringify(value))
    } catch {
      /* 存储失败不阻断游戏 */
    }
  },
  { deep: true }
)

watch(
  () => settings.values,
  (values) => {
    applyAudioSettings(values)
    gameRef.value?.applySettings({ ...values })
  },
  { deep: true }
)

function syncCountField(specValue = spec.value) {
  if (specValue.questionIds.length) return
  const count = clamp(Number(specValue.count) || 5, 1, 10)
  if (Number(settings.values.questionCount) !== count) settings.setField('questionCount', count)
}

syncCountField()

onMounted(() => {
  applyAudioSettings(settings.values)
  try {
    gameRef.value = new PlaneGame(mountEl.value, {
      settings: { ...settings.values },
      callbacks: {
        onHud: handleHud,
        onQuestion: handleQuestion,
        onAnswered: handleAnswered,
        onGameOver: handleGameOver,
        onPauseRequest: requestPause,
        onCustomRequest: () => openDrawer('custom'),
        onHurt: handleHurt
      }
    })
    if (import.meta.env.DEV) window.__planeGame = gameRef.value
    phase.value = 'ready'
  } catch (e) {
    initError.value = e?.message || '浏览器未能创建 WebGL 场景'
    phase.value = 'ready'
  }
  if (route.query.spec || route.query.module) router.replace({ path: '/plane' })
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('keydown', handleEsc)
})

onBeforeUnmount(() => {
  clearTimeout(feedbackTimer)
  clearTimeout(hurtTimer)
  stopAmbient()
  if (window.__planeGame === gameRef.value) delete window.__planeGame
  gameRef.value?.destroy()
  gameRef.value = null
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('keydown', handleEsc)
})

onBeforeRouteLeave((to, from, next) => {
  if (phase.value === 'running' && !allowLeave.value) {
    gameRef.value?.pause()
    pauseOpen.value = false
    drawer.value = ''
    returnToPause.value = false
    pendingNext.value = next
    exitTarget.value = to.fullPath
    exitOpen.value = true
    return
  }
  next()
})

function onVisibilityChange() {
  if (document.hidden && phase.value === 'running' && !hud.paused) {
    gameRef.value?.pause()
    pauseOpen.value = true
  }
}

function handleEsc(e) {
  if (e.key !== 'Escape') return
  if (exitOpen.value || pauseOpen.value || (resultVisible.value && phase.value === 'over')) return
  if (drawer.value) {
    e.stopPropagation()
    closeDrawer()
  }
}

function handleHud(payload) {
  Object.assign(hud, payload)
}

function handleQuestion(info) {
  currentQ.value = info.question
  qInfo.index = info.index
  qInfo.total = info.total
  qInfo.duration = info.duration
  feedback.value = null
  clearTimeout(feedbackTimer)
  const q = info.question
  if (q.type === 'fill') answerValue.value = Array((q.blanks || []).length).fill('')
  else answerValue.value = ''
  terminalOpen.value = q.type === 'fill' || q.type === 'short'
  if (terminalOpen.value) {
    nextTick(() => {
      terminalEl.value?.querySelector('input.blank-input, textarea.q-textarea')?.focus()
    })
  }
}

function handleAnswered(info) {
  const question = info.question
  const expected = correctAnswerText(question)
  feedback.value = {
    correct: !!info.correct,
    timeout: !!info.timeout,
    expected: expected.length > 180 ? expected.slice(0, 180) + '…' : expected,
    gained: info.gained || 0,
    damage: info.damage || 0
  }
  progress.recordAnswer(question, info.response, info.correct, { source: 'plane' })
  if (!info.correct) sessionWrong.value += 1
  terminalOpen.value = false
  currentQ.value = question
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => (feedback.value = null), 2600)
}

function handleGameOver(summary) {
  result.value = summary
  resultVisible.value = true
  phase.value = 'over'
  terminalOpen.value = false
  currentQ.value = null
  feedback.value = null
  pauseOpen.value = false
  drawer.value = ''
  returnToPause.value = false
  progress.recordPlane(summary.score)
  stopAmbient()
  playSfx(summary.victory ? 'levelup' : 'click')
}

function handleHurt() {
  hurtOn.value = true
  clearTimeout(hurtTimer)
  hurtTimer = setTimeout(() => (hurtOn.value = false), 260)
}

const joy = reactive({ x: 0, y: 0 })
let joyPointer = null
let joyRect = null

function onJoyStart(e) {
  const el = e.currentTarget
  joyPointer = e.pointerId
  joyRect = el.getBoundingClientRect()
  try {
    el.setPointerCapture(e.pointerId)
  } catch {
    /* 忽略指针捕获失败 */
  }
  applyJoy(e.clientX, e.clientY)
}

function onJoyMove(e) {
  if (e.pointerId !== joyPointer) return
  applyJoy(e.clientX, e.clientY)
}

function applyJoy(clientX, clientY) {
  if (!joyRect) return
  const cx = joyRect.left + joyRect.width / 2
  const cy = joyRect.top + joyRect.height / 2
  const radius = joyRect.width * 0.36
  let dx = clientX - cx
  let dy = clientY - cy
  const len = Math.hypot(dx, dy)
  if (len > radius) {
    dx = (dx / len) * radius
    dy = (dy / len) * radius
  }
  joy.x = dx
  joy.y = dy
  gameRef.value?.setVirtualAxis(dx / radius, dy / radius)
}

function onJoyEnd(e) {
  if (e && joyPointer !== null && e.pointerId !== joyPointer) return
  joyPointer = null
  joy.x = 0
  joy.y = 0
  gameRef.value?.setVirtualAxis(0, 0)
}

function setVirtual(action, down) {
  gameRef.value?.setVirtual(action, down)
}

function startGame() {
  if (!gameRef.value) {
    toast('场景尚未就绪，请稍后重试', 'error')
    return
  }
  const resolved = resolvedPreview.value
  if (!resolved.questions.length) {
    resultVisible.value = false
    toast('题单为空：请放宽范围或题型', 'error', 3600)
    openDrawer('custom')
    return
  }
  ensureAudio()
  applyAudioSettings(settings.values)
  if (resolved.missing > 0) {
    toast(`只匹配到 ${resolved.questions.length} 题，将按实际题量开始`, 'warn', 3200)
  }
  gameRef.value.input?.setBindings?.(kb.bindings)
  gameRef.value.applySettings({ ...settings.values })
  gameRef.value.start(resolved.questions.slice())
  phase.value = 'running'
  qInfo.index = 0
  qInfo.total = resolved.questions.length
  qInfo.duration = initialQuestionTime.value
  result.value = null
  resultVisible.value = false
  sessionWrong.value = 0
  terminalOpen.value = false
  currentQ.value = null
  feedback.value = null
  pauseOpen.value = false
  drawer.value = ''
  returnToPause.value = false
  sessionLabel.value = sceneTitle.value
  startAmbient('plane')
  playSfx('click')
}

function restartWrongQuestions() {
  const unseen = wrongListRef.value.filter((w) => !w.masteredAt && w.snapshot && w.snapshot.type !== 'code')
  const picked = []
  const seen = new Set()
  for (const w of unseen) {
    if (seen.has(w.qid)) continue
    seen.add(w.qid)
    picked.push(w.snapshot)
    if (picked.length >= 10) break
  }
  if (!picked.length) {
    toast('没有可重练的未掌握错题', 'warn')
    return
  }
  if (!gameRef.value) return
  ensureAudio()
  gameRef.value.input?.setBindings?.(kb.bindings)
  gameRef.value.applySettings({ ...settings.values })
  gameRef.value.start(picked)
  phase.value = 'running'
  qInfo.index = 0
  qInfo.total = picked.length
  qInfo.duration = initialQuestionTime.value
  result.value = null
  resultVisible.value = false
  sessionWrong.value = 0
  currentQ.value = null
  feedback.value = null
  terminalOpen.value = false
  pauseOpen.value = false
  drawer.value = ''
  returnToPause.value = false
  sessionLabel.value = `错题重练 · ${picked.length} 题`
  startAmbient('plane')
  playSfx('click')
}

function chooseOption(id) {
  gameRef.value?.answerChoice(id)
}

function submitTerminal() {
  const q = currentQ.value
  if (!q || !hud.questionActive) return
  if (q.type === 'fill') {
    const values = (q.blanks || []).map((b, i) => String(Array.isArray(answerValue.value) ? answerValue.value[i] ?? '' : ''))
    if (values.every((v) => !v.trim())) {
      toast('请至少填写一个空', 'warn')
      return
    }
    gameRef.value?.submitFill(values)
  } else if (q.type === 'short') {
    if (!String(answerValue.value || '').trim()) {
      toast('先写一些关键词再提交', 'warn')
      return
    }
    gameRef.value?.submitShort(String(answerValue.value))
  }
  terminalOpen.value = false
}

function onTerminalKeydown(e) {
  const q = currentQ.value
  if (!q) return
  if (e.key === 'Enter' && q.type === 'fill' && !e.shiftKey) {
    e.preventDefault()
    submitTerminal()
  } else if (e.key === 'Enter' && q.type === 'short' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    submitTerminal()
  }
}

function requestPause() {
  if (phase.value !== 'running' || !gameRef.value) return
  if (exitOpen.value || gameRef.value.paused) return
  gameRef.value.pause()
  pauseOpen.value = true
  playSfx('click')
}

function resumeGame() {
  pauseOpen.value = false
  if (phase.value === 'running') gameRef.value?.resume()
  playSfx('click')
}

function askExit() {
  playSfx('click')
  if (phase.value !== 'running') {
    router.push('/')
    return
  }
  gameRef.value?.pause()
  pauseOpen.value = false
  pendingNext.value = null
  exitTarget.value = '/'
  exitOpen.value = true
}

function cancelExit() {
  exitOpen.value = false
  pendingNext.value = null
  if (phase.value === 'running') pauseOpen.value = true
}

function confirmExit() {
  exitOpen.value = false
  const next = pendingNext.value
  pendingNext.value = null
  allowLeave.value = true
  if (next) next()
  else router.push(exitTarget.value || '/')
}

function openDrawer(name) {
  if (!name) return
  playSfx('click')
  if (pauseOpen.value) {
    returnToPause.value = true
    pauseOpen.value = false
  } else {
    returnToPause.value = false
  }
  if (phase.value === 'running') gameRef.value?.pause()
  if (name === 'settings') settingTab.value = 'av'
  drawer.value = name
}

function closeDrawer() {
  drawer.value = ''
  if (phase.value === 'running' && gameRef.value?.paused) {
    if (returnToPause.value) pauseOpen.value = true
    else gameRef.value.resume()
  }
  returnToPause.value = false
}

function onCustomChange(key, value) {
  if (!settings.setField(key, value)) return
  if (key === 'questionCount' && !spec.value.questionIds.length && spec.value.count !== value) {
    spec.value = { ...spec.value, count: value }
  }
}

function setDifficulty(value) {
  settings.setField('difficulty', value)
  playSfx('click')
}

function resetCustomRules() {
  const defaults = {}
  for (const f of customFields) defaults[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  settings.patch(defaults)
  syncCountField()
  playSfx('click')
  toast('战斗规则已恢复默认', 'success')
}

function onAvChange(key, value) {
  if (settings.setField(key, value)) playSfx('click')
}

function resetAv() {
  resetAudioVisual('plane')
  applyAudioSettings(settings.values)
  playSfx('click')
  toast('音画设置已恢复默认', 'success')
}

function onBuilderSpec(nextSpec) {
  spec.value = fitPlaneSpec(nextSpec)
  syncCountField(nextSpec)
}

function resetSpec() {
  spec.value = makeDefaultSpec()
  syncCountField()
  playSfx('click')
  toast('题单已重置为默认条件', 'info')
}

function onLoadSavedSpec(event) {
  const id = event.target.value
  if (!id) return
  const found = bank.state.userSpecs.find((s) => s.id === id)
  if (!found) return
  spec.value = fitPlaneSpec(found)
  syncCountField()
  savedSpecId.value = id
  playSfx('click')
  toast(`已载入题单：${found.title || describeSpec(found, bank.allKnowledge.value)}`, 'success')
}

function saveSpecToBank() {
  const title = spec.value.title || describeSpec(spec.value, bank.allKnowledge.value)
  const saved = bank.addSpec({ ...fitPlaneSpec(spec.value), title, target: 'plane' })
  spec.value = fitPlaneSpec(saved)
  savedSpecId.value = saved.id
  playSfx('click')
  toast('题单已保存，可在大厅的题库工坊继续管理', 'success')
}

function applyAndStart() {
  drawer.value = ''
  returnToPause.value = false
  startGame()
}

function openWrongFromResult() {
  resultVisible.value = false
  openDrawer('wrong')
}

function replay() {
  resultVisible.value = false
  startGame()
}

function dismissResult() {
  resultVisible.value = false
}

function markWrong(qid, mastered) {
  progress.markMastered(qid, mastered)
  playSfx('click')
}

function dropWrong(qid) {
  progress.removeWrong(qid)
  playSfx('click')
}
</script>

<template>
  <div class="plane-page">
    <div ref="mountEl" class="stage"></div>

    <div v-if="initError" class="fatal-layer">
      <div class="fatal-card glass corner">
        <p class="fatal-tag">RENDER CORE OFFLINE</p>
        <h1>3D 场景启动失败</h1>
        <p class="fatal-msg">{{ initError }}</p>
        <p class="fatal-hint">请确认浏览器已开启硬件加速或 WebGL，并更新显卡驱动后重试。</p>
        <div class="row">
          <button class="btn btn-primary" type="button" @click="() => location.reload()">重新加载</button>
          <button class="btn btn-ghost" type="button" @click="router.push('/')">返回首页</button>
        </div>
      </div>
    </div>

    <!-- 任务简报 + 开始界面 -->
    <div v-else-if="phase === 'ready'" class="start-layer">
      <header class="start-head">
        <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/')">← 返回</button>
        <div class="start-brand">
          <span class="brand-mark small-mark"></span>
          <div>
            <b>A · 3D 飞机大战</b>
            <span>DOGFIGHT / WORD CORE</span>
          </div>
        </div>
        <div class="start-tools">
          <button class="btn btn-ghost btn-sm" type="button" @click="openDrawer('wrong')">
            错题本 <span class="mini-badge">{{ wrongCountRef }}</span>
          </button>
          <button class="btn btn-ghost btn-sm" type="button" @click="openDrawer('settings')">设置</button>
        </div>
      </header>

      <main class="start-main">
        <section class="mission glass corner">
          <p class="eyebrow"><span class="line"></span> MISSION BRIEF · 词汇核心歼灭战</p>
          <h1>{{ sceneTitle }}</h1>
          <p class="mission-sub">
            把知识点打成火力：答对一题击穿 25 点词核，答错或超时会被反击并进入错题本。
            <span class="cyan">词核血量 = 25 × max(1, 题量 − 1) × 词核强度</span>，默认强度 100%，可在「自定义规则」里调整。
          </p>

          <div class="mission-meta">
            <span class="tag">{{ scopeText }}</span>
            <span class="tag tag-amber">{{ DIFF_LABEL[settings.values.difficulty] }}</span>
            <span class="tag tag-dim">{{ fixedMode ? '固定题目' : '按条件抽取' }}</span>
          </div>

          <div class="mission-grid">
            <div class="mission-cell">
              <span>词核血量</span>
              <b class="mono">{{ previewBossHp }}</b>
              <small>本局需命中 {{ bossHitsNeeded }} 次</small>
            </div>
            <div class="mission-cell">
              <span>本局题量</span>
              <b class="mono">{{ resolvedPreview.questions.length }}</b>
              <small>题池匹配 {{ resolvedPreview.available }} 题</small>
            </div>
            <div class="mission-cell">
              <span>题型分布</span>
              <b class="type-text">{{ previewTypeText }}</b>
              <small>选择题点击全息卡 / 数字键 1-4</small>
            </div>
            <div class="mission-cell">
              <span>历史最高分</span>
              <b class="mono amber">{{ bestScore }}</b>
              <small>累计作答 {{ progress.state.totals.attempts }} 次</small>
            </div>
          </div>

          <div class="quick-diff">
            <span class="qd-label">难度</span>
            <button
              v-for="d in [1, 2, 3]"
              :key="d"
              type="button"
              class="qd-btn"
              :class="{ on: Number(settings.values.difficulty) === d }"
              @click="setDifficulty(d)"
            >{{ DIFF_LABEL[d] }}</button>
            <span class="qd-help">{{ difficultyHelp }}</span>
          </div>

          <div class="rule-line">
            <span class="rule-key">当前规则</span>
            <span class="rule-text">{{ questionTimerText }} · {{ ruleSummary }}</span>
            <button class="link-btn" type="button" @click="openDrawer('custom')">调整规则</button>
          </div>

          <p v-if="!canStart" class="mission-warn">当前题单没有可玩的题目：请打开「自定义规则」放宽题型或范围。</p>
          <p v-else-if="bossImpossible" class="mission-warn">
            当前规则下词核需要命中 {{ bossHitsNeeded }} 次，但本局只有 {{ resolvedPreview.questions.length }} 题，全对也无法击穿。请提高题量或降低词核强度。
          </p>
          <p v-else-if="missingWarning" class="mission-warn">
            只匹配到 {{ resolvedPreview.questions.length }} 题（目标 {{ spec.count }} 题），本局按实际数量开始。
          </p>

          <div class="mission-cta">
            <button class="btn btn-primary btn-lg" type="button" :disabled="!canStart" @click="startGame">
              开始战斗 <span class="arrow">→</span>
            </button>
            <button class="btn btn-ghost" type="button" @click="openDrawer('custom')">自定义规则</button>
            <button class="btn btn-ghost" type="button" @click="restartWrongQuestions">错题重练</button>
          </div>
          <p class="mission-hint">
            倒计时按真实时间走，战斗速度只影响弹幕与走位；改规则后标「立即生效」的马上应用，其余在下一题或下一局生效。
          </p>
        </section>

        <aside class="start-aside">
          <div class="info-card glass">
            <h3>操作</h3>
            <div class="key-list">
              <div><span>移动</span><kbd>{{ hintMove }}</kbd></div>
              <div><span>攻击</span><kbd>{{ hintAttack }}</kbd></div>
              <div><span>冲刺</span><kbd>{{ hintDash }}</kbd></div>
              <div><span>暂停</span><kbd>{{ hintPause }}</kbd></div>
              <div><span>规则 / 题单</span><kbd>{{ hintCustom }}</kbd></div>
              <div><span>提交</span><kbd>{{ hintSubmit }}</kbd></div>
            </div>
            <p class="info-note">键位可在「设置 → 键位」中修改，对局中自动锁定。</p>
          </div>
          <div class="info-card glass">
            <h3>学习闭环</h3>
            <ol class="loop-list">
              <li>答对：词核 −25，连击叠加分数。</li>
              <li>答错 / 超时：扣血、连击清零、写入错题本。</li>
              <li>击穿词核即胜利；题用尽仍未击穿则失败。</li>
              <li>错题保留题目快照，原题被删除也能重练。</li>
            </ol>
          </div>
          <div class="info-card glass">
            <h3>当前记录</h3>
            <div class="mini-stats">
              <div><span>最高分</span><b class="mono">{{ bestScore }}</b></div>
              <div><span>待复习错题</span><b class="mono amber">{{ wrongCountRef }}</b></div>
              <div><span>已作答</span><b class="mono">{{ progress.state.totals.attempts }}</b></div>
            </div>
            <p class="info-note">进度保存在本机浏览器，可在题库工坊导出 JSON。</p>
          </div>
        </aside>
      </main>
    </div>

    <!-- 战斗 HUD -->
    <div v-if="!initError && phase !== 'ready'" class="hud">
      <div class="hud-top">
        <div class="brand-chip glass">
          <button class="brand-back" type="button" aria-label="退出战斗" @click="askExit">←</button>
          <div class="brand-copy">
            <b>A · DOGFIGHT</b>
            <span>{{ sessionLabel }}</span>
          </div>
        </div>

        <div class="boss-wrap">
          <div class="boss-head">
            <span class="boss-name">词汇核心 <i>WORD CORE</i></span>
            <span v-if="hud.phase === 2" class="rage">狂暴</span>
            <span class="boss-num mono">{{ hud.bossHp }} / {{ hud.bossMax }}</span>
          </div>
          <div class="boss-bar"><i :style="{ width: bossPct + '%' }"></i></div>
          <div class="quest-strip">
            <span class="q-index mono">Q {{ qInfo.index || hud.answered }}/{{ qInfo.total || hud.total }}</span>
            <span v-if="currentQ" class="q-type">{{ currentTypeLabel }}</span>
            <span class="q-correct">✓ {{ hud.correct }}</span>
            <div class="game-timer"><i :class="{ warn: timerPct < 35, danger: timerPct < 15 }" :style="{ width: timerPct + '%' }"></i></div>
            <span class="timer-num mono">{{ Math.ceil(hud.qRemain) }}s</span>
          </div>
          <div class="mobile-vitals">
            <div class="mv-hp"><span>HP</span><div class="mv-bar"><i :style="{ width: hpPct + '%' }"></i></div><b class="mono">{{ hud.hp }}</b></div>
            <div v-if="hud.shield > 0" class="mv-shield">盾 <b class="mono">{{ hud.shield }}</b></div>
            <div class="mv-score"><span>SCORE</span><b class="mono">{{ hud.score }}</b></div>
          </div>
        </div>

        <div class="hud-actions">
          <button type="button" :title="'自定义规则 (' + hintCustom + ')'" @click="openDrawer('custom')">规则</button>
          <button type="button" @click="openDrawer('settings')">设置</button>
          <button type="button" :title="'暂停 (' + hintPause + ')'" @click="requestPause">暂停</button>
          <button type="button" @click="askExit">退出</button>
        </div>
      </div>

      <div class="hud-center">
        <div v-if="currentQ && hud.questionActive && currentQ.type === 'choice'" class="question-banner glass">
          <span class="tag">Q{{ qInfo.index }} · {{ currentTypeLabel }}</span>
          <p class="qb-stem">{{ currentQ.stem }}</p>
          <pre v-if="currentQ.codeBlock" class="qb-code"><code>{{ currentQ.codeBlock }}</code></pre>
          <span class="qb-hint-text">题干与选项已完整显示在下方题板 · 点击全息卡 / 题板或按数字键 1–4 作答</span>
        </div>
        <Transition name="fb">
          <div v-if="feedback" class="feedback glass" :class="feedback.correct ? 'ok' : 'bad'">
            <div class="fb-main">
              <b>{{ feedback.correct ? '命中词核 −25' : (feedback.timeout ? '超时，遭到反击' : '未命中，遭到反击') }}</b>
              <span v-if="feedback.gained" class="fb-gain mono">+{{ feedback.gained }}</span>
              <span v-if="feedback.damage" class="fb-dmg mono">−{{ feedback.damage }} HP</span>
            </div>
            <p class="fb-answer"><span>正确答案</span>{{ feedback.expected || '（无标准答案，已记录作答）' }}</p>
          </div>
        </Transition>
      </div>

      <div class="hud-bottom">
        <div class="vitals glass">
          <div class="bar-row">
            <span class="bar-label">HULL</span>
            <div class="stat-bar"><i class="hp" :style="{ width: hpPct + '%' }"></i></div>
            <b class="mono hp-num">{{ hud.hp }}</b>
          </div>
          <div v-if="hud.shield > 0" class="bar-row small">
            <span class="bar-label">SHIELD</span>
            <div class="stat-bar"><i class="shield" :style="{ width: shieldPct + '%' }"></i></div>
            <b class="mono shield-num">{{ hud.shield }}</b>
          </div>
        </div>

        <div class="score-panel glass">
          <div class="score-label">SCORE</div>
          <div class="score-big mono">{{ hud.score }}</div>
          <div class="score-meta">
            <span>COMBO ×{{ hud.combo }}</span>
            <span>击落 {{ hud.kills }}</span>
            <span class="cyan">最高 {{ bestScore }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 完整选择题板：桌面 / 手机都显示全部选项与代码 -->
    <div
      v-if="phase === 'running' && currentQ && currentQ.type === 'choice' && hud.questionActive"
      class="choice-sheet glass"
    >
      <div class="cs-head">
        <span class="cs-kicker">FULL QUESTION · 完整题目</span>
        <span class="cs-meta mono">Q{{ qInfo.index }} / {{ qInfo.total }}</span>
      </div>
      <div class="cs-options">
        <button
          v-for="opt in currentQ.options"
          :key="opt.id"
          type="button"
          class="cs-opt"
          @click="chooseOption(opt.id)"
        >
          <b>{{ opt.id.toUpperCase() }}</b>
          <span class="cs-opt-text" :class="{ code: opt.code }">{{ opt.text }}</span>
        </button>
      </div>
    </div>

    <!-- 填空 / 问答终端 -->
    <Transition name="terminal">
      <div
        v-if="phase === 'running' && terminalOpen && currentQ && currentQ.type !== 'choice'"
        ref="terminalEl"
        class="answer-terminal glass corner"
        @keydown="onTerminalKeydown"
      >
        <header class="terminal-head">
          <div class="row">
            <span class="tag" :class="currentQ.type === 'fill' ? 'tag-amber' : 'tag-green'">
              {{ currentTypeLabel }}题
            </span>
            <span class="mono dim">Q{{ qInfo.index }} / {{ qInfo.total }}</span>
          </div>
          <div class="terminal-timer">
            <span class="mono" :class="{ danger: timerPct < 20 }">{{ Math.ceil(hud.qRemain) }}s</span>
            <div class="game-timer slim"><i :class="{ warn: timerPct < 35, danger: timerPct < 15 }" :style="{ width: timerPct + '%' }"></i></div>
          </div>
        </header>
        <QuestionRenderer
          :question="currentQ"
          v-model="answerValue"
          :show-meta="false"
          compact
        />
        <footer class="terminal-foot">
          <span class="terminal-hint">
            {{ currentQ.type === 'fill' ? '按 Enter 快速提交' : '按 Ctrl + Enter 提交' }} · 超时自动判错
          </span>
          <button class="btn btn-primary" type="button" @click="submitTerminal">提交答案</button>
        </footer>
      </div>
    </Transition>

    <!-- 手机虚拟摇杆 -->
    <div v-if="phase === 'running'" class="mobile-controls">
      <div
        class="joystick"
        @pointerdown="onJoyStart"
        @pointermove="onJoyMove"
        @pointerup="onJoyEnd"
        @pointercancel="onJoyEnd"
        @lostpointercapture="onJoyEnd"
      >
        <span class="joy-label">MOVE</span>
        <i class="joy-knob" :style="{ transform: `translate(${joy.x}px, ${joy.y}px)` }"></i>
      </div>
      <div class="action-pad">
        <button
          class="pad-btn dash"
          type="button"
          @pointerdown="setVirtual('dash', true)"
          @pointerup="setVirtual('dash', false)"
          @pointercancel="setVirtual('dash', false)"
          @pointerleave="setVirtual('dash', false)"
        >冲刺</button>
        <button
          class="pad-btn attack"
          type="button"
          @pointerdown="setVirtual('attack', true)"
          @pointerup="setVirtual('attack', false)"
          @pointercancel="setVirtual('attack', false)"
          @pointerleave="setVirtual('attack', false)"
        >开火</button>
      </div>
    </div>

    <div class="hurt-flash" :class="{ on: hurtOn }"></div>
    <div class="low-hp" :class="{ on: lowHp }"></div>

    <div v-if="phase === 'over' && !resultVisible" class="over-bar glass">
      <span>本局结束 · {{ result?.victory ? '词核已被击穿' : '战斗失败' }}</span>
      <button class="btn btn-primary btn-sm" type="button" @click="replay">再来一局</button>
      <button class="btn btn-ghost btn-sm" type="button" @click="resultVisible = true">查看结算</button>
      <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/')">返回首页</button>
    </div>

    <!-- 抽屉：自定义 / 设置 / 错题本 -->
    <Teleport to="body">
      <Transition name="dback">
        <div v-if="drawer" class="backdrop" @click.self="closeDrawer"></div>
      </Transition>
      <Transition name="dpanel">
        <aside v-if="drawer" class="drawer plane-drawer" role="dialog" :aria-label="drawerTitle">
          <header class="drawer-head">
            <div>
              <h3>{{ drawerTitle }}</h3>
              <p class="drawer-sub">A · 3D 飞机大战</p>
            </div>
            <button class="icon-btn" type="button" aria-label="关闭" @click="closeDrawer">✕</button>
          </header>

          <div class="drawer-body">
            <template v-if="drawer === 'custom'">
              <p v-if="phase === 'running'" class="drawer-note">
                对局进行中：标「立即生效」的规则会马上应用；标「下一题 / 下一局」的规则按标签延后生效；题单变更从下一局开始使用。
              </p>
              <section class="drawer-section">
                <div class="section-head">
                  <div class="section-title">战斗规则</div>
                  <button class="link-btn" type="button" @click="resetCustomRules">恢复默认</button>
                </div>
                <p class="rule-current">{{ questionTimerText }} · {{ ruleSummary }}</p>
                <SettingsFields
                  :fields="customFields"
                  :values="settings.values"
                  @change="onCustomChange"
                />
              </section>

              <section class="drawer-section">
                <div class="section-title">题单构建器（可选）</div>
                <div class="spec-toolbar">
                  <label class="spec-title-input">
                    <span>题单名称</span>
                    <input v-model="spec.title" maxlength="30" placeholder="留空则自动生成" />
                  </label>
                  <button class="btn btn-ghost btn-sm" type="button" @click="resetSpec">重置条件</button>
                </div>
                <label v-if="savedSpecs.length" class="spec-load">
                  <span>载入已保存题单</span>
                  <select :value="savedSpecId" @change="onLoadSavedSpec">
                    <option value="">— 选择一份题单 —</option>
                    <option v-for="s in savedSpecs" :key="s.id" :value="s.id">
                      {{ s.title || describeSpec(s, bank.allKnowledge.value) }}
                    </option>
                  </select>
                </label>
                <div class="spec-status">
                  <span>可用 <b class="mono">{{ resolvedPreview.available }}</b> 题</span>
                  <span>本单 <b class="mono">{{ resolvedPreview.questions.length }}</b> 题</span>
                  <button class="link-btn" type="button" @click="saveSpecToBank">保存为题单</button>
                </div>
                <QuizBuilder
                  :spec="spec"
                  :questions="playablePool"
                  :modules="bank.allKnowledge.value"
                  :allow-code="false"
                  compact
                  @update:spec="onBuilderSpec"
                />
              </section>
            </template>

            <template v-else-if="drawer === 'settings'">
              <div class="settings-tabs">
                <button type="button" :class="{ on: settingTab === 'av' }" @click="settingTab = 'av'">音画</button>
                <button type="button" :class="{ on: settingTab === 'keys' }" @click="settingTab = 'keys'">键位</button>
              </div>
              <SettingsFields
                v-if="settingTab === 'av'"
                :fields="avFields"
                :values="settings.values"
                @change="onAvChange"
              />
              <template v-else>
                <KeybindingsPanel module="plane" :locked="phase === 'running'" />
                <p class="drawer-note">改键在下一局开始时生效；对局进行中锁定，避免误触。</p>
              </template>
            </template>

            <template v-else-if="drawer === 'wrong'">
              <p class="drawer-note">
                答错或超时的题目会保留完整快照；即使原题被删除，也能在这里重练。
                答对同一题后会自动标记为「已掌握」。
              </p>
              <div v-if="!wrongListRef.length" class="wrong-empty">
                <b>错题本是空的</b>
                <p>先去打一局，答错的题会自动收进来。</p>
              </div>
              <div v-else class="wrong-list">
                <article
                  v-for="w in wrongListRef"
                  :key="w.qid"
                  class="wrong-item"
                  :class="{ mastered: !!w.masteredAt }"
                >
                  <header class="wrong-head">
                    <span class="tag" :class="w.type === 'fill' ? 'tag-amber' : w.type === 'short' ? 'tag-green' : ''">
                      {{ TYPE_LABEL[w.type] || w.type }}
                    </span>
                    <span class="mono dim tiny">{{ w.qid }}</span>
                    <span v-if="w.points?.length" class="dim tiny">{{ w.points.join(' / ') }}</span>
                    <span class="wrong-count">错 {{ w.count || 1 }} 次</span>
                  </header>
                  <p class="wrong-stem">{{ w.stem }}</p>
                  <div class="wrong-ans">
                    <span>你的答案</span>
                    <p>{{ w.userAnswer }}</p>
                  </div>
                  <div class="wrong-ans right">
                    <span>正确答案</span>
                    <p>{{ w.correctAnswer }}</p>
                  </div>
                  <footer class="wrong-actions">
                    <button class="btn btn-ghost btn-sm" type="button" @click="markWrong(w.qid, !w.masteredAt)">
                      {{ w.masteredAt ? '标记未掌握' : '标记已掌握' }}
                    </button>
                    <button class="btn btn-danger btn-sm" type="button" @click="dropWrong(w.qid)">移除</button>
                  </footer>
                </article>
              </div>
            </template>
          </div>

          <footer class="drawer-foot">
            <template v-if="drawer === 'custom'">
              <button class="btn btn-ghost" type="button" @click="closeDrawer">关闭</button>
              <button v-if="phase !== 'running'" class="btn btn-primary" type="button" :disabled="!canStart" @click="applyAndStart">
                按当前规则开战
              </button>
            </template>
            <template v-else-if="drawer === 'settings'">
              <button v-if="settingTab === 'av'" class="btn btn-ghost btn-sm" type="button" @click="resetAv">恢复默认音画</button>
              <span class="grow"></span>
              <button class="btn btn-ghost" type="button" @click="closeDrawer">关闭</button>
            </template>
            <template v-else>
              <button class="btn btn-ghost" type="button" @click="closeDrawer">关闭</button>
              <button
                class="btn btn-primary"
                type="button"
                :disabled="!wrongListRef.some((w) => !w.masteredAt)"
                @click="restartWrongQuestions"
              >错题重练</button>
            </template>
          </footer>
        </aside>
      </Transition>
    </Teleport>

    <!-- 暂停 -->
    <AppModal :open="pauseOpen" title="战术暂停" subtitle="战场已冻结，题目倒计时同步暂停" width="sm" @close="resumeGame">
      <div class="pause-grid">
        <div><span>词核</span><b class="mono">{{ hud.bossHp }} / {{ hud.bossMax }}</b></div>
        <div><span>题目</span><b class="mono">{{ qInfo.index }} / {{ qInfo.total }}</b></div>
        <div><span>得分</span><b class="mono">{{ hud.score }}</b></div>
        <div><span>正确率</span><b class="mono">{{ accuracyPct }}%</b></div>
      </div>
      <p class="pause-hint">按「继续战斗」或关闭本窗口恢复；对局中键位已锁定。</p>
      <button class="link-btn danger-link" type="button" @click="askExit">结束本局并退出</button>
      <template #footer>
        <button class="btn btn-ghost btn-sm" type="button" @click="openDrawer('settings')">设置</button>
        <button class="btn btn-ghost btn-sm" type="button" @click="openDrawer('wrong')">错题本</button>
        <button class="btn btn-primary" type="button" @click="resumeGame">继续战斗</button>
      </template>
    </AppModal>

    <!-- 结算 -->
    <AppModal
      :open="phase === 'over' && resultVisible && !!result"
      :title="result?.victory ? '词核击穿' : '战斗结束'"
      :subtitle="result?.reason || ''"
      width="lg"
      :close-on-backdrop="false"
      @close="dismissResult"
    >
      <div v-if="result" class="result">
        <div class="result-banner" :class="result.victory ? 'win' : 'lose'">
          <span class="result-stars">{{ starsText }}</span>
          <div>
            <b>{{ result.victory ? 'MISSION CLEAR' : 'SIGNAL LOST' }}</b>
            <span>答对 {{ result.correct }} / {{ result.answered }} 题 · 命中率 {{ resultAccuracy }}%</span>
          </div>
          <button class="link-btn" type="button" @click="dismissResult">查看战场</button>
        </div>

        <div class="result-grid">
          <div><span>本局得分</span><b class="mono">{{ result.score }}</b></div>
          <div><span>最高连击</span><b class="mono">×{{ result.maxCombo }}</b></div>
          <div><span>击落小兵</span><b class="mono">{{ result.kills }}</b></div>
          <div><span>用时</span><b class="mono">{{ resultTime }}</b></div>
          <div><span>剩余生命</span><b class="mono">{{ result.hp }}<small>/{{ hud.maxHp }}</small></b></div>
          <div><span>词核剩余</span><b class="mono">{{ result.bossHp }}<small>/{{ result.bossMax }}</small></b></div>
        </div>

        <p class="result-tip">
          <template v-if="sessionWrong > 0">本局答错 {{ sessionWrong }} 题，已进入错题本，建议立即复盘。 </template>
          <template v-else>本局没有新增错题，继续保持。 </template>
          历史最高分：<b class="amber mono">{{ bestScore }}</b>
        </p>
      </div>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="openWrongFromResult">错题本</button>
        <button class="btn btn-ghost" type="button" @click="dismissResult">查看战场</button>
        <button class="btn btn-primary" type="button" @click="replay">再来一局</button>
      </template>
    </AppModal>

    <ConfirmDialog
      :open="exitOpen"
      title="结束本局并离开？"
      message="当前战斗进度将结束，但已作答记录与错题本会保留。确定要离开战场吗？"
      confirm-text="结束并离开"
      cancel-text="继续战斗"
      danger
      @confirm="confirmExit"
      @cancel="cancelExit"
    />
  </div>
</template>


<style scoped>
.plane-page {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #050b16;
}
.stage { position: absolute; inset: 0; }
.stage :deep(canvas) { display: block; width: 100%; height: 100%; }

/* ---------- 启动失败 ---------- */
.fatal-layer {
  position: absolute; inset: 0; z-index: 50;
  display: grid; place-items: center; padding: 24px;
  background: radial-gradient(600px 400px at 50% 20%, rgba(30, 80, 110, 0.35), transparent 70%), #050b16;
}
.fatal-card { max-width: 520px; padding: 28px; display: flex; flex-direction: column; gap: 12px; }
.fatal-tag { margin: 0; font-size: 10px; letter-spacing: 0.24em; color: #ff3e63; }
.fatal-card h1 { margin: 0; font-size: 24px; color: #eaf7ff; letter-spacing: 0.08em; }
.fatal-msg { margin: 0; font-size: 12.5px; color: #ffb84d; line-height: 1.7; word-break: break-word; }
.fatal-hint { margin: 0; font-size: 12px; color: #7f9ab5; line-height: 1.7; }

/* ---------- 开始界面 ---------- */
.start-layer {
  position: absolute; inset: 0; z-index: 20;
  overflow-y: auto;
  background:
    linear-gradient(90deg, rgba(5, 11, 22, 0.92) 0%, rgba(5, 11, 22, 0.55) 55%, rgba(5, 11, 22, 0.25) 100%),
    radial-gradient(800px 500px at 78% 35%, rgba(87, 242, 255, 0.09), transparent 70%);
  padding: 18px clamp(16px, 4vw, 48px) 40px;
}
.start-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 1280px; margin: 0 auto 26px; flex-wrap: wrap; }
.start-brand { display: flex; align-items: center; gap: 12px; }
.small-mark { width: 26px; height: 26px; border: 1px solid #57f2ff; transform: rotate(45deg); position: relative; box-shadow: 0 0 14px rgba(87, 242, 255, 0.35); flex: none; }
.small-mark::after { content: ""; position: absolute; inset: 6px; border: 1px solid #ffb84d; }
.start-brand b { display: block; font-size: 15px; letter-spacing: 0.12em; color: #e3cd9f; }
.start-brand span { font-size: 10px; letter-spacing: 0.22em; color: #64809a; }
.start-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mini-badge { margin-left: 4px; font-family: var(--mono); font-size: 10px; color: #ffb84d; }

.start-main { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(280px, 0.8fr); gap: 25px; max-width: 1280px; margin: 0 auto; align-items: start; }
.mission { padding: clamp(20px, 3vw, 34px); background: linear-gradient(155deg, rgba(12, 28, 48, 0.92), rgba(5, 13, 25, 0.94)); }
.eyebrow { display: flex; align-items: center; gap: 9px; margin: 0 0 10px; font-size: 10px; letter-spacing: 0.22em; color: #57f2ff; }
.eyebrow .line { width: 26px; height: 1px; background: #57f2ff; box-shadow: 0 0 8px #57f2ff; }
.mission h1 { margin: 0 0 8px; font-size: clamp(23px, 3vw, 33px); letter-spacing: 0.04em; color: #eaf7ff; line-height: 1.34; }
.mission-sub { margin: 0 0 14px; font-size: 13px; line-height: 1.85; color: #8fa8bd; }
.mission-meta { display: flex; gap: 7px; flex-wrap: wrap; margin-bottom: 18px; }
.mission-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1px; border: 1px solid rgba(87, 242, 255, 0.14); border-radius: 10px; overflow: hidden; background: rgba(87, 242, 255, 0.08); }
.mission-cell { padding: 13px 15px; background: rgba(4, 12, 22, 0.82); display: flex; flex-direction: column; gap: 3px; }
.mission-cell span { font-size: 10.5px; letter-spacing: 0.16em; color: #64809a; }
.mission-cell b { font-size: 22px; font-weight: 600; color: #57f2ff; line-height: 1.2; }
.mission-cell b.amber { color: #ffb84d; }
.mission-cell .type-text { font-size: 14px; color: #e3cd9f; font-weight: 500; line-height: 1.6; }
.mission-cell small { font-size: 10.5px; color: #64809a; line-height: 1.5; }
.quick-diff { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-top: 16px; }
.qd-label { font-size: 11.5px; color: #8fa8bd; margin-right: 2px; }
.qd-btn {
  padding: 5px 14px; border-radius: 999px; border: 1px solid rgba(87, 242, 255, 0.2);
  background: transparent; color: #8fa8bd; font-size: 11.5px; cursor: pointer; transition: all 0.16s;
}
.qd-btn:hover { color: #dff3ff; border-color: rgba(87, 242, 255, 0.45); }
.qd-btn.on { color: #06131f; background: #57f2ff; border-color: #57f2ff; font-weight: 700; }
.qd-help { font-size: 10.5px; color: #64809a; line-height: 1.5; flex-basis: 100%; padding-left: 2px; }
.rule-line {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  margin-top: 16px; padding: 10px 12px; border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.12); background: rgba(87, 242, 255, 0.035);
  font-size: 10.5px; line-height: 1.7; color: #8fa8bd;
}
.rule-key {
  flex: none; padding: 1px 7px; border-radius: 4px; letter-spacing: 0.08em;
  background: rgba(87, 242, 255, 0.1); color: #57f2ff;
}
.rule-text { flex: 1; min-width: 220px; }
.rule-line .link-btn { margin-left: auto; }
.mission-warn { margin: 14px 0 0; padding: 9px 12px; border-radius: 8px; font-size: 11.5px; line-height: 1.65; color: #ffcf87; background: rgba(255, 184, 77, 0.08); border: 1px solid rgba(255, 184, 77, 0.28); }
.mission-cta { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 20px; }
.mission-hint { margin: 14px 0 0; font-size: 10.5px; color: #5e7892; line-height: 1.7; }
.arrow { margin-left: 4px; }

.start-aside { display: flex; flex-direction: column; gap: 12px; }
.info-card { padding: 16px 18px; }
.info-card h3 { margin: 0 0 11px; font-size: 11px; letter-spacing: 0.18em; color: #e3cd9f; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.info-card h3::before { content: ""; width: 3px; height: 11px; background: #ffb84d; box-shadow: 0 0 8px rgba(255, 184, 77, 0.6); }
.key-list { display: flex; flex-direction: column; gap: 7px; }
.key-list div { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.key-list span { font-size: 11.5px; color: #8fa8bd; }
kbd {
  font-family: var(--mono); font-size: 10.5px; color: #bdefff;
  border: 1px solid rgba(87, 242, 255, 0.28); background: rgba(87, 242, 255, 0.06);
  padding: 2px 8px; border-radius: 5px; white-space: nowrap;
}
.info-note { margin: 12px 0 0; font-size: 10px; line-height: 1.7; color: #64809a; }
.loop-list { margin: 0; padding-left: 18px; font-size: 11.5px; line-height: 1.85; color: #8fa8bd; }
.loop-list li::marker { color: #57f2ff; font-family: var(--mono); }
.mini-stats { display: flex; gap: 16px; flex-wrap: wrap; }
.mini-stats div { display: flex; flex-direction: column; gap: 0; }
.mini-stats span { font-size: 10px; color: #64809a; }
.mini-stats b { font-size: 17px; color: #eaf7ff; font-weight: 600; }
.mini-stats b.amber { color: #ffb84d; }

/* ---------- HUD ---------- */
.hud {
  position: absolute; inset: 0; z-index: 10;
  display: flex; flex-direction: column; justify-content: space-between;
  padding: 14px 18px calc(14px + env(safe-area-inset-bottom));
  pointer-events: none;
}
.hud-top { display: flex; align-items: flex-start; gap: 12px; }
.brand-chip {
  pointer-events: auto; display: flex; align-items: center; gap: 10px;
  padding: 8px 12px; border-radius: 10px; flex: none;
}
.brand-back {
  width: 24px; height: 24px; padding: 0; border-radius: 6px;
  border: 1px solid rgba(87, 242, 255, 0.24); background: transparent;
  color: #8fa8bd; font-size: 13px; cursor: pointer;
}
.brand-back:hover { color: #57f2ff; border-color: rgba(87, 242, 255, 0.55); }
.brand-copy { display: flex; flex-direction: column; line-height: 1.35; max-width: 220px; }
.brand-copy b { font-size: 10px; letter-spacing: 0.18em; color: #57f2ff; }
.brand-copy span { font-size: 11px; color: #b7ccdd; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.boss-wrap { flex: 1; max-width: 620px; margin: 0 auto; display: flex; flex-direction: column; gap: 4px; }
.boss-head { display: flex; align-items: center; gap: 8px; font-size: 10.5px; color: #8fa8bd; letter-spacing: 0.1em; }
.boss-name { color: #eaf7ff; font-weight: 600; }
.boss-name i { font-style: normal; font-weight: 400; font-size: 9px; color: #64809a; letter-spacing: 0.16em; margin-left: 4px; }
.boss-num { margin-left: auto; color: #ffb84d; font-size: 11px; }
.rage { font-size: 9px; padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(255, 62, 99, 0.6); background: rgba(255, 62, 99, 0.12); color: #ff8fa3; animation: pulseGlow 1.1s infinite; }
.boss-bar {
  height: 8px; border-radius: 5px; overflow: hidden; position: relative;
  background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 184, 77, 0.25);
}
.boss-bar i {
  position: absolute; inset: 0 auto 0 0;
  background: linear-gradient(90deg, #ffb84d, #ff8a4d 60%, #ff3e63);
  box-shadow: 0 0 12px rgba(255, 184, 77, 0.55);
  transition: width 0.22s ease;
}
.quest-strip {
  display: flex; align-items: center; gap: 8px; padding: 4px 8px;
  border-radius: 7px; background: rgba(4, 12, 22, 0.55);
  border: 1px solid rgba(87, 242, 255, 0.1);
  font-size: 10.5px; color: #8fa8bd; margin-top: 1px;
}
.q-index { color: #57f2ff; font-size: 10.5px; }
.q-type { color: #c7dcec; border-left: 1px solid rgba(87, 242, 255, 0.16); padding-left: 8px; }
.q-correct { color: #9dff6a; }
.game-timer { flex: 1; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.08); overflow: hidden; min-width: 40px; }
.game-timer i { display: block; height: 100%; background: #57f2ff; box-shadow: 0 0 8px rgba(87, 242, 255, 0.6); transition: width 0.1s linear; }
.game-timer i.warn { background: #ffb84d; }
.game-timer i.danger { background: #ff3e63; }
.game-timer.slim { width: 120px; flex: none; }
.timer-num { font-size: 10.5px; color: #bdefff; min-width: 30px; text-align: right; }
.mobile-vitals { display: none; }

.hud-actions { pointer-events: auto; display: flex; gap: 5px; flex: none; }
.hud-actions button {
  padding: 6px 9px; border-radius: 7px; font-size: 10.5px; cursor: pointer;
  border: 1px solid rgba(87, 242, 255, 0.18); background: rgba(7, 20, 34, 0.72);
  color: #9fb6ca; backdrop-filter: blur(6px); transition: all 0.16s;
}
.hud-actions button:hover { color: #57f2ff; border-color: rgba(87, 242, 255, 0.5); }

.hud-center { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 8px 0 60px; }
.question-banner {
  position: absolute; top: 0; left: 50%; transform: translateX(-50%);
  max-width: min(680px, 92vw); padding: 11px 18px; text-align: center;
  background: rgba(5, 14, 26, 0.82); animation: fadeIn 0.25s ease;
}
.question-banner p { margin: 6px 0; font-size: 15px; line-height: 1.7; color: #eaf7ff; white-space: pre-wrap; word-break: break-word; }
.qb-code {
  margin: 8px 0 6px;
  padding: 8px 11px;
  border-radius: 7px;
  border-left: 2px solid rgba(87, 242, 255, 0.55);
  background: rgba(2, 12, 22, 0.78);
  color: #bdefff;
  font-family: var(--mono, "Cascadia Code", Consolas, monospace);
  font-size: 11.5px;
  line-height: 1.62;
  text-align: left;
  white-space: pre-wrap;
  word-break: break-word;
}
.qb-hint-text { font-size: 10px; color: #64809a; letter-spacing: 0.04em; }
.feedback {
  min-width: min(480px, 88vw); max-width: min(680px, 92vw);
  padding: 11px 16px; text-align: center; background: rgba(5, 15, 24, 0.9);
}
.feedback.ok { border-color: rgba(157, 255, 106, 0.45); }
.feedback.bad { border-color: rgba(255, 62, 99, 0.45); }
.fb-main { display: flex; align-items: baseline; justify-content: center; gap: 10px; flex-wrap: wrap; }
.fb-main b { font-size: 14px; color: #9dff6a; letter-spacing: 0.03em; }
.feedback.bad .fb-main b { color: #ff8fa3; }
.fb-gain { color: #9dff6a; font-size: 13px; }
.fb-dmg { color: #ff8fa3; font-size: 13px; }
.fb-answer { margin: 6px 0 0; font-size: 11px; line-height: 1.6; color: #9fb6ca; }
.fb-answer span { color: #64809a; margin-right: 6px; }
.fb-enter-active, .fb-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; }
.fb-enter-from, .fb-leave-to { opacity: 0; transform: translateY(5px); }

.hud-bottom { display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; }
.vitals { padding: 8px 12px; display: flex; flex-direction: column; gap: 5px; min-width: 220px; }
.bar-row { display: flex; align-items: center; gap: 8px; }
.bar-label { font-size: 9px; letter-spacing: 0.16em; color: #64809a; width: 42px; flex: none; }
.stat-bar { flex: 1; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.07); overflow: hidden; }
.stat-bar i { display: block; height: 100%; transition: width 0.18s ease; }
.stat-bar i.hp { background: linear-gradient(90deg, #57f2ff, #9dff6a); box-shadow: 0 0 8px rgba(157, 255, 106, 0.45); }
.stat-bar i.shield { background: linear-gradient(90deg, #57f2ff, #7fd4ff); }
.hp-num { font-size: 12px; color: #eaf7ff; min-width: 30px; text-align: right; }
.shield-num { font-size: 10px; color: #57f2ff; min-width: 30px; text-align: right; }
.bar-row.small .bar-label { color: #4f7d98; }
.score-panel { padding: 8px 14px; text-align: right; min-width: 190px; }
.score-label { font-size: 9px; letter-spacing: 0.2em; color: #64809a; }
.score-big { font-size: 25px; color: #eaf7ff; line-height: 1.1; font-weight: 600; }
.score-meta { display: flex; justify-content: flex-end; gap: 10px; font-size: 9.5px; color: #64809a; flex-wrap: wrap; }
.score-meta .cyan { color: #57f2ff; }

/* ---------- 完整选择题板 ---------- */
.choice-sheet {
  position: absolute; z-index: 22;
  left: 50%; transform: translateX(-50%);
  bottom: calc(88px + env(safe-area-inset-bottom));
  width: min(900px, calc(100vw - 24px));
  max-height: 27vh; overflow-y: auto;
  padding: 9px 11px 11px;
  border-radius: 12px;
  background: rgba(4, 14, 25, 0.9);
  pointer-events: auto;
}
.cs-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 7px; }
.cs-kicker { font-size: 9px; letter-spacing: 0.16em; color: #57f2ff; }
.cs-meta { font-size: 9.5px; color: #64809a; }
.cs-options { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.cs-opt {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 8px 10px;
  border-radius: 9px; border: 1px solid rgba(87, 242, 255, 0.26);
  background: rgba(5, 16, 28, 0.9); color: #cfe8f7; font-size: 11.5px;
  text-align: left; cursor: pointer; backdrop-filter: blur(6px);
  transition: all 0.15s;
}
.cs-opt:hover { border-color: rgba(87, 242, 255, 0.62); background: rgba(8, 27, 45, 0.95); }
.cs-opt b {
  width: 20px; height: 20px; flex: none; display: grid; place-items: center;
  border: 1px solid rgba(87, 242, 255, 0.5); border-radius: 5px; color: #57f2ff;
  font-family: var(--mono); font-size: 10px; margin-top: 1px;
}
.cs-opt-text { flex: 1; min-width: 0; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
.cs-opt-text.code {
  font-family: var(--mono, "Cascadia Code", Consolas, monospace);
  font-size: 11px; color: #9beaff;
  padding: 2px 5px; border-radius: 4px;
  background: rgba(87, 242, 255, 0.06);
}

/* ---------- 作答终端 ---------- */
.answer-terminal {
  position: absolute; z-index: 24; left: 50%; transform: translateX(-50%);
  bottom: calc(94px + env(safe-area-inset-bottom));
  width: min(700px, calc(100vw - 28px)); max-height: 58vh; overflow-y: auto;
  padding: 14px 16px; display: flex; flex-direction: column; gap: 10px;
  background: linear-gradient(165deg, rgba(9, 23, 40, 0.96), rgba(4, 11, 22, 0.98));
  pointer-events: auto;
}
.answer-terminal :deep(.q-card) { background: none; border: none; padding: 0; }
.terminal-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.terminal-timer { display: flex; align-items: center; gap: 8px; font-size: 11px; color: #bdefff; }
.terminal-timer .danger { color: #ff3e63; }
.terminal-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-top: 1px solid rgba(87, 242, 255, 0.1); padding-top: 10px; flex-wrap: wrap; }
.terminal-hint { font-size: 10px; color: #64809a; }
.terminal-enter-active, .terminal-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.terminal-enter-from, .terminal-leave-to { opacity: 0; transform: translate(-50%, 10px); }

/* ---------- 手机摇杆 ---------- */
.mobile-controls { position: absolute; inset: auto 0 0 0; z-index: 23; display: none; align-items: flex-end; justify-content: space-between; padding: 0 20px calc(16px + env(safe-area-inset-bottom)); pointer-events: none; }
.joystick {
  width: 112px; height: 112px; border-radius: 50%;
  border: 1px solid rgba(87, 242, 255, 0.3);
  background: radial-gradient(circle at 50% 50%, rgba(87, 242, 255, 0.08), rgba(5, 14, 26, 0.55) 70%);
  box-shadow: inset 0 0 24px rgba(87, 242, 255, 0.12);
  position: relative; pointer-events: auto; touch-action: none;
}
.joy-knob {
  position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border-radius: 50%; border: 1px solid rgba(87, 242, 255, 0.65);
  background: radial-gradient(circle at 35% 30%, rgba(87, 242, 255, 0.45), rgba(8, 30, 48, 0.9));
  box-shadow: 0 0 16px rgba(87, 242, 255, 0.35);
}
.joy-label { position: absolute; left: 0; right: 0; top: calc(50% + 30px); text-align: center; font-size: 8px; letter-spacing: 0.22em; color: #64809a; }
.action-pad { display: flex; align-items: flex-end; gap: 12px; pointer-events: auto; }
.pad-btn {
  width: 66px; height: 66px; border-radius: 50%; cursor: pointer;
  border: 1px solid rgba(255, 184, 77, 0.5);
  color: #ffe4b8; background: radial-gradient(circle at 40% 35%, rgba(255, 184, 77, 0.25), rgba(16, 18, 24, 0.75));
  font-size: 13px; font-weight: 600; letter-spacing: 0.08em;
  touch-action: none; user-select: none;
}
.pad-btn.dash { width: 52px; height: 52px; font-size: 11px; border-color: rgba(87, 242, 255, 0.45); color: #bdefff; background: radial-gradient(circle at 40% 35%, rgba(87, 242, 255, 0.25), rgba(8, 20, 32, 0.75)); }

/* ---------- 效果 ---------- */
.hurt-flash {
  position: absolute; inset: 0; z-index: 15; pointer-events: none; opacity: 0;
  background: radial-gradient(circle at 50% 55%, transparent 35%, rgba(255, 62, 99, 0.42) 100%);
  transition: opacity 0.18s ease;
}
.hurt-flash.on { opacity: 1; }
.low-hp {
  position: absolute; inset: 0; z-index: 14; pointer-events: none; opacity: 0;
  background: radial-gradient(circle at 50% 55%, transparent 55%, rgba(255, 62, 99, 0.22) 100%);
  transition: opacity 0.4s ease;
}
.low-hp.on { opacity: 1; animation: lowPulse 1.6s ease-in-out infinite; }
@keyframes lowPulse { 50% { opacity: 0.55; } }

.over-bar {
  position: absolute; z-index: 25; left: 50%; bottom: calc(22px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px 14px; font-size: 12px; color: #cfe8f7; max-width: calc(100vw - 24px);
}

/* ---------- 抽屉 ---------- */
.drawer-sub { margin: 3px 0 0; font-size: 10px; letter-spacing: 0.14em; color: #64809a; }
.plane-drawer { width: min(560px, 100vw); }
.plane-drawer .drawer-body { display: flex; flex-direction: column; gap: 4px; }
.drawer-section { padding: 12px 0; border-bottom: 1px solid rgba(87, 242, 255, 0.08); }
.drawer-section:last-child { border-bottom: none; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.section-head .section-title { margin-bottom: 0; }
.section-head .link-btn { margin-left: auto; }
.rule-current {
  margin: 10px 0 2px; padding: 8px 10px; border-radius: 7px;
  border: 1px solid rgba(87, 242, 255, 0.1); background: rgba(87, 242, 255, 0.04);
  font-size: 10.5px; line-height: 1.7; color: #8fa8bd;
}
.drawer-note {
  margin: 0 0 10px; padding: 8px 10px; border-radius: 8px;
  border: 1px solid rgba(255, 184, 77, 0.24); background: rgba(255, 184, 77, 0.06);
  font-size: 10.5px; line-height: 1.7; color: #d8c09a;
}
.spec-toolbar { display: flex; align-items: flex-end; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.spec-title-input { flex: 1; min-width: 170px; display: flex; flex-direction: column; gap: 5px; font-size: 10.5px; color: #64809a; }
.spec-title-input input {
  width: 100%; padding: 7px 10px; border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.18); background: #071523; color: #dff3ff;
  font: inherit; font-size: 12px; outline: none;
}
.spec-load { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; font-size: 10.5px; color: #64809a; }
.spec-load select {
  width: 100%; padding: 7px 10px; border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.18); background: #071523; color: #dff3ff;
  font: inherit; font-size: 12px; outline: none;
}
.spec-status { display: flex; align-items: center; gap: 12px; padding: 8px 10px; margin-bottom: 6px; border-radius: 8px; border: 1px solid rgba(87, 242, 255, 0.12); background: rgba(87, 242, 255, 0.03); font-size: 10.5px; color: #8fa8bd; flex-wrap: wrap; }
.spec-status b { color: #57f2ff; }
.link-btn { border: none; background: none; color: #57f2ff; font-size: 10.5px; cursor: pointer; padding: 0; margin-left: auto; }
.link-btn:hover { text-decoration: underline; }
.settings-tabs { display: flex; gap: 4px; border-bottom: 1px solid rgba(87, 242, 255, 0.1); margin-bottom: 8px; }
.settings-tabs button {
  padding: 8px 16px; border: none; border-bottom: 2px solid transparent;
  background: none; color: #64809a; font-size: 12px; cursor: pointer;
}
.settings-tabs button.on { color: #57f2ff; border-bottom-color: #57f2ff; }
.settings-tabs button:hover { color: #cfe8f7; }
.wrong-empty { text-align: center; padding: 34px 10px; color: #64809a; }
.wrong-empty b { color: #cfe8f7; font-size: 13px; }
.wrong-empty p { margin: 6px 0 0; font-size: 11px; }
.wrong-list { display: flex; flex-direction: column; gap: 10px; }
.wrong-item { padding: 11px 12px; border-radius: 10px; border: 1px solid rgba(87, 242, 255, 0.13); background: rgba(4, 12, 22, 0.55); }
.wrong-item.mastered { opacity: 0.58; border-color: rgba(157, 255, 106, 0.2); }
.wrong-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 6px; }
.wrong-count { margin-left: auto; font-size: 9.5px; color: #ff8fa3; }
.wrong-stem { margin: 0 0 8px; font-size: 12px; line-height: 1.65; color: #d7e6f2; }
.wrong-ans { display: flex; gap: 7px; font-size: 10.5px; line-height: 1.6; margin-bottom: 4px; }
.wrong-ans span { flex: none; color: #64809a; }
.wrong-ans p { margin: 0; color: #ffb4be; word-break: break-word; }
.wrong-ans.right p { color: #b9e6a4; }
.wrong-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 8px; }

/* ---------- 弹窗内容 ---------- */
.pause-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pause-grid div { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 11px; border-radius: 8px; background: rgba(87, 242, 255, 0.04); border: 1px solid rgba(87, 242, 255, 0.1); font-size: 11px; color: #8fa8bd; }
.pause-grid b { color: #eaf7ff; font-size: 13px; }
.pause-hint { margin: 12px 0 0; font-size: 10.5px; line-height: 1.7; color: #64809a; }
.danger-link { margin-top: 14px; color: #ff8fa3; font-size: 11px; }
.result { display: flex; flex-direction: column; gap: 16px; }
.result-banner { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 12px; border: 1px solid; flex-wrap: wrap; }
.result-banner.win { border-color: rgba(157, 255, 106, 0.35); background: rgba(157, 255, 106, 0.06); }
.result-banner.lose { border-color: rgba(255, 62, 99, 0.3); background: rgba(255, 62, 99, 0.05); }
.result-stars { font-size: 24px; color: #ffb84d; letter-spacing: 3px; text-shadow: 0 0 16px rgba(255, 184, 77, 0.5); }
.result-banner b { display: block; font-size: 12px; letter-spacing: 0.18em; color: #eaf7ff; }
.result-banner span { font-size: 11px; color: #8fa8bd; }
.result-banner .link-btn { margin-left: auto; }
.result-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; border: 1px solid rgba(87, 242, 255, 0.12); border-radius: 10px; overflow: hidden; background: rgba(87, 242, 255, 0.08); }
.result-grid div { padding: 11px 13px; background: rgba(4, 12, 22, 0.8); display: flex; flex-direction: column; gap: 2px; }
.result-grid span { font-size: 10px; color: #64809a; }
.result-grid b { font-size: 18px; color: #eaf7ff; font-weight: 600; }
.result-grid small { font-size: 10px; color: #64809a; margin-left: 2px; }
.result-tip { margin: 0; font-size: 11px; line-height: 1.7; color: #8fa8bd; }

/* ---------- 过渡 ---------- */
.dback-enter-active, .dback-leave-active { transition: opacity 0.2s ease; }
.dback-enter-from, .dback-leave-to { opacity: 0; }
.dpanel-enter-active, .dpanel-leave-active { transition: transform 0.22s cubic-bezier(0.2, 0.7, 0.3, 1), opacity 0.22s ease; }
.dpanel-enter-from, .dpanel-leave-to { transform: translateX(36px); opacity: 0; }

/* ---------- 响应式 ---------- */
@media (max-width: 1080px) {
  .start-main { grid-template-columns: 1fr; }
  .start-aside { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .start-aside .info-card:last-child { grid-column: 1 / -1; }
  .hud-actions button { padding: 6px 7px; }
  .brand-copy { max-width: 150px; }
}

@media (max-width: 720px) {
  .start-layer { padding: 12px 12px 30px; }
  .start-head { margin-bottom: 14px; }
  .start-brand b { font-size: 13px; }
  .start-tools { margin-left: auto; }
  .start-main { gap: 12px; }
  .mission { padding: 18px 15px; }
  .mission h1 { font-size: 22px; }
  .mission-sub { font-size: 12px; }
  .mission-grid { grid-template-columns: 1fr 1fr; }
  .mission-cell { padding: 10px 11px; }
  .mission-cell b { font-size: 18px; }
  .mission-cell .type-text { font-size: 12px; }
  .mission-cta .btn-lg { flex: 1; min-width: 150px; padding: 11px 16px; font-size: 14px; }
  .mission-cta .btn { flex: 1; }
  .start-aside { grid-template-columns: 1fr; }
  .start-aside .info-card:last-child { grid-column: auto; }

  .hud { padding: 8px 8px calc(8px + env(safe-area-inset-bottom)); }
  .hud-top { flex-wrap: wrap; gap: 6px; align-items: center; }
  .brand-chip { padding: 6px 8px; gap: 7px; }
  .brand-copy b { font-size: 9px; }
  .brand-copy span { display: none; }
  .hud-actions { margin-left: auto; gap: 4px; }
  .hud-actions button { padding: 5px 6px; font-size: 9.5px; }
  .boss-wrap { order: 3; flex-basis: 100%; max-width: none; margin-top: 1px; }
  .boss-head { font-size: 9.5px; }
  .boss-num { font-size: 10px; }
  .quest-strip { padding: 3px 7px; gap: 6px; font-size: 9.5px; }
  .q-index, .timer-num { font-size: 9.5px; }
  .mobile-vitals { display: flex; align-items: center; gap: 8px; padding: 4px 7px; margin-top: 2px; border-radius: 6px; background: rgba(4, 12, 22, 0.55); border: 1px solid rgba(87, 242, 255, 0.08); font-size: 9px; color: #64809a; }
  .mv-hp { display: flex; align-items: center; gap: 5px; flex: 1; }
  .mv-bar { flex: 1; height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .mv-bar i { display: block; height: 100%; background: linear-gradient(90deg, #57f2ff, #9dff6a); }
  .mv-hp b { font-size: 10px; color: #eaf7ff; }
  .mv-shield { color: #57f2ff; font-size: 9px; }
  .mv-shield b { font-size: 10px; }
  .mv-score { display: flex; gap: 4px; align-items: baseline; }
  .mv-score b { color: #eaf7ff; font-size: 11px; }

  .hud-center { padding-bottom: 130px; justify-content: flex-start; padding-top: 12px; }
  .question-banner { padding: 10px 12px; max-width: 96vw; }
  .question-banner p { font-size: 13px; margin: 4px 0; }
  .qb-code { font-size: 10.5px; padding: 7px 9px; }
  .qb-hint-text { font-size: 9px; }
  .feedback { min-width: 0; width: 92vw; padding: 9px 12px; }
  .fb-main b { font-size: 12px; }
  .fb-answer { font-size: 10px; }

  .hud-bottom { display: none; }
  .choice-sheet { width: calc(100vw - 16px); bottom: calc(126px + env(safe-area-inset-bottom)); max-height: 25vh; padding: 8px; }
  .cs-options { grid-template-columns: 1fr; }
  .cs-opt { font-size: 10.5px; padding: 6px 8px; }
  .cs-opt-text.code { font-size: 10px; }
  .mobile-controls { display: flex; }

  .answer-terminal { bottom: calc(110px + env(safe-area-inset-bottom)); max-height: 48vh; padding: 11px 12px; width: calc(100vw - 16px); }
  .terminal-foot .btn { padding: 7px 13px; font-size: 12px; }
  .terminal-hint { font-size: 9px; }

  .over-bar { bottom: calc(14px + env(safe-area-inset-bottom)); justify-content: center; font-size: 11px; }

  .plane-drawer { width: 100vw; }
  .drawer-body { padding: 12px 14px 24px; }
  .drawer-head { padding: 12px 14px 10px; }
  .pause-grid { grid-template-columns: 1fr 1fr; }
  .result-grid { grid-template-columns: 1fr 1fr; }
  .result-banner { gap: 10px; }
  .result-stars { font-size: 20px; }
}

@media (hover: none) and (pointer: coarse) {
  .mobile-controls { display: flex; }
}
</style>