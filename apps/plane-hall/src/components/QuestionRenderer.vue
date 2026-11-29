<script setup>
import { computed } from 'vue'
import { BLANK_RE, TYPE_LABEL, DIFF_LABEL } from '../quiz/schema.js'
import { normalizeAnswerText, gradeQuestion, correctAnswerText, hasKeyword } from '../quiz/grade.js'
import { useBank } from '../stores/questionBank.js'
import CodeRunner from './CodeRunner.vue'

const props = defineProps({
  question: { type: Object, required: true },
  modelValue: { default: '' },
  reveal: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  draftCode: { type: String, default: '' },
  index: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  showMeta: { type: Boolean, default: true },
  compact: { type: Boolean, default: false },
  codeTimeout: { type: Number, default: 3 }
})
const emit = defineEmits(['update:modelValue', 'update:draftCode'])

const q = computed(() => props.question)
const bank = useBank()

const questionMeta = computed(() => {
  const ball = bank.allKnowledge.value.find((m) => String(m.moduleId) === String(q.value.module))
  return {
    ballName: ball?.moduleName || '知识球',
    points: (q.value.points || []).map((pid) => bank.findPoint(pid)?.name || String(pid))
  }
})

const stemParts = computed(() => {
  const stem = String(q.value.stem || '')
  const parts = []
  let last = 0
  const re = new RegExp(BLANK_RE.source, 'g')
  let m
  while ((m = re.exec(stem))) {
    if (m.index > last) parts.push({ type: 'text', text: stem.slice(last, m.index) })
    parts.push({ type: 'blank', id: Number(m[1]) })
    last = m.index + m[0].length
  }
  if (last < stem.length) parts.push({ type: 'text', text: stem.slice(last) })
  return parts
})

const blanks = computed(() => q.value.blanks || [])

const fillValues = computed(() => {
  const resp = props.modelValue
  return blanks.value.map((b, i) => {
    if (Array.isArray(resp)) return String(resp[i] ?? '')
    if (resp && typeof resp === 'object') return String(resp[b.id] ?? '')
    return ''
  })
})

function setBlank(idx, value) {
  const next = fillValues.value.slice()
  next[idx] = value
  emit('update:modelValue', next)
}

function blankOk(blankId) {
  const idx = blanks.value.findIndex((b) => b.id === blankId)
  if (idx < 0) return false
  const val = normalizeAnswerText(fillValues.value[idx])
  return (blanks.value[idx].accept || []).some((a) => normalizeAnswerText(a) === val)
}

function choose(id) {
  if (props.disabled || props.reveal) return
  emit('update:modelValue', id)
}

function onShortInput(e) {
  emit('update:modelValue', e.target.value)
}

function onCodeRun(res) {
  emit('update:modelValue', res.logs?.length ? res.logs.join('\n') : (res.text || ''))
}

const shortInfo = computed(() => {
  if (q.value.type !== 'short' || !props.reveal) return null
  return gradeQuestion(q.value, props.modelValue || '')
})

function keywordHit(k) {
  return hasKeyword(String(props.modelValue || ''), k)
}

const codeValue = computed(() => props.draftCode || q.value.starter || '')
</script>

<template>
  <article class="q-card" :class="{ compact }">
    <header v-if="showMeta" class="q-meta">
      <span class="badge" :class="'badge-' + q.type">{{ TYPE_LABEL[q.type] }}</span>
      <span class="q-diff">{{ '◆'.repeat(q.difficulty || 2) }}<span class="dim">{{ '◇'.repeat(3 - (q.difficulty || 2)) }}</span></span>
      <span class="q-points" v-if="q.points?.length">{{ questionMeta.ballName }} · {{ questionMeta.points.join(' / ') }}</span>
      <span class="q-index" v-if="index">{{ index }} / {{ total }}</span>
    </header>

    <template v-if="q.type === 'fill'">
      <div class="q-stem fill-stem">
        <template v-for="(part, i) in stemParts" :key="i">
          <span v-if="part.type === 'text'">{{ part.text }}</span>
          <input
            v-else
            class="blank-input"
            :class="{ ok: reveal && blankOk(part.id), bad: reveal && !blankOk(part.id) }"
            :value="fillValues[blanks.findIndex((b) => b.id === part.id)]"
            :placeholder="blanks.find((b) => b.id === part.id)?.placeholder || '填这里'"
            :disabled="disabled || reveal"
            @input="setBlank(blanks.findIndex((b) => b.id === part.id), $event.target.value)"
          />
        </template>
      </div>
    </template>
    <p v-else class="q-stem">{{ q.stem }}</p>

    <pre v-if="q.codeBlock" class="q-code-block">{{ q.codeBlock }}</pre>

    <div v-if="q.type === 'choice'" class="q-options">
      <button
        v-for="opt in q.options"
        :key="opt.id"
        type="button"
        class="q-option"
        :class="{
          selected: modelValue === opt.id,
          correct: reveal && opt.id === q.answer,
          wrong: reveal && modelValue === opt.id && opt.id !== q.answer
        }"
        :disabled="disabled"
        @click="choose(opt.id)"
      >
        <span class="opt-id">{{ opt.id.toUpperCase() }}</span>
        <span class="opt-text" :class="{ mono: opt.code }">{{ opt.text }}</span>
        <span class="opt-mark">{{ reveal && opt.id === q.answer ? '✓' : reveal && modelValue === opt.id && opt.id !== q.answer ? '✕' : '' }}</span>
      </button>
    </div>

    <div v-else-if="q.type === 'short'" class="q-short">
      <textarea
        class="q-textarea"
        :value="modelValue"
        :disabled="disabled || reveal"
        placeholder="用自己的话写要点，关键词覆盖达标即算通过…"
        @input="onShortInput"
      ></textarea>
      <div class="q-short-hint">已写 {{ String(modelValue || '').length }} 字 · 关键词覆盖判定</div>
    </div>

    <div v-else-if="q.type === 'code'" class="q-code">
      <CodeRunner
        :code="codeValue"
        :starter="q.starter"
        :language="q.language"
        :timeout="codeTimeout"
        :compact="compact"
        @update:code="$emit('update:draftCode', $event)"
        @run="onCodeRun"
      />
      <div class="q-short-hint">运行输出会自动填入答案；提交前请先运行一次。</div>
    </div>

    <div v-if="reveal" class="q-reveal">
      <div class="rv-title">标准答案</div>
      <div class="rv-answer" :class="{ mono: q.type === 'code' }">{{ correctAnswerText(q) }}</div>
      <div v-if="q.type === 'fill'" class="rv-accept">
        <span v-for="b in blanks" :key="b.id" class="rv-chip">{{ b.id }}：{{ (b.accept || []).join(' / ') }}</span>
      </div>
      <div v-if="q.type === 'short'" class="rv-keywords">
        <span class="rv-sub">关键词覆盖 {{ shortInfo?.covered || 0 }} / {{ q.keywords?.length || 0 }}</span>
        <span
          v-for="k in q.keywords"
          :key="k"
          class="rv-chip"
          :class="{ hit: keywordHit(k) }"
        >{{ k }}</span>
      </div>
      <div v-if="q.explain" class="rv-explain">{{ q.explain }}</div>
    </div>
  </article>
</template>

<style scoped>
.q-card {
  border: 1px solid rgba(87, 242, 255, 0.16);
  border-radius: 14px;
  padding: 16px;
  background: linear-gradient(160deg, rgba(10, 25, 42, 0.86), rgba(5, 12, 24, 0.92));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.q-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 11px; color: #7f9ab5; }
.badge { padding: 2px 8px; border-radius: 999px; font-weight: 700; letter-spacing: 0.06em; font-size: 11px; }
.badge-choice { color: #57f2ff; background: rgba(87, 242, 255, 0.1); border: 1px solid rgba(87, 242, 255, 0.35); }
.badge-fill { color: #ffb84d; background: rgba(255, 184, 77, 0.1); border: 1px solid rgba(255, 184, 77, 0.35); }
.badge-short { color: #9dff6a; background: rgba(157, 255, 106, 0.1); border: 1px solid rgba(157, 255, 106, 0.35); }
.badge-code { color: #c9a4ff; background: rgba(201, 164, 255, 0.1); border: 1px solid rgba(201, 164, 255, 0.35); }
.q-diff { color: #ffb84d; letter-spacing: 2px; font-size: 10px; }
.q-diff .dim { color: #3c5470; }
.q-points { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q-index { font-family: var(--mono, monospace); color: #57f2ff; }
.q-stem { margin: 0; font-size: 15px; line-height: 1.8; color: #e8f4ff; white-space: pre-wrap; }
.q-code-block {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.14);
  background: #030913;
  color: #a9d9ef;
  font-family: var(--mono, monospace);
  font-size: 12.5px;
  line-height: 1.65;
  overflow: auto;
}
.fill-stem { display: inline; }
.blank-input {
  display: inline-block;
  width: 120px;
  margin: 0 4px;
  padding: 2px 8px;
  font: inherit;
  font-family: var(--mono, monospace);
  font-size: 13px;
  color: #ffe6b8;
  background: rgba(255, 184, 77, 0.06);
  border: none;
  border-bottom: 1px solid rgba(255, 184, 77, 0.55);
  outline: none;
  text-align: center;
}
.blank-input:focus { border-bottom-color: #ffb84d; background: rgba(255, 184, 77, 0.12); }
.blank-input.ok { color: #9dff6a; border-bottom-color: #9dff6a; }
.blank-input.bad { color: #ff8fa3; border-bottom-color: #ff3e63; }
.q-options { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.q-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid rgba(87, 242, 255, 0.16);
  background: rgba(8, 22, 38, 0.6);
  color: #cfe8f7;
  text-align: left;
  font-size: 13.5px;
  line-height: 1.5;
  cursor: pointer;
  transition: border-color 0.18s, background 0.18s, transform 0.18s;
}
.q-option:hover:not(:disabled) { border-color: rgba(87, 242, 255, 0.55); background: rgba(87, 242, 255, 0.06); transform: translateY(-1px); }
.q-option:disabled { cursor: default; }
.q-option.selected { border-color: #57f2ff; box-shadow: 0 0 0 1px rgba(87, 242, 255, 0.35) inset; background: rgba(87, 242, 255, 0.08); }
.q-option.correct { border-color: #9dff6a; background: rgba(157, 255, 106, 0.09); }
.q-option.wrong { border-color: #ff3e63; background: rgba(255, 62, 99, 0.09); }
.opt-id {
  width: 24px; height: 24px; flex: none;
  display: grid; place-items: center;
  border: 1px solid currentColor; border-radius: 6px;
  font-family: var(--mono, monospace); font-size: 12px; color: #57f2ff;
}
.q-option.correct .opt-id { color: #9dff6a; }
.q-option.wrong .opt-id { color: #ff3e63; }
.opt-text { flex: 1; }
.opt-text.mono { font-family: var(--mono, monospace); font-size: 12.5px; }
.opt-mark { width: 16px; color: #9dff6a; font-weight: 700; }
.q-option.wrong .opt-mark { color: #ff3e63; }
.q-textarea {
  width: 100%;
  min-height: 120px;
  resize: vertical;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(157, 255, 106, 0.2);
  background: rgba(3, 12, 10, 0.55);
  color: #e4ffe8;
  font: inherit;
  font-size: 13.5px;
  line-height: 1.7;
  outline: none;
}
.q-textarea:focus { border-color: rgba(157, 255, 106, 0.55); }
.q-short-hint { margin-top: 6px; font-size: 11px; color: #64809a; }
.q-reveal {
  border-top: 1px dashed rgba(87, 242, 255, 0.18);
  padding-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  animation: fadeIn 0.24s ease;
}
.rv-title { font-size: 11px; letter-spacing: 0.16em; color: #9dff6a; }
.rv-answer {
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(157, 255, 106, 0.06);
  border: 1px solid rgba(157, 255, 106, 0.22);
  color: #d8ffdf;
  font-size: 13.5px;
  line-height: 1.7;
  white-space: pre-wrap;
}
.rv-answer.mono { font-family: var(--mono, monospace); font-size: 12.5px; }
.rv-accept { display: flex; flex-wrap: wrap; gap: 6px; }
.rv-chip {
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid rgba(87, 242, 255, 0.25);
  color: #8fc6dd;
  background: rgba(87, 242, 255, 0.04);
}
.rv-keywords { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.rv-sub { font-size: 11px; color: #7f9ab5; margin-right: 4px; }
.rv-chip.hit { color: #9dff6a; border-color: rgba(157, 255, 106, 0.45); background: rgba(157, 255, 106, 0.08); }
.rv-explain { font-size: 12.5px; line-height: 1.75; color: #9fb6ca; }
.compact { padding: 12px; gap: 10px; }
.compact .q-stem { font-size: 14px; }
.compact .q-options { grid-template-columns: 1fr; }
@media (max-width: 720px) {
  .q-options { grid-template-columns: 1fr; }
  .q-stem { font-size: 14px; }
  .blank-input { width: 92px; }
}
</style>