<script setup>
import AppModal from './AppModal.vue'

defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '确认操作' },
  message: { type: String, default: '' },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '取消' },
  danger: { type: Boolean, default: false }
})
const emit = defineEmits(['confirm', 'cancel'])
</script>

<template>
  <AppModal
    :open="open"
    :title="title"
    width="sm"
    :close-on-backdrop="false"
    @close="$emit('cancel')"
  >
    <p class="confirm-msg">{{ message }}</p>
    <template #footer>
      <button class="btn btn-ghost" type="button" @click="$emit('cancel')">{{ cancelText }}</button>
      <button class="btn" :class="danger ? 'btn-danger' : 'btn-primary'" type="button" @click="$emit('confirm')">{{ confirmText }}</button>
    </template>
  </AppModal>
</template>

<style scoped>
.confirm-msg { margin: 0; font-size: 13.5px; line-height: 1.8; color: #b7ccdd; white-space: pre-wrap; }
</style>