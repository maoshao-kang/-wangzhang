<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { runJs } from '../sandbox/runner-js.js'
import { runVue } from '../sandbox/runner-vue.js'
import { playSfx } from '../audio.js'
import { toast } from '../ui/toast.js'

const props = defineProps({
  code: { type: String, default: '' },
  starter: { type: String, default: '' },
  language: { type: String, default: 'js' },
  timeout: { type: Number, default: 3 },
  compact: { type: Boolean, default: false }
})
const emit = defineEmits(['update:code', 'run'])

const source = ref(props.code || props.starter || '')
const running = ref(false)
const result = ref(null)
const previewRef = ref(null)
const outputRef = ref(null)
const editorRef = ref(null)
const gutterRef = ref(null)
const copied = ref(false)

watch(() => props.code, (v) => {
  if (typeof v === 'string' && v !== source.value) source.value = v
})
watch(() => props.starter, (v, old) => {
  if (old !== undefined && source.value === old) source.value = v || ''
})

const lineCount = computed(() => Math.max(1, source.value.split('\n').length))
const lineNumbers = computed(() => Array.from({ length: lineCount.value }, (_, i) => i + 1).join('\n'))

function onInput(e) {
  source.value = e.target.value
  emit('update:code', source.value)
}

function syncScroll() {
  if (editorRef.value && gutterRef.value) gutterRef.value.scrollTop = editorRef.value.scrollTop
}

function onKeydown(e) {
  if (e.key === 'Tab') {
    e.preventDefault()
    const el = e.target
    const start = el.selectionStart
    const end = el.selectionEnd
    const next = source.value.slice(0, start) + '  ' + source.value.slice(end)
    source.value = next
    emit('update:code', next)
    nextTick(() => {
      el.selectionStart = el.selectionEnd = start + 2
    })
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    run()
  }
}

function reset() {
  source.value = props.starter || ''
  result.value = null
  emit('update:code', source.value)
  nextTick(() => {
    if (editorRef.value) editorRef.value.focus()
  })
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(source.value)
    copied.value = true
    toast('代码已复制', 'success', 1400)
    setTimeout(() => (copied.value = false), 1400)
  } catch {
    toast('浏览器未授权剪贴板，请手动选中复制', 'warn')
  }
}

async function run() {
  if (running.value) return
  running.value = true
  result.value = null
  playSfx('click')
  try {
    let res
    if (props.language === 'vue') {
      await nextTick()
      res = await runVue(previewRef.value, source.value, { timeout: props.timeout })
    } else {
      res = await runJs(source.value, { timeout: props.timeout })
    }
    result.value = res
    emit('run', res)
    playSfx(res.error ? 'wrong' : 'correct')
  } catch (e) {
    result.value = { logs: [], text: '', error: '运行器异常：' + (e?.message || e), duration: 0 }
  } finally {
    running.value = false
    await nextTick()
    if (outputRef.value) outputRef.value.scrollTop = 0
  }
}

const output = computed(() => {
  if (!result.value) return ''
  if (result.value.logs?.length) return result.value.logs.join('\n')
  return result.value.text || ''
})

defineExpose({ run, reset, source })
</script>

<template>
  <div class="code-runner" :class="{ compact }">
    <div class="cr-toolbar">
      <span class="tag" :class="language === 'vue' ? 'tag-green' : 'tag-cyan'">{{ language === 'vue' ? 'Vue SFC' : 'JavaScript' }}</span>
      <span class="hint">沙箱运行 · 禁网 · {{ timeout }}s 超时</span>
      <div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" type="button" @click="copyCode">{{ copied ? '已复制' : '复制代码' }}</button>
      <button class="btn btn-ghost btn-sm" type="button" @click="reset">恢复示例</button>
      <button class="btn btn-primary btn-sm" type="button" :disabled="running" @click="run">
        {{ running ? '运行中…' : '▶ 运行' }}
      </button>
    </div>

    <div class="cr-editor-wrap">
      <pre ref="gutterRef" class="cr-gutter" aria-hidden="true">{{ lineNumbers }}</pre>
      <textarea
        ref="editorRef"
        class="cr-editor"
        :value="source"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        wrap="off"
        aria-label="代码编辑器"
        @input="onInput"
        @keydown="onKeydown"
        @scroll="syncScroll"
      ></textarea>
    </div>
    <div class="cr-tip">Tab 插入 2 空格 · Ctrl + Enter 运行 · Ctrl/⌘ + Enter</div>

    <div v-if="language === 'vue'" class="cr-preview-wrap">
      <div class="cr-label">实时预览</div>
      <div ref="previewRef" class="cr-preview">
        <div class="cr-empty">运行后在此预览组件</div>
      </div>
    </div>

    <div class="cr-console" :class="{ bad: result?.error }">
      <div class="cr-label">
        控制台输出
        <span v-if="result?.duration != null" class="cr-time">{{ result.duration }}ms</span>
        <span v-if="result?.error" class="cr-err">{{ result.error }}</span>
      </div>
      <pre ref="outputRef" class="cr-output">{{ output || '— 暂无输出 —' }}</pre>
      <div v-if="language === 'vue' && result && !result.error" class="cr-note">
        页面渲染文本会作为答案的一部分；Vue 代码题以 console.log 输出判定。
      </div>
    </div>
  </div>
</template>

<style scoped>
.code-runner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--line, rgba(87, 242, 255, 0.2));
  border-radius: 12px;
  padding: 10px;
  background: rgba(3, 10, 20, 0.55);
}
.cr-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cr-toolbar .hint { font-size: 11px; color: var(--muted, #7f9ab5); }
.spacer { flex: 1; }
.cr-editor-wrap {
  display: grid;
  grid-template-columns: auto 1fr;
  min-height: 260px;
  height: 260px;
  max-height: 420px;
  border: 1px solid rgba(87, 242, 255, 0.18);
  border-radius: 8px;
  background: #030913;
  overflow: hidden;
}
.cr-editor-wrap:focus-within { border-color: rgba(87, 242, 255, 0.5); box-shadow: 0 0 0 2px rgba(87, 242, 255, 0.08); }
.cr-gutter {
  margin: 0;
  padding: 10px 8px;
  min-width: 42px;
  max-width: 62px;
  overflow: hidden;
  text-align: right;
  color: #3d5b75;
  background: rgba(87, 242, 255, 0.03);
  border-right: 1px solid rgba(87, 242, 255, 0.08);
  font-family: "Cascadia Code", "Consolas", "Courier New", monospace;
  font-size: 14px;
  line-height: 1.7;
  user-select: none;
}
.cr-editor {
  width: 100%;
  height: 100%;
  resize: none;
  font-family: "Cascadia Code", "Consolas", "Courier New", monospace;
  font-size: 14px;
  line-height: 1.7;
  color: #d9f3ff;
  background: transparent;
  border: 0;
  border-radius: 0;
  padding: 10px 12px;
  outline: none;
  tab-size: 2;
  white-space: pre;
  overflow: auto;
}
.cr-tip { margin-top: -2px; font-size: 10.5px; color: #4f6b85; letter-spacing: 0.03em; }
.cr-preview-wrap { display: flex; flex-direction: column; gap: 4px; }
.cr-preview {
  position: relative;
  height: 190px;
  border: 1px dashed rgba(157, 255, 106, 0.25);
  border-radius: 8px;
  overflow: hidden;
  background: #071120;
}
.cr-preview :deep(iframe) { width: 100%; height: 100%; border: 0; display: block; }
.cr-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #52708c;
  font-size: 12px;
  pointer-events: none;
}
.cr-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #7f9ab5;
}
.cr-time { color: #57f2ff; font-family: var(--mono, monospace); }
.cr-err { color: #ff8fa3; font-weight: 600; }
.cr-console {
  border: 1px solid rgba(87, 242, 255, 0.14);
  border-radius: 8px;
  background: rgba(2, 8, 16, 0.7);
  padding: 8px;
}
.cr-console.bad { border-color: rgba(255, 62, 99, 0.45); }
.cr-output {
  margin: 6px 0 0;
  max-height: 160px;
  overflow: auto;
  font-family: var(--mono, monospace);
  font-size: 13px;
  line-height: 1.6;
  color: #a8d8c0;
  white-space: pre-wrap;
  word-break: break-word;
}
.cr-console.bad .cr-output { color: #ffb3c1; }
.cr-note { margin-top: 6px; font-size: 11px; color: #6986a0; }
.compact .cr-editor-wrap { min-height: 190px; height: 190px; }
@media (max-width: 720px) {
  .cr-editor-wrap { min-height: 210px; height: 210px; }
  .cr-preview { height: 160px; }
  .cr-toolbar .hint { display: none; }
}
</style>