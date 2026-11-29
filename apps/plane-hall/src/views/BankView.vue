<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useBank } from '../stores/questionBank.js'
import { TYPE_LABEL, DIFF_LABEL, makeId } from '../quiz/schema.js'
import { normalizeSpec, resolveSpec, describeSpec, encodeSpecBase64, decodeSpecBase64 } from '../quiz/spec.js'
import QuestionEditor from '../components/QuestionEditor.vue'
import KnowledgePointEditor from '../components/KnowledgePointEditor.vue'
import QuizBuilder from '../components/QuizBuilder.vue'
import QuestionRenderer from '../components/QuestionRenderer.vue'
import AppModal from '../components/AppModal.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { toast } from '../ui/toast.js'
import { playSfx } from '../audio.js'

const offline = __OFFLINE__
const route = useRoute()
const router = useRouter()
const bank = useBank()
const { allQuestions, allKnowledge, allPoints, state, stats, storageState } = bank
const clone = (x) => JSON.parse(JSON.stringify(x))

const TABS = [
  { key: 'questions', label: '我的题库' },
  { key: 'builtin', label: '内置题库' },
  { key: 'specs', label: '我的题单' },
  { key: 'knowledge', label: '我的知识点' },
  { key: 'io', label: '导入导出' }
]
const tab = ref('questions')

/* ---------- 通用 ---------- */
function goHome() {
  playSfx('click')
  router.push('/')
}

function moduleName(id) {
  return allKnowledge.value.find((m) => String(m.moduleId) === String(id))?.moduleName || String(id || '—')
}

const pointNameMap = computed(() => {
  const map = new Map()
  for (const p of allPoints.value) map.set(String(p.id), p.name)
  return map
})

function pointName(pid) {
  return pointNameMap.value.get(String(pid)) || String(pid)
}

function sourceLabel(q) {
  return q.source === 'builtin' ? '内置' : '我的'
}

async function copyText(text, message = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text)
    toast(message, 'success')
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand('copy')
      toast(message, 'success')
    } catch {
      toast('复制失败，请手动选择文本', 'warn')
    }
    ta.remove()
  }
}

/* ---------- 题目 ---------- */
const search = ref('')
const filterType = ref('all')
const filterModule = ref('all')

const questionTypeOptions = [
  { value: 'all', label: '全部题型' },
  { value: 'choice', label: '选择' },
  { value: 'fill', label: '填空' },
  { value: 'short', label: '问答' },
  { value: 'code', label: '代码' }
]

function matchQuestion(q, kw) {
  if (!kw) return true
  return (
    String(q.id).toLowerCase().includes(kw) ||
    String(q.stem).toLowerCase().includes(kw) ||
    (q.tags || []).some((t) => String(t).toLowerCase().includes(kw)) ||
    (q.points || []).some((p) => String(p).toLowerCase().includes(kw) || pointName(p).toLowerCase().includes(kw))
  )
}

function filterQuestions(list) {
  const kw = search.value.trim().toLowerCase()
  return list.filter((q) => {
    if (filterType.value !== 'all' && q.type !== filterType.value) return false
    if (filterModule.value !== 'all' && String(q.module) !== String(filterModule.value)) return false
    return matchQuestion(q, kw)
  })
}

const userQuestionList = computed(() => filterQuestions(allQuestions.value.filter((q) => q.source === 'user')))
const builtinQuestionList = computed(() => filterQuestions(allQuestions.value.filter((q) => q.source === 'builtin')))
const visibleList = computed(() => (tab.value === 'builtin' ? builtinQuestionList.value : userQuestionList.value))

function resetFilters() {
  search.value = ''
  filterType.value = 'all'
  filterModule.value = 'all'
}

const editorOpen = ref(false)
const editorQuestion = ref(null)
const editorDefaults = ref({})

function openNewQuestion(defaults = {}) {
  playSfx('click')
  editorQuestion.value = null
  editorDefaults.value = defaults
  editorOpen.value = true
}

function openEditQuestion(q) {
  playSfx('click')
  editorQuestion.value = q
  editorDefaults.value = { module: q.module }
  editorOpen.value = true
}

function saveQuestion(q) {
  const editingId = editorQuestion.value?.id
  const exists = editingId && state.userQuestions.some((x) => x.id === editingId)
  const r = exists ? bank.updateQuestion(editingId, q) : bank.addQuestion(q)
  if (!r.ok) {
    toast((r.errors || [r.error]).filter(Boolean).join('；'), 'warn', 4200)
    return
  }
  editorOpen.value = false
  editorQuestion.value = null
  tab.value = 'questions'
  toast(exists ? '题目已更新' : '题目已保存到「我的题库」', 'success')
}

const deleteQuestionTarget = ref(null)

function askDeleteQuestion(q) {
  deleteQuestionTarget.value = q
}

function confirmDeleteQuestion() {
  const q = deleteQuestionTarget.value
  if (!q) return
  if (bank.deleteQuestion(q.id)) toast('题目已删除', 'success')
  else toast('删除失败：只能删除自建题目', 'warn')
  deleteQuestionTarget.value = null
}

const previewQuestion = ref(null)
const previewReveal = ref(false)
const previewResponse = ref('')
const previewDraft = ref('')

function openPreview(q) {
  previewQuestion.value = q
  previewReveal.value = false
  previewResponse.value = q.type === 'fill' ? [] : ''
  previewDraft.value = ''
  playSfx('click')
}

function closePreview() {
  previewQuestion.value = null
}

function copyPreviewToMine() {
  const q = previewQuestion.value
  if (!q) return
  const copy = normalizeForCopy(q)
  previewQuestion.value = null
  editorQuestion.value = null
  editorDefaults.value = { module: copy.module }
  openEditQuestion(copy)
  editorDefaults.value = { ...editorDefaults.value, copy: true }
}

function normalizeForCopy(q) {
  return {
    ...clone(q),
    id: makeId('u'),
    source: 'user',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    examples: undefined
  }
}

function previewIsBuiltin() {
  return previewQuestion.value?.source === 'builtin'
}

function editPreviewQuestion() {
  if (!previewQuestion.value) return
  const q = previewQuestion.value
  previewQuestion.value = null
  openEditQuestion(q)
}

const newQuestionDisabled = computed(() => !allKnowledge.value.some((m) => (m.points || []).length))

/* ---------- 题单 ---------- */
const specModal = ref(false)
const specDraft = ref(null)
const specDraftIsNew = ref(true)
const specSaveError = ref('')
const specResolved = computed(() => (specDraft.value ? resolveSpec(specDraft.value, allQuestions.value) : null))

function newSpec() {
  playSfx('click')
  specDraft.value = normalizeSpec({
    id: makeId('spec'),
    title: '',
    target: 'practice',
    scope: { modules: [], points: [] },
    types: ['choice', 'fill', 'short'],
    source: 'all',
    count: 5,
    difficulty: 'mixed',
    order: 'random'
  })
  specDraftIsNew.value = true
  specSaveError.value = ''
  specModal.value = true
}

function editSpec(spec) {
  playSfx('click')
  specDraft.value = normalizeSpec(clone(spec))
  specDraftIsNew.value = false
  specSaveError.value = ''
  specModal.value = true
}

function saveSpec() {
  if (!specDraft.value) return
  specSaveError.value = ''
  if (!specResolved.value?.questions.length) {
    specSaveError.value = '题单当前匹配 0 道题，先调整范围或题型再保存'
    return
  }
  const next = normalizeSpec(clone(specDraft.value))
  if (!String(next.title || '').trim()) next.title = describeSpec(next, allKnowledge.value)
  next.updatedAt = Date.now()
  bank.addSpec(next)
  specModal.value = false
  specDraft.value = null
  toast('题单已保存', 'success')
}

const copySpec = (spec) => {
  const copy = normalizeSpec({ ...clone(spec), id: makeId('spec'), title: `${spec.title || '我的题单'}（副本）`, createdAt: Date.now(), updatedAt: Date.now() })
  bank.addSpec(copy)
  toast('已复制题单', 'success')
}

const deleteSpecTarget = ref(null)

const specCardResolved = (spec) => resolveSpec(spec, allQuestions.value)

function openSpecPractice(spec) {
  if (!specCardResolved(spec).questions.length) {
    toast('题单当前没有可练习的题目', 'warn')
    return
  }
  playSfx('click')
  router.push({ path: '/hall', query: { practiceSpec: spec.id } })
}

function openSpecPlane(spec) {
  if (!specCardResolved(spec).questions.length) {
    toast('题单当前没有可用于飞机大战的题目', 'warn')
    return
  }
  playSfx('click')
  router.push({ path: '/plane', query: { spec: spec.id } })
}

const shareInfo = ref(null)
const shareCopyText = ref('')

function shareSpec(spec) {
  const encoded = encodeSpecBase64(normalizeSpec(spec))
  const url = `${location.origin}${location.pathname}#/bank?spec=${encoded}`
  shareInfo.value = {
    mode: 'share',
    title: '分享题单',
    note: '对方打开链接后，题库工坊会弹出导入确认；导入会生成一份独立副本。',
    url,
    text: JSON.stringify(normalizeSpec(spec), null, 2)
  }
  playSfx('click')
}

function onlineSpec(spec) {
  const resolved = specCardResolved(spec)
  const codeCount = resolved.questions.filter((q) => q.type === 'code').length
  const stripped = normalizeSpec({
    ...clone(spec),
    id: makeId('spec'),
    target: 'runner',
    types: (spec.types || []).filter((t) => t !== 'code'),
    questionIds: (spec.questionIds || []).filter((id) => {
      const q = allQuestions.value.find((x) => x.id === id)
      return !q || q.type !== 'code'
    }),
    title: `${spec.title || '我的题单'} · 联机`
  })
  const encoded = encodeSpecBase64(stripped)
  const url = `${location.origin}${location.pathname}#/runner?spec=${encoded}`
  shareInfo.value = {
    mode: 'online',
    title: '联机题单',
    note: codeCount
      ? `已剥离 ${codeCount} 道代码题；联机玩家端永远不会收到答案与关键词。重力跑酷（阶段 C）启动后可直接使用此链接。`
      : '题单不含代码题，可直接用于联机重力跑酷。重力跑酷（阶段 C）启动后可直接使用此链接。',
    url,
    text: JSON.stringify(stripped, null, 2),
    codeCount
  }
  playSfx('click')
}

const shareCopied = ref(false)

async function copyShareUrl() {
  if (!shareInfo.value) return
  await copyText(shareInfo.value.url, '题单链接已复制')
  shareCopied.value = true
  setTimeout(() => { shareCopied.value = false }, 1800)
}

function confirmDeleteSpec() {
  const spec = deleteSpecTarget.value
  if (!spec) return
  if (bank.deleteSpec(spec.id)) toast('题单已删除', 'success')
  else toast('题单不存在', 'warn')
  deleteSpecTarget.value = null
}

/* ---------- 知识点 ---------- */
const selectedKmId = ref(allKnowledge.value[0]?.moduleId || '')
const selectedKm = computed(() => allKnowledge.value.find((m) => String(m.moduleId) === String(selectedKmId.value)) || null)
const selectedKmPoints = computed(() => selectedKm.value?.points || [])

function selectModule(m) {
  selectedKmId.value = m.moduleId
  playSfx('click')
}

const moduleModal = ref(false)
const moduleForm = reactive({ mode: 'add', moduleId: '', name: '', summary: '' })
const moduleError = ref('')

function openAddModule() {
  moduleForm.mode = 'add'
  moduleForm.moduleId = ''
  moduleForm.name = ''
  moduleForm.summary = ''
  moduleError.value = ''
  moduleModal.value = true
}

function openEditModule(m) {
  moduleForm.mode = 'edit'
  moduleForm.moduleId = m.moduleId
  moduleForm.name = m.moduleName
  moduleForm.summary = m.summary || ''
  moduleError.value = ''
  moduleModal.value = true
}

function saveModule() {
  moduleError.value = ''
  const r = moduleForm.mode === 'edit'
    ? bank.updateKnowledgeModule(moduleForm.moduleId, { moduleName: moduleForm.name, summary: moduleForm.summary })
    : bank.addKnowledgeModule({ moduleName: moduleForm.name, summary: moduleForm.summary })
  if (!r.ok) {
    moduleError.value = r.error || '保存失败'
    return
  }
  if (moduleForm.mode === 'add') selectedKmId.value = r.module.moduleId
  moduleModal.value = false
  toast(moduleForm.mode === 'edit' ? '知识球已更新' : '知识球已创建，去展厅就能看到它', 'success', 3000)
}

const pointModal = ref(false)
const pointModule = ref(null)
const pointEditing = ref(null)

function isUserPoint(p) {
  return !!p?.user || selectedKm.value?.builtin === false
}

function openAddPoint() {
  if (!selectedKm.value) return
  pointModule.value = selectedKm.value
  pointEditing.value = null
  pointModal.value = true
  playSfx('click')
}

function openEditPoint(p) {
  if (!selectedKm.value || !isUserPoint(p)) return
  pointModule.value = selectedKm.value
  pointEditing.value = p
  pointModal.value = true
  playSfx('click')
}

function savePoint(data) {
  if (!pointModule.value) return
  const r = pointEditing.value
    ? bank.updateKnowledgePoint(pointModule.value.moduleId, pointEditing.value.id, data)
    : bank.addKnowledgePoint(pointModule.value.moduleId, data)
  if (!r.ok) {
    toast(r.error || '保存失败', 'warn', 3200)
    return
  }
  pointModal.value = false
  toast(pointEditing.value ? '知识点已更新，返回展厅即可看到' : '知识点已创建，返回展厅即可看到新光点', 'success', 3200)
}

const pointDelete = ref(null)

function askDeletePoint(p) {
  if (!selectedKm.value) return
  const linked = bank.linkedQuestionsOf(p.id).length
  pointDelete.value = {
    module: selectedKm.value,
    point: p,
    linked,
    policy: linked ? 'block' : 'detach'
  }
}

function confirmDeletePoint() {
  const d = pointDelete.value
  if (!d) return
  const r = bank.deleteKnowledgePoint(d.module.moduleId, d.point.id, { linked: d.linked ? d.policy : 'block' })
  if (!r.ok) {
    toast(r.error || '删除失败', 'warn', 3200)
    return
  }
  pointDelete.value = null
  toast(d.point.user || d.module.builtin === false ? '知识点已删除' : '内置知识点已隐藏，可用「恢复默认」找回', 'success', 3200)
}

const deleteModuleTarget = ref(null)

function askDeleteModule(m) {
  deleteModuleTarget.value = m
}

function confirmDeleteModule() {
  const m = deleteModuleTarget.value
  if (!m) return
  const r = bank.deleteKnowledgeModule(m.moduleId)
  if (!r.ok) {
    toast(r.error || '删除失败', 'warn', 3600)
  } else {
    toast(m.builtin === false ? '知识球已删除' : '内置知识球已隐藏，可用「恢复默认」找回', 'success')
    if (String(selectedKmId.value) === String(m.moduleId)) selectedKmId.value = allKnowledge.value[0]?.moduleId || ''
  }
  deleteModuleTarget.value = null
}

const clearKnowledgeOpen = ref(false)

function askClearAllKnowledge() {
  if (!allPoints.value.length) {
    toast('现在没有可删除的知识点', 'warn')
    return
  }
  clearKnowledgeOpen.value = true
}

function confirmClearAllKnowledge() {
  const r = bank.clearAllKnowledgePoints()
  clearKnowledgeOpen.value = false
  if (String(selectedKmId.value) && !allKnowledge.value.some((m) => String(m.moduleId) === String(selectedKmId.value))) {
    selectedKmId.value = allKnowledge.value[0]?.moduleId || ''
  }
  toast(`已清空 ${r.points} 个知识点；关联自建题已保留并摘除知识点引用`, 'success', 4200)
}

function restoreDefaultKnowledge() {
  const r = bank.restoreBuiltinKnowledge()
  if (!r.points && !r.modules) {
    toast('内置知识本来就是完整的', 'success')
    return
  }
  if (!allKnowledge.value.some((m) => String(m.moduleId) === String(selectedKmId.value))) {
    selectedKmId.value = allKnowledge.value[0]?.moduleId || ''
  }
  toast(`已恢复内置知识：${r.points} 个知识点${r.modules ? '，前端知识球重新显示' : ''}`, 'success', 3600)
}

/* ---------- 导入导出 / 发布 ---------- */
const importPreview = ref(null)
const importPolicy = ref('keep')
const fileInput = ref(null)
const importError = ref('')

function downloadExport() {
  const data = bank.exportBank()
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  a.href = url
  a.download = `星码题库-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast('已导出 JSON 备份', 'success')
}

function chooseFile() {
  importError.value = ''
  fileInput.value?.click()
}

async function onFileSelected(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  importError.value = ''
  try {
    const text = await file.text()
    const report = bank.inspectBank(text)
    if (!report.ok) {
      importError.value = (report.errors || ['文件无法识别']).join('；')
      return
    }
    const payload = JSON.parse(text)
    importPreview.value = { fileName: file.name, payload, report }
    importPolicy.value = 'keep'
  } catch (err) {
    importError.value = '读取失败：' + (err?.message || '文件不是合法 JSON')
  }
}

function confirmImport() {
  if (!importPreview.value) return
  const r = bank.importBankWithPolicy(importPreview.value.payload, { policy: importPolicy.value })
  if (!r.ok) {
    toast((r.errors || ['导入失败']).join('；'), 'warn', 4200)
    return
  }
  toast(`导入完成：${r.counts.questions} 道题 / ${r.counts.knowledgeModules} 颗知识球 / ${r.counts.knowledgePoints} 个知识点 / ${r.counts.specs} 份题单`, 'success', 5000)
  importPreview.value = null
  tab.value = 'questions'
}

const nickname = ref(localStorage.getItem('bank-nickname') || '')
const publishing = ref(false)
const publishResult = ref(null)

const publishableCount = computed(() => state.userQuestions.filter((q) => q.type !== 'code').length)
const userCodeCount = computed(() => state.userQuestions.filter((q) => q.type === 'code').length)

async function doPublish() {
  if (offline) return
  if (!nickname.value.trim()) {
    toast('先填一个昵称，服务器会用它显示出题人', 'warn')
    return
  }
  localStorage.setItem('bank-nickname', nickname.value.trim())
  publishing.value = true
  publishResult.value = null
  const r = await bank.publishBank({ author: nickname.value.trim() })
  publishing.value = false
  publishResult.value = r
  if (r.ok) toast(`已发布 ${r.published} 道题到共享题库`, 'success', 3400)
  else toast(r.error || '发布失败', 'warn', 4200)
}

const clearStage = ref(0)
const clearOpen = ref(false)
const storageBytes = computed(() => Math.max(storageState.bytes || 0, bank.estimateBankBytes()))
const storageKb = computed(() => (storageBytes.value / 1024).toFixed(1))

function openClear() {
  clearStage.value = 1
  clearOpen.value = true
}

function clearWithBackup() {
  downloadExport()
  clearStage.value = 2
  clearOpen.value = false
}

function clearWithoutBackup() {
  clearStage.value = 2
  clearOpen.value = false
}

function confirmClear() {
  bank.clearUserBank()
  clearStage.value = 0
  publishResult.value = null
  toast('题库工坊数据已清空', 'success')
}

function confirmLargeStorage() {
  bank.confirmLargeStorage()
  toast('已允许继续写入：后续保存会忽略 2MB 提示', 'success', 3200)
}

/* ---------- 分享题单导入 ---------- */
const sharedSpec = ref(null)

function acceptSharedSpec() {
  if (!sharedSpec.value) return
  const spec = normalizeSpec({ ...clone(sharedSpec.value), id: makeId('spec'), title: sharedSpec.value.title || '分享题单', updatedAt: Date.now() })
  bank.addSpec(spec)
  sharedSpec.value = null
  tab.value = 'specs'
  toast('分享题单已导入「我的题单」', 'success', 3000)
}

function closeSharedSpec() {
  sharedSpec.value = null
}

function handleRouteQuery() {
  if (String(route.query.tab || '') === 'knowledge') {
    tab.value = 'knowledge'
    router.replace({ path: '/bank' })
    return
  }
  const rawSpec = String(route.query.spec || '')
  if (rawSpec) {
    const spec = decodeSpecBase64(rawSpec)
    if (spec) {
      sharedSpec.value = spec
      tab.value = 'specs'
    } else {
      toast('分享链接无效或已损坏', 'warn', 3200)
    }
    router.replace({ path: '/bank' })
    return
  }
  if (route.query.newQuestion === '1') {
    const moduleId = String(route.query.module || '')
    const pointId = String(route.query.point || '')
    const m = allKnowledge.value.find((x) => String(x.moduleId) === moduleId)
    if (m) {
      openNewQuestion({ module: m.moduleId, point: pointId || m.points?.[0]?.id || '' })
    } else {
      openNewQuestion({})
    }
    router.replace({ path: '/bank' })
  }
}

onMounted(handleRouteQuery)

watch(
  () => route.fullPath,
  () => {
    if (route.name === 'bank' && (route.query.spec || route.query.newQuestion === '1' || route.query.tab)) handleRouteQuery()
  }
)
</script>

<template>
  <div class="bank deep-space">
    <header class="bank-top">
      <button class="btn btn-ghost btn-sm" type="button" @click="goHome">← 返回平台</button>
      <div class="bank-brand">
        <span class="bank-mark">◇</span>
        <div>
          <b>题库工坊</b>
          <span>QUESTION BANK WORKSHOP</span>
        </div>
      </div>
      <div class="bank-top-actions">
        <button v-if="tab === 'questions'" class="btn btn-primary btn-sm" type="button" :disabled="newQuestionDisabled" @click="openNewQuestion({ module: allKnowledge[0]?.moduleId })">+ 新建题目</button>
        <button v-if="tab === 'specs'" class="btn btn-primary btn-sm" type="button" @click="newSpec">+ 新建题单</button>
        <button v-if="tab === 'knowledge'" class="btn btn-primary btn-sm" type="button" @click="openAddPoint">+ 新增知识点</button>
        <button class="btn btn-ghost btn-sm" type="button" @click="downloadExport">导出备份</button>
      </div>
    </header>

    <main class="bank-main">
      <section class="bank-hero">
        <div>
          <p class="bank-kicker">B · 题库工坊</p>
          <h1>把知识做成可以玩的题</h1>
          <p class="hero-copy">所有内容只存在本机；飞机大战、知识展厅和题单分享共用同一套题目与判分规则。</p>
        </div>
        <div class="hero-stats">
          <div class="hs-item"><b>{{ stats.total }}</b><span>题目</span></div>
          <div class="hs-item"><b>{{ stats.bySource.builtin }}</b><span>内置</span></div>
          <div class="hs-item"><b>{{ stats.bySource.user }}</b><span>我的</span></div>
          <div class="hs-item"><b>{{ stats.specs }}</b><span>题单</span></div>
          <div class="hs-item"><b>{{ stats.modules }}</b><span>知识球</span></div>
          <div class="hs-item"><b>{{ stats.points }}</b><span>知识点</span></div>
        </div>
      </section>

      <div v-if="storageState.over" class="storage-alert">
        <span>本地内容已超过 2MB 保护线，新的修改可能没有写入。建议先导出备份。</span>
        <button class="btn btn-amber btn-sm" type="button" @click="confirmLargeStorage">仍要继续写入</button>
      </div>

      <nav class="bank-tabs">
        <button v-for="t in TABS" :key="t.key" type="button" :class="{ active: tab === t.key }" @click="tab = t.key">
          {{ t.label }}
          <span v-if="t.key === 'questions'" class="tab-count">{{ state.userQuestions.length }}</span>
          <span v-if="t.key === 'specs'" class="tab-count">{{ state.userSpecs.length }}</span>
        </button>
      </nav>

      <!-- 我的题库 / 内置题库 -->
      <section v-if="tab === 'questions' || tab === 'builtin'" class="panel">
        <div class="list-toolbar">
          <div class="search-wrap">
            <span class="search-icon">⌕</span>
            <input v-model="search" class="sf-input search-input" type="search" placeholder="搜索题干、标签、知识点 ID…" />
          </div>
          <select v-model="filterType" class="sf-select filter-select">
            <option v-for="o in questionTypeOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <select v-model="filterModule" class="sf-select filter-select wide">
            <option value="all">全部知识球</option>
            <option v-for="m in allKnowledge" :key="m.moduleId" :value="String(m.moduleId)">{{ m.moduleName }}</option>
          </select>
          <button class="btn btn-ghost btn-sm" type="button" @click="resetFilters">清空筛选</button>
          <span class="list-count">
            {{ tab === 'questions' ? '我的题目' : '内置题目' }} {{ visibleList.length }} 道
          </span>
        </div>

        <div v-if="visibleList.length" class="q-grid">
          <article v-for="q in visibleList" :key="q.id" class="q-item">
            <div class="qi-head">
              <span class="tag" :class="q.type === 'code' ? 'tag-green' : q.type === 'fill' ? 'tag-amber' : q.type === 'short' ? 'tag-cream' : 'tag-cyan'">{{ TYPE_LABEL[q.type] }}</span>
              <span class="tag tag-dim">{{ DIFF_LABEL[q.difficulty] || '进阶' }}</span>
              <span class="tag" :class="q.source === 'builtin' ? 'tag-dim' : 'tag-amber'">{{ sourceLabel(q) }}</span>
              <span v-if="q.source === 'user' && bank.isPublished(q)" class="tag tag-green">已发布</span>
              <span v-if="q.type === 'code'" class="tag tag-dim">仅单机</span>
              <span class="qi-id">{{ q.id }}</span>
            </div>
            <p class="qi-stem">{{ q.stem }}</p>
            <div class="qi-tags">
              <span class="tag tag-dim">{{ moduleName(q.module) }}</span>
              <span v-for="pid in (q.points || []).slice(0, 3)" :key="pid" class="tag tag-dim">{{ pointName(pid) }}</span>
              <span v-if="(q.points || []).length > 3" class="tag tag-dim">+{{ q.points.length - 3 }}</span>
            </div>
            <div class="qi-actions">
              <button class="btn btn-ghost btn-sm" type="button" @click="openPreview(q)">预览</button>
              <template v-if="q.source === 'user'">
                <button class="btn btn-ghost btn-sm" type="button" @click="openEditQuestion(q)">编辑</button>
                <button class="btn btn-danger btn-sm" type="button" @click="askDeleteQuestion(q)">删除</button>
              </template>
              <template v-else>
                <button class="btn btn-ghost btn-sm" type="button" @click="openPreview(q); copyPreviewToMine()">复制到我的题库</button>
              </template>
            </div>
          </article>
        </div>
        <div v-else class="empty-state">
          <p>{{ search || filterType !== 'all' || filterModule !== 'all' ? '没有符合筛选条件的题目。' : tab === 'questions' ? '「我的题库」还是空的。' : '内置题库暂无题目。' }}</p>
          <button v-if="tab === 'questions' && !search && filterType === 'all' && filterModule === 'all'" class="btn btn-primary btn-sm" type="button" :disabled="newQuestionDisabled" @click="openNewQuestion({ module: allKnowledge[0]?.moduleId })">新建第一道题</button>
          <button v-else class="btn btn-ghost btn-sm" type="button" @click="resetFilters">清空筛选</button>
        </div>
        <p v-if="newQuestionDisabled" class="hint">先在「我的知识点」里建一个知识点，才能出题。</p>
      </section>

      <!-- 我的题单 -->
      <section v-if="tab === 'specs'" class="panel">
        <div class="spec-head">
          <div>
            <h2>我的题单</h2>
            <p>题单是飞机大战、展厅练习和联机跑酷的唯一取题入口。支持固定题号、范围与随机抽取。</p>
          </div>
          <button class="btn btn-primary btn-sm" type="button" @click="newSpec">+ 新建题单</button>
        </div>

        <div v-if="state.userSpecs.length" class="spec-list">
          <article v-for="spec in state.userSpecs" :key="spec.id" class="spec-item">
            <div class="spec-main">
              <div class="spec-title-row">
                <h3>{{ spec.title || describeSpec(spec, allKnowledge) }}</h3>
                <span class="tag" :class="spec.target === 'runner' ? 'tag-green' : spec.target === 'plane' ? 'tag-cyan' : 'tag-amber'">{{ spec.target === 'runner' ? '联机' : spec.target === 'plane' ? '飞机' : '练习' }}</span>
                <span class="tag tag-dim">{{ spec.order === 'fixed' ? '固定顺序' : '随机顺序' }}</span>
              </div>
              <div class="spec-meta">
                <span>{{ specCardResolved(spec).questions.length }} / {{ spec.questionIds.length || spec.count }} 道可抽</span>
                <span>{{ spec.types.map((t) => TYPE_LABEL[t]).join(' / ') }}</span>
                <span>{{ spec.source === 'all' ? '全部来源' : spec.source === 'builtin' ? '仅内置' : '仅自建' }}</span>
                <span v-if="spec.questionIds.length">固定 {{ spec.questionIds.length }} 题</span>
              </div>
              <div class="spec-scope">
                <span v-if="!spec.scope.modules.length && !spec.scope.points.length" class="tag tag-dim">全部知识点</span>
                <span v-for="mid in spec.scope.modules" :key="mid" class="tag tag-dim">{{ moduleName(mid) }}</span>
                <span v-for="pid in spec.scope.points" :key="pid" class="tag tag-dim">{{ pointName(pid) }}</span>
              </div>
            </div>
            <div class="spec-actions">
              <button class="btn btn-primary btn-sm" type="button" @click="openSpecPractice(spec)">开始练习</button>
              <button class="btn btn-ghost btn-sm" type="button" @click="openSpecPlane(spec)">用此题单开飞机</button>
              <button class="btn btn-ghost btn-sm" type="button" @click="onlineSpec(spec)">生成联机题单</button>
              <button class="btn btn-ghost btn-sm" type="button" @click="shareSpec(spec)">分享</button>
              <button class="btn btn-ghost btn-sm" type="button" @click="editSpec(spec)">编辑</button>
              <button class="btn btn-ghost btn-sm" type="button" @click="copySpec(spec)">复制</button>
              <button class="btn btn-danger btn-sm" type="button" @click="deleteSpecTarget = spec">删除</button>
            </div>
          </article>
        </div>
        <div v-else class="empty-state">
          <p>还没有题单。建一份「闭包 5 题」，就能在展厅、飞机和联机里复用。</p>
          <button class="btn btn-primary btn-sm" type="button" @click="newSpec">创建第一份题单</button>
        </div>
      </section>

      <!-- 我的知识点 -->
      <section v-if="tab === 'knowledge'" class="panel km-panel">
        <div class="km-layout">
          <aside class="km-side">
            <div class="km-side-head">
              <div>
                <div class="pd-kicker">知识球</div>
                <h3>{{ allKnowledge.length }} 颗知识球</h3>
              </div>
              <button class="btn btn-ghost btn-sm" type="button" @click="openAddModule">+ 知识球</button>
            </div>
            <p class="hint">默认装的是前端知识；也可以按学科新建知识球，例如 web、Python、英语四级。知识点、题目、代码各自独立，只建知识点也可以。</p>
            <div class="km-modules">
              <button
                v-for="(m, i) in allKnowledge"
                :key="m.moduleId"
                type="button"
                class="km-module"
                :class="{ on: String(selectedKmId) === String(m.moduleId), mine: m.builtin === false }"
                @click="selectModule(m)"
              >
                <span class="km-module-id">{{ String(i + 1).padStart(2, '0') }}</span>
                <span class="km-module-name">{{ m.moduleName }}</span>
                <span class="km-module-count">{{ (m.points || []).length }}</span>
              </button>
            </div>
            <div class="km-bulk-actions">
              <button class="btn btn-danger btn-sm" type="button" @click="askClearAllKnowledge">全部删除</button>
              <button class="btn btn-ghost btn-sm" type="button" @click="restoreDefaultKnowledge">恢复默认</button>
            </div>
            <p class="hint">{{ state.userKnowledge.length }} 颗自建球 · {{ allPoints.length }} 个知识点</p>
          </aside>

          <div class="km-content">
            <template v-if="selectedKm">
              <div class="km-head">
                <div>
                  <div class="pd-kicker">知识球 · {{ selectedKm.builtin === false ? '我的' : '内置' }}</div>
                  <h2>{{ selectedKm.moduleName }}</h2>
                  <p>{{ selectedKm.summary || '这颗知识球还没有摘要。' }}</p>
                </div>
                <div class="km-head-actions">
                  <button v-if="selectedKm.builtin === false" class="btn btn-ghost btn-sm" type="button" @click="openEditModule(selectedKm)">编辑知识球</button>
                  <button class="btn btn-danger btn-sm" type="button" @click="askDeleteModule(selectedKm)">删除知识球</button>
                  <button class="btn btn-primary btn-sm" type="button" @click="openAddPoint">+ 新增知识点</button>
                </div>
              </div>
              <p class="km-note">知识点、题目、代码可以分开维护：只建知识点、只传题都可以。保存后展厅会实时看到变化；内置知识点可以删除，也能用「恢复默认」找回。</p>
              <div v-if="selectedKmPoints.length" class="km-points">
                <article v-for="p in selectedKmPoints" :key="p.id" class="km-point">
                  <div class="kmp-head">
                    <div>
                      <span class="kmp-id">{{ p.categoryName || p.id }}</span>
                      <h3>{{ p.name }}</h3>
                    </div>
                    <span class="tag" :class="isUserPoint(p) ? 'tag-amber' : 'tag-dim'">{{ isUserPoint(p) ? '我的' : '只读' }}</span>
                  </div>
                  <p class="kmp-summary">{{ p.summary || '—' }}</p>
                  <div class="kmp-meta">
                    <span>{{ (p.bullets || []).length }} 条要点</span>
                    <span>{{ (p.pitfalls || []).length }} 个坑</span>
                    <span>关联题目 {{ bank.linkedQuestionsOf(p.id).length }}</span>
                    <span class="tag tag-dim">{{ p.lang === 'vue' ? 'Vue' : 'JS' }}</span>
                  </div>
                  <div class="kmp-actions">
                    <button v-if="isUserPoint(p)" class="btn btn-ghost btn-sm" type="button" @click="openEditPoint(p)">编辑</button>
                    <button class="btn btn-danger btn-sm" type="button" @click="askDeletePoint(p)">删除</button>
                    <span v-if="!isUserPoint(p)" class="hint">内置知识点只读，可删除后补充自己的</span>
                  </div>
                </article>
              </div>
              <div v-else class="empty-state">
                <p>这颗知识球还没有知识点，可以只加知识点，不配题和代码。</p>
                <button class="btn btn-primary btn-sm" type="button" @click="openAddPoint">创建第一个知识点</button>
              </div>
            </template>
            <div v-else class="empty-state"><p>选择一颗知识球查看知识点。</p></div>
          </div>
        </div>
      </section>

      <!-- 导入导出 / 发布 -->
      <section v-if="tab === 'io'" class="panel io-panel">
        <div class="io-grid">
          <article class="io-card">
            <div class="io-kicker">EXPORT</div>
            <h3>导出 JSON 备份</h3>
            <p>导出我的题目、自建知识球 / 知识点、题单；不包含内置题库和学习进度。建议每次大批量修改后备份。</p>
            <div class="io-counts">
              <span>{{ state.userQuestions.length }} 题</span>
              <span>{{ state.userKnowledge.length }} 颗自建球</span>
              <span>{{ state.userPoints.length + state.userKnowledge.reduce((n, m) => n + (m.points?.length || 0), 0) }} 知识点</span>
              <span>{{ state.userSpecs.length }} 题单</span>
            </div>
            <button class="btn btn-primary" type="button" @click="downloadExport">下载 {{ new Date().toISOString().slice(0, 10) }}.json</button>
          </article>

          <article class="io-card">
            <div class="io-kicker">IMPORT</div>
            <h3>导入与合并</h3>
            <p>可只导入知识点、只导入题目，或只导入题单，不要求一次带齐。导入后先预览数量，再选择冲突策略；重建的知识球 / 知识点 / 题目会重新分配 ID，避免覆盖内置内容。</p>
            <input ref="fileInput" class="hidden-file" type="file" accept="application/json,.json" @change="onFileSelected" />
            <button class="btn btn-ghost" type="button" @click="chooseFile">选择 JSON 文件</button>
            <p v-if="importError" class="io-error">{{ importError }}</p>
          </article>

          <article class="io-card">
            <div class="io-kicker">PUBLISH</div>
            <h3>发布到共享题库</h3>
            <p v-if="offline" class="io-warn">离线单文件版没有服务器，请使用「导出 / 分享」；代码题始终不参与联机。</p>
            <template v-else>
              <p>只发布选择题 / 填空题 / 问答题，服务器不会把答案下发给玩家。代码题不参与发布。</p>
              <label class="io-field">
                <span>出题昵称</span>
                <input v-model="nickname" class="sf-input" maxlength="16" placeholder="例如：小码同学" />
              </label>
              <div class="io-counts">
                <span>可发布 {{ publishableCount }} 题</span>
                <span>排除代码 {{ userCodeCount }} 题</span>
              </div>
              <button class="btn btn-primary" type="button" :disabled="publishing" @click="doPublish">{{ publishing ? '发布中…' : '发布到服务器' }}</button>
              <div v-if="publishResult" class="publish-result" :class="{ bad: !publishResult.ok }">
                <b>{{ publishResult.ok ? '发布成功' : '发布失败' }}</b>
                <span v-if="publishResult.ok">已发布 {{ publishResult.published }} 题；排除代码 {{ publishResult.excludedCode }} 题</span>
                <span v-else>{{ publishResult.error }}<template v-if="publishResult.excludedCode">（排除代码 {{ publishResult.excludedCode }} 题）</template></span>
              </div>
            </template>
          </article>

          <article class="io-card danger-card">
            <div class="io-kicker">CLEAR</div>
            <h3>清空我的题库</h3>
            <p>只清空题库工坊数据，不删除学习进度、错题本和内置题库。操作需要二次确认，建议先导出备份。</p>
            <div class="io-counts"><span>当前约 {{ storageKb }} KB</span><span>保护线 2 MB</span></div>
            <button class="btn btn-danger" type="button" @click="openClear">清空我的题库…</button>
          </article>
        </div>
      </section>
    </main>

    <QuestionEditor
      :open="editorOpen"
      :question="editorQuestion"
      :modules="allKnowledge"
      :defaults="editorDefaults"
      @close="editorOpen = false"
      @save="saveQuestion"
    />

    <KnowledgePointEditor
      :open="pointModal"
      :module="pointModule"
      :point="pointEditing"
      @close="pointModal = false"
      @save="savePoint"
    />

    <AppModal :open="!!previewQuestion" :title="previewQuestion ? `题目预览 · ${previewQuestion.id}` : '题目预览'" width="lg" @close="closePreview">
      <template v-if="previewQuestion">
        <div class="preview-meta">
          <span class="tag tag-cyan">{{ TYPE_LABEL[previewQuestion.type] }}</span>
          <span class="tag tag-dim">{{ previewQuestion.source === 'builtin' ? '内置' : '我的' }}</span>
          <span class="tag tag-dim">{{ moduleName(previewQuestion.module) }}</span>
          <span v-if="previewQuestion.source === 'user' && bank.isPublished(previewQuestion)" class="tag tag-green">已发布</span>
          <span class="tag tag-dim">{{ previewQuestion.points?.map(pointName).join(' / ') }}</span>
        </div>
        <QuestionRenderer
          :question="previewQuestion"
          :model-value="previewResponse"
          :draft-code="previewDraft"
          :reveal="previewReveal"
          :code-timeout="5"
          @update:model-value="previewResponse = $event"
          @update:draft-code="previewDraft = $event"
        />
      </template>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="closePreview">关闭</button>
        <button class="btn btn-ghost" type="button" @click="previewReveal = !previewReveal">{{ previewReveal ? '隐藏答案' : '看答案' }}</button>
        <button v-if="previewQuestion?.source === 'user'" class="btn btn-primary" type="button" @click="editPreviewQuestion">编辑</button>
        <button v-else class="btn btn-primary" type="button" @click="copyPreviewToMine">复制到我的题库</button>
      </template>
    </AppModal>

    <AppModal :open="specModal" :title="specDraftIsNew ? '新建题单' : '编辑题单'" subtitle="范围 → 题型 → 来源 → 难度 → 顺序 → 数量；预览会实时统计可用题目。" width="lg" @close="specModal = false">
      <template v-if="specDraft">
        <label class="spec-title-field">
          <span>题单名称</span>
          <input v-model="specDraft.title" class="sf-input" maxlength="40" placeholder="例如：闭包与作用域 · 周测" />
        </label>
        <QuizBuilder :spec="specDraft" :questions="allQuestions" :modules="allKnowledge" allow-code @update:spec="specDraft = $event" />
        <p v-if="specResolved" class="spec-live-note">
          当前匹配 {{ specResolved.available }} 道，实际生成 {{ specResolved.questions.length }} 道
          <template v-if="specResolved.questions.some((q) => q.type === 'code')">（含代码题；用于飞机 / 练习可用，联机题单会自动剥离）</template>
        </p>
        <p v-if="specSaveError" class="io-error">{{ specSaveError }}</p>
      </template>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="specModal = false">取消</button>
        <button class="btn btn-primary" type="button" @click="saveSpec">保存题单</button>
      </template>
    </AppModal>

    <AppModal :open="moduleModal" :title="moduleForm.mode === 'edit' ? '编辑知识球' : '新建知识球'" subtitle="不限制数量。每颗球可以是一个学科或练习主题，例如 web、Python、英语四级。" width="sm" @close="moduleModal = false">
      <div class="io-fields">
        <label class="io-field"><span>知识球名称</span><input v-model="moduleForm.name" class="sf-input" maxlength="24" placeholder="例如：Python、英语四级、我的项目复盘" /></label>
        <label class="io-field"><span>一句话说明</span><textarea v-model="moduleForm.summary" class="sf-input" rows="3" placeholder="展厅悬停和侧边面板会展示。"></textarea></label>
        <p v-if="moduleError" class="io-error">{{ moduleError }}</p>
      </div>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="moduleModal = false">取消</button>
        <button class="btn btn-primary" type="button" @click="saveModule">保存知识球</button>
      </template>
    </AppModal>

    <AppModal :open="!!shareInfo" :title="shareInfo?.title || '分享题单'" width="md" @close="shareInfo = null">
      <template v-if="shareInfo">
        <p class="share-note">{{ shareInfo.note }}</p>
        <div v-if="shareInfo.codeCount" class="share-warning">代码题不参与联机：已从分享/联机题单中剔除 {{ shareInfo.codeCount }} 道。</div>
        <label class="io-field">
          <span>链接</span>
          <textarea class="sf-input share-url" rows="3" readonly :value="shareInfo.url"></textarea>
        </label>
        <label class="io-field">
          <span>题单 JSON</span>
          <textarea class="sf-input share-json" rows="7" readonly :value="shareInfo.text"></textarea>
        </label>
        <p class="hint">接收者打开链接后，题库工坊会弹出导入确认；联机链接在阶段 C 的重力跑酷上线后可直接使用。</p>
      </template>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="shareInfo = null">关闭</button>
        <button class="btn btn-primary" type="button" @click="copyShareUrl">{{ shareCopied ? '已复制' : '复制链接' }}</button>
      </template>
    </AppModal>

    <AppModal :open="!!importPreview" title="导入预览" subtitle="先选择冲突策略，再执行导入；导入不会修改内置题库。" width="md" @close="importPreview = null">
      <template v-if="importPreview">
        <p class="import-file">文件：{{ importPreview.fileName }}</p>
        <div class="import-counts">
          <span><b>{{ importPreview.report.counts.questions }}</b> 题</span>
          <span><b>{{ importPreview.report.counts.knowledgeModules }}</b> 知识球</span>
          <span><b>{{ importPreview.report.counts.knowledgePoints }}</b> 知识点</span>
          <span><b>{{ importPreview.report.counts.specs }}</b> 题单</span>
        </div>
        <p v-if="importPreview.report.exportedAt" class="hint">导出时间：{{ importPreview.report.exportedAt }}</p>
        <div class="policy-group">
          <label class="policy-item" :class="{ on: importPolicy === 'keep' }">
            <input v-model="importPolicy" type="radio" value="keep" />
            <div><b>保留冲突</b><span>同 ID 的我的内容换新 ID，两份都保留（推荐）</span></div>
          </label>
          <label class="policy-item" :class="{ on: importPolicy === 'overwrite' }">
            <input v-model="importPolicy" type="radio" value="overwrite" />
            <div><b>覆盖我的内容</b><span>同 ID 覆盖本机自建题目 / 题单 / 知识点，内置不受影响</span></div>
          </label>
        </div>
        <p v-if="importPreview.report.errors?.length" class="io-error">{{ importPreview.report.errors.join('；') }}</p>
      </template>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="importPreview = null">取消</button>
        <button class="btn btn-primary" type="button" @click="confirmImport">开始导入</button>
      </template>
    </AppModal>

    <AppModal :open="!!sharedSpec" title="收到分享题单" subtitle="确认后会生成一份独立副本，不会覆盖你已有的题单。" width="md" @close="closeSharedSpec">
      <template v-if="sharedSpec">
        <h3 class="shared-title">{{ sharedSpec.title || '未命名题单' }}</h3>
        <div class="import-counts">
          <span><b>{{ resolveSpec(sharedSpec, allQuestions).questions.length }}</b> 道可抽</span>
          <span>{{ sharedSpec.types.map((t) => TYPE_LABEL[t]).join(' / ') }}</span>
          <span>{{ sharedSpec.scope.modules.length + sharedSpec.scope.points.length }} 个范围</span>
        </div>
        <p class="hint">分享题单只会导入题单本身；如果它引用了你本机没有的题目，实际可抽数量可能减少。</p>
      </template>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="closeSharedSpec">忽略</button>
        <button class="btn btn-primary" type="button" @click="acceptSharedSpec">导入题单</button>
      </template>
    </AppModal>

    <AppModal :open="!!pointDelete" title="删除知识点？" width="sm" :close-on-backdrop="false" @close="pointDelete = null">
      <template v-if="pointDelete">
        <p class="confirm-copy">
          将删除「{{ pointDelete.point.name }}」。
          <template v-if="pointDelete.point.user">这是一个自建知识点。</template>
          <template v-else>这是内置知识点，删除后会从展厅隐藏，可用「恢复默认」找回。</template>
          现有 {{ pointDelete.linked }} 道自建题目引用它。
        </p>
        <div v-if="pointDelete.linked" class="policy-group">
          <label class="policy-item" :class="{ on: pointDelete.policy === 'block' }">
            <input v-model="pointDelete.policy" type="radio" value="block" />
            <div><b>阻止删除</b><span>先去编辑这些题目，把它们挂到别的知识点</span></div>
          </label>
          <label class="policy-item" :class="{ on: pointDelete.policy === 'remove' }">
            <input v-model="pointDelete.policy" type="radio" value="remove" />
            <div><b>同时删除关联题目</b><span>会删除 {{ pointDelete.linked }} 道自建题，不可恢复</span></div>
          </label>
          <label class="policy-item" :class="{ on: pointDelete.policy === 'detach' }">
            <input v-model="pointDelete.policy" type="radio" value="detach" />
            <div><b>保留题目并摘除引用</b><span>题目会变成无知识点，可能无法被题单按点抽到</span></div>
          </label>
        </div>
      </template>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="pointDelete = null">取消</button>
        <button class="btn btn-danger" type="button" @click="confirmDeletePoint">确认删除</button>
      </template>
    </AppModal>

    <AppModal :open="clearStage === 1" title="清空我的题库？" subtitle="此操作不可恢复；只影响自建内容，不影响内置题库与学习进度。" width="sm" @close="clearOpen = false; clearStage = 0">
      <p class="confirm-copy">建议先导出 JSON 备份，再清空。清空后：我的题目、题单、自建知识球 / 知识点和发布标记会全部移除。</p>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="clearOpen = false; clearStage = 0">取消</button>
        <button class="btn btn-ghost" type="button" @click="clearWithoutBackup">仍要继续</button>
        <button class="btn btn-amber" type="button" @click="clearWithBackup">先导出备份</button>
      </template>
    </AppModal>

    <ConfirmDialog
      :open="clearStage === 2"
      title="再次确认清空"
      message="这是第二次确认。清空后无法恢复，请确认已经导出备份。"
      confirm-text="确认清空"
      cancel-text="保留数据"
      danger
      @confirm="confirmClear"
      @cancel="clearStage = 0"
    />

    <ConfirmDialog
      :open="!!deleteQuestionTarget"
      title="删除题目？"
      :message="deleteQuestionTarget ? `将删除自建题目「${deleteQuestionTarget.id}」。引用它的题单会自动少抽一题。` : ''"
      confirm-text="删除"
      danger
      @confirm="confirmDeleteQuestion"
      @cancel="deleteQuestionTarget = null"
    />

    <ConfirmDialog
      :open="!!deleteSpecTarget"
      title="删除题单？"
      :message="deleteSpecTarget ? `将删除题单「${deleteSpecTarget.title || deleteSpecTarget.id}」，题目本身不会删除。` : ''"
      confirm-text="删除"
      danger
      @confirm="confirmDeleteSpec"
      @cancel="deleteSpecTarget = null"
    />

    <ConfirmDialog
      :open="!!deleteModuleTarget"
      title="删除知识球？"
      :message="deleteModuleTarget
        ? `将删除「${deleteModuleTarget.moduleName}」这颗知识球${deleteModuleTarget.builtin === false ? '及其知识点' : '（内置球会从展厅隐藏）'}；球下还有自建题目时会拒绝删除。`
        : ''"
      confirm-text="删除知识球"
      danger
      @confirm="confirmDeleteModule"
      @cancel="deleteModuleTarget = null"
    />

    <ConfirmDialog
      :open="clearKnowledgeOpen"
      title="全部删除知识点？"
      :message="`会清空所有知识球里的 ${allPoints.length} 个知识点；题目、代码和知识球本身会保留，自建题与知识点的关联会被摘除。内置知识点可用「恢复默认」找回。`"
      confirm-text="全部删除"
      danger
      @confirm="confirmClearAllKnowledge"
      @cancel="clearKnowledgeOpen = false"
    />
  </div>
</template>

<style scoped>
.bank { min-height: 100vh; padding-bottom: 50px; }
.bank-top {
  position: sticky;
  top: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px clamp(16px, 3.4vw, 42px);
  background: rgba(4, 11, 20, 0.9);
  border-bottom: 1px solid rgba(87, 242, 255, 0.12);
  backdrop-filter: blur(14px);
}
.bank-brand { display: flex; align-items: center; gap: 9px; flex: 1; min-width: 0; }
.bank-mark { width: 32px; height: 32px; display: grid; place-items: center; color: #57f2ff; border: 1px solid rgba(87, 242, 255, 0.38); border-radius: 9px; font-size: 16px; background: rgba(87, 242, 255, 0.05); }
.bank-brand b { display: block; font-size: 14px; letter-spacing: 0.1em; color: #eaf7ff; }
.bank-brand span { display: block; margin-top: 2px; font-size: 7.5px; letter-spacing: 0.16em; color: #4f6b85; }
.bank-top-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.bank-main { max-width: 1180px; margin: 0 auto; padding: 26px clamp(16px, 3.4vw, 42px) 0; }

.bank-hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; margin-bottom: 20px; }
.bank-kicker { margin: 0 0 6px; font-size: 10px; letter-spacing: 0.22em; color: #57f2ff; }
.bank-hero h1 { margin: 0; font-size: clamp(22px, 2.8vw, 30px); letter-spacing: 0.03em; color: #f1fcff; }
.hero-copy { margin: 8px 0 0; font-size: 11.5px; line-height: 1.7; color: #7f9ab5; max-width: 560px; }
.hero-stats { display: flex; gap: 8px; flex-wrap: wrap; }
.hs-item { min-width: 58px; padding: 8px 10px; border: 1px solid rgba(87, 242, 255, 0.12); border-radius: 10px; background: rgba(5, 15, 27, 0.55); text-align: center; }
.hs-item b { display: block; font-family: var(--mono, monospace); font-size: 17px; color: #57f2ff; }
.hs-item span { font-size: 9px; color: #64809a; }

.storage-alert { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; padding: 9px 12px; border-radius: 9px; border: 1px solid rgba(255, 184, 77, 0.35); background: rgba(255, 184, 77, 0.07); color: #e6c58d; font-size: 11.5px; }

.bank-tabs { display: flex; gap: 2px; border-bottom: 1px solid rgba(87, 242, 255, 0.12); margin-bottom: 18px; overflow-x: auto; scrollbar-width: none; }
.bank-tabs::-webkit-scrollbar { display: none; }
.bank-tabs button { position: relative; padding: 10px 14px 11px; border: 0; background: none; color: #7f9ab5; font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
.bank-tabs button.active { color: #57f2ff; }
.bank-tabs button.active::after { content: ''; position: absolute; left: 12px; right: 12px; bottom: -1px; height: 2px; border-radius: 2px; background: #57f2ff; box-shadow: 0 0 12px rgba(87, 242, 255, 0.65); }
.tab-count { margin-left: 5px; font-size: 9.5px; color: #4f6b85; font-family: var(--mono, monospace); }

.panel { animation: fadeIn 0.2s ease; }
.list-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.search-wrap { position: relative; flex: 1; min-width: 180px; }
.search-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: #4f6b85; font-size: 14px; }
.sf-input { padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(87, 242, 255, 0.18); background: rgba(3, 10, 19, 0.7); color: #dff3ff; font: inherit; font-size: 12px; line-height: 1.7; outline: none; resize: vertical; width: 100%; }
.sf-input:focus { border-color: rgba(87, 242, 255, 0.55); }
.search-input { padding-left: 28px; }
.filter-select { width: 112px; flex: none; padding: 7px 8px; border-radius: 8px; border: 1px solid rgba(87, 242, 255, 0.18); background: #071523; color: #dff3ff; font: inherit; font-size: 11.5px; outline: none; }
.filter-select.wide { width: 200px; }
.list-count { margin-left: auto; font-size: 10.5px; color: #64809a; }

.q-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.q-item { display: flex; flex-direction: column; gap: 8px; padding: 12px 13px; border: 1px solid rgba(87, 242, 255, 0.11); border-radius: 12px; background: rgba(6, 17, 30, 0.6); transition: border-color 0.16s, background 0.16s; }
.q-item:hover { border-color: rgba(87, 242, 255, 0.28); background: rgba(8, 22, 38, 0.8); }
.qi-head { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.qi-id { margin-left: auto; font-family: var(--mono, monospace); font-size: 9px; color: #4f6b85; }
.qi-stem { margin: 0; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: 12.5px; line-height: 1.7; color: #d4e8f5; min-height: 43px; }
.qi-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.qi-actions { display: flex; gap: 5px; flex-wrap: wrap; padding-top: 2px; }

.empty-state { border: 1px dashed rgba(87, 242, 255, 0.2); border-radius: 12px; padding: 40px 20px; text-align: center; color: #7f9ab5; font-size: 12px; }
.empty-state p { margin: 0 0 14px; }
.hint { font-size: 10.5px; line-height: 1.7; color: #64809a; margin: 8px 0 0; }

.spec-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 14px; }
.spec-head h2 { margin: 0; font-size: 18px; color: #eaf7ff; }
.spec-head p { margin: 5px 0 0; font-size: 11px; color: #64809a; line-height: 1.7; }
.spec-list { display: flex; flex-direction: column; gap: 9px; }
.spec-item { display: flex; gap: 14px; align-items: stretch; justify-content: space-between; padding: 14px; border: 1px solid rgba(87, 242, 255, 0.12); border-radius: 12px; background: rgba(6, 17, 30, 0.6); flex-wrap: wrap; }
.spec-main { min-width: 0; flex: 1; }
.spec-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.spec-title-row h3 { margin: 0 5px 0 0; font-size: 15px; color: #eaf7ff; }
.spec-meta { display: flex; gap: 5px 12px; flex-wrap: wrap; margin-top: 6px; font-size: 10.5px; color: #7f9ab5; }
.spec-scope { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 7px; }
.spec-actions { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; justify-content: flex-end; max-width: 460px; }
.spec-title-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.spec-title-field > span { font-size: 11px; color: #8fa8bd; }
.spec-live-note { margin: 8px 0 0; font-size: 10.5px; color: #57f2ff; line-height: 1.6; }

.km-panel { padding-top: 2px; }
.km-layout { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 16px; }
.km-side { border: 1px solid rgba(87, 242, 255, 0.12); border-radius: 12px; padding: 12px; background: rgba(5, 14, 26, 0.55); align-self: start; position: sticky; top: 76px; }
.km-side-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.km-side-head h3 { margin: 3px 0 0; font-size: 14px; color: #eaf7ff; }
.pd-kicker { font-size: 9px; letter-spacing: 0.16em; color: #64809a; }
.km-bulk-actions { display: flex; gap: 6px; margin: 4px 0 2px; }
.km-bulk-actions .btn { flex: 1; }
.km-modules { display: flex; flex-direction: column; gap: 3px; max-height: 470px; overflow-y: auto; margin: 10px 0 6px; }
.km-module { display: grid; grid-template-columns: 26px 1fr auto; align-items: center; gap: 6px; padding: 6px 7px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: #8fa8bd; font: inherit; font-size: 10.5px; text-align: left; cursor: pointer; }
.km-module:hover { background: rgba(87, 242, 255, 0.05); }
.km-module.on { border-color: rgba(87, 242, 255, 0.4); background: rgba(87, 242, 255, 0.08); color: #57f2ff; }
.km-module.mine { border-style: dashed; }
.km-module-id { font-family: var(--mono, monospace); font-size: 9px; color: #64809a; }
.km-module-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.km-module-count { font-family: var(--mono, monospace); font-size: 9px; color: #4f6b85; }
.km-content { min-width: 0; }
.km-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 4px 2px 12px; border-bottom: 1px solid rgba(87, 242, 255, 0.1); }
.km-head h2 { margin: 4px 0 0; font-size: 20px; color: #f1fcff; }
.km-head p { margin: 6px 0 0; font-size: 11px; color: #7f9ab5; line-height: 1.7; max-width: 620px; }
.km-head-actions { display: flex; gap: 5px; flex-wrap: wrap; justify-content: flex-end; }
.km-note { margin: 9px 0 12px; font-size: 10px; color: #64809a; }
.km-points { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.km-point { border: 1px solid rgba(87, 242, 255, 0.11); border-radius: 10px; background: rgba(6, 17, 30, 0.55); padding: 11px; display: flex; flex-direction: column; gap: 6px; }
.kmp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.kmp-id { font-family: var(--mono, monospace); font-size: 9px; color: #57f2ff; }
.kmp-head h3 { margin: 2px 0 0; font-size: 12.5px; line-height: 1.4; color: #eaf7ff; }
.kmp-summary { margin: 0; font-size: 10.5px; line-height: 1.65; color: #8fa8bd; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.kmp-meta { display: flex; flex-wrap: wrap; gap: 4px 9px; margin-top: auto; font-size: 9.5px; color: #64809a; }
.kmp-actions { display: flex; gap: 5px; flex-wrap: wrap; }

.io-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.io-card { border: 1px solid rgba(87, 242, 255, 0.12); border-radius: 12px; padding: 16px; background: rgba(5, 14, 26, 0.6); }
.io-kicker { font-size: 8.5px; letter-spacing: 0.22em; color: #57f2ff; }
.io-card h3 { margin: 5px 0 7px; font-size: 15px; color: #eaf7ff; }
.io-card p { margin: 0 0 11px; font-size: 10.5px; line-height: 1.75; color: #7f9ab5; }
.io-card .btn { margin-top: 3px; }
.io-warn { color: #ffb84d !important; }
.io-counts { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 11px; font-size: 10px; color: #64809a; }
.io-counts span { padding: 2px 7px; border-radius: 4px; background: rgba(87, 242, 255, 0.05); }
.io-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 9px; }
.io-field > span { font-size: 10.5px; color: #8fa8bd; }
.io-fields { display: flex; flex-direction: column; gap: 10px; }
.io-error { margin: 7px 0 0; font-size: 10.5px; line-height: 1.6; color: #ff8fa3; }
.hidden-file { display: none; }
.publish-result { margin-top: 10px; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(157, 255, 106, 0.3); background: rgba(157, 255, 106, 0.06); font-size: 10.5px; color: #bfffc2; display: flex; flex-direction: column; gap: 3px; }
.publish-result.bad { border-color: rgba(255, 62, 99, 0.32); background: rgba(255, 62, 99, 0.06); color: #ffb3c2; }
.danger-card { border-color: rgba(255, 62, 99, 0.22); }
.danger-card .io-kicker { color: #ff6b84; }

.preview-meta { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 9px; }
.share-note { margin: 0 0 10px; font-size: 11px; line-height: 1.75; color: #8fa8bd; }
.share-warning { margin-bottom: 10px; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(255, 184, 77, 0.35); background: rgba(255, 184, 77, 0.06); font-size: 10.5px; color: #ffb84d; }
.share-url, .share-json { font-family: var(--mono, monospace); font-size: 10px; color: #b9d0e2; }
.import-file { margin: 0 0 8px; font-size: 11px; color: #b9d0e2; }
.import-counts { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.import-counts span { padding: 5px 9px; border-radius: 6px; border: 1px solid rgba(87, 242, 255, 0.14); font-size: 10.5px; color: #8fa8bd; }
.import-counts b { color: #57f2ff; font-family: var(--mono, monospace); font-size: 13px; }
.policy-group { display: flex; flex-direction: column; gap: 7px; margin-top: 8px; }
.policy-item { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1px solid rgba(87, 242, 255, 0.14); border-radius: 8px; cursor: pointer; }
.policy-item.on { border-color: rgba(87, 242, 255, 0.55); background: rgba(87, 242, 255, 0.06); }
.policy-item input { margin-top: 3px; accent-color: #57f2ff; flex: none; }
.policy-item b { display: block; font-size: 11px; color: #dff3ff; }
.policy-item span { display: block; margin-top: 2px; font-size: 10px; color: #64809a; line-height: 1.6; }
.shared-title { margin: 0 0 10px; font-size: 17px; color: #eaf7ff; }
.confirm-copy { margin: 0 0 4px; font-size: 12px; line-height: 1.8; color: #b7ccdd; white-space: pre-wrap; }

@media (max-width: 980px) {
  .q-grid, .km-points, .io-grid { grid-template-columns: 1fr; }
  .km-layout { grid-template-columns: 220px minmax(0, 1fr); }
  .spec-actions { max-width: none; justify-content: flex-start; }
}
@media (max-width: 720px) {
  .bank-top { flex-wrap: wrap; gap: 8px; padding: 10px 12px; }
  .bank-brand { order: 2; flex-basis: 60%; }
  .bank-top-actions { order: 3; flex-basis: 100%; justify-content: stretch; }
  .bank-top-actions .btn { flex: 1; }
  .bank-top > .btn { order: 1; }
  .bank-tabs button { padding: 9px 8px 10px; font-size: 11.5px; }
  .tab-count { display: none; }
  .bank-main { padding: 16px 12px 0; }
  .bank-hero h1 { font-size: 22px; }
  .hero-stats { width: 100%; justify-content: space-between; }
  .hs-item { flex: 1; min-width: 0; }
  .km-layout { grid-template-columns: 1fr; }
  .km-side { position: static; }
  .km-modules { max-height: 210px; }
  .list-toolbar { align-items: stretch; }
  .search-wrap { flex-basis: 100%; }
  .filter-select, .filter-select.wide { flex: 1; width: auto; }
  .list-count { margin-left: 0; }
  .spec-item { flex-direction: column; }
  .spec-actions { justify-content: flex-start; }
  .panel { padding-bottom: 20px; }
}
</style>