<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import LobbyView from './views/LobbyView.vue'
import RoomView from './views/RoomView.vue'
import GameView from './views/GameView.vue'
import ResultView from './views/ResultView.vue'
import SettingsDrawer from './components/SettingsDrawer.vue'
import ToastHost from '@plane/components/ToastHost.vue'
import ConfirmDialog from '@plane/components/ConfirmDialog.vue'
import AuthGate from '@plane/account/AuthGate.vue'
import { useBank } from '@plane/stores/questionBank.js'
import { describeSpec, resolveSpec } from '@plane/quiz/spec.js'
import { toast } from '@plane/ui/toast.js'
import { getSocket, apiFetch } from './net/socket.js'
import { profile, setProfile } from './store/profile.js'
import {
  usePracticeSpec,
  setPracticeSpec,
  resetPracticeSpec
} from './store/practiceSpec.js'

const SESSION_KEY = 'runner-session'
const socket = getSocket()
const { allQuestions, allKnowledge } = useBank()
const practiceSpecStore = usePracticeSpec()

const connected = ref(socket.connected)
const serverOnline = ref(false)
const busy = ref(false)
const screen = ref('lobby')
const room = ref(null)
const selfId = ref('')
const match = ref(null)
const result = ref(null)
const gameKey = ref(0)
const matchWrongs = ref([])
const drawerOpen = ref(false)
const drawerTab = ref('settings')
const leaveDialog = reactive({ open: false, source: 'room' })
const specLibrary = reactive({ presets: [], specs: [] })
const initialCode = ref(String(new URLSearchParams(window.location.search).get('room') || '').toUpperCase().slice(0, 6))
const session = ref(readSession())

let healthTimer = null
let healthBusy = false
let rejoinBusy = false
let booted = false

const practiceResolved = computed(() => resolveSpec(practiceSpecStore.state.spec, allQuestions.value || []))
const practicePool = computed(() => practiceResolved.value.questions)
const practiceTitle = computed(() => {
  const spec = practiceSpecStore.state.spec
  return spec.title || describeSpec(spec, allKnowledge.value)
})
const practiceRunPool = ref([])
const practiceRunTitle = ref('')
const isHost = computed(() => !!room.value && room.value.hostId === selfId.value)
const drawerOnline = computed(() => !!room.value && screen.value !== 'lobby')
const gameMode = computed(() => (room.value ? 'online' : 'practice'))
const roomCode = computed(() => room.value?.code || '')
const resultWrongs = computed(() => {
  if (result.value?.practice) {
    return (result.value.wrongs && result.value.wrongs.length) ? result.value.wrongs : matchWrongs.value
  }
  return matchWrongs.value
})
const leaveMessage = computed(() => (leaveDialog.source === 'result'
  ? '离开房间后将无法回到本组结算；已答错的题目仍保留在本机错题本。确定离开吗？'
  : '离开房间会释放你的座位；如果比赛正在进行，会按 DNF 记录。确定离开吗？'))

function readSession() {
  try {
    const data = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')
    if (data && typeof data.token === 'string' && data.token) return data
  } catch {
    /* 忽略损坏的会话 */
  }
  return null
}
function saveSession(token, code) {
  if (!token) return
  session.value = { token, code: String(code || '') }
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session.value))
  } catch {
    /* 隐私模式下仍可本次游戏 */
  }
}
function clearSession() {
  session.value = null
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    /* 忽略 */
  }
}
function clearRoomParam() {
  try {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('room')) return
    url.searchParams.delete('room')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  } catch {
    /* 忽略 */
  }
}

function emitAck(event, payload, ms = 8000) {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, reason: '联机服务未连接，请确认老师端已运行 npm start' })
      return
    }
    let done = false
    const timer = setTimeout(() => {
      if (done) return
      done = true
      resolve({ ok: false, reason: '服务器响应超时，请重试' })
    }, ms)
    socket.emit(event, payload, (res) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(res && typeof res === 'object' ? res : { ok: false, reason: '服务器返回异常' })
    })
  })
}

function applyRoomAck(ack) {
  room.value = ack.room
  selfId.value = ack.selfId || ''
  saveSession(ack.token, ack.room?.code)
  clearRoomParam()
  if (ack.match) {
    match.value = ack.match
    result.value = null
    matchWrongs.value = []
    screen.value = 'game'
    gameKey.value += 1
    return
  }
  match.value = null
  if (ack.room?.state === 'finished' && ack.room.lastResult) {
    result.value = ack.room.lastResult
    screen.value = 'result'
    return
  }
  screen.value = 'room'
}

async function createRoom(payload) {
  if (busy.value) return
  if (!socket.connected) {
    toast('联机服务未连接，单机练习仍可玩', 'error')
    return
  }
  busy.value = true
  try {
    const ack = await emitAck('room:create', { nickname: payload.nickname, character: payload.character })
    if (!ack.ok) {
      toast(ack.reason || '创建房间失败', 'error')
      return
    }
    applyRoomAck(ack)
    screen.value = 'room'
    toast('房间已创建，把 6 位房间码发给同学', 'success')
  } finally {
    busy.value = false
  }
}
async function joinRoom(payload) {
  if (busy.value) return
  if (!socket.connected) {
    toast('联机服务未连接，单机练习仍可玩', 'error')
    return
  }
  busy.value = true
  try {
    const ack = await emitAck('room:join', {
      code: String(payload.code || '').toUpperCase(),
      nickname: payload.nickname,
      character: payload.character
    })
    if (!ack.ok) {
      toast(ack.reason || '加入房间失败', 'error')
      return
    }
    applyRoomAck(ack)
    toast('已加入房间', 'success')
  } finally {
    busy.value = false
  }
}
async function rejoinWithToken() {
  if (rejoinBusy || !session.value?.token) return
  if (!socket.connected) return
  rejoinBusy = true
  const wasActive = ['room', 'game', 'result'].includes(screen.value)
  try {
    const ack = await emitAck('room:join', { token: session.value.token }, 7000)
    if (!ack.ok) {
      if (ack.expired) {
        clearSession()
        if (wasActive) {
          room.value = null
          selfId.value = ''
          match.value = null
          result.value = null
          screen.value = 'lobby'
          toast(ack.reason || '房间已失效，请重新加入', 'error')
        }
      } else if (wasActive) {
        toast(ack.reason || '重连房间失败', 'warn')
      }
      return
    }
    applyRoomAck(ack)
    toast('已重连房间，进度已恢复', 'success')
  } finally {
    rejoinBusy = false
  }
}
function startPractice() {
  if (!practicePool.value.length) {
    toast('当前单机题单没有可用题目，请在大厅「指定题目」里放宽范围', 'warn', 3800)
    return
  }
  practiceRunPool.value = practicePool.value.slice()
  practiceRunTitle.value = practiceTitle.value
  match.value = null
  result.value = null
  matchWrongs.value = []
  gameKey.value += 1
  screen.value = 'game'
}

function onPracticeSpecUpdate(spec) {
  setPracticeSpec(spec)
}

function onResetPracticeSpec() {
  resetPracticeSpec()
  toast('单机题单已恢复默认：全部题型随机 10 题', 'success')
}
function doLeave() {
  const wasGame = screen.value === 'game'
  const req = room.value && socket.connected ? emitAck('room:leave', {}, 5000) : null
  clearSession()
  clearRoomParam()
  room.value = null
  selfId.value = ''
  match.value = null
  result.value = null
  matchWrongs.value = []
  drawerOpen.value = false
  screen.value = 'lobby'
  if (req) {
    req.then((ack) => {
      if (wasGame && ack?.dnf) toast('已退出本局，按 DNF 记录', 'warn')
    })
  }
}
function askLeave(source) {
  leaveDialog.open = true
  leaveDialog.source = source
}
async function confirmLeave() {
  leaveDialog.open = false
  await doLeave()
}
function onGameExit() {
  if (!room.value) {
    match.value = null
    result.value = null
    screen.value = 'lobby'
    return
  }
  doLeave()
}
function onPracticeFinished(payload) {
  result.value = payload
  match.value = null
  if (Array.isArray(payload.wrongs) && payload.wrongs.length) matchWrongs.value = payload.wrongs
  screen.value = 'result'
}
function onWrong(record) {
  if (!record) return
  matchWrongs.value.unshift(record)
  if (matchWrongs.value.length > 20) matchWrongs.value.length = 20
}
async function onRematch() {
  if (busy.value) return
  busy.value = true
  try {
    const ack = await emitAck('room:start', {})
    if (!ack.ok) toast(ack.reason || '无法开始下一组', 'error')
  } finally {
    busy.value = false
  }
}
function onReady(ready) {
  socket.emit('room:ready', { ready: !!ready })
}
async function onStartRoom() {
  await onRematch()
}
async function copyText(text) {
  const value = String(text || '')
  if (!value) return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
    } else {
      const ta = document.createElement('textarea')
      ta.value = value
      ta.setAttribute('readonly', 'readonly')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    toast('已复制到剪贴板', 'success')
  } catch {
    toast(`复制失败，请手动选择：${value}`, 'warn')
  }
}
function onUpdateProfile(patch) {
  setProfile(patch)
}
function openDrawer(tab) {
  drawerTab.value = tab
  drawerOpen.value = true
}
function onGlobalKey(e) {
  if (e.key === 'Escape' && drawerOpen.value) {
    drawerOpen.value = false
  }
}

async function checkHealth() {
  if (healthBusy) return
  healthBusy = true
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const { status, data } = await apiFetch('/api/health', { signal: controller.signal })
    serverOnline.value = status === 200 && !!data?.ok
    if (serverOnline.value && !specLibrary.presets.length) await loadSpecs()
  } catch {
    serverOnline.value = false
  } finally {
    clearTimeout(timer)
    healthBusy = false
  }
}
async function loadSpecs() {
  try {
    const { status, data } = await apiFetch('/api/quiz/presets')
    if (status !== 200 || !data?.ok) return
    specLibrary.presets = Array.isArray(data.presets) ? data.presets : []
    specLibrary.specs = Array.isArray(data.specs) ? data.specs : []
  } catch {
    /* 题库列表失败不影响分区赛 */
  }
}

// ---------- Socket.IO 生命周期 ----------
function onConnect() {
  connected.value = true
  serverOnline.value = true
  checkHealth()
  if (!booted) {
    booted = true
    if (session.value?.token) rejoinWithToken()
    return
  }
  if (session.value?.token) rejoinWithToken()
}
function onDisconnect() {
  connected.value = false
  serverOnline.value = false
}
function onConnectError() {
  connected.value = false
}
function onRoomState(state) {
  if (!state) return
  if (room.value && state.code !== room.value.code) return
  room.value = state
}
function onMatchCountdown(payload) {
  if (room.value) {
    room.value = { ...room.value, state: 'countdown', countdownEndsAt: payload?.endsAt || Date.now() + 3000 }
  }
}
function onMatchStart(payload) {
  match.value = payload
  result.value = null
  matchWrongs.value = []
  drawerOpen.value = false
  screen.value = 'game'
  gameKey.value += 1
}
function onMatchFinish(payload) {
  result.value = payload
  match.value = null
  drawerOpen.value = false
  screen.value = 'result'
}
function onHostChanged(payload) {
  if (payload?.nickname) toast(`${payload.nickname} 成为新房主`, 'warn')
}
function onRoomClosed(payload) {
  toast(payload?.reason || '房间已关闭', 'warn')
  clearSession()
  clearRoomParam()
  room.value = null
  selfId.value = ''
  match.value = null
  result.value = null
  drawerOpen.value = false
  screen.value = 'lobby'
}
function onRoomNotice(payload) {
  if (!payload?.text) return
  const type = ['success', 'warn', 'error'].includes(payload.tone) ? payload.tone : 'info'
  toast(payload.text, type)
}
function onRoomSpec(payload) {
  if (payload?.spec?.title) toast(`题单已切换：${payload.spec.title}`, 'info')
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKey)
  socket.on('connect', onConnect)
  socket.on('disconnect', onDisconnect)
  socket.on('connect_error', onConnectError)
  socket.on('room:state', onRoomState)
  socket.on('room:notice', onRoomNotice)
  socket.on('room:hostChanged', onHostChanged)
  socket.on('room:closed', onRoomClosed)
  socket.on('room:spec', onRoomSpec)
  socket.on('match:countdown', onMatchCountdown)
  socket.on('match:start', onMatchStart)
  socket.on('match:finish', onMatchFinish)
  if (socket.connected) onConnect()
  checkHealth()
  healthTimer = setInterval(checkHealth, 20_000)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey)
  socket.off('connect', onConnect)
  socket.off('disconnect', onDisconnect)
  socket.off('connect_error', onConnectError)
  socket.off('room:state', onRoomState)
  socket.off('room:notice', onRoomNotice)
  socket.off('room:hostChanged', onHostChanged)
  socket.off('room:closed', onRoomClosed)
  socket.off('room:spec', onRoomSpec)
  socket.off('match:countdown', onMatchCountdown)
  socket.off('match:start', onMatchStart)
  socket.off('match:finish', onMatchFinish)
  clearInterval(healthTimer)
})
</script>

<template>
  <AuthGate>
    <div class="runner-app" :class="{ 'deep-space': screen !== 'game' }">
      <LobbyView
      v-if="screen === 'lobby'"
      :profile="profile"
      :connected="connected"
      :server-online="serverOnline"
      :busy="busy"
      :initial-code="initialCode"
      :practice-title="practiceTitle"
      :practice-count="practicePool.length"
      @update-profile="onUpdateProfile"
      @practice="startPractice"
      @practice-spec="openDrawer('custom')"
      @practice-settings="openDrawer('custom')"
      @create="createRoom"
      @join="joinRoom"
    />

    <RoomView
      v-else-if="screen === 'room' && room"
      :room="room"
      :self-id="selfId"
      :connected="connected"
      :busy="busy"
      @ready="onReady"
      @start="onStartRoom"
      @leave="askLeave('room')"
      @open-drawer="openDrawer"
      @copy="copyText"
    />

    <GameView
      v-else-if="screen === 'game'"
      :key="gameKey"
      :mode="gameMode"
      :profile="profile"
      :socket="socket"
      :room="room"
      :match="match"
      :initial="match?.you || null"
      :self-id="selfId"
      :spec-pool="practiceRunPool"
      :practice-title="practiceRunTitle"
      :connected="connected"
      :drawer-open="drawerOpen"
      @exit="onGameExit"
      @finished="onPracticeFinished"
      @open-settings="openDrawer"
      @wrong="onWrong"
    />

    <ResultView
      v-else-if="screen === 'result' && result"
      :result="result"
      :mode="gameMode"
      :self-id="selfId"
      :is-host="isHost"
      :connected="connected"
      :busy="busy"
      :profile="profile"
      :wrongs="resultWrongs"
      :room-code="roomCode"
      @rematch="onRematch"
      @room="screen = 'room'"
      @leave="askLeave('result')"
      @replay="startPractice"
      @lobby="screen = 'lobby'"
    />

    <SettingsDrawer
      :open="drawerOpen"
      :tab="drawerTab"
      :online="drawerOnline"
      :running="screen === 'game'"
      :room="room"
      :self-id="selfId"
      :socket="socket"
      :spec-library="specLibrary"
      :practice-spec="practiceSpecStore.state.spec"
      :practice-questions="allQuestions"
      :practice-modules="allKnowledge"
      @update:practice-spec="onPracticeSpecUpdate"
      @reset-practice-spec="onResetPracticeSpec"
      @close="drawerOpen = false"
    />

    <ConfirmDialog
      :open="leaveDialog.open"
      title="离开房间"
      :message="leaveMessage"
      confirm-text="离开房间"
      cancel-text="留下"
      danger
      @confirm="confirmLeave"
      @cancel="leaveDialog.open = false"
    />

    <ToastHost />
    </div>
  </AuthGate>
</template>