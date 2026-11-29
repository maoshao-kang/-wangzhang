<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import QuestionRenderer from '@plane/components/QuestionRenderer.vue'
import { useKeybindings, hintOf } from '@plane/settings/keybindings.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  quiz: { type: Object, default: null },
  result: { type: Object, default: null },
  submitting: { type: Boolean, default: false },
  connected: { type: Boolean, default: true },
  autoClose: { type: Number, default: 0 },
  mode: { type: String, default: 'online' }
})
const emit = defineEmits(['submit', 'continue'])

const { bindings } = useKeybindings('runner')
const cardRef = ref(null)
const value = ref('')
const draftCode = ref('')
const localError = ref('')
const now = ref(Date.now())
let timer = null
let deadline = 0
let total = 0

const question = computed(() => props.quiz?.question || null)
const type = computed(() => question.value?.type || 'choice')
const feedback = computed(() => props.result || null)
const reason = computed(() => props.quiz?.reason || 'death')
const duration = computed(() => Math.max(3, Number(props.quiz?.duration) || 20))

const remain = computed(() => {
  if (feedback.value) return 0
  return Math.max(0, (deadline - now.value) / 1000)
})
const remainText = computed(() => Math.ceil(remain.value))
const percent = computed(() => (total ? Math.max(0, Math.min(1, remain.value / total)) : 0))

const reasonText = computed(() => {
  if (props.mode === 'practice') return reason.value === 'gate' ? '知识门 · 答对通过' : '单机练习 · 答对复活'
  return reason.value === 'gate' ? '知识门 · 答对通过并 +50 分' : '撞到障碍 · 答对回到检查点复活'
})

const heading = computed(() => {
  if (!feedback.value) return ''
  if (feedback.value.correct) return '回答正确'
  return feedback.value.timedOut ? '答题超时' : '回答错误'
})

const submitHint = computed(() => hintOf(bindings, 'submit', '回车'))
const choiceHints = computed(() => ['choice1', 'choice2', 'choice3', 'choice4'].map((a) => hintOf(bindings, a, '—')))

const isEmpty = computed(() => {
  const v = value.value
  if (type.value === 'choice') return !v
  if (type.value === 'fill') return !Array.isArray(v) || v.every((x) => !String(x || '').trim())
  return !String(v ?? '').trim()
})

function reset() {
  value.value = type.value === 'fill' ? (question.value?.blanks || []).map(() => '') : ''
  draftCode.value = question.value?.starter || ''
  localError.value = ''
  total = duration.value
  deadline = Date.now() + total * 1000
  now.value = Date.now()
  setTimeout(() => cardRef.value?.focus?.(), 30)
}

watch(
  () => props.quiz?.quizId,
  () => {
    if (props.quiz) reset()
  },
  { immediate: true }
)
watch(
  () => props.open,
  (v) => {
    if (v) reset()
    localError.value = ''
  }
)

function submit() {
  if (!props.open || feedback.value || props.submitting) return
  if (!props.connected && props.mode !== 'practice') {
    localError.value = '与服务器的连接已断开，正在自动重连…'
    return
  }
  if (isEmpty.value) {
    localError.value = type.value === 'fill' ? '请把所有空都填上再提交' : '请先作答再提交'
    return
  }
  localError.value = ''
  emit('submit', value.value)
}

function onKeydown(e) {
  if (!props.open || !props.quiz) return
  const tag = e.target?.tagName
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
  if (feedback.value) {
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !typing) {
      e.preventDefault()
      emit('continue')
    }
    return
  }
  const submitCodes = bindings.submit || []
  const wantsSubmit = submitCodes.includes(e.code)
  if (wantsSubmit) {
    if (typing && !(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    submit()
    return
  }
  if (typing) return
  if (type.value === 'choice') {
    const options = question.value?.options || []
    for (let i = 0; i < 4; i++) {
      if ((bindings[`choice${i + 1}`] || []).includes(e.code) && options[i]) {
        e.preventDefault()
        value.value = options[i].id
        return
      }
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  timer = setInterval(() => {
    now.value = Date.now()
  }, 200)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  clearInterval(timer)
})

function fmtLives(v) {
  return v === '∞' ? '无限' : `${v} 条`
}

function blankMark(b) {
  return b.ok ? '✓' : '✕'
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open && quiz" class="quiz-mask">
      <div ref="cardRef" class="quiz-card" tabindex="-1" :class="{ code: type === 'code' }" @keydown.stop>
        <header class="quiz-head">
          <div class="quiz-head-left">
            <span class="rn-chip" :class="reason === 'gate' ? 'amber' : 'red'">
              {{ reason === 'gate' ? '知识门' : '复活答题' }}
            </span>
            <span class="rn-chip dim">第 {{ quiz.level || 1 }} 关</span>
            <span class="rn-chip dim">生命 {{ fmtLives(quiz.lives) }}</span>
            <span v-if="feedback?.rotated" class="rn-chip cream">题池已轮换</span>
          </div>
          <div
            class="quiz-timer"
            :class="{ danger: percent < 0.3 && !feedback }"
            :style="{ '--p': feedback ? 1 : percent }"
            :title="feedback ? '已作答' : '剩余答题时间'"
          >{{ feedback ? '✓' : remainText }}</div>
        </header>
        <p class="quiz-reason">{{ reasonText }}</p>

        <div class="quiz-body">
          <QuestionRenderer
            v-if="question"
            v-model="value"
            v-model:draft-code="draftCode"
            :question="question"
            :disabled="!!feedback || submitting"
            :index="0"
            :total="0"
            :compact="false"
          />
        </div>

        <p v-if="localError" class="rn-error">{{ localError }}</p>

        <div v-if="feedback" class="quiz-feedback" :class="feedback.correct ? 'ok' : 'bad'">
          <h4>
            {{ heading }}
            <span v-if="feedback.correct" class="rn-chip green" style="margin-left: 8px">+50 分</span>
          </h4>
          <p class="quiz-answer">标准答案：{{ feedback.expected || '—' }}</p>
          <div v-if="feedback.blanks?.length" class="qo-blanks">
            <span v-for="b in feedback.blanks" :key="b.id" class="rn-chip" :class="b.ok ? 'green' : 'red'">
              空 {{ b.id }} {{ blankMark(b) }} {{ b.user || '未填' }}
            </span>
          </div>
          <div v-if="feedback.matched?.length" class="qo-matched">
            <span class="rn-tiny rn-muted">命中关键词 {{ feedback.matched.length }}<template v-if="feedback.need"> / 需 {{ feedback.need }}</template></span>
            <span v-for="k in feedback.matched" :key="k" class="rn-chip green">{{ k }}</span>
          </div>
          <p v-if="feedback.explain" class="quiz-explain">{{ feedback.explain }}</p>

          <p v-if="feedback.reason === 'gate'" class="quiz-explain">
            <template v-if="feedback.gatePassed">知识门已通过，继续冲向终点。</template>
            <template v-else>知识门不扣命，{{ feedback.retryAfter || 5 }} 秒后自动换一道题重试。</template>
          </p>
          <p v-else-if="feedback.eliminated" class="quiz-explain red">
            生命耗尽，本局已被淘汰，转为观战；其他玩家继续跑。
          </p>
          <p v-else class="quiz-explain">
            生命剩余 {{ fmtLives(feedback.lives) }}，复活护盾 {{ feedback.revive?.shield ?? feedback.reviveShield ?? 0 }} 秒。
          </p>
          <p v-if="feedback.wrongCount != null" class="quiz-explain rn-tiny">
            累计答对 {{ feedback.correctCount }} 题 · 答错 {{ feedback.wrongCount }} 题
          </p>
        </div>

        <p v-else-if="!connected && mode !== 'practice'" class="rn-error">
          与服务器的连接已断开，正在自动重连；重连后会补发这道题。
        </p>

        <div class="quiz-actions">
          <span v-if="submitting" class="quiz-submitted">提交中…</span>
          <template v-if="!feedback">
            <span v-if="type === 'choice'" class="qo-keyhint">
              快捷键 <kbd class="kbd">{{ choiceHints[0] }}</kbd>–<kbd class="kbd">{{ choiceHints[3] }}</kbd> 选择 · <kbd class="kbd">{{ submitHint }}</kbd> 提交
            </span>
            <span v-else class="qo-keyhint"><kbd class="kbd">{{ submitHint }}</kbd> 提交（输入框内按 Ctrl + Enter）</span>
            <button class="rn-btn primary" type="button" :disabled="submitting" @click="submit">提交答案</button>
          </template>
          <template v-else>
            <span v-if="autoClose > 0" class="quiz-submitted">{{ autoClose }} 秒后自动继续…</span>
            <button class="rn-btn primary" type="button" @click="emit('continue')">
              {{ feedback.reason === 'gate' && !feedback.gatePassed ? '知道了' : '继续' }}
            </button>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.quiz-card.code { width: min(820px, 100%); }
.qo-blanks,
.qo-matched { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 6px; }
.qo-keyhint { font-size: 11px; color: var(--text-dim); margin-right: auto; display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.quiz-feedback h4 { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
@media (max-width: 640px) {
  .qo-keyhint { display: none; }
}
</style>