<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { KEY_ACTIONS, codeLabel, useKeybindings } from '../settings/keybindings.js'
import { toast } from '../ui/toast.js'
import { playSfx } from '../audio.js'

const props = defineProps({
  game: { type: String, default: 'plane' },
  locked: { type: Boolean, default: false }
})

const { bindings, setBinding, removeKey, reset } = useKeybindings(props.game)
const actions = KEY_ACTIONS[props.game] || []
const capture = ref(null)
const message = ref('')
let cancelTimer = 0

function stopCapture(clear = true) {
  window.removeEventListener('keydown', onCapture, true)
  clearTimeout(cancelTimer)
  capture.value = null
  if (clear) message.value = ''
}

function start(action, index) {
  if (props.locked) return
  stopCapture()
  capture.value = { action, index }
  message.value = ''
  playSfx('click')
  window.addEventListener('keydown', onCapture, true)
  cancelTimer = setTimeout(() => {
    if (capture.value) {
      stopCapture()
      message.value = '等待超时，已取消录制'
    }
  }, 6000)
}

function onCapture(e) {
  if (!capture.value) return
  e.preventDefault()
  e.stopPropagation()
  if (e.code === 'Escape') {
    stopCapture()
    return
  }
  if (e.repeat) return
  const res = setBinding(capture.value.action, capture.value.index, e.code)
  if (!res.ok) {
    message.value = res.reason
    return
  }
  const label = codeLabel(e.code)
  stopCapture()
  toast(`已绑定 ${label}`, 'success')
  playSfx('correct')
}

function remove(action, code) {
  if (props.locked) return
  const res = removeKey(action, code)
  if (!res.ok) {
    message.value = res.reason
    return
  }
  message.value = ''
  playSfx('click')
}

function resetAll() {
  if (props.locked) return
  reset()
  stopCapture(false)
  message.value = ''
  toast('键位已恢复默认', 'success')
}

onBeforeUnmount(() => stopCapture(false))
</script>

<template>
  <div class="kb-panel">
    <div v-if="locked" class="kb-locked">对局进行中，键位已锁定；本局结束后可修改。</div>
    <div class="kb-list">
      <div v-for="a in actions" :key="a.action" class="kb-row">
        <span class="kb-action">{{ a.label }}</span>
        <div class="kb-keys">
          <span
            v-for="(code, i) in bindings[a.action]"
            :key="code"
            class="kb-key"
          >
            <button
              v-if="!locked"
              type="button"
              class="kb-code"
              :title="'点击修改 ' + codeLabel(code)"
              @click="start(a.action, i)"
            >{{ codeLabel(code) }}</button>
            <span v-else>{{ codeLabel(code) }}</span>
            <button
              v-if="!locked"
              type="button"
              class="kb-del"
              :aria-label="'删除 ' + codeLabel(code)"
              @click="remove(a.action, code)"
            >✕</button>
          </span>
          <button
            v-if="capture && capture.action === a.action"
            type="button"
            class="kb-key kb-capturing"
            @click="stopCapture()"
          >按新键… Esc 取消</button>
          <button
            v-else-if="!locked && (bindings[a.action] || []).length < 2 && !capture"
            type="button"
            class="kb-add"
            @click="start(a.action, (bindings[a.action] || []).length)"
          >+ 添加</button>
        </div>
      </div>
    </div>
    <p v-if="message" class="kb-msg">{{ message }}</p>
    <div class="kb-foot">
      <span>每个动作 1–2 个键；Esc / Tab / F5 / F11 / F12 为系统保留键，组合键不参与录制。</span>
      <button class="btn btn-ghost btn-sm" type="button" :disabled="locked" @click="resetAll">恢复默认</button>
    </div>
  </div>
</template>

<style scoped>
.kb-panel { display: flex; flex-direction: column; gap: 10px; }
.kb-locked {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 184, 77, 0.35);
  background: rgba(255, 184, 77, 0.07);
  color: #ffcf87;
  font-size: 11.5px;
  line-height: 1.6;
}
.kb-list { display: flex; flex-direction: column; }
.kb-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid rgba(87, 242, 255, 0.07);
}
.kb-row:last-child { border-bottom: 0; }
.kb-action { font-size: 12.5px; color: #c7dcec; flex: none; }
.kb-keys { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.kb-key {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(87, 242, 255, 0.28);
  background: rgba(87, 242, 255, 0.06);
  color: #bdefff;
  font-family: var(--mono, monospace);
  font-size: 11.5px;
}
.kb-code {
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
}
.kb-code:hover { color: #57f2ff; }
.kb-del, .kb-add {
  border: none;
  background: none;
  color: #7f9ab5;
  cursor: pointer;
  font-size: 11px;
  padding: 2px;
}
.kb-del:hover { color: #ff3e63; }
.kb-add {
  padding: 4px 8px;
  border: 1px dashed rgba(87, 242, 255, 0.25);
  border-radius: 6px;
}
.kb-add:hover { color: #57f2ff; border-color: rgba(87, 242, 255, 0.5); }
.kb-capturing {
  color: #06131f;
  background: #57f2ff;
  border-color: #57f2ff;
  font-family: inherit;
  cursor: pointer;
  animation: pulse 1s infinite;
}
.kb-msg { margin: 0; font-size: 11.5px; color: #ffb84d; line-height: 1.6; }
.kb-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; border-top: 1px solid rgba(87, 242, 255, 0.1); padding-top: 10px; }
.kb-foot span { font-size: 10.5px; color: #64809a; line-height: 1.6; flex: 1; min-width: 200px; }
@keyframes pulse { 50% { opacity: 0.7; } }
</style>