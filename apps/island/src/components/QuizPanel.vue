<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import QuestionRenderer from '@plane/components/QuestionRenderer.vue'
import { gradeQuestion } from '@plane/quiz/grade.js'
import { TYPE_LABEL } from '@plane/quiz/schema.js'

const props = defineProps({
  question: { type: Object, required: true },
  kind: { type: String, default: 'book' },
  phase: { type: Number, default: 0 },
  bossMax: { type: Number, default: 3 },
  timeLimit: { type: Number, default: 20 },
  paused: { type: Boolean, default: false }
})
const emit = defineEmits(['submit', 'continue'])

const response = ref(props.question.type === 'fill' ? (props.question.blanks || []).map(() => '') : '')
const draftCode = ref(props.question.starter || props.question.codeBlock || '')
const reveal = ref(false)
const result = ref(null)
const timedOut = ref(false)
const remain = ref(props.timeLimit || 0)
let timer = 0
let last = 0

const kindMeta = computed(() => {
  if (props.kind === 'boss') return { label: 'BOSS 挑战', sub: `护盾 ${props.phase + 1} / ${props.bossMax}`, tone: 'boss' }
  if (props.kind === 'gate') return { label: '终点知识门', sub: '答对开启星门', tone: 'gate' }
  if (props.kind === 'enemy') return { label: '答题怪物', sub: '答对让它消失', tone: 'enemy' }
  return { label: '书页挑战', sub: '答对变成落脚平台', tone: 'book' }
})
const timerPct = computed(() => (props.timeLimit ? Math.max(0, Math.min(100, (remain.value / props.timeLimit) * 100)) : 100))
const progressHint = computed(() => {
  if (props.kind === 'boss') return `${props.phase + 1} / ${props.bossMax}`
  return props.question.module ? '知识球答题' : ''
})

function stopTimer() {
  if (timer) clearInterval(timer)
  timer = 0
}
function startTimer() {
  stopTimer()
  if (!props.timeLimit || reveal.value) return
  last = performance.now()
  timer = setInterval(() => {
    const now = performance.now()
    if (props.paused) {
      last = now
      return
    }
    remain.value = Math.max(0, remain.value - (now - last) / 1000)
    last = now
    if (remain.value <= 0) {
      stopTimer()
      submit(true)
    }
  }, 100)
}
function submit(auto = false) {
  if (reveal.value) return
  if (auto) timedOut.value = true
  stopTimer()
  const value = response.value
  const grade = gradeQuestion(props.question, value)
  result.value = grade
  reveal.value = true
  emit('submit', { correct: !!grade.correct, response: value, timedOut: !!auto })
}
function next() {
  emit('continue')
}
function onKeydown(e) {
  if (reveal.value) {
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault()
      next()
    }
    return
  }
  const tag = e.target?.tagName
  if (e.key === 'Enter') {
    if (tag === 'TEXTAREA') {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        submit(false)
      }
      return
    }
    if (tag === 'INPUT' || tag === 'SELECT') {
      e.preventDefault()
      submit(false)
      return
    }
    if (tag === 'BUTTON') return
    e.preventDefault()
    submit(false)
  }
}
watch(
  () => props.paused,
  () => { last = performance.now() }
)
onMounted(startTimer)
onBeforeUnmount(stopTimer)
</script>

<template>
  <section class="quiz-layer" @keydown="onKeydown">
    <div class="quiz-sheet" :class="{ 'is-boss': kind === 'boss' }">
      <header class="quiz-head">
        <div class="quiz-head-left">
          <span class="kind-pill" :class="kind">{{ kindMeta.label }}</span>
          <span class="quiz-sub">{{ kindMeta.sub }}</span>
          <span class="quiz-module">{{ progressHint }}</span>
        </div>
        <div class="quiz-timer" :class="{ danger: timerPct < 25, off: !timeLimit }">
          <span class="timer-num">{{ timeLimit ? Math.ceil(remain) : '∞' }}</span>
          <span class="timer-unit">{{ timeLimit ? 's' : '' }}</span>
          <div v-if="timeLimit" class="timer-bar"><i :style="{ width: timerPct + '%' }"></i></div>
        </div>
        <div class="quiz-meta-right">
          <span class="type-chip">{{ TYPE_LABEL[question.type] }}题</span>
        </div>
      </header>

      <div class="quiz-body island-scroll">
        <QuestionRenderer
          v-model="response"
          v-model:draft-code="draftCode"
          :question="question"
          :reveal="reveal"
          :disabled="reveal"
          :show-meta="false"
          compact
        />
      </div>

      <footer class="quiz-foot">
        <template v-if="!reveal">
          <p class="quiz-hint">
            {{ question.type === 'code' ? '先运行代码，再把输出提交；' : '' }}提交后立即判分，答错扣 1 颗心
            <template v-if="kind === 'book'">并回到检查点</template>
            <template v-else-if="kind === 'boss'">，Boss 会反击</template>
            <template v-else>，可原地重试</template>。
          </p>
          <button class="island-btn primary submit-btn" type="button" @click="submit(false)">提交答案</button>
        </template>
        <template v-else>
          <div class="verdict" :class="result?.correct ? 'ok' : 'bad'">
            <b>{{ result?.correct ? '答对了' : timedOut ? '时间到，判为答错' : '答错了' }}</b>
            <span v-if="result?.correct">获得 100 分，生命 +1</span>
            <span v-else>
              <template v-if="kind === 'boss'">护盾未破，Boss 反击</template>
              <template v-else-if="kind === 'book'">回到最近检查点，可再次挑战</template>
              <template v-else>原地重试，换一道题</template>
            </span>
          </div>
          <button class="island-btn primary submit-btn" type="button" @click="next">继续冒险 <span class="kbd-hint">Enter</span></button>
        </template>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.quiz-layer {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 900;
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.quiz-sheet {
  pointer-events: auto;
  width: min(1020px, 100%);
  height: min(46vh, 540px);
  min-height: 300px;
  display: flex;
  flex-direction: column;
  background:
    linear-gradient(165deg, rgba(10, 25, 42, 0.985), rgba(4, 11, 21, 0.995));
  border: 1px solid rgba(87, 242, 255, 0.32);
  border-bottom: none;
  border-radius: 18px 18px 0 0;
  box-shadow: 0 -18px 70px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(87, 242, 255, 0.05) inset;
  animation: sheetIn 0.28s ease;
  clip-path: polygon(14px 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%, 0 14px);
}
.quiz-sheet.is-boss { border-color: rgba(255, 62, 99, 0.45); box-shadow: 0 -18px 80px rgba(255, 62, 99, 0.16), 0 0 0 1px rgba(255, 62, 99, 0.06) inset; }
.quiz-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px 9px;
  border-bottom: 1px solid rgba(87, 242, 255, 0.1);
}
.quiz-head-left { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; flex: 1; }
.kind-pill {
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid rgba(87, 242, 255, 0.35);
  color: #57f2ff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.kind-pill.book { border-color: rgba(255, 184, 77, 0.45); color: #ffcf87; }
.kind-pill.gate { border-color: rgba(157, 255, 106, 0.45); color: #c4ffa1; }
.kind-pill.boss { border-color: rgba(255, 62, 99, 0.55); color: #ff9aac; background: rgba(255, 62, 99, 0.08); }
.kind-pill.enemy { border-color: rgba(255, 184, 77, 0.55); color: #ffd166; background: rgba(255, 184, 77, 0.08); }
.quiz-sub { font-size: 10.5px; color: #7f9ab5; }
.quiz-module { font-family: var(--mono); font-size: 9.5px; color: #4f6b85; }
.quiz-timer { display: flex; align-items: baseline; gap: 2px; min-width: 74px; position: relative; padding-bottom: 8px; }
.timer-num { font-family: var(--mono); font-size: 20px; color: #57f2ff; font-variant-numeric: tabular-nums; }
.timer-unit { font-family: var(--mono); font-size: 10px; color: #55708a; }
.quiz-timer.danger .timer-num { color: #ff3e63; animation: blink 0.7s infinite; }
.quiz-timer.off .timer-num { font-size: 18px; color: #7f9ab5; }
.timer-bar { position: absolute; left: 0; right: 8px; bottom: 2px; height: 3px; border-radius: 2px; background: rgba(87, 242, 255, 0.14); overflow: hidden; }
.timer-bar i { display: block; height: 100%; background: linear-gradient(90deg, #57f2ff, #9dff6a); transition: width 0.1s linear; }
.quiz-timer.danger .timer-bar i { background: #ff3e63; }
.type-chip { font-size: 9.5px; color: #8fa8bd; border: 1px solid rgba(125, 149, 169, 0.25); padding: 2px 7px; border-radius: 999px; }
.quiz-body { flex: 1; overflow: auto; padding: 10px 20px 6px; min-height: 0; }
.quiz-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 20px max(12px, env(safe-area-inset-bottom));
  border-top: 1px solid rgba(87, 242, 255, 0.09);
  background: rgba(3, 9, 18, 0.4);
  flex-wrap: wrap;
}
.quiz-hint { margin: 0; font-size: 10.5px; line-height: 1.65; color: #64809a; flex: 1; min-width: 180px; }
.submit-btn { padding: 9px 22px; font-size: 13px; }
.kbd-hint { font-family: var(--mono); font-size: 9px; border: 1px solid rgba(32, 19, 5, 0.25); border-radius: 4px; padding: 1px 5px; }
.verdict { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 180px; }
.verdict b { font-size: 13.5px; }
.verdict span { font-size: 10.5px; color: #7f9ab5; }
.verdict.ok b { color: #9dff6a; }
.verdict.bad b { color: #ff6a86; }
@keyframes sheetIn { from { transform: translateY(22px); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes blink { 50% { opacity: 0.5; } }
@media (max-width: 720px) {
  .quiz-sheet { height: 48vh; min-height: 290px; border-radius: 14px 14px 0 0; }
  .quiz-head { padding: 9px 12px 7px; gap: 8px; }
  .quiz-body { padding: 6px 12px 4px; }
  .quiz-foot { padding: 8px 12px max(10px, env(safe-area-inset-bottom)); gap: 8px; }
  .quiz-hint { font-size: 9.5px; }
  .submit-btn { flex: 1; }
  .quiz-module { display: none; }
}
</style>
