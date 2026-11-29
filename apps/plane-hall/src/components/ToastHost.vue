<script setup>
import { toastState } from '../ui/toast.js'
</script>

<template>
  <Teleport to="body">
    <div class="toast-host" aria-live="polite">
      <TransitionGroup name="toast">
        <div v-for="t in toastState.items" :key="t.id" class="toast-item" :class="'toast-' + t.type">
          <span class="toast-dot"></span>
          <span>{{ t.message }}</span>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-host {
  position: fixed;
  right: 18px;
  bottom: calc(18px + env(safe-area-inset-bottom));
  z-index: 1500;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
  max-width: min(360px, calc(100vw - 32px));
}
.toast-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid rgba(87, 242, 255, 0.3);
  background: rgba(6, 18, 32, 0.96);
  color: #dcf3ff;
  font-size: 12.5px;
  line-height: 1.6;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(8px);
}
.toast-dot { width: 7px; height: 7px; margin-top: 6px; flex: none; border-radius: 50%; background: #57f2ff; box-shadow: 0 0 8px #57f2ff; }
.toast-error { border-color: rgba(255, 62, 99, 0.45); }
.toast-error .toast-dot { background: #ff3e63; box-shadow: 0 0 8px #ff3e63; }
.toast-success { border-color: rgba(157, 255, 106, 0.4); }
.toast-success .toast-dot { background: #9dff6a; box-shadow: 0 0 8px #9dff6a; }
.toast-warn { border-color: rgba(255, 184, 77, 0.4); }
.toast-warn .toast-dot { background: #ffb84d; box-shadow: 0 0 8px #ffb84d; }
.toast-enter-active, .toast-leave-active { transition: all 0.24s ease; }
.toast-enter-from { opacity: 0; transform: translateY(10px) scale(0.98); }
.toast-leave-to { opacity: 0; transform: translateX(20px); }
@media (max-width: 640px) {
  .toast-host { left: 16px; right: 16px; bottom: calc(14px + env(safe-area-inset-bottom)); max-width: none; }
}
</style>