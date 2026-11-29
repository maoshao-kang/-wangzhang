<script setup>
import { reactive, ref, watch } from 'vue'
import AppModal from './AppModal.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  module: { type: Object, default: null },
  point: { type: Object, default: null }
})
const emit = defineEmits(['close', 'save'])
const error = ref('')
const form = reactive({ name: '', summary: '', bulletsText: '', pitfallsText: '', snippet: '', lang: 'js' })

watch(
  () => props.open,
  (v) => {
    if (!v) return
    const p = props.point
    form.name = p?.name || ''
    form.summary = p?.summary || ''
    form.bulletsText = (p?.bullets || []).join('\n')
    form.pitfallsText = (p?.pitfalls || []).join('\n')
    form.snippet = p?.snippet || ''
    form.lang = p?.lang === 'vue' ? 'vue' : 'js'
    error.value = ''
  },
  { immediate: true }
)

function save() {
  if (!form.name.trim()) {
    error.value = '知识点名称不能为空'
    return
  }
  emit('save', {
    name: form.name.trim(),
    summary: form.summary.trim(),
    bullets: form.bulletsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 6),
    pitfalls: form.pitfallsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4),
    snippet: form.snippet,
    lang: form.lang
  })
}
</script>

<template>
  <AppModal
    :open="open"
    :title="point ? '编辑知识点' : '新增知识点'"
    :subtitle="module ? `知识球 · ${module.moduleName}` : ''"
    width="md"
    @close="$emit('close')"
  >
    <div class="kp-form">
      <p class="kp-note">知识点可以独立存在：不配题目、不写代码也能保存，之后再随时补。</p>
      <label class="kp-field">
        <span>名称</span>
        <input v-model="form.name" class="sf-input" type="text" maxlength="40" placeholder="例如：闭包捕获的是变量而非值" />
      </label>
      <label class="kp-field">
        <span>一句话定义</span>
        <textarea v-model="form.summary" class="sf-input kp-area" rows="2" placeholder="展厅悬停与侧滑面板会展示这段话。"></textarea>
      </label>
      <label class="kp-field">
        <span>要点（一行一条，最多 6 条）</span>
        <textarea v-model="form.bulletsText" class="sf-input kp-area" rows="4" placeholder="作用域链在函数创建时确定&#10;每个闭包保留独立变量环境"></textarea>
      </label>
      <label class="kp-field">
        <span>常见坑（一行一条，最多 4 条）</span>
        <textarea v-model="form.pitfallsText" class="sf-input kp-area" rows="3" placeholder="循环中 var 共享同一个变量"></textarea>
      </label>
      <div class="kp-row">
        <label class="kp-field">
          <span>代码语言</span>
          <select v-model="form.lang" class="sf-select">
            <option value="js">JavaScript</option>
            <option value="vue">Vue SFC</option>
          </select>
        </label>
        <div class="kp-note">
          <span>展厅代码 tab 会以这段代码作为初始草稿。</span>
        </div>
      </div>
      <label class="kp-field">
        <span>示例代码</span>
        <textarea v-model="form.snippet" class="sf-input kp-area mono" rows="7" placeholder="// 学习点：..."></textarea>
      </label>
      <p v-if="error" class="kp-error">{{ error }}</p>
    </div>
    <template #footer>
      <button class="btn btn-ghost" type="button" @click="$emit('close')">取消</button>
      <button class="btn btn-primary" type="button" @click="save">保存知识点</button>
    </template>
  </AppModal>
</template>

<style scoped>
.kp-form { display: flex; flex-direction: column; gap: 10px; }
.kp-note { margin: 0; padding: 8px 10px; border-radius: 8px; border: 1px dashed rgba(87, 242, 255, 0.18); font-size: 10.5px; line-height: 1.6; color: #7f9ab5; }
.kp-field { display: flex; flex-direction: column; gap: 5px; }
.kp-field > span { font-size: 11px; color: #8fa8bd; }
.sf-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.18);
  background: rgba(3, 10, 19, 0.7);
  color: #dff3ff;
  font: inherit;
  font-size: 12.5px;
  line-height: 1.7;
  outline: none;
  resize: vertical;
}
.sf-input:focus { border-color: rgba(87, 242, 255, 0.55); }
.kp-area { min-height: 56px; }
.kp-area.mono { font-family: var(--mono, monospace); }
.kp-row { display: grid; grid-template-columns: 180px 1fr; gap: 10px; align-items: end; }
.kp-note { padding: 8px 10px; border-radius: 8px; border: 1px dashed rgba(87, 242, 255, 0.16); font-size: 10.5px; color: #64809a; line-height: 1.6; }
.kp-error { margin: 0; font-size: 11px; color: #ff8fa3; }
@media (max-width: 560px) { .kp-row { grid-template-columns: 1fr; } }
</style>