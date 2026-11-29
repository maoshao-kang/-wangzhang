<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import RunnerGame from '../game/RunnerGame.js'
import QuizOverlay from '../components/QuizOverlay.vue'
import ConfirmDialog from '@plane/components/ConfirmDialog.vue'
import { useSettings } from '@plane/settings/store.js'
import { useKeybindings, hintOf } from '@plane/settings/keybindings.js'
import { gradeQuestion, correctAnswerText, answerTextOf } from '@plane/quiz/grade.js'
import { addWrong } from '../store/profile.js'
import { usePractice, snapshotPractice, practiceCustomized, difficultyLabel } from '../store/practice.js'
import { createBots, stepBots, botGhosts, botRow, rankParticipants } from '../game/bots.js'
import { setAudioVolumes, unlockAudio, playSfx } from '../audio.js'
import { toast } from '@plane/ui/toast.js'

const props = defineProps({
  mode: { type: String, default: 'practice' },
  profile: { type: Object, required: true },
  socket: { type: Object, default: null },
  room: { type: Object, default: null },
  match: { type: Object, default: null },
  initial: { type: Object, default: null },
  selfId: { type: String, default: '' },
  specPool: { type: Array, default: () => [] },
  practiceTitle: { type: String, default: '本地题库' },
  connected: { type: Boolean, default: true },
  drawerOpen: { type: Boolean, default: false }
})
const emit = defineEmits(['exit', 'finished', 'open-settings', 'wrong'])

const SKILL_NAMES = { shield: '护盾 5 秒', slow: '时缓 4.5 秒', magnet: '磁铁 6 秒', star: '无敌星 4.5 秒' }
const PRACTICE_SELF_ID = 'practice-self'

const isOnline = computed(() => props.mode === 'online')
const practiceStore = usePractice()
const practiceSnapshot = snapshotPractice()
const settings = useSettings('runner')
const { bindings } = useKeybindings('runner')

const canvasRef = ref(null)
const hud = reactive({
  state: 'idle', level: 1, totalLevels: 5, distance: 0, length: 0, progress: 0,
  remain: 0, limit: 0, speed: 0, chips: 0, totalChips: 0,
  shield: 0, slow: 0, magnet: 0, star: 0, gravity: 'top', rank: 1, ping: 0, theme: '', gate: false
})
const lives = ref(3)
const score = ref(0)
const status = ref('running')
const ranking = ref([])
const levelDoneInfo = ref(null)
const quiz = ref(null)
const quizResult = ref(null)
const quizSubmitting = ref(false)
const quizAutoClose = ref(0)
const lastResponse = ref(null)
const hubMessage = ref(null)
const exitOpen = ref(false)
const wrongs = ref([])

const practiceSeed = (Date.now() % 900000) + 17
const initialRules = isOnline.value
  ? { ...practiceSnapshot, ...(props.match?.config || props.room?.config || {}) }
  : { ...practiceSnapshot }
const levelTotal = ref(isOnline.value
  ? (props.match?.levelsPerMatch || props.room?.config?.levelsPerMatch || 5)
  : (initialRules.levelsPerMatch || 5))
const activeBots = ref(0)
const botDifficultyUsed = ref(initialRules.botDifficulty || practiceSnapshot.botDifficulty)
const showRanking = computed(() => isOnline.value || activeBots.value > 0)
const botModeText = computed(() => activeBots.value
  ? `${activeBots.value} 名${difficultyLabel(botDifficultyUsed.value)}人机`
  : '本地')

let engine = null
let disposed = false
let stateTimer = null
let pingTimer = null
let autoTimer = null
let autoLeft = 0
let localQuestionTimer = null
let levelTimer = null
let finishTimer = null
let deathRetryTimer = null
let hubTimer = null
let botTimer = null
let bots = []
let lastBotAt = 0
let lastLivesBase = Number(initialRules.lives) || 3
let lastBotConfig = `${initialRules.botCount || 0}-${initialRules.botDifficulty || 'normal'}`
let pausedByDrawer = false
let pausedByExit = false
let pausedByNetwork = false
let practiceBag = []
let practiceSeq = 0
let practiceDone = false
let practiceEliminated = false
let pendingAction = null
let lastStateAt = 0
let deathRetryCount = 0

const localStats = reactive({ finishedLevels: 0, totalTime: 0, correct: 0, wrong: 0, timedOut: 0 })

const hintFlip = computed(() => hintOf(bindings, 'flip', '空格'))
const hintCustom = computed(() => hintOf(bindings, 'custom', 'O'))
const hintPause = computed(() => hintOf(bindings, 'pause', 'P'))
const timerText = computed(() => (hud.limit ? `${Math.max(0, Math.ceil(hud.remain))}s` : '不限'))
const selfPlayer = computed(() => props.room?.players?.find((p) => p.id === props.selfId) || null)
const lifeMax = computed(() => {
  const base = isOnline.value
    ? Number(props.room?.config?.lives) || Number(initialRules.lives) || 3
    : Number(practiceStore.values.lives) || 3
  const cur = typeof lives.value === 'number' ? lives.value : base
  return Math.max(1, Math.min(5, Math.max(base, cur)))
})
const lifeSlots = computed(() => Array.from({ length: lifeMax.value }, (_, i) => i < Number(lives.value)))
const skillBadges = computed(() => [
  { key: 'shield', label: '护盾', value: hud.shield },
  { key: 'slow', label: '时缓', value: hud.slow },
  { key: 'magnet', label: '磁铁', value: hud.magnet },
  { key: 'star', label: '无敌星', value: hud.star }
].filter((s) => s.value > 0))
const rankTop = computed(() => ranking.value.slice(0, 4))
const waitingCard = computed(() => {
  if (quiz.value) return null
  if (status.value === 'dead-wait') return 'dead'
  if (status.value === 'gate-wait') return 'gate'
  if (status.value === 'level-wait') return 'level'
  if (status.value === 'eliminated') return 'eliminated'
  if (status.value === 'finished') return 'finished'
  return null
})

// ---------- 初始化 ----------
function initGame() {
  engine = new RunnerGame(canvasRef.value, {
    characterId: props.profile.character,
    mode: props.mode,
    selfId: props.selfId,
    callbacks: {
      onHud: (data) => {
        Object.assign(hud, data)
      },
      onDeath: handleDeath,
      onCheckpoint: handleCheckpoint,
      onChip: handleChip,
      onSkill: handleSkill,
      onLevelDone: handleLevelDone,
      onGate: handleGate
    }
  })
  applyLocalSettings()
  engine.setRank(isOnline.value ? 1 : 1)
  engine.setPing(0)
  if (import.meta.env.DEV) window.__runner = engine

  if (isOnline.value) {
    lives.value = props.initial?.lives ?? selfPlayer.value?.lives ?? initialRules.lives
    score.value = Number(selfPlayer.value?.score) || 0
  } else {
    lives.value = initialRules.infiniteLives ? '∞' : Number(initialRules.lives) || 3
    score.value = 0
  }

  const startLevel = props.initial?.level || 1
  const limit = Number(initialRules.levelTimeLimit) || 0
  let timeLeft = null
  if (isOnline.value && limit && props.initial?.levelStartedAt) {
    const started = Number(props.initial.levelStartedAt)
    const serverNow = Number(props.match?.serverNow) || Date.now()
    const age = Math.max(0, serverNow - started)
    timeLeft = Math.max(0, limit - age / 1000)
  }
  engine.startLevel(startLevel, {
    seed: props.match?.seed || practiceSeed,
    config: initialRules,
    distance: props.initial?.distance || 0,
    shield: props.initial?.shieldRemaining || 0,
    timeLeft,
    totalLevels: levelTotal.value,
    gravity: props.initial?.gravity || 'top'
  })

  if (!isOnline.value) {
    setupLocalBots()
    return
  }

  if (props.initial?.finished) {
    status.value = 'finished'
    engine.finishMatch()
  } else if (props.initial?.eliminated) {
    status.value = 'eliminated'
    engine.spectate()
  } else if (props.initial?.quiz) {
    status.value = props.initial.quiz.reason === 'gate' ? 'gate-wait' : 'dead-wait'
    engine.waitForQuiz(props.initial.quiz.reason)
    openQuiz({
      quizId: props.initial.quiz.quizId,
      reason: props.initial.quiz.reason,
      rotated: props.initial.quiz.rotated,
      question: props.initial.quiz.question
    }, Math.max(3, Math.ceil((props.initial.quiz.remaining || 0) / 1000)))
  } else if (props.initial?.alive === false) {
    status.value = 'dead-wait'
    engine.waitForQuiz('death')
  }
}

function setupLocalBots() {
  bots = createBots({
    count: initialRules.botCount,
    difficulty: initialRules.botDifficulty,
    seed: practiceSeed,
    playerCharacter: props.profile.character
  })
  activeBots.value = bots.length
  botDifficultyUsed.value = initialRules.botDifficulty || 'normal'
  if (!bots.length) return
  lastBotAt = performance.now()
  updateLocalRace()
  botTimer = setInterval(updateLocalRace, 100)
}

function selfRaceRow() {
  return {
    id: PRACTICE_SELF_ID,
    isSelf: true,
    nickname: props.profile.nickname || '玩家',
    character: props.profile.character,
    finishedLevels: localStats.finishedLevels,
    level: engine?.level || 1,
    distance: engine?.distance || 0,
    totalTime: Math.round(localStats.totalTime * 1000),
    chips: engine?.totalChips || 0,
    correct: localStats.correct,
    wrong: localStats.wrong,
    score: score.value,
    status: practiceEliminated ? 'eliminated' : (practiceDone ? 'finished' : 'running'),
    connected: true
  }
}

function updateLocalRace() {
  if (!engine || practiceDone) return
  const now = performance.now()
  const dt = Math.min(0.25, Math.max(0, (now - lastBotAt) / 1000))
  lastBotAt = now
  if (engine.state === 'running' && !document.hidden) {
    stepBots(bots, dt, { rules: practiceStore.values, totalLevels: levelTotal.value })
  }
  engine.setGhosts(botGhosts(bots))
  const rows = rankParticipants([selfRaceRow(), ...bots.map((b) => botRow(b, false))])
  ranking.value = rows
  const me = rows.find((r) => r.isSelf)
  if (me) engine.setRank(me.rank)
}

function isSelfRow(row) {
  return isOnline.value ? row.id === props.selfId : !!row.isSelf || row.id === PRACTICE_SELF_ID
}

function applyLocalRules() {
  if (isOnline.value || !engine) return
  const v = practiceStore.values
  engine.setConfig({ ...v, skillTypes: [...v.skillTypes] })
  levelTotal.value = Number(v.levelsPerMatch) || levelTotal.value
  if (v.infiniteLives) {
    lives.value = '∞'
  } else {
    const base = Math.max(1, Math.min(5, Number(v.lives) || 3))
    if (lives.value === '∞') {
      lives.value = base
    } else if (typeof lives.value === 'number') {
      if (base > lastLivesBase) lives.value = Math.min(base, lives.value + (base - lastLivesBase))
      else if (base < lastLivesBase) lives.value = Math.max(1, Math.min(lives.value, base))
    }
    lastLivesBase = base
  }
  const botKey = `${v.botCount}-${v.botDifficulty}`
  if (botKey !== lastBotConfig) {
    lastBotConfig = botKey
    showHudToast('人机数量 / 难度将在下一局生效')
  }
}

watch(
  () => practiceStore.values,
  applyLocalRules,
  { deep: true }
)

function applyLocalSettings() {
  const v = settings.values
  engine?.setLocalSettings({
    reduceMotion: !!v.reduceMotion,
    screenShake: v.screenShake !== false,
    quality: v.quality || 'auto'
  })
  setAudioVolumes({ master: v.masterVolume, sfx: v.sfxVolume, music: v.musicVolume })
}
watch(
  () => [settings.values.reduceMotion, settings.values.screenShake, settings.values.quality,
    settings.values.masterVolume, settings.values.sfxVolume, settings.values.musicVolume],
  applyLocalSettings
)

// ---------- 输入 ----------
function blockedByUi() {
  return props.drawerOpen || exitOpen.value || !!quiz.value || !!waitingCard.value
}
function tryFlip() {
  if (blockedByUi() || !engine) return
  unlockAudio()
  engine.triggerFlip()
}
function onCanvasPointer(e) {
  if (e.button > 0) return
  tryFlip()
}
function togglePause() {
  if (!engine || isOnline.value) return
  if (engine.state === 'paused') engine.resume()
  else engine.pause()
}
function onKeydown(e) {
  if (e.repeat || props.drawerOpen) return
  if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA' || e.target?.tagName === 'SELECT') return
  if (quiz.value || exitOpen.value) return
  const codes = (action) => bindings[action] || []
  if (codes('flip').includes(e.code)) {
    e.preventDefault()
    tryFlip()
    return
  }
  if (!isOnline.value && codes('pause').includes(e.code)) {
    e.preventDefault()
    togglePause()
    return
  }
  if (codes('custom').includes(e.code)) {
    e.preventDefault()
    emit('open-settings', 'custom')
    return
  }
  if (e.code === 'Escape') {
    e.preventDefault()
    emit('open-settings', 'settings')
  }
}

// ---------- HUD / 提示 ----------
function showHudToast(text) {
  hubMessage.value = { id: Date.now() + Math.random(), text }
  clearTimeout(hubTimer)
  hubTimer = setTimeout(() => (hubMessage.value = null), 2300)
}
function handleSkill(info) {
  if (info?.type === 'smash') return
  showHudToast(SKILL_NAMES[info?.type] || '技能触发')
}
function handleChip(info) {
  if (!isOnline.value) syncPracticeScore(info?.totalChips)
}
function syncPracticeScore(chips) {
  const total = Number.isFinite(chips) ? chips : (engine?.totalChips || 0)
  score.value = total * 10 + localStats.correct * 50
}

// ---------- 上报 ----------
function emitOnline(event, payload) {
  if (!isOnline.value || !props.socket || !props.connected) return false
  props.socket.emit(event, payload)
  return true
}
function reportState() {
  if (!isOnline.value || !engine || !props.connected) return
  if (['paused', 'idle', 'spectator', 'finished'].includes(engine.state)) return
  const now = Date.now()
  if (now - lastStateAt < 95) return
  lastStateAt = now
  emitOnline('player:state', {
    distance: Math.round(engine.distance),
    gravity: engine.gravity,
    chips: Math.round(engine.totalChips)
  })
}
function sendPing() {
  if (!isOnline.value || !props.connected || !props.socket) return
  const started = Date.now()
  props.socket.emit('net:ping', {}, (ack) => {
    if (!ack || disposed) return
    const ms = Math.max(0, Date.now() - started)
    engine?.setPing(ms)
  })
}
function handleCheckpoint(info) {
  emitOnline('player:checkpoint', { level: info.level, index: info.index, distance: info.distance })
  showHudToast(`检查点 ${info.index}/2 已记录`)
}

// ---------- 死亡 / 知识门 ----------
function handleDeath() {
  if (practiceDone) return
  status.value = 'dead-wait'
  if (isOnline.value) {
    deathRetryCount = 0
    sendDeath()
  } else {
    askLocal('death')
  }
}
function sendDeath() {
  if (!emitOnline('player:died', { distance: Math.round(engine?.distance || 0) })) {
    showHudToast('连接断开，重连后会恢复本题')
    return
  }
  clearTimeout(deathRetryTimer)
  deathRetryTimer = setTimeout(() => {
    if (disposed || practiceDone) return
    if (quiz.value || status.value !== 'dead-wait' || !props.connected) return
    if (deathRetryCount >= 1) return
    deathRetryCount += 1
    sendDeath()
  }, 2600)
}
function handleGate() {
  status.value = 'gate-wait'
  emitOnline('gate:ask', { level: engine?.level || 1 })
}

// ---------- 答题 ----------
function shuffle(arr) {
  const list = [...arr]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}
function drawLocalQuestion() {
  const pool = props.specPool.filter((q) => q && q.id && ['choice', 'fill', 'short', 'code'].includes(q.type))
  if (!pool.length) return null
  if (!practiceBag.length) practiceBag = shuffle(pool)
  return practiceBag.pop()
}
function askLocal(reason) {
  if (practiceDone) return
  if (quiz.value) return
  const q = drawLocalQuestion()
  if (!q) {
    showHudToast('本机题库为空，已直接安全复活')
    engine.revive({ distance: engine.lastCheckpoint.distance, shield: 2 })
    status.value = 'running'
    return
  }
  const rules = practiceStore.values
  const duration = q.type === 'code'
    ? 45
    : q.type === 'short'
      ? Number(rules.questionTimeShort) || 30
      : q.type === 'fill'
        ? Number(rules.questionTimeFill) || 20
        : Number(rules.questionTimeChoice) || 20
  status.value = reason === 'gate' ? 'gate-wait' : 'dead-wait'
  openQuiz({
    quizId: `local-${++practiceSeq}`,
    reason,
    duration,
    rotated: false,
    question: JSON.parse(JSON.stringify(q))
  }, duration)
  clearTimeout(localQuestionTimer)
  localQuestionTimer = setTimeout(() => {
    if (!disposed && quiz.value && !quizResult.value) localGrade(null, true)
  }, duration * 1000)
}
function openQuiz(payload, duration) {
  clearAutoTimer()
  clearTimeout(deathRetryTimer)
  pendingAction = null
  quiz.value = {
    quizId: payload.quizId,
    reason: payload.reason,
    rotated: !!payload.rotated,
    question: payload.question,
    level: payload.level || engine?.level || 1,
    lives: payload.lives ?? (lives.value === '∞' ? '∞' : lives.value),
    infiniteLives: payload.infiniteLives ?? lives.value === '∞',
    duration: Math.max(3, Math.round(Number(duration) || 20))
  }
  quizResult.value = null
  quizSubmitting.value = false
  quizAutoClose.value = 0
  lastResponse.value = null
}
function onQuizSubmit(value) {
  if (!quiz.value || quizResult.value) return
  lastResponse.value = value
  if (isOnline.value) {
    if (!props.connected || !props.socket) {
      toast('连接已断开，正在自动重连', 'error')
      return
    }
    quizSubmitting.value = true
    props.socket.emit('quiz:answer', { quizId: quiz.value.quizId, answer: value }, (res) => {
      quizSubmitting.value = false
      if (!res?.ok) toast(res?.reason || '提交失败，请重试', 'error')
    })
    return
  }
  localGrade(value, false)
}
function localGrade(value, timedOut) {
  if (!quiz.value) return
  clearTimeout(localQuestionTimer)
  const q = quiz.value.question
  const quizId = quiz.value.quizId
  const reason = quiz.value.reason
  const res = timedOut ? { correct: false, expected: correctAnswerText(q) } : gradeQuestion(q, value)
  let revive = null
  let eliminated = false

  const at = {
    level: engine.level,
    checkpointIndex: engine.lastCheckpoint.index,
    distance: engine.lastCheckpoint.distance
  }
  if (res.correct) {
    localStats.correct += 1
    playSfx('correct')
    revive = { ...at, shield: 2 }
    pendingAction = () => {
      if (!engine || practiceDone) return
      engine.revive({ distance: at.distance, shield: 2 })
      status.value = 'running'
    }
  } else {
    localStats.wrong += 1
    playSfx('wrong')
    rememberWrong(q, value, { ...res, explain: q.explain }, timedOut)
    if (lives.value === '∞') {
      revive = { ...at, shield: 1.5 }
      pendingAction = () => {
        if (!engine || practiceDone) return
        engine.revive({ distance: at.distance, shield: 1.5 })
        status.value = 'running'
      }
    } else {
      lives.value = Math.max(0, Number(lives.value) - 1)
      if (lives.value <= 0) {
        eliminated = true
        practiceEliminated = true
        pendingAction = null
        status.value = 'eliminated'
        engine.spectate()
        clearTimeout(finishTimer)
        finishTimer = setTimeout(() => finishPractice(), 2400)
      } else {
        revive = { ...at, shield: 1.5 }
        pendingAction = () => {
          if (!engine || practiceDone) return
          engine.revive({ distance: at.distance, shield: 1.5 })
          status.value = 'running'
        }
      }
    }
  }
  syncPracticeScore()
  quizResult.value = {
    quizId,
    reason,
    correct: !!res.correct,
    timedOut: !!timedOut,
    expected: res.expected || correctAnswerText(q),
    explain: q.explain || '',
    matched: res.matched || [],
    need: res.need || 0,
    blanks: (res.blanks || []).map((b) => ({ id: b.id, user: b.user, ok: b.ok })),
    rotated: false,
    duration: quiz.value.duration,
    lives: lives.value,
    infiniteLives: lives.value === '∞',
    score: score.value,
    correctCount: localStats.correct,
    wrongCount: localStats.wrong,
    revive,
    eliminated
  }
  scheduleAutoClose(eliminated ? 3.4 : 2.2)
}
function rememberWrong(q, response, res, timedOut) {
  if (!q) return
  const record = {
    id: q.id,
    stem: q.stem,
    type: q.type,
    your: timedOut ? '（超时未作答）' : answerTextOf(q, response),
    correct: res?.expected || correctAnswerText(q),
    explain: res?.explain || q.explain || '',
    module: q.module || '',
    points: Array.isArray(q.points) ? q.points : []
  }
  addWrong(record)
  wrongs.value.unshift(record)
  if (wrongs.value.length > 12) wrongs.value.length = 12
  emit('wrong', record)
}
function scheduleAutoClose(sec) {
  clearAutoTimer()
  autoLeft = Math.max(0.5, Number(sec) || 2)
  quizAutoClose.value = Math.ceil(autoLeft)
  autoTimer = setInterval(() => {
    autoLeft -= 0.25
    quizAutoClose.value = Math.max(0, Math.ceil(autoLeft))
    if (autoLeft <= 0) closeQuiz()
  }, 250)
}
function clearAutoTimer() {
  clearInterval(autoTimer)
  autoTimer = null
  autoLeft = 0
  quizAutoClose.value = 0
}
function closeQuiz() {
  clearAutoTimer()
  const action = pendingAction
  pendingAction = null
  quiz.value = null
  quizResult.value = null
  quizSubmitting.value = false
  lastResponse.value = null
  if (action && !practiceDone) action()
}
function continueQuiz() {
  if (!quizResult.value) return
  closeQuiz()
}

// ---------- 在线事件 ----------
function onQuizAsk(payload) {
  if (!payload?.quizId || practiceDone) return
  if (engine && engine.state !== 'spectator' && engine.state !== 'finished') {
    engine.waitForQuiz(payload.reason)
  }
  status.value = payload.reason === 'gate' ? 'gate-wait' : 'dead-wait'
  openQuiz(payload, payload.duration)
}
function onQuizResult(result) {
  if (!quiz.value || !result || result.quizId !== quiz.value.quizId) return
  quizResult.value = result
  quizSubmitting.value = false
  if (result.lives != null) lives.value = result.lives
  if (Number.isFinite(result.score)) score.value = result.score
  if (result.correctCount != null) localStats.correct = result.correctCount
  if (result.wrongCount != null) localStats.wrong = result.wrongCount
  playSfx(result.correct ? 'correct' : 'wrong')
  if (!result.correct) {
    rememberWrong(quiz.value.question, lastResponse.value, result, result.timedOut)
  }
  if (result.reason === 'gate') {
    if (result.gatePassed) {
      pendingAction = () => {
        if (!engine) return
        engine.passGate()
        status.value = 'running'
      }
      scheduleAutoClose(1.4)
    } else {
      pendingAction = null
      status.value = 'gate-wait'
      scheduleAutoClose(result.retryAfter || 5)
    }
    return
  }
  if (result.eliminated) {
    pendingAction = null
    engine?.spectate()
    status.value = 'eliminated'
    scheduleAutoClose(3.2)
    return
  }
  pendingAction = () => {
    if (!engine) return
    engine.revive({
      distance: result.revive?.distance,
      shield: result.revive?.shield ?? result.reviveShield ?? 1.5
    })
    status.value = 'running'
  }
  scheduleAutoClose(2.2)
  if (result.rotated) toast('题池已轮换，下一题重新洗牌', 'warn')
}
function onLevelAdvanced(ev) {
  if (!engine || practiceDone) return
  clearTimeout(levelTimer)
  levelDoneInfo.value = null
  status.value = 'running'
  levelTotal.value = props.room?.config?.levelsPerMatch || ev.config?.levelsPerMatch || levelTotal.value
  engine.startLevel(ev.level, {
    seed: props.match?.seed,
    config: ev.config || initialRules,
    distance: 0,
    shield: 0,
    timeLeft: null,
    totalLevels: levelTotal.value,
    gravity: 'top'
  })
  if (ev.lives != null) lives.value = ev.lives
  if (exitOpen.value) {
    engine.pause()
    pausedByExit = true
  } else if (props.drawerOpen) {
    engine.pause()
    pausedByDrawer = true
  }
  showHudToast(`第 ${ev.level} 关 · ${ev.timedOut ? '超时进入，不计完成关数' : '出发'}`)
}
function onMatchDone() {
  if (!engine) return
  pendingAction = null
  clearAutoTimer()
  closeQuiz()
  levelDoneInfo.value = null
  status.value = 'finished'
  engine.finishMatch()
  showHudToast('已完成全部关卡，等待其他玩家…')
}
function onPlayerEliminated(payload) {
  if (payload?.playerId === props.selfId) {
    if (status.value !== 'eliminated') {
      status.value = 'eliminated'
      engine?.spectate()
    }
  } else if (payload?.nickname) {
    showHudToast(`${payload.nickname} 被淘汰`)
  }
}
function onSnapshot(snap) {
  if (!engine || !snap) return
  ranking.value = Array.isArray(snap.ranking) ? snap.ranking : []
  engine.setGhosts((snap.players || []).map((p) => ({
    id: p.id,
    nickname: p.nickname,
    character: p.character,
    level: p.level,
    distance: p.distance,
    gravity: p.gravity,
    eliminated: p.eliminated || p.dnf,
    finished: p.finished
  })))
  const me = ranking.value.find((r) => r.id === props.selfId)
  if (me) engine.setRank(me.rank)
  const self = (snap.players || []).find((p) => p.id === props.selfId)
  if (self) {
    if (self.lives != null) lives.value = self.lives
    if (Number.isFinite(self.score)) score.value = self.score
  }
}
function onPlayerWarn(payload) {
  if (payload?.text) toast(payload.text, 'warn')
}

// ---------- 关卡完成 / 单机结算 ----------
function handleLevelDone(info) {
  levelDoneInfo.value = info
  if (practiceDone) return
  if (isOnline.value) {
    status.value = 'level-wait'
    if (!emitOnline('player:levelDone', { level: info.level, timedOut: info.timedOut, elapsed: info.elapsed })) {
      showHudToast('连接断开，重连后会恢复关卡状态')
    }
    return
  }
  localStats.finishedLevels += info.timedOut ? 0 : 1
  localStats.totalTime += Number(info.elapsed) || 0
  if (info.timedOut) localStats.timedOut += 1
  levelTotal.value = Number(practiceStore.values.levelsPerMatch) || levelTotal.value
  status.value = 'level-wait'
  if (info.level >= levelTotal.value) {
    clearTimeout(finishTimer)
    finishTimer = setTimeout(() => finishPractice(), 1600)
    return
  }
  clearTimeout(levelTimer)
  levelTimer = setTimeout(() => {
    if (disposed || practiceDone || !engine) return
    const next = info.level + 1
    levelDoneInfo.value = null
    status.value = 'running'
    engine.startLevel(next, {
      seed: practiceSeed,
      config: { ...practiceStore.values, skillTypes: [...practiceStore.values.skillTypes] },
      distance: 0,
      shield: 0,
      timeLeft: null,
      totalLevels: levelTotal.value,
      gravity: 'top'
    })
    showHudToast(`第 ${next} 关 · 出发`)
  }, 1600)
}
function finishPractice() {
  if (practiceDone) return
  practiceDone = true
  clearInterval(botTimer)
  botTimer = null
  clearTimeout(levelTimer)
  clearTimeout(finishTimer)
  clearAutoTimer()
  clearTimeout(localQuestionTimer)
  status.value = practiceEliminated ? 'eliminated' : 'finished'

  const chips = engine?.totalChips || hud.totalChips || 0
  const currentLevelTime = practiceEliminated ? Number(engine?.levelTime) || 0 : 0
  const selfRow = {
    id: PRACTICE_SELF_ID,
    isSelf: true,
    nickname: props.profile.nickname || '玩家',
    character: props.profile.character,
    finishedLevels: localStats.finishedLevels,
    levelReached: practiceEliminated ? (engine?.level || hud.level) : levelTotal.value,
    level: engine?.level || 1,
    distance: engine?.distance || 0,
    totalTime: Math.round((localStats.totalTime + currentLevelTime) * 1000),
    chips,
    correct: localStats.correct,
    wrong: localStats.wrong,
    score: score.value,
    status: practiceEliminated ? 'eliminated' : 'finished',
    connected: true
  }
  const results = rankParticipants([
    selfRow,
    ...bots.map((bot) => botRow(bot, true))
  ])
  const me = results.find((r) => r.isSelf)
  if (me) engine?.setRank(me.rank)

  emit('finished', {
    practice: true,
    results,
    selfId: PRACTICE_SELF_ID,
    botCount: bots.length,
    botDifficulty: botDifficultyUsed.value,
    levelsPerMatch: levelTotal.value,
    customRules: practiceCustomized(),
    spec: { title: props.practiceTitle || '本地题库', preset: 'practice', count: props.specPool.length },
    wrongs: wrongs.value.slice(0, 12),
    stats: { ...localStats, chips }
  })
}

// ---------- 暂停 / 退出 ----------
function askExit() {
  exitOpen.value = true
  if (engine?.state === 'running') {
    engine.pause()
    pausedByExit = true
  }
}
function cancelExit() {
  exitOpen.value = false
  if (pausedByExit && engine?.state === 'paused') engine.resume()
  pausedByExit = false
}
function confirmExit() {
  exitOpen.value = false
  pausedByExit = false
  emit('exit', { dnf: isOnline.value })
}
watch(
  () => props.drawerOpen,
  (open) => {
    if (!engine) return
    if (open) {
      if (engine.state === 'running') {
        engine.pause()
        pausedByDrawer = true
      }
    } else if (pausedByDrawer && engine.state === 'paused') {
      engine.resume()
      pausedByDrawer = false
    }
  }
)
watch(
  () => props.connected,
  (v) => {
    if (!isOnline.value || !engine) return
    if (!v) {
      showHudToast('网络断开，正在自动重连…')
      if (engine.state === 'running') {
        engine.pause()
        pausedByNetwork = true
      }
    } else if (pausedByNetwork && engine.state === 'paused') {
      engine.resume()
      pausedByNetwork = false
    }
  }
)
watch(
  () => props.room?.version,
  () => {
    if (!isOnline.value || !engine || !props.room?.config) return
    engine.setConfig(props.room.config)
  }
)

function attachSocket() {
  if (!isOnline.value || !props.socket) return
  props.socket.on('quiz:ask', onQuizAsk)
  props.socket.on('quiz:result', onQuizResult)
  props.socket.on('player:levelAdvanced', onLevelAdvanced)
  props.socket.on('player:matchDone', onMatchDone)
  props.socket.on('player:eliminated', onPlayerEliminated)
  props.socket.on('player:warn', onPlayerWarn)
  props.socket.on('match:snapshot', onSnapshot)
}
function detachSocket() {
  if (!props.socket) return
  props.socket.off('quiz:ask', onQuizAsk)
  props.socket.off('quiz:result', onQuizResult)
  props.socket.off('player:levelAdvanced', onLevelAdvanced)
  props.socket.off('player:matchDone', onMatchDone)
  props.socket.off('player:eliminated', onPlayerEliminated)
  props.socket.off('player:warn', onPlayerWarn)
  props.socket.off('match:snapshot', onSnapshot)
}

onMounted(() => {
  initGame()
  window.addEventListener('keydown', onKeydown)
  attachSocket()
  stateTimer = setInterval(reportState, 100)
  pingTimer = setInterval(sendPing, 5000)
  sendPing()
})

onBeforeUnmount(() => {
  disposed = true
  detachSocket()
  window.removeEventListener('keydown', onKeydown)
  if (window.__runner === engine) delete window.__runner
  clearInterval(stateTimer)
  clearInterval(pingTimer)
  clearInterval(botTimer)
  clearTimeout(autoTimer)
  clearTimeout(localQuestionTimer)
  clearTimeout(levelTimer)
  clearTimeout(finishTimer)
  clearTimeout(deathRetryTimer)
  clearTimeout(hubTimer)
  engine?.dispose()
  engine = null
})
</script>

<template>
  <div class="game-shell">
    <div ref="canvasRef" class="game-canvas" @pointerdown="onCanvasPointer"></div>

    <div class="game-hud">
      <div class="hud-top">
        <div class="hud-left">
          <div class="hud-strip">
            <span v-if="lives === '∞'" class="hud-hearts">∞ 无限生命</span>
            <span v-else class="hud-hearts">
              <span v-for="(full, i) in lifeSlots" :key="i" :class="{ empty: !full }">♥</span>
            </span>
            <span class="hud-level">第 {{ hud.level }}/{{ hud.totalLevels }} 关</span>
            <span class="rn-tiny rn-muted hud-theme">{{ hud.theme }}</span>
            <span v-if="hud.gate" class="rn-chip amber" style="font-size: 9px; padding: 0 6px">终点知识门</span>
          </div>
          <div class="hud-strip">
            <span class="rn-tiny rn-muted hud-timer-label">计时</span>
            <span class="hud-timer" :class="{ danger: hud.limit > 0 && hud.remain <= 10 }">{{ timerText }}</span>
            <div class="hud-progress-wrap">
              <div class="hud-progress" :style="{ width: (hud.progress * 100).toFixed(1) + '%' }"></div>
            </div>
            <span class="rn-tiny rn-muted hud-distance">{{ hud.distance }} / {{ hud.length }} m</span>
          </div>
          <div v-if="skillBadges.length" class="hud-skills">
            <span v-for="s in skillBadges" :key="s.key" class="hud-skill">{{ s.label }} {{ Math.ceil(s.value) }}s</span>
          </div>
        </div>

        <div class="hud-right">
          <div class="hud-actions">
            <button class="hud-icon-btn" type="button" @click="emit('open-settings', 'settings')">设置 <span class="kbd">Esc</span></button>
            <button v-if="!isOnline" class="hud-icon-btn" type="button" @click="togglePause">
              {{ hud.state === 'paused' ? '继续' : '暂停' }} <span class="kbd">{{ hintPause }}</span>
            </button>
            <button class="hud-icon-btn" type="button" @click="askExit">退出</button>
          </div>
          <div class="hud-strip">
            <span class="hud-stat hud-stat-rank"><span>排名</span>{{ showRanking ? '#' + hud.rank : '练习' }}</span>
            <span class="hud-stat hud-stat-score"><span>分数</span>{{ score }}</span>
            <span class="hud-stat hud-stat-ping">
              <span>{{ isOnline ? '延迟' : (activeBots ? '对手' : '模式') }}</span>
              {{ isOnline ? hud.ping + 'ms' : (activeBots ? activeBots + ' 人机' : '本地') }}
            </span>
          </div>
          <div class="hud-strip hud-chips">
            <span class="hud-stat"><span>芯片</span>{{ hud.totalChips }}</span>
            <span class="hud-ghost-note rn-tiny">
              {{ isOnline ? '同关幽灵 · 100ms 插值' : (activeBots ? '人机同场 · 答题时暂停' : '支持代码题 · 本地判分') }}
            </span>
          </div>
          <div v-if="showRanking && rankTop.length" class="hud-strip game-rank">
            <div v-for="r in rankTop" :key="r.id" class="game-rank-row" :class="{ self: isSelfRow(r) }">
              <b>{{ r.rank }}</b>
              <span>{{ r.nickname }}</span>
              <em>{{ r.finishedLevels }}关</em>
            </div>
          </div>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="hud-key">
          <span class="kbd">{{ hintFlip }}</span> 翻转重力
          <span class="kbd">{{ hintCustom }}</span> {{ isOnline ? '自定义' : '单机规则' }}
          <span class="hud-ghost-note">点击画面 / 触屏按钮也可翻转</span>
        </div>
        <div class="hud-key">
          <span>
            {{ isOnline
              ? '服务端权威判分 · 20Hz 快照'
              : (activeBots ? `${botModeText} · 答题 / 暂停时人机一起停下` : '单机模式 · 死亡答题 · 错题本自动记录') }}
          </span>
        </div>
      </div>
    </div>

    <button class="mobile-flip" type="button" @pointerdown.stop.prevent="tryFlip">翻转</button>

    <QuizOverlay
      :open="!!quiz"
      :quiz="quiz"
      :result="quizResult"
      :submitting="quizSubmitting"
      :connected="connected"
      :auto-close="quizAutoClose"
      :mode="mode"
      @submit="onQuizSubmit"
      @continue="continueQuiz"
    />

    <div v-if="waitingCard === 'dead' && !drawerOpen" class="game-mask">
      <div class="status-card">
        <p class="rn-kicker">生命受到威胁</p>
        <h3>正在准备一道题…</h3>
        <p class="rn-small rn-muted">答对可以回到最近检查点复活；答错会扣一条命。</p>
        <span class="status-spinner"></span>
      </div>
    </div>

    <div v-else-if="waitingCard === 'gate' && !drawerOpen" class="game-mask">
      <div class="status-card">
        <p class="rn-kicker">KNOWLEDGE GATE / 终点</p>
        <h3>知识门正在出题</h3>
        <p class="rn-small rn-muted">答对通过并 +50 分；答错不扣命，5 秒后会自动换一道题重试。</p>
        <span class="status-spinner"></span>
      </div>
    </div>

    <div v-else-if="waitingCard === 'level' && levelDoneInfo && !drawerOpen" class="game-mask">
      <div class="status-card level-card">
        <p class="rn-kicker">LEVEL {{ levelDoneInfo.level }} COMPLETE</p>
        <h3>第 {{ levelDoneInfo.level }} 关完成</h3>
        <p class="rn-small" :class="levelDoneInfo.timedOut ? 'red' : 'green'">
          {{ levelDoneInfo.timedOut ? '超时完成，不计完成关数' : '完成 +1 关' }}
        </p>
        <p class="rn-small rn-muted">
          用时 {{ levelDoneInfo.elapsed.toFixed(1) }} 秒 · 本关芯片 {{ levelDoneInfo.chips }} 枚
        </p>
        <p class="rn-tiny rn-muted">
          {{ isOnline ? '等待服务端确认下一关…' : levelDoneInfo.level >= levelTotal ? '正在汇总本组成绩…' : '正在生成下一关赛道…' }}
        </p>
        <span class="status-spinner"></span>
      </div>
    </div>

    <div v-else-if="waitingCard === 'eliminated' && !drawerOpen" class="game-mask">
      <div class="status-card">
        <p class="rn-kicker">SPECTATOR MODE</p>
        <h3>{{ isOnline ? '本局已淘汰，转为观战' : '生命耗尽' }}</h3>
        <p class="rn-small rn-muted">
          {{ isOnline ? '其他玩家继续跑，本局全部结束后自动结算。' : '本组练习结束，正在汇总错题与成绩。' }}
        </p>
        <div v-if="ranking.length" class="mini-rank">
          <div v-for="r in ranking.slice(0, 5)" :key="r.id" class="mini-rank-row" :class="{ self: isSelfRow(r) }">
            <b>{{ r.rank }}</b><span>{{ r.nickname }}</span><em>{{ r.finishedLevels }}关</em>
          </div>
        </div>
        <span class="status-spinner"></span>
      </div>
    </div>

    <div v-else-if="waitingCard === 'finished' && !drawerOpen" class="game-mask">
      <div class="status-card">
        <p class="rn-kicker">ALL LEVELS CLEARED</p>
        <h3>全部关卡完成</h3>
        <p class="rn-small rn-muted">{{ isOnline ? '等待其他玩家完成，随后自动进入结算。' : '正在汇总本组成绩…' }}</p>
        <div v-if="ranking.length" class="mini-rank">
          <div v-for="r in ranking.slice(0, 5)" :key="r.id" class="mini-rank-row" :class="{ self: isSelfRow(r) }">
            <b>{{ r.rank }}</b><span>{{ r.nickname }}</span><em>{{ r.finishedLevels }}关</em>
          </div>
        </div>
        <span class="status-spinner"></span>
      </div>
    </div>

    <div v-if="hud.state === 'paused' && !drawerOpen && !waitingCard && !quiz" class="game-mask">
      <div class="status-card">
        <p class="rn-kicker">PAUSED</p>
        <h3>练习已暂停</h3>
        <p class="rn-small rn-muted">单机练习中计时、移动与人机都会冻结；继续后从原位置出发。</p>
        <div class="status-actions">
          <button class="rn-btn primary" type="button" @click="togglePause">继续</button>
          <button class="rn-btn ghost" type="button" @click="emit('open-settings', 'settings')">设置</button>
          <button class="rn-btn danger" type="button" @click="askExit">退出</button>
        </div>
      </div>
    </div>

    <div v-if="isOnline && !connected" class="game-mask net-mask">
      <div class="status-card">
        <p class="rn-kicker">RECONNECTING</p>
        <h3>网络断开，正在自动重连</h3>
        <p class="rn-small rn-muted">本机跑动已暂停。30 秒内回到房间会从服务端进度恢复；超时按 DNF 记录。</p>
        <span class="status-spinner"></span>
      </div>
    </div>

    <Transition name="hud-fade">
      <div v-if="hubMessage" :key="hubMessage.id" class="hud-toast">{{ hubMessage.text }}</div>
    </Transition>

    <ConfirmDialog
      :open="exitOpen"
      title="退出本局"
      :message="isOnline ? '退出将按 DNF 记录并离开房间，已答错的题目仍保留在本机错题本。确定退出吗？' : '退出后本局进度不会保存；已记录的错题仍保留在本机错题本。'"
      confirm-text="退出本局"
      cancel-text="继续跑"
      danger
      @confirm="confirmExit"
      @cancel="cancelExit"
    />
  </div>
</template>

<style scoped>
.game-rank {
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
  padding: 7px 9px;
  min-width: 172px;
}
.game-rank-row {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  gap: 6px;
  font-size: 10.5px;
  color: var(--text-dim);
  line-height: 1.5;
}
.game-rank-row b { font-family: var(--mono); color: var(--amber); font-weight: 500; }
.game-rank-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.game-rank-row em { font-style: normal; font-family: var(--mono); }
.game-rank-row.self { color: var(--cyan); }
.game-rank-row.self b { color: var(--cyan); }

.game-mask {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(3, 9, 18, 0.55);
  backdrop-filter: blur(4px);
}
.net-mask { z-index: 7; }
.status-card {
  width: min(420px, 92vw);
  padding: 24px 26px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: linear-gradient(170deg, rgba(13, 31, 52, 0.97), rgba(6, 16, 28, 0.98));
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
  text-align: center;
}
.status-card h3 { margin: 6px 0 10px; font-size: 21px; color: var(--cream); letter-spacing: 0.06em; }
.status-card p { margin: 4px 0; }
.level-card h3 { color: var(--green); }
.status-spinner {
  display: inline-block;
  width: 22px;
  height: 22px;
  margin-top: 16px;
  border-radius: 50%;
  border: 2px solid rgba(87, 242, 255, 0.18);
  border-top-color: var(--cyan);
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.status-actions { display: flex; gap: 8px; justify-content: center; margin-top: 18px; flex-wrap: wrap; }
.mini-rank {
  margin: 14px auto 0;
  width: min(280px, 100%);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.mini-rank-row {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  gap: 8px;
  padding: 5px 9px;
  border-radius: 7px;
  background: rgba(87, 242, 255, 0.05);
  font-size: 11.5px;
  color: var(--text-dim);
  text-align: left;
}
.mini-rank-row b { color: var(--amber); font-family: var(--mono); font-weight: 500; }
.mini-rank-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-rank-row em { font-style: normal; font-family: var(--mono); }
.mini-rank-row.self { background: rgba(87, 242, 255, 0.12); color: var(--cyan); }
.mini-rank-row.self b { color: var(--cyan); }

.mobile-flip {
  display: none;
  position: absolute;
  right: 20px;
  bottom: calc(74px + env(safe-area-inset-bottom));
  z-index: 4;
  width: 86px;
  height: 86px;
  border-radius: 50%;
  border: 1px solid rgba(87, 242, 255, 0.55);
  background: radial-gradient(circle at 35% 30%, rgba(87, 242, 255, 0.28), rgba(4, 14, 26, 0.86));
  color: #d9fbff;
  font: inherit;
  font-size: 15px;
  letter-spacing: 0.1em;
  box-shadow: 0 0 24px rgba(87, 242, 255, 0.25);
  pointer-events: auto;
}
.mobile-flip:active { transform: scale(0.95); }
.hud-fade-enter-active, .hud-fade-leave-active { transition: opacity 0.2s; }
.hud-fade-enter-from, .hud-fade-leave-to { opacity: 0; }

@media (pointer: coarse), (max-width: 760px) {
  .mobile-flip { display: inline-flex; align-items: center; justify-content: center; }
  .hud-strip { padding: 4px 7px; font-size: 10px; gap: 5px; }
  .hud-left { min-width: 0; max-width: 64%; }
  .hud-right { min-width: 0; max-width: 35%; }
  .hud-bottom { display: none; }
  .hud-top { gap: 6px; }
  .hud-hearts { font-size: 13px; letter-spacing: 1px; }
  .hud-level { font-size: 10px; }
  .hud-timer { font-size: 15px; min-width: 40px; }
  .hud-progress-wrap { width: min(110px, 22vw); flex: none; }
  .hud-distance { font-size: 9.5px; }
  .hud-theme, .hud-timer-label, .hud-chips, .hud-stat-ping { display: none; }
  .hud-actions { gap: 4px; }
  .hud-icon-btn { min-width: 0; padding: 3px 6px; font-size: 10px; }
  .hud-icon-btn .kbd { display: none; }
  .hud-stat { font-size: 10.5px; }
  .hud-stat span { font-size: 9px; margin-right: 2px; }
  .game-rank { display: none; }
  .hud-ghost-note { display: none; }
}
</style>