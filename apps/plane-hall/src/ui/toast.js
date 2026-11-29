// 轻提示：取代 alert，统一成右下角浮层
import { reactive } from 'vue'

export const toastState = reactive({ items: [] })
let seq = 0

export function toast(message, type = 'info', duration = 2600) {
  const id = ++seq
  toastState.items.push({ id, message: String(message), type })
  setTimeout(() => {
    const i = toastState.items.findIndex((t) => t.id === id)
    if (i >= 0) toastState.items.splice(i, 1)
  }, duration)
  if (toastState.items.length > 4) toastState.items.shift()
  return id
}

export function toastError(message) {
  return toast(message, 'error', 3600)
}