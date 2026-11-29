<script setup>
import { onBeforeUnmount, watch } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  width: { type: String, default: 'md' },
  closeOnBackdrop: { type: Boolean, default: true },
  showClose: { type: Boolean, default: true }
})
const emit = defineEmits(['close'])

function close() {
  emit('close')
}

function onKey(e) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    close()
  }
}

function onBackdrop(e) {
  if (props.closeOnBackdrop && e.target === e.currentTarget) close()
}

watch(
  () => props.open,
  (v) => {
    if (v) window.addEventListener('keydown', onKey, true)
    else window.removeEventListener('keydown', onKey, true)
  },
  { immediate: true }
)
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="modal-backdrop" @mousedown="onBackdrop">
        <div class="modal" :class="'modal-' + width" role="dialog" aria-modal="true" :aria-label="title || '对话框'">
          <header class="modal-head">
            <div class="modal-titles">
              <h2 v-if="title" class="modal-title">{{ title }}</h2>
              <p v-if="subtitle" class="modal-sub">{{ subtitle }}</p>
              <slot name="head"></slot>
            </div>
            <button v-if="showClose" class="icon-btn" type="button" aria-label="关闭" @click="close">✕</button>
          </header>
          <div class="modal-body">
            <slot></slot>
          </div>
          <footer v-if="$slots.footer" class="modal-foot">
            <slot name="footer"></slot>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(2, 7, 14, 0.72);
  backdrop-filter: blur(5px);
}
.modal {
  width: min(560px, 100%);
  max-height: min(86vh, 900px);
  display: flex;
  flex-direction: column;
  background: linear-gradient(165deg, rgba(11, 26, 44, 0.98), rgba(4, 11, 21, 0.99));
  border: 1px solid rgba(87, 242, 255, 0.3);
  border-radius: 16px;
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(87, 242, 255, 0.06) inset;
  overflow: hidden;
}
.modal-sm { width: min(420px, 100%); }
.modal-lg { width: min(780px, 100%); }
.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 10px;
}
.modal-title { margin: 0; font-size: 17px; letter-spacing: 0.04em; color: #eaf7ff; }
.modal-sub { margin: 5px 0 0; font-size: 12px; color: #7f9ab5; line-height: 1.6; }
.modal-body { padding: 8px 20px 18px; overflow: auto; }
.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 20px;
  border-top: 1px solid rgba(87, 242, 255, 0.12);
  background: rgba(3, 9, 18, 0.45);
}
.fade-enter-active, .fade-leave-active { transition: opacity 0.18s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-enter-active .modal { animation: popIn 0.22s ease; }
@media (max-width: 640px) {
  .modal-backdrop { padding: 10px; align-items: flex-end; }
  .modal { max-height: 90vh; border-radius: 16px 16px 8px 8px; }
  .modal-foot { padding-bottom: max(14px, env(safe-area-inset-bottom)); }
}
</style>