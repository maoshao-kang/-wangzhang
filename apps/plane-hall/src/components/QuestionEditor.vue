<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { blankIdsFromStem, createEmptyQuestion, normalizeQuestion, validateQuestion } from '../quiz/schema.js'
import { gradeQuestion } from '../quiz/grade.js'
import AppModal from './AppModal.vue'
import QuestionRenderer from './QuestionRenderer.vue'
import { toast } from '../ui/toast.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  question: { type: Object, default: null },
  modules: { type: Array, default: () => [] },
  defaults: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['close', 'save'])

const TYPE_OPTIONS = [
  { value: 'choice', label: '选择题' },
  { value: 'fill', label: '填空题' },
  { value: 'short', label: '问答题' },
  { value: 'code', label: '代码题' }
]
const OPTION_IDS = ['a', 'b', 'c', 'd']
const BLANK_HINT = '{{1}} / {{2}}'
const clone = (x) => JSON.parse(JSON.stringify(x))

const draft = reactive(createEmptyQuestion('choice', ''))
const trial = reactive({
  response: '',
  draftCode: '',
  passed: false,
  checked: false,
  result: null,
  message: ''
})
const restored = ref(false)
const dirty = ref(false)
const savedAt = ref('')
const saveError = ref('')
let draftKey = ''
let saveTimer = 0
let suppressWatch = true

const activeModule = computed(() => props.modules.find((m) => String(m.moduleId) === String(draft.module)) || null)
const pointOptions = computed(() => activeModule.value?.points || [])
const stemBlankIds = computed(() => blankIdsFromStem(draft.stem || ''))

const trialQuestion = computed(() => {
  const q = normalizeQuestion(clone(draft), { source: 'user' })
  if (q && q.type === 'choice' && (!q.options || q.options.length !== 4)) {
    q.options = OPTION_IDS.map((id, i) => ({ id, text: String(q.options?.[i]?.text || ''), code: !!q.options?.[i]?.code }))
    if (!OPTION_IDS.includes(q.answer)) q.answer = 'a'
  }
  return q
})

const errors = computed(() => {
  const q = trialQuestion.value
  if (!q) return ['题目无效']
  const list = validateQuestion(q)
  const m = props.modules.find((x) => String(x.moduleId) === String(q.module))
  if (!m) list.push('必须选择一个已存在的知识球')
  if (!q.points.length) list.push('至少选择一个知识点')
  else {
    for (const pid of q.points) {
      if (!(m?.points || []).some((p) => String(p.id) === String(pid))) list.push(`知识点 ${pid} 不属于当前知识球`)
    }
  }
  return [...new Set(list)]
})

const canCheck = computed(() => errors.value.length === 0 && !trial.passed)
const canSave = computed(() => trial.passed && errors.value.length === 0)

function defaultForType(type, moduleId) {
  return createEmptyQuestion(type, moduleId || '')
}

function resetTrial() {
  trial.response = trialQuestion.value?.type === 'fill' ? [] : ''
  trial.draftCode = ''
  trial.passed = false
  trial.checked = false
  trial.result = null
  trial.message = ''
}

function ensureDraftShape() {
  if (draft.type === 'choice') {
    const opts = Array.isArray(draft.options) ? draft.options : []
    draft.options = OPTION_IDS.map((id, i) => ({ id, text: String(opts[i]?.text || ''), code: !!opts[i]?.code }))
    if (!OPTION_IDS.includes(draft.answer)) draft.answer = 'a'
  }
  if (draft.type === 'fill') {
    if (!Array.isArray(draft.blanks)) draft.blanks = []
    syncBlanks()
  }
  if (draft.type === 'short') {
    if (!Array.isArray(draft.keywords)) draft.keywords = []
    if (!draft.reference) draft.reference = ''
    draft.minKeywords = Math.max(1, Math.min(Math.max(1, draft.keywords.length), Number(draft.minKeywords) || 1))
  }
  if (draft.type === 'code') {
    draft.language = draft.language === 'vue' ? 'vue' : 'js'
    draft.starter = String(draft.starter || '')
    draft.expected = String(draft.expected || '')
  }
}

function syncBlanks() {
  const ids = stemBlankIds.value
  const old = Array.isArray(draft.blanks) ? draft.blanks : []
  const next = ids.map((id) => {
    const hit = old.find((b) => Number(b.id) === Number(id))
    return {
      id: Number(id),
      accept: hit ? (Array.isArray(hit.accept) ? [...hit.accept] : String(hit.accept || '').split('|').filter(Boolean)) : [],
      placeholder: hit?.placeholder || '填这里'
    }
  })
  if (JSON.stringify(next) !== JSON.stringify(old)) draft.blanks = next
}

function loadQuestion() {
  suppressWatch = true
  restoreState()
  ensureDraftShape()
  resetTrial()
  nextTick(() => {
    suppressWatch = false
  })
}

function restoreState() {
  const isEdit = !!props.question
  const moduleId = props.defaults?.module || props.modules[0]?.moduleId || ''
  let base = isEdit
    ? normalizeQuestion(clone(props.question), { source: 'user' })
    : defaultForType('choice', moduleId)
  if (!base) base = defaultForType('choice', moduleId)
  if (!isEdit) {
    const m = props.modules.find((x) => String(x.moduleId) === String(base.module))
    if (props.defaults?.point) base.points = [String(props.defaults.point)]
    else if (m?.points?.length) base.points = [m.points[0].id]
  }
  if (!base.points?.length && base.module) {
    const m = props.modules.find((x) => String(x.moduleId) === String(base.module))
    if (m?.points?.length) base.points = [m.points[0].id]
  }
  draftKey = `bank-qdraft:${isEdit ? props.question.id : 'new'}`
  let saved = null
  try {
    const raw = localStorage.getItem(draftKey)
    if (raw) saved = normalizeQuestion(JSON.parse(raw), { source: 'user' })
  } catch { /* ignore */ }
  restored.value = !!saved
  const data = saved || base
  Object.keys(draft).forEach((k) => delete draft[k])
  Object.assign(draft, data)
  dirty.value = false
  savedAt.value = ''
  saveError.value = ''
}

function setType(type) {
  if (draft.type === type) return
  const moduleId = draft.module
  const keep = {
    module: moduleId,
    points: [...(draft.points || [])],
    difficulty: draft.difficulty,
    stem: draft.stem,
    explain: draft.explain,
    codeBlock: draft.codeBlock,
    tags: [...(draft.tags || [])]
  }
  const base = defaultForType(type, moduleId)
  Object.keys(draft).forEach((k) => delete draft[k])
  Object.assign(draft, base, keep, { type })
  if (type === 'fill' && !stemBlankIds.value.length) {
    draft.stem = draft.stem ? `${draft.stem} {{1}}` : '请填写：{{1}}'
  }
  ensureDraftShape()
  resetTrial()
}

function onModuleChange() {
  const m = activeModule.value
  const allowed = new Set((m?.points || []).map((p) => String(p.id)))
  draft.points = (draft.points || []).filter((p) => allowed.has(String(p)))
  if (!draft.points.length && m?.points?.length) draft.points = [m.points[0].id]
}

function togglePoint(pid) {
  const set = new Set((draft.points || []).map(String))
  if (set.has(String(pid))) set.delete(String(pid))
  else set.add(String(pid))
  draft.points = [...set]
}

function addBlank() {
  const ids = stemBlankIds.value
  const nextId = ids.length ? Math.max(...ids) + 1 : 1
  const sep = draft.stem && !draft.stem.endsWith(' ') ? ' ' : ''
  draft.stem = `${draft.stem || ''}${sep}{{${nextId}}}`
  syncBlanks()
}

function acceptText(blank) {
  return (blank.accept || []).join(' | ')
}

function setAccept(blank, text) {
  blank.accept = String(text || '').split('|').map((s) => s.trim()).filter(Boolean)
}

function setKeywords(text) {
  const arr = String(text || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5)
  draft.keywords = [...new Set(arr)]
  draft.minKeywords = Math.max(1, Math.min(draft.keywords.length || 1, Number(draft.minKeywords) || 1))
}

function setTags(text) {
  draft.tags = String(text || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
}

function updateTrialResponse(v) {
  trial.response = v
  trial.passed = false
  trial.checked = false
  trial.result = null
  trial.message = ''
}

function updateTrialDraft(v) {
  trial.draftCode = v
}

function checkTrial() {
  if (errors.value.length) {
    saveError.value = '请先补全题目：' + errors.value[0]
    return
  }
  const q = trialQuestion.value
  const result = gradeQuestion(q, trial.response)
  trial.result = result
  trial.checked = true
  trial.passed = !!result.correct
  trial.message = result.correct ? '试做通过，可以保存。' : '试做答案不正确，请调整作答后再检查；必须答对才能保存。'
  if (result.correct) saveError.value = ''
}

function saveDraftNow() {
  if (!props.open || !draftKey) return
  try {
    localStorage.setItem(draftKey, JSON.stringify(draft))
    savedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch { /* ignore */ }
}

function removeDraft() {
  try {
    localStorage.removeItem(draftKey)
  } catch { /* ignore */ }
}

function discardDraft() {
  clearTimeout(saveTimer)
  removeDraft()
  suppressWatch = true
  const isEdit = !!props.question
  let base = isEdit ? normalizeQuestion(clone(props.question), { source: 'user' }) : defaultForType('choice', props.defaults?.module || props.modules[0]?.moduleId || '')
  if (!base) base = defaultForType('choice', '')
  Object.keys(draft).forEach((k) => delete draft[k])
  Object.assign(draft, base)
  ensureDraftShape()
  restored.value = false
  dirty.value = false
  savedAt.value = ''
  saveError.value = ''
  resetTrial()
  nextTick(() => {
    suppressWatch = false
  })
}

function submit() {
  if (!canSave.value) {
    saveError.value = errors.value[0] || '保存前必须先完成并答对试做'
    toast(saveError.value, 'warn', 3200)
    return
  }
  const q = normalizeQuestion(clone(draft), { source: 'user' })
  clearTimeout(saveTimer)
  dirty.value = false
  removeDraft()
  emit('save', q)
}

watch(
  () => props.open,
  (v) => {
    if (v) loadQuestion()
    else {
      clearTimeout(saveTimer)
      if (dirty.value) saveDraftNow()
    }
  },
  { immediate: true }
)

watch(
  () => draft.stem,
  () => {
    if (props.open && draft.type === 'fill') syncBlanks()
  }
)

watch(
  () => draft.type,
  () => {
    if (props.open) ensureDraftShape()
  }
)

watch(
  () => JSON.stringify(draft),
  () => {
    if (!props.open || suppressWatch) return
    dirty.value = true
    resetTrial()
    saveError.value = ''
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveDraftNow, 2000)
  }
)

watch(
  () => trial.passed,
  (v) => {
    if (v) saveError.value = ''
  }
)

onBeforeUnmount(() => {
  clearTimeout(saveTimer)
  if (dirty.value) saveDraftNow()
})
</script>

<template>
  <AppModal
    :open="open"
    :title="defaults?.copy ? '复制为我的题目' : question ? '编辑题目' : '新建题目'"
    :subtitle="`保存前必须完成试做并答对。草稿每 2 秒自动保存到本机${savedAt ? ' · 已保存 ' + savedAt : ''}`"
    width="lg"
    @close="$emit('close')"
  >
    <div class="qe-grid">
      <div class="qe-form">
        <div v-if="restored" class="qe-restored">
          <span>已恢复上次未保存的草稿。</span>
          <button type="button" @click="discardDraft">丢弃草稿</button>
        </div>

        <div class="qe-types">
          <button
            v-for="t in TYPE_OPTIONS"
            :key="t.value"
            type="button"
            class="qe-type"
            :class="{ on: draft.type === t.value }"
            @click="setType(t.value)"
          >{{ t.label }}</button>
        </div>

        <div class="qe-row two">
          <label class="qe-field">
            <span>所属知识球</span>
            <select v-model="draft.module" class="sf-select" @change="onModuleChange">
              <option value="" disabled>选择知识球</option>
              <option v-for="m in modules" :key="m.moduleId" :value="String(m.moduleId)">
                {{ m.moduleName }}{{ m.builtin === false ? '（我的）' : '' }}
              </option>
            </select>
          </label>
          <label class="qe-field">
            <span>难度</span>
            <select v-model.number="draft.difficulty" class="sf-select">
              <option :value="1">基础</option>
              <option :value="2">进阶</option>
              <option :value="3">挑战</option>
            </select>
          </label>
        </div>

        <div class="qe-field">
          <span>知识点（至少选择 1 个）</span>
          <div v-if="pointOptions.length" class="qe-chips">
            <button
              v-for="p in pointOptions"
              :key="p.id"
              type="button"
              class="sf-chip"
              :class="{ on: (draft.points || []).map(String).includes(String(p.id)) }"
              @click="togglePoint(p.id)"
            >{{ p.name }}</button>
          </div>
          <p v-else class="hint">该知识球暂无知识点，请先去「我的知识点」补充。</p>
        </div>

        <label class="qe-field">
          <span>题干<template v-if="draft.type === 'fill'">（用 {{ BLANK_HINT }} 标记空位）</template></span>
          <textarea v-model="draft.stem" class="qe-textarea" rows="4" placeholder="把题目写清楚，避免歧义。"></textarea>
        </label>

        <div v-if="draft.type === 'choice'" class="qe-box">
          <div class="qe-box-title">选项（恰好 4 个，选中一个正确答案）</div>
          <label v-for="(opt, i) in draft.options" :key="opt.id" class="qe-option-row">
            <input v-model="draft.answer" type="radio" :value="opt.id" />
            <b>{{ OPTION_IDS[i].toUpperCase() }}</b>
            <input v-model="opt.text" class="sf-input" type="text" :placeholder="`选项 ${OPTION_IDS[i].toUpperCase()}`" />
            <label class="qe-mini"><input v-model="opt.code" type="checkbox" />代码</label>
          </label>
        </div>

        <div v-else-if="draft.type === 'fill'" class="qe-box">
          <div class="qe-box-title">空位答案（多个答案用 | 分隔）</div>
          <div v-for="b in draft.blanks" :key="b.id" class="qe-blank-row">
            <span class="qe-blank-id">{{ b.id }}</span>
            <input :value="acceptText(b)" class="sf-input" type="text" placeholder="例如：let | const" @input="setAccept(b, $event.target.value)" />
            <input v-model="b.placeholder" class="sf-input ph" type="text" placeholder="输入框提示（可选）" />
          </div>
          <div class="qe-inline">
            <button class="btn btn-ghost btn-sm" type="button" @click="addBlank">在题干末尾插入下一个空位</button>
            <span class="hint">题干空位编号需连续，例如 {{ BLANK_HINT }}</span>
          </div>
        </div>

        <div v-else-if="draft.type === 'short'" class="qe-box">
          <label class="qe-field">
            <span>参考答案</span>
            <textarea v-model="draft.reference" class="qe-textarea" rows="3" placeholder="用于展示与命中关键词的参考答案。"></textarea>
          </label>
          <label class="qe-field">
            <span>关键词（1–5 个，逗号分隔）</span>
            <input :value="draft.keywords.join('，')" class="sf-input" type="text" placeholder="例如：闭包，作用域，引用" @input="setKeywords($event.target.value)" />
          </label>
          <label class="qe-field inline">
            <span>至少命中关键词数</span>
            <input v-model.number="draft.minKeywords" type="range" min="1" :max="Math.max(1, draft.keywords.length)" step="1" />
            <b>{{ draft.minKeywords }}</b>
          </label>
        </div>

        <div v-else-if="draft.type === 'code'" class="qe-box">
          <div class="qe-row two">
            <label class="qe-field">
              <span>语言</span>
              <select v-model="draft.language" class="sf-select">
                <option value="js">JavaScript</option>
                <option value="vue">Vue SFC</option>
              </select>
            </label>
            <div class="qe-field">
              <span>运行说明</span>
              <p class="hint">代码题只在飞机 / 展厅 / 单机练习中出现，不参与联机发布。</p>
            </div>
          </div>
          <label class="qe-field">
            <span>起始代码</span>
            <textarea v-model="draft.starter" class="qe-textarea mono" rows="7" placeholder="// 学习点：..."></textarea>
          </label>
          <label class="qe-field">
            <span>期望输出（控制台日志；Vue 题可填渲染文本）</span>
            <textarea v-model="draft.expected" class="qe-textarea mono" rows="3" placeholder="与运行结果完全一致（会忽略行尾空格与首尾空行）"></textarea>
          </label>
        </div>

        <div class="qe-row two">
          <label class="qe-field">
            <span>解析（可选）</span>
            <input v-model="draft.explain" class="sf-input" type="text" placeholder="提交后展示" />
          </label>
          <label class="qe-field">
            <span>标签（可选，逗号分隔）</span>
            <input :value="(draft.tags || []).join('，')" class="sf-input" type="text" @input="setTags($event.target.value)" />
          </label>
        </div>

        <div v-if="errors.length" class="qe-errors">
          <b>还需完善 {{ errors.length }} 项</b>
          <ul><li v-for="e in errors" :key="e">{{ e }}</li></ul>
        </div>
      </div>

      <aside class="qe-trial">
        <div class="qe-trial-head">
          <div>
            <div class="pd-kicker">强制试做</div>
            <h3>保存前自己先做一遍</h3>
          </div>
          <span class="tag" :class="trial.passed ? 'tag-green' : 'tag-amber'">{{ trial.passed ? '已通过' : '待试做' }}</span>
        </div>
        <p class="hint">试做区不会显示答案；必须答对后才能保存。修改题目后需要重新试做。</p>

        <QuestionRenderer
          v-if="trialQuestion"
          :key="trialQuestion.id + '-' + trialQuestion.type"
          :question="trialQuestion"
          :model-value="trial.response"
          :draft-code="trial.draftCode"
          :reveal="false"
          compact
          :code-timeout="draft.language === 'vue' ? 5 : 3"
          @update:model-value="updateTrialResponse"
          @update:draft-code="updateTrialDraft"
        />

        <button class="btn btn-primary qe-check" type="button" :disabled="!canCheck" @click="checkTrial">检查试做</button>
        <p v-if="trial.message" class="qe-trial-msg" :class="{ ok: trial.passed, bad: trial.checked && !trial.passed }">{{ trial.message }}</p>
        <p v-if="saveError" class="qe-trial-msg bad">{{ saveError }}</p>
        <div v-if="trial.passed" class="qe-pass-badge">✓ 试做通过，可保存</div>
      </aside>
    </div>

    <template #footer>
      <button class="btn btn-ghost qe-discard" type="button" @click="discardDraft">丢弃草稿</button>
      <button class="btn btn-ghost" type="button" @click="$emit('close')">取消</button>
      <button class="btn btn-primary" type="button" :disabled="!canSave" @click="submit">保存题目</button>
    </template>
  </AppModal>
</template>

<style scoped>
.qe-grid { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(300px, 0.88fr); gap: 18px; }
.qe-form { min-width: 0; }
.qe-types { display: flex; gap: 6px; margin-bottom: 14px; flex-wrap: wrap; }
.qe-type {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid rgba(87, 242, 255, 0.2);
  background: transparent;
  color: #8fa8bd;
  font-size: 11.5px;
  cursor: pointer;
}
.qe-type.on { background: rgba(87, 242, 255, 0.13); border-color: rgba(87, 242, 255, 0.6); color: #57f2ff; }
.qe-row.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.qe-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 11px; min-width: 0; }
.qe-field > span { font-size: 11px; color: #8fa8bd; }
.qe-field.inline { flex-direction: row; align-items: center; gap: 8px; flex-wrap: wrap; }
.qe-field.inline span { flex: none; }
.qe-field.inline input[type='range'] { flex: 1; min-width: 80px; accent-color: #57f2ff; }
.qe-field.inline b { color: #57f2ff; font-family: var(--mono, monospace); }
.qe-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.qe-textarea, .sf-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.18);
  background: rgba(3, 10, 19, 0.7);
  color: #dff3ff;
  font: inherit;
  font-size: 12px;
  line-height: 1.7;
  outline: none;
  resize: vertical;
}
.qe-textarea:focus, .sf-input:focus { border-color: rgba(87, 242, 255, 0.55); }
.qe-textarea.mono { font-family: var(--mono, monospace); }
.qe-box { border: 1px solid rgba(87, 242, 255, 0.11); border-radius: 10px; padding: 10px 11px 2px; margin-bottom: 11px; background: rgba(4, 13, 24, 0.42); }
.qe-box-title { font-size: 10.5px; color: #64809a; letter-spacing: 0.04em; margin-bottom: 7px; }
.qe-option-row { display: flex; align-items: center; gap: 7px; margin-bottom: 6px; }
.qe-option-row input[type='radio'] { accent-color: #57f2ff; flex: none; }
.qe-option-row b { color: #57f2ff; font-family: var(--mono, monospace); font-size: 11px; width: 12px; flex: none; }
.qe-option-row .sf-input { flex: 1; padding: 6px 8px; }
.qe-mini { display: inline-flex; gap: 4px; align-items: center; font-size: 10px; color: #64809a; flex: none; }
.qe-mini input { accent-color: #57f2ff; }
.qe-blank-row { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.qe-blank-id { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 50%; border: 1px solid rgba(255, 184, 77, 0.45); color: #ffb84d; font-size: 10px; font-family: var(--mono, monospace); flex: none; }
.qe-blank-row .sf-input { flex: 1; padding: 6px 8px; }
.qe-blank-row .ph { flex: 0.8; }
.qe-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 4px 0 8px; }
.qe-errors { border: 1px solid rgba(255, 184, 77, 0.25); background: rgba(255, 184, 77, 0.05); border-radius: 9px; padding: 8px 10px; font-size: 11px; color: #d8b98b; }
.qe-errors b { display: block; margin-bottom: 4px; color: #ffb84d; }
.qe-errors ul { margin: 0; padding-left: 16px; line-height: 1.65; }
.qe-restored { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; margin-bottom: 10px; border: 1px dashed rgba(227, 205, 159, 0.4); border-radius: 8px; font-size: 10.5px; color: #e3cd9f; }
.qe-restored button { background: none; border: 0; color: #ffb84d; font-size: 10.5px; cursor: pointer; text-decoration: underline; }
.qe-trial { border-left: 1px solid rgba(87, 242, 255, 0.1); padding-left: 16px; min-width: 0; }
.qe-trial-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.qe-trial-head h3 { margin: 2px 0 0; font-size: 15px; color: #eaf7ff; }
.qe-check { width: 100%; margin-top: 10px; }
.qe-trial-msg { font-size: 11px; line-height: 1.65; margin: 8px 0 0; color: #8fa8bd; }
.qe-trial-msg.ok { color: #9dff6a; }
.qe-trial-msg.bad { color: #ff8fa3; }
.qe-pass-badge { margin-top: 8px; padding: 6px 9px; border-radius: 7px; border: 1px solid rgba(157, 255, 106, 0.35); background: rgba(157, 255, 106, 0.08); color: #9dff6a; font-size: 11px; text-align: center; }
.qe-discard { margin-right: auto; color: #64809a; }
@media (max-width: 860px) {
  .qe-grid { grid-template-columns: 1fr; }
  .qe-trial { border-left: 0; border-top: 1px solid rgba(87, 242, 255, 0.1); padding-left: 0; padding-top: 14px; }
}
@media (max-width: 560px) {
  .qe-row.two { grid-template-columns: 1fr; }
}
</style>