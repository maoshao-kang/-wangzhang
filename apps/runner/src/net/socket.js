import { io } from 'socket.io-client'

let socket = null

export const API_BASE = typeof __API_BASE__ === 'string' ? __API_BASE__ : ''

export function apiUrl(path) {
  return `${API_BASE}${path}`
}

export function getSocket() {
  if (!socket) {
    socket = io(API_BASE || undefined, {
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionDelayMax: 3200,
      timeout: 9000,
      transports: ['websocket', 'polling']
    })
  }
  return socket
}

export function closeSocket() {
  if (!socket) return
  socket.removeAllListeners()
  socket.disconnect()
  socket = null
}

export async function apiFetch(path, options = {}) {
  const res = await fetch(apiUrl(path), {
    headers: { 'Content-Type': 'application/json' },
    ...options
  })
  let data = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  return { status: res.status, data }
}