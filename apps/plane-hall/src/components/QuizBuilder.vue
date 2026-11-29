<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { normalizeSpec, resolveSpec } from '../quiz/spec.js'
import { TYPE_LABEL } from '../quiz/schema.js'

const props = defineProps({
  spec: { type: Object, required: true },
  questions: { type: Array, default: () => [] },
  modules: { type: Array, default: () => [] },
  allowCode: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
  showTitle: { type: Boolean, default: false }
})
const emit = defineEmits(['update:spec'])

const clone = (v) => JSON.parse(JSON.stringify(v))
const local = reactive(normalizeSpec(clone(props.spec)))
let syncing = false
const search = ref('')
const showPreview = ref(false)

watch(
  () => props.spec,
  (v) => {
    if (!v || syncing) return
    if (JSON.stringify(normalizeSpec(clone(v))) === JSON.stringify(normalizeSpec(clone(local)))) return
    Object.assign(local, normalizeSpec(clone(v)))
  },
  { deep: true }
)

watch(
  local,
  () => {
    if (syncing) return
    syncing = true
    emit('update:spec', normalizeSpec(clone(local)))
    nextTick(() => { syncing = false })
  },
  { deep: true }
)

const types = ['choice', 'fill', 'short', 'code']
const sourceOptions = [
  { value: 'all', label: '全部来源' },
  { value: 'builtin', label: '仅内置题' },
  { value: 'user', label: '仅自建题' }
]
const diffOptions = [
  { value: 'mixed', label: '全部难度' },
  { value: 1, label: '基础' },
  { value: 2, label: '进阶' },
  { value: 3, label: '挑战' }
]

function toggleArray(arr, value) {
  const i = arr.indexOf(value)
  if (i >= 0) arr.splice(i, 1)
  else arr.push(value)
}

function toggleModule(id) {
  const arr = [...local.scope.modules]
  toggleArray(arr, id)
  local.scope.modules = arr
  if (arr.length) local.scope.points = local.scope.points.filter((p) => pointModule(p) && arr.includes(pointModule(p)))
}

function pointModule(pid) {
  for (const m of props.modules) if ((m.points || []).some((p) => p.id === pid)) return m.moduleId
  return ''
}

function pointName(pid) {
  for (const m of props.modules) {
    const p = (m.points || []).find((x) => x.id === pid)
    if (p) return `${pid} ${p.name}`
  }
  return pid
}

const pointChoices = computed(() => {
  const scoped = local.scope.modules.length
    ? props.modules.filter((m) => local.scope.modules.includes(m.moduleId))
    : props.modules
  return scoped.map((m) => ({
    label: m.moduleName,
    points: (m.points || []).filter((p) => !local.scope.points.includes(p.id)).map((p) => ({ id: p.id, name: p.name }))
  })).filter((g) => g.points.length)
})

function addPoint(id) {
  if (!id) return
  local.scope.points = [...local.scope.points, id]
}
function removePoint(id) {
  local.scope.points = local.scope.points.filter((p) => p !== id)
}

function toggleType(t) {
  if (t === 'code' && !props.allowCode) return
  const arr = [...local.types]
  const i = arr.indexOf(t)
  if (i >= 0) {
    if (arr.length === 1) return
    arr.splice(i, 1)
  } else arr.push(t)
  local.types = arr
}

const resolved = computed(() => resolveSpec(local, props.questions))
const matchedList = computed(() => resolved.value.matched || [])
const previewList = computed(() => {
  const kw = search.value.trim().toLowerCase()
  if (!kw) return matchedList.value.slice(0, 40)
  return matchedList.value.filter((q) =>
    q.id.toLowerCase().includes(kw) ||
    String(q.stem).toLowerCase().includes(kw) ||
    (q.points || []).some((p) => p.includes(kw))
  ).slice(0, 40)
})

function toggleQuestion(id) {
  const arr = [...local.questionIds]
  const i = arr.indexOf(id)
  if (i >= 0) arr.splice(i, 1)
  else arr.push(id)
  local.questionIds = arr
}
const fixedMode = computed(() => local.questionIds.length > 0)

const typeSummary = computed(() =>
  types
    .filter((t) => resolved.value.typeCount[t])
    .map((t) => `${TYPE_LABEL[t]} ${resolved.value.typeCount[t]}`)
    .join(' · ')
)
</script>

<template>
  <div class="qb" :class="{ compact }">
    <div v-if="showTitle" class="qb-row">
      <label class="qb-label">题单名称</label>
      <input v-model="local.title" class="qb-input" maxlength="30" placeholder="例如：闭包与模块 · 周测" />
    </div>

    <div class="qb-block">
      <div class="qb-label">知识球范围 <span class="qb-hint">不选 = 全部知识球</span></div>
      <div class="qb-chips">
        <button
          v-for="m in modules"
          :key="m.moduleId"
          type="button"
          class="qb-chip"
          :class="{ on: local.scope.modules.includes(m.moduleId) }"
          @click="toggleModule(m.moduleId)"
        >{{ m.moduleName }}</button>
      </div>
    </div>

    <div v-if="local.scope.points.length" class="qb-block">
      <div class="qb-label">限定知识点</div>
      <div class="qb-chips">
        <span v-for="p in local.scope.points" :key="p" class="qb-chip on removable">
          {{ pointName(p) }}
          <button type="button" class="qb-x" @click="removePoint(p)">✕</button>
        </span>
      </div>
    </div>
    <div class="qb-block qb-inline">
      <select class="qb-select" @change="addPoint($event.target.value); $event.target.value = ''">
        <option value="">+ 添加限定知识点（可选）</option>
        <optgroup v-for="g in pointChoices" :key="g.label" :label="g.label">
          <option v-for="p in g.points" :key="p.id" :value="p.id">{{ p.id }} {{ p.name }}</option>
        </optgroup>
      </select>
    </div>

    <div class="qb-block">
      <div class="qb-label">题型</div>
      <div class="qb-chips">
        <button
          v-for="t in types"
          :key="t"
          type="button"
          class="qb-chip"
          :class="{ on: local.types.includes(t), disabled: t === 'code' && !allowCode }"
          :title="t === 'code' && !allowCode ? '本模式默认不启用代码题' : ''"
          @click="toggleType(t)"
        >{{ TYPE_LABEL[t] }}</button>
      </div>
    </div>

    <div class="qb-grid2">
      <div class="qb-block">
        <div class="qb-label">来源</div>
        <select v-model="local.source" class="qb-select">
          <option v-for="o in sourceOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </div>
      <div class="qb-block">
        <div class="qb-label">难度</div>
        <select :value="String(local.difficulty)" class="qb-select" @change="local.difficulty = $event.target.value === 'mixed' ? 'mixed' : Number($event.target.value)">
          <option v-for="o in diffOptions" :key="String(o.value)" :value="String(o.value)">{{ o.label }}</option>
        </select>
      </div>
    </div>

    <div class="qb-grid2">
      <div class="qb-block">
        <div class="qb-label">排序</div>
        <select v-model="local.order" class="qb-select">
          <option value="random">随机顺序</option>
          <option value="fixed">固定顺序</option>
        </select>
      </div>
      <div class="qb-block">
        <div class="qb-label">题量 <span class="qb-hint">1–10</span></div>
        <div class="qb-count">
          <button type="button" class="qb-step" :disabled="fixedMode" @click="local.count = Math.max(1, local.count - 1)">−</button>
          <span class="qb-count-num">{{ fixedMode ? local.questionIds.length : local.count }}</span>
          <button type="button" class="qb-step" :disabled="fixedMode" @click="local.count = Math.min(10, local.count + 1)">+</button>
        </div>
      </div>
    </div>

    <div class="qb-status" :class="{ warn: resolved.missing > 0 || fixedMode }">
      <span v-if="!matchedList.length">没有匹配题目：请放宽范围或题型</span>
      <span v-else>
        可用 <b>{{ matchedList.length }}</b> 题 · 本单
        <b>{{ fixedMode ? local.questionIds.length : Math.min(local.count, matchedList.length) }}</b> 题
        <span v-if="typeSummary" class="qb-type-sum">{{ typeSummary }}</span>
        <span v-if="!fixedMode && resolved.missing > 0" class="qb-miss">缺 {{ resolved.missing }} 题</span>
      </span>
    </div>

    <div class="qb-block">
      <div class="qb-label">
        固定题目
        <span class="qb-hint">{{ fixedMode ? `已选 ${local.questionIds.length} 题 · 忽略范围与题量` : '不选则按条件抽取' }}</span>
        <button v-if="fixedMode" type="button" class="qb-link" @click="local.questionIds = []">清空</button>
      </div>
      <input v-model="search" class="qb-input" placeholder="搜索题干 / id / 知识点…" />
      <div class="qb-qlist">
        <label v-for="q in previewList" :key="q.id" class="qb-qitem" :class="{ picked: local.questionIds.includes(q.id) }">
          <input type="checkbox" :checked="local.questionIds.includes(q.id)" @change="toggleQuestion(q.id)" />
          <span class="qb-qid">{{ q.id }}</span>
          <span class="qb-qtype">{{ TYPE_LABEL[q.type] }}</span>
          <span class="qb-qstem">{{ q.stem }}</span>
        </label>
        <p v-if="!previewList.length" class="qb-empty">暂无可选题目</p>
      </div>
    </div>

    <div class="qb-preview">
      <button type="button" class="qb-link" @click="showPreview = !showPreview">{{ showPreview ? '收起预览' : '预览本单题目' }}</button>
      <ol v-if="showPreview" class="qb-preview-list">
        <li v-for="q in (fixedMode ? local.questionIds.map((id) => questions.find((x) => x.id === id)).filter(Boolean) : matchedList.slice(0, local.count))" :key="q.id">
          <span class="qb-qid">{{ q.id }}</span> {{ q.stem }}
        </li>
      </ol>
    </div>
  </div>
</template>

<style scoped>
.qb { display: flex; flex-direction: column; gap: 6px; }
.qb-block { display: flex; flex-direction: column; gap: 7px; padding: 6px 0; }
.qb-row { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 8px; }
.qb-inline { padding-top: 0; }
.qb-label { font-size: 11.5px; color: #c7dcec; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.qb-hint { font-size: 10px; color: #64809a; font-weight: 400; }
.qb-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.qb-chip {
  padding: 5px 9px;
  border-radius: 999px;
  border: 1px solid rgba(87, 242, 255, 0.2);
  background: transparent;
  color: #8fa8bd;
  font-size: 10.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.qb-chip:hover { border-color: rgba(87, 242, 255, 0.45); color: #dff3ff; }
.qb-chip.on { background: rgba(87, 242, 255, 0.13); color: #57f2ff; border-color: rgba(87, 242, 255, 0.55); }
.qb-chip.disabled { opacity: 0.35; cursor: not-allowed; }
.qb-chip.removable { display: inline-flex; align-items: center; gap: 4px; }
.qb-x { border: none; background: none; color: inherit; cursor: pointer; font-size: 9px; padding: 0; }
.qb-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.qb-select, .qb-input {
  width: 100%;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.18);
  background: #071523;
  color: #dff3ff;
  font: inherit;
  font-size: 12px;
  outline: none;
  box-sizing: border-box;
}
.qb-select:focus, .qb-input:focus { border-color: rgba(87, 242, 255, 0.45); }
.qb-count { display: inline-flex; align-items: center; gap: 0; border: 1px solid rgba(87, 242, 255, 0.18); border-radius: 8px; overflow: hidden; width: fit-content; }
.qb-step {
  width: 32px; height: 30px;
  border: none;
  background: rgba(87, 242, 255, 0.06);
  color: #57f2ff;
  font-size: 16px;
  cursor: pointer;
}
.qb-step:disabled { opacity: 0.3; cursor: not-allowed; }
.qb-count-num { min-width: 40px; text-align: center; font-family: var(--mono, monospace); font-size: 13px; color: #eaf7ff; }
.qb-status {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.14);
  background: rgba(87, 242, 255, 0.04);
  font-size: 11px;
  color: #8fa8bd;
  line-height: 1.6;
}
.qb-status.warn { border-color: rgba(255, 184, 77, 0.3); }
.qb-status b { color: #57f2ff; font-family: var(--mono, monospace); }
.qb-type-sum { margin-left: 6px; color: #64809a; }
.qb-miss { margin-left: 6px; color: #ffb84d; }
.qb-link { margin-left: auto; border: none; background: none; color: #57f2ff; font-size: 10.5px; cursor: pointer; padding: 0; }
.qb-qlist {
  max-height: 190px;
  overflow: auto;
  border: 1px solid rgba(87, 242, 255, 0.1);
  border-radius: 8px;
  background: rgba(2, 8, 16, 0.45);
  padding: 4px;
}
.qb-qitem {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 6px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 10.5px;
  color: #8fa8bd;
}
.qb-qitem:hover { background: rgba(87, 242, 255, 0.05); }
.qb-qitem.picked { background: rgba(87, 242, 255, 0.08); color: #dff3ff; }
.qb-qitem input { accent-color: #57f2ff; }
.qb-qid { font-family: var(--mono, monospace); color: #57f2ff; flex: none; }
.qb-qtype { flex: none; color: #64809a; font-size: 9.5px; }
.qb-qstem { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qb-empty { margin: 0; padding: 12px; text-align: center; font-size: 11px; color: #64809a; }
.qb-preview { font-size: 11px; }
.qb-preview-list { margin: 8px 0 0; padding-left: 20px; color: #8fa8bd; line-height: 1.8; max-height: 220px; overflow: auto; }
.qb-preview-list li { margin-bottom: 3px; }
.compact .qb-qlist { max-height: 140px; }
@media (max-width: 560px) {
  .qb-grid2 { grid-template-columns: 1fr; }
}
</style>