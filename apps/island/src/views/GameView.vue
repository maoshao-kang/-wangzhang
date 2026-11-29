<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ConfirmDialog from '@plane/components/ConfirmDialog.vue'
import { useBank } from '@plane/stores/questionBank.js'
import { resolveSpec, shuffle } from '@plane/quiz/spec.js'
import { recordAnswer } from '@plane/stores/progress.js'
import { toast } from '@plane/ui/toast.js'
import { hintOf } from '@plane/settings/keybindings.js'
import QuizPanel from '../components/QuizPanel.vue'
import { IslandGame } from '../game/IslandGame.js'
import { getBackground } from '../stores/backgrounds.js'
import { recordLevelResult, profile } from '../stores/island.js'
import { levelWidth } from '../game/levels.js'
import { playSfx } from '../game/sound.js'

const props = defineProps({
  level: { type: Object, required: true },
  settings: { type: Object, default: () => ({}) },
  bindings: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['exit', 'restart', 'next', 'open-settings', 'edit'])

const { allQuestions } = useBank()
const stage = ref(null)
const loading = ref(true)
const snapshot = ref(null)
const countdown = ref('3')
const paused = ref(false)
const fail = ref(null)
const clear = ref(null)
const quiz = ref(null)
const quitDialog = ref(false)
const settingsOpenLocal = ref(false)
const bossMax = Number(props.level?.boss?.phases) || 3

let game = null
let bgUrl = ''
let objectUrl = ''
let unmounted = false
let pools = {}
let answerCursor = {}
let lastQuestionId = ''
let countdownTimer = 0
let quitWasRunning = false
let wasRunningBeforeSettings = false

const totalWidth = computed(() => levelWidth(props.level))
const checkpoints = computed(() => props.level.checkpoints || [])
const timerLimit = computed(() => {
  if (props.settings.questionTimer === false) return 0
  const type = quiz.value?.question?.type || 'choice'
  const key = type === 'fill' ? 'questionTimeFill' : type === 'short' ? 'questionTimeShort' : 'questionTimeChoice'
  return Math.max(0, Number(props.settings[key]) || 20)
})
const elapsed = computed(() => snapshot.value?.time || 0)
const overPar = computed(() => elapsed.value > (props.level.parTime || 999))
const interactText = computed(() => hintOf(props.bindings, 'interact', 'E'))
const infiniteHp = computed(() => props.settings.infiniteHp === true)
const hearts = computed(() => {
  const max = Math.max(1, snapshot.value?.maxHp || 3)
  const hp = snapshot.value?.hp || 0
  return Array.from({ length: max }, (_, i) => i < hp)
})
const bossVisible = computed(() => !!props.level.boss && props.settings.bossEnabled !== false && !!snapshot.value)
const mobileVisible = computed(() => (
  !!snapshot.value &&
  snapshot.value.state === 'running' &&
  !quiz.value && !paused.value && !fail.value && !clear.value
))

function buildPools() {
  pools = {}
  answerCursor = {}
  for (const t of props.level.questionTriggers || []) {
    const cfg = t.questionConfig || {}
    const types = (cfg.questionType || ['choice', 'fill', 'short', 'code']).filter((x) =>
      ['choice', 'fill', 'short', 'code'].includes(x)
    )
    const fixedIds = Array.isArray(cfg.customQuestionList) ? cfg.customQuestionList.map(String) : []
    let res = resolveSpec(
      {
        scope: cfg.scope || { modules: [], points: [] },
        types,
        count: 12,
        target: 'practice',
        order: fixedIds.length ? 'fixed' : 'random',
        questionIds: fixedIds
      },
      allQuestions.value
    )
    if (!res.questions.length) {
      res = resolveSpec({ scope: { modules: [], points: [] }, types, count: 12, target: 'practice' }, allQuestions.value)
    }
    if (!res.questions.length) {
      res = resolveSpec({ scope: { modules: [], points: [] }, types: ['choice', 'fill', 'short'], count: 12 }, allQuestions.value)
    }
    pools[t.triggerId] = { list: res.questions, idx: 0, error: res.error }
  }
}
function takeQuestion(triggerId) {
  const pool = pools[triggerId]
  if (!pool || !pool.list.length) {
    const fallback = resolveSpec({ scope: { modules: [], points: [] }, types: ['choice', 'fill', 'short'], count: 12 }, allQuestions.value)
    if (!fallback.questions.length) return null
    pools[triggerId] = { list: fallback.questions, idx: 0 }
  }
  const p = pools[triggerId]
  if (p.idx >= p.list.length) {
    p.list = shuffle(p.list)
    p.idx = 0
  }
  let q = p.list[p.idx++]
  if (p.list.length > 1 && q.id === lastQuestionId) q = p.list[p.idx++ % p.list.length]
  lastQuestionId = q.id
  return q
}

function onEvent(type, payload) {
  if (type === 'state') {
    snapshot.value = payload
    if (payload.state === 'running') {
      if (fail.value) fail.value = null
      paused.value = false
    }
    return
  }
  if (type === 'countdown') {
    onCountdown(payload?.value || 0)
    return
  }
  if (type === 'question') {
    openQuestion(payload)
    return
  }
  if (type === 'toast') {
    const tone = ['success', 'warn', 'error'].includes(payload?.tone) ? payload.tone : 'info'
    toast(payload?.text || '', tone, 3200)
    return
  }
  if (type === 'failed') {
    fail.value = payload
    quiz.value = null
    paused.value = false
    playSfx('wrong')
    return
  }
  if (type === 'level-clear') {
    onClear(payload)
    return
  }
  if (type === 'pause-request') {
    togglePause()
    return
  }
  if (type === 'custom-request') {
    emit('open-settings', 'custom')
  }
}
function onCountdown(value) {
  clearTimeout(countdownTimer)
  if (value > 0) {
    countdown.value = String(value)
    return
  }
  countdown.value = 'GO'
  countdownTimer = setTimeout(() => {
    if (!unmounted) countdown.value = ''
  }, 700)
}
function openQuestion(payload) {
  const question = takeQuestion(payload.triggerId)
  if (!question) {
    toast('题库中没有可用题目，请先到题库工坊导入', 'error', 4200)
    game?.finishQuestion()
    return
  }
  quiz.value = {
    triggerId: payload.triggerId,
    kind: payload.kind,
    phase: payload.phase || 0,
    question,
    seq: (quiz.value?.seq || 0) + 1
  }
  if (payload.kind === 'boss') playSfx('boss')
  else playSfx('click')
}
function onQuizSubmit(payload) {
  const current = quiz.value
  if (!current || !game) return
  recordAnswer(current.question, payload.response, payload.correct, {
    source: 'island',
    levelId: props.level.levelId,
    triggerId: current.triggerId,
    kind: current.kind,
    phase: current.phase,
    timedOut: payload.timedOut
  })
  const res = game.submitAnswer(payload.correct)
  if (res?.dead) toast('生命耗尽，3 秒后回到检查点', 'warn', 2600)
}
function onQuizContinue() {
  quiz.value = null
  game?.finishQuestion()
}
function onClear(payload) {
  if (clear.value) return
  clear.value = payload
  quiz.value = null
  paused.value = false
  fail.value = null
  recordLevelResult({
    levelId: payload.levelId,
    stars: payload.stars,
    score: payload.score,
    time: payload.time,
    correct: payload.correct,
    total: payload.attempts,
    cleared: !payload.skipped
  })
}
function togglePause() {
  if (!game) return
  if (game.state === 'running') {
    game.pause('menu')
    paused.value = true
    playSfx('click')
  } else if (game.state === 'paused') {
    game.resumeFromMenu(1)
    paused.value = false
  } else if (game.state === 'question' && !quiz.value) {
    toast('先完成当前题目再暂停', 'info')
  }
}
function requestQuit() {
  quitWasRunning = game?.state === 'running'
  if (quitWasRunning) game.pause('quit')
  quitDialog.value = true
}
function cancelQuit() {
  quitDialog.value = false
  if (quitWasRunning && game?.state === 'paused') {
    game.resumeFromMenu(1)
    paused.value = false
  }
  quitWasRunning = false
}
function confirmQuit() {
  quitDialog.value = false
  emit('exit')
}
function skipFail() {
  fail.value = null
  game?.skipLevel()
}
function onPauseKey(e) {
  if (!paused.value) return
  const codes = props.bindings.pause || []
  if (codes.includes(e.code)) {
    e.preventDefault()
    togglePause()
  }
}
function touch(action, value) {
  game?.input.setTouch(action, value)
}
function pauseForSettings() {
  settingsOpenLocal.value = true
  const state = game?.state
  wasRunningBeforeSettings = state === 'running' || state === 'countdown'
  if (wasRunningBeforeSettings) {
    game.pause('settings')
    paused.value = true
  }
  return true
}
function resumeFromSettings() {
  settingsOpenLocal.value = false
  if (wasRunningBeforeSettings && game?.state === 'paused') {
    game.resumeFromMenu(1)
    paused.value = false
  }
  wasRunningBeforeSettings = false
  return true
}
function retryLevel() {
  emit('restart')
}

watch(
  () => props.settings,
  (next) => game?.applySettings({ ...next }),
  { deep: true }
)
watch(
  () => props.bindings,
  (next) => game?.input.setBindings(next),
  { deep: true }
)

onMounted(async () => {
  buildPools()
  try {
    const bg = await getBackground(props.level.levelId)
    if (bg?.blob && !unmounted) {
      bgUrl = URL.createObjectURL(bg.blob)
      objectUrl = bgUrl
    }
  } catch {
    /* 自定义背景失败时使用默认图 */
  }
  await nextTick()
  if (unmounted || !stage.value) return
  game = new IslandGame({
    mount: stage.value,
    level: props.level,
    characterId: profile.character,
    backgroundUrl: bgUrl,
    bindings: props.bindings,
    settings: { ...props.settings },
    onEvent
  })
  game.start()
  loading.value = false
  window.addEventListener('keydown', onPauseKey)
  if (!allQuestions.value.length) toast('题库为空：书页与知识门暂时无法出题', 'warn', 4200)
})

onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(countdownTimer)
  window.removeEventListener('keydown', onPauseKey)
  game?.destroy()
  game = null
  if (objectUrl) URL.revokeObjectURL(objectUrl)
})

defineExpose({ pauseForSettings, resumeFromSettings })
</script>

<template>
  <div class="game-view">
    <div ref="stage" class="island-stage"></div>

    <div v-if="loading" class="loading-mask">
      <div class="loading-card">
        <p class="loading-kicker">BUILDING THE ISLAND</p>
        <b>正在生成{{ level.levelName }}</b>
        <span>加载平台、机关与题库…</span>
        <i class="loading-bar"></i>
      </div>
    </div>

    <header v-if="snapshot && !loading" class="hud-top">
      <div class="hud-left">
        <button class="hud-icon" type="button" title="退出关卡" @click="requestQuit">✕</button>
        <div class="hud-level">
          <small>{{ level.chapter }} · {{ level.levelName }}</small>
          <div class="hud-hearts">
            <template v-if="infiniteHp">
              <span class="inf">∞</span>
            </template>
            <template v-else>
              <i v-for="(on, i) in hearts" :key="i" class="heart" :class="{ off: !on }"></i>
            </template>
          </div>
        </div>
      </div>

      <div class="hud-center">
        <div class="progress-track">
          <i class="progress-fill" :style="{ width: (snapshot.progress * 100) + '%' }"></i>
          <span
            v-for="(cp, i) in checkpoints"
            :key="cp.id || i"
            class="cp-dot"
            :style="{ left: Math.min(98, Math.max(2, (cp.x / totalWidth) * 100)) + '%' }"
            :class="{ passed: snapshot.progress >= cp.x / totalWidth }"
          ></span>
        </div>
        <p class="hud-hint" v-if="snapshot.hint">{{ snapshot.hint }} · <b>{{ interactText }}</b></p>
        <p v-else class="hud-hint dim">知识碎片 {{ snapshot.coins }} · 跳跃收集，每 10 枚回 1 颗心</p>
      </div>

      <div class="hud-right">
        <div class="hud-stat">
          <small>SCORE</small>
          <b>{{ snapshot.score }}</b>
        </div>
        <div class="hud-stat">
          <small>TIME</small>
          <b :class="{ warn: overPar }">{{ elapsed }}<em>s</em></b>
        </div>
        <div class="hud-btns">
          <button class="hud-icon" type="button" title="自定义规则" @click="emit('open-settings', 'custom')">规</button>
          <button class="hud-icon" type="button" title="设置" @click="emit('open-settings', 'av')">设</button>
          <button class="hud-icon" type="button" title="暂停" @click="togglePause">Ⅱ</button>
        </div>
      </div>

      <div v-if="bossVisible" class="boss-bar" :class="{ defeated: snapshot.bossDefeated }">
        <span class="boss-label">错题吞噬者</span>
        <div class="boss-track">
          <i :style="{ width: Math.min(100, (snapshot.bossHits / bossMax) * 100) + '%' }"></i>
        </div>
        <span class="boss-phase">{{ snapshot.bossDefeated ? '已击败' : `护盾 ${snapshot.bossHits} / ${bossMax}` }}</span>
      </div>
    </header>

    <Transition name="pop">
      <div v-if="countdown" class="countdown" :class="{ go: countdown === 'GO' }">
        <span>{{ countdown }}</span>
        <small>{{ countdown === 'GO' ? '开始答题冒险' : '准备' }}</small>
      </div>
    </Transition>

    <div v-if="mobileVisible" class="touch-pad">
      <div class="touch-move">
        <button
          type="button"
          class="touch-btn"
          aria-label="向左"
          @pointerdown.prevent="touch('moveLeft', true)"
          @pointerup.prevent="touch('moveLeft', false)"
          @pointercancel.prevent="touch('moveLeft', false)"
          @pointerleave.prevent="touch('moveLeft', false)"
        >←</button>
        <button
          type="button"
          class="touch-btn"
          aria-label="向右"
          @pointerdown.prevent="touch('moveRight', true)"
          @pointerup.prevent="touch('moveRight', false)"
          @pointercancel.prevent="touch('moveRight', false)"
          @pointerleave.prevent="touch('moveRight', false)"
        >→</button>
      </div>
      <div class="touch-act">
        <button type="button" class="touch-btn small" @pointerdown.prevent="touch('interact', true)" @pointerup.prevent="touch('interact', false)">交互</button>
        <button type="button" class="touch-btn jump" @pointerdown.prevent="touch('jump', true)" @pointerup.prevent="touch('jump', false)" @pointercancel.prevent="touch('jump', false)">跳</button>
      </div>
    </div>

    <QuizPanel
      v-if="quiz"
      :key="quiz.triggerId + '-' + quiz.phase + '-' + quiz.seq"
      :question="quiz.question"
      :kind="quiz.kind"
      :phase="quiz.phase"
      :boss-max="bossMax"
      :time-limit="timerLimit"
      :paused="settingsOpenLocal"
      @submit="onQuizSubmit"
      @continue="onQuizContinue"
    />

    <Transition name="fade">
      <div v-if="paused && !clear" class="pause-layer">
        <div class="pause-card glass">
          <p class="pause-kicker">GAME PAUSED</p>
          <h2>冒险暂停</h2>
          <p class="pause-sub">当前进度已冻结；继续后会有 1 秒倒计时，避免措手不及。</p>
          <div class="pause-actions">
            <button class="island-btn primary" type="button" @click="togglePause">继续闯关</button>
            <button class="island-btn" type="button" @click="retryLevel">重开本关</button>
            <button class="island-btn ghost" type="button" @click="emit('open-settings', 'custom')">自定义规则</button>
            <button class="island-btn ghost" type="button" @click="emit('open-settings', 'av')">音画与键位</button>
            <button class="island-btn danger" type="button" @click="requestQuit">退出关卡</button>
          </div>
          <p class="pause-foot">按 {{ hintOf(bindings, 'pause', 'P') }} 或 Esc 返回设置；答题中的计时会随设置面板暂停。</p>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div v-if="fail" class="fail-layer">
        <div class="fail-card">
          <p class="fail-kicker">LIFE DEPLETED</p>
          <h2>知识护盾耗尽</h2>
          <p>3 秒后会在最近检查点复活，生命回满。连续失败 3 次可以跳过本关。</p>
          <div class="fail-actions">
            <button v-if="fail.canSkip" class="island-btn primary" type="button" @click="skipFail">跳过本关</button>
            <button class="island-btn ghost" type="button" @click="requestQuit">退出关卡</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div v-if="clear" class="clear-layer">
        <div class="clear-card glass">
          <p class="clear-kicker">{{ clear.skipped ? 'LEVEL SKIPPED' : 'ISLAND CLEARED' }}</p>
          <h2>{{ clear.skipped ? '已跳过本关' : '通关！' }} <span>{{ clear.levelName }}</span></h2>
          <div class="star-row" :class="{ skipped: clear.skipped }">
            <i v-for="s in 3" :key="s" :class="{ on: s <= clear.stars }">★</i>
          </div>
          <p class="star-note">
            {{ clear.skipped ? '跳过不计星星与通关记录，可稍后重试。' : clear.stars === 3 ? '题目全部答对，三星通关！' : clear.stars === 2 ? '正确率达到 80%，继续挑战满星。' : '完成关卡，错题已进入错题本。' }}
          </p>
          <div class="clear-stats">
            <div><small>得分</small><b>{{ clear.score }}</b></div>
            <div><small>用时</small><b>{{ clear.time }}<em>s</em></b></div>
            <div><small>正确率</small><b>{{ clear.accuracy }}<em>%</em></b></div>
            <div><small>答对</small><b>{{ clear.correct }}<em>/{{ clear.attempts }}</em></b></div>
          </div>
          <div class="clear-actions">
            <button class="island-btn primary" type="button" @click="emit('next')">下一关</button>
            <button class="island-btn" type="button" @click="retryLevel">再玩一次</button>
            <button class="island-btn ghost" type="button" @click="emit('edit', level.levelId)">编辑本关</button>
            <button class="island-btn ghost" type="button" @click="emit('exit')">返回大厅</button>
          </div>
        </div>
      </div>
    </Transition>

    <ConfirmDialog
      :open="quitDialog"
      title="退出关卡"
      message="退出后本局进度不会保存，已答错的题目仍保留在错题本。确定离开吗？"
      confirm-text="退出"
      cancel-text="继续挑战"
      danger
      @confirm="confirmQuit"
      @cancel="cancelQuit"
    />
  </div>
</template>

<style scoped>
.game-view { position: fixed; inset: 0; overflow: hidden; background: #081525; }
.loading-mask { position: fixed; inset: 0; z-index: 950; display: grid; place-items: center; background: #071321; }
.loading-card { display: flex; flex-direction: column; align-items: center; gap: 6px; color: #9fb9cd; }
.loading-kicker { margin: 0; font-family: var(--mono); font-size: 9px; letter-spacing: 0.22em; color: #55708a; }
.loading-card b { font-size: 18px; color: #eaf7ff; letter-spacing: 0.04em; }
.loading-card span { font-size: 11px; color: #64809a; }
.loading-bar { width: 160px; height: 3px; margin-top: 12px; border-radius: 2px; background: rgba(87, 242, 255, 0.12); overflow: hidden; position: relative; }
.loading-bar::after { content: ''; position: absolute; inset: 0; width: 60%; background: linear-gradient(90deg, transparent, #57f2ff, transparent); animation: load 1.1s infinite; }

.hud-top {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 800;
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 11px 16px 30px;
  background: linear-gradient(180deg, rgba(4, 10, 20, 0.82), rgba(4, 10, 20, 0.32) 62%, transparent);
  pointer-events: none;
}
.hud-top > * { pointer-events: auto; }
.hud-left { display: flex; align-items: center; gap: 9px; flex: none; }
.hud-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  border: 1px solid rgba(87, 242, 255, 0.24);
  background: rgba(6, 16, 30, 0.78);
  color: #bdefff;
  font-size: 13px;
  cursor: pointer;
  display: grid;
  place-items: center;
  backdrop-filter: blur(6px);
}
.hud-icon:hover { border-color: rgba(87, 242, 255, 0.55); background: rgba(87, 242, 255, 0.12); }
.hud-level { display: flex; flex-direction: column; gap: 5px; }
.hud-level small { font-size: 10.5px; color: #a9c1d4; letter-spacing: 0.05em; text-shadow: 0 1px 6px #000; }
.hud-hearts { display: flex; gap: 4px; align-items: center; height: 15px; }
.heart {
  position: relative;
  width: 12px;
  height: 12px;
  transform: rotate(-45deg);
  background: #ff5a73;
  border-radius: 2px;
  box-shadow: 0 0 8px rgba(255, 62, 99, 0.45);
}
.heart::before, .heart::after {
  content: '';
  position: absolute;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: inherit;
}
.heart::before { top: -6px; left: 0; }
.heart::after { top: 0; left: 6px; }
.heart.off { background: rgba(255, 255, 255, 0.14); box-shadow: none; }
.inf { font-family: var(--mono); font-size: 16px; color: #9dff6a; line-height: 1; text-shadow: 0 0 10px rgba(157, 255, 106, 0.5); }
.hud-center { flex: 1; min-width: 120px; display: flex; flex-direction: column; align-items: center; gap: 5px; padding-top: 3px; }
.progress-track {
  position: relative;
  width: min(420px, 100%);
  height: 7px;
  border-radius: 99px;
  background: rgba(6, 16, 30, 0.72);
  border: 1px solid rgba(87, 242, 255, 0.18);
}
.progress-fill { position: absolute; inset: 0 auto 0 0; border-radius: 99px; background: linear-gradient(90deg, #57f2ff, #9dff6a); box-shadow: 0 0 10px rgba(87, 242, 255, 0.5); }
.cp-dot {
  position: absolute;
  top: 50%;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #2d4459;
  transform: translate(-50%, -50%);
  border: 1px solid rgba(255, 255, 255, 0.2);
}
.cp-dot.passed { background: #ffcf87; box-shadow: 0 0 8px rgba(255, 207, 135, 0.7); }
.hud-hint { margin: 0; font-size: 10px; color: #c7dcec; text-shadow: 0 1px 5px #000; text-align: center; }
.hud-hint.dim { color: #7892a8; }
.hud-hint b { color: #ffcf87; font-family: var(--mono); font-size: 10px; border: 1px solid rgba(255, 207, 135, 0.4); border-radius: 4px; padding: 0 4px; }
.hud-right { display: flex; align-items: center; gap: 12px; flex: none; }
.hud-stat { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15; }
.hud-stat small { font-family: var(--mono); font-size: 8px; letter-spacing: 0.16em; color: #64809a; }
.hud-stat b { font-family: var(--mono); font-size: 16px; color: #eaf7ff; }
.hud-stat b em { font-style: normal; font-size: 9px; color: #64809a; }
.hud-stat b.warn { color: #ffb84d; }
.hud-btns { display: flex; gap: 5px; }
.boss-bar {
  position: absolute;
  left: 50%;
  top: 62px;
  transform: translateX(-50%);
  width: min(460px, 72vw);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 62, 99, 0.4);
  background: rgba(16, 6, 14, 0.75);
  backdrop-filter: blur(6px);
}
.boss-bar.defeated { opacity: 0.55; border-color: rgba(157, 255, 106, 0.35); }
.boss-label { font-size: 9.5px; color: #ff9aac; white-space: nowrap; }
.boss-track { flex: 1; height: 5px; border-radius: 99px; background: rgba(255, 62, 99, 0.16); overflow: hidden; }
.boss-track i { display: block; height: 100%; background: linear-gradient(90deg, #ff3e63, #ffb84d); transition: width 0.25s; }
.boss-phase { font-family: var(--mono); font-size: 9px; color: #ffcf87; white-space: nowrap; }

.countdown {
  position: fixed;
  inset: 0;
  z-index: 850;
  display: grid;
  place-content: center;
  justify-items: center;
  pointer-events: none;
  background: radial-gradient(circle at 50% 45%, rgba(87, 242, 255, 0.12), transparent 45%);
}
.countdown span { font-family: var(--mono); font-size: 86px; font-weight: 800; color: #eaf7ff; text-shadow: 0 0 40px rgba(87, 242, 255, 0.6); line-height: 1; }
.countdown small { font-size: 11px; letter-spacing: 0.28em; color: #8fa8bd; margin-top: 10px; }
.countdown.go span { font-size: 58px; color: #9dff6a; text-shadow: 0 0 40px rgba(157, 255, 106, 0.55); }

.pause-layer, .fail-layer, .clear-layer {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 18px;
  background: rgba(2, 7, 14, 0.62);
  backdrop-filter: blur(5px);
}
.pause-card, .clear-card { width: min(520px, 100%); padding: 24px; border-radius: 18px; }
.pause-kicker, .fail-kicker, .clear-kicker { margin: 0; font-family: var(--mono); font-size: 9px; letter-spacing: 0.22em; color: #55708a; }
.pause-card h2, .clear-card h2 { margin: 9px 0 8px; font-size: 25px; color: #eefaff; }
.clear-card h2 span { font-size: 15px; color: #ffcf87; margin-left: 6px; }
.pause-sub, .fail-card p, .star-note { margin: 0; font-size: 11.5px; line-height: 1.8; color: #7f9ab5; }
.pause-actions, .clear-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.pause-actions .island-btn, .clear-actions .island-btn { flex: 1; min-width: 120px; }
.pause-foot { margin: 14px 0 0; font-size: 9.5px; color: #4f6b85; line-height: 1.6; }
.fail-layer { z-index: 1010; background: rgba(20, 4, 9, 0.66); }
.fail-card {
  width: min(460px, 100%);
  padding: 24px;
  border-radius: 18px;
  border: 1px solid rgba(255, 62, 99, 0.35);
  background: linear-gradient(165deg, rgba(30, 9, 16, 0.98), rgba(9, 5, 9, 0.99));
  text-align: center;
}
.fail-card h2 { margin: 9px 0 8px; font-size: 24px; color: #ffb3c0; }
.fail-actions { display: flex; gap: 8px; justify-content: center; margin-top: 16px; flex-wrap: wrap; }
.clear-layer { z-index: 1020; background: rgba(2, 9, 16, 0.72); }
.clear-card { text-align: center; }
.star-row { display: flex; justify-content: center; gap: 12px; margin: 16px 0 8px; }
.star-row i { font-style: normal; font-size: 38px; color: rgba(255, 255, 255, 0.14); transition: color 0.3s; }
.star-row i.on { color: #ffcf87; text-shadow: 0 0 26px rgba(255, 184, 77, 0.6); animation: starIn 0.45s ease both; }
.star-row i.on:nth-child(2) { animation-delay: 0.1s; }
.star-row i.on:nth-child(3) { animation-delay: 0.2s; }
.star-row.skipped i { color: rgba(255, 255, 255, 0.08); text-shadow: none; animation: none; }
.clear-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 18px 0 0; }
.clear-stats div { display: flex; flex-direction: column; gap: 3px; padding: 9px 4px; border-radius: 9px; background: rgba(87, 242, 255, 0.04); border: 1px solid rgba(87, 242, 255, 0.1); }
.clear-stats small { font-size: 9px; color: #64809a; }
.clear-stats b { font-family: var(--mono); font-size: 15px; color: #eaf7ff; }
.clear-stats b em { font-style: normal; font-size: 9px; color: #64809a; }
.clear-actions { justify-content: center; }

.touch-pad {
  position: fixed;
  left: 0;
  right: 0;
  bottom: max(14px, env(safe-area-inset-bottom));
  z-index: 820;
  display: none;
  justify-content: space-between;
  align-items: flex-end;
  padding: 0 16px;
  pointer-events: none;
}
.touch-pad > div { display: flex; gap: 8px; pointer-events: auto; }
.touch-btn {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 1px solid rgba(87, 242, 255, 0.4);
  background: rgba(6, 16, 30, 0.65);
  color: #dff3ff;
  font-size: 22px;
  backdrop-filter: blur(5px);
  touch-action: none;
  user-select: none;
}
.touch-btn:active { background: rgba(87, 242, 255, 0.22); }
.touch-btn.jump { width: 74px; height: 74px; border-color: rgba(255, 184, 77, 0.5); color: #ffcf87; font-size: 18px; }
.touch-btn.small { width: 54px; height: 54px; font-size: 12px; border-color: rgba(157, 255, 106, 0.45); color: #c4ffa1; }

.pop-enter-active, .pop-leave-active { transition: opacity 0.25s ease, transform 0.25s ease; }
.pop-enter-from, .pop-leave-to { opacity: 0; transform: scale(0.92); }
.fade-enter-active, .fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
@keyframes load { from { transform: translateX(-100%); } to { transform: translateX(180%); } }
@keyframes starIn { from { transform: scale(0.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }

@media (hover: none), (max-width: 820px) {
  .touch-pad { display: flex; }
}
@media (max-width: 820px) {
  .hud-top { padding: 8px 10px 26px; gap: 8px; }
  .hud-center { display: none; }
  .hud-level small { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hud-right { gap: 7px; margin-left: auto; }
  .hud-stat { display: none; }
  .hud-stat:first-child { display: flex; }
  .boss-bar { top: 54px; width: min(360px, 92vw); }
  .pause-card, .clear-card { padding: 20px; }
  .clear-stats { grid-template-columns: repeat(2, 1fr); }
  .clear-actions .island-btn { min-width: 45%; }
}
@media (max-width: 520px) {
  .hud-icon { width: 30px; height: 30px; font-size: 12px; }
  .hud-btns .hud-icon:nth-child(2) { display: none; }
  .countdown span { font-size: 68px; }
}
</style>
