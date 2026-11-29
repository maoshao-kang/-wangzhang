// 学习点：账号只在登录 / 主动同步时搬运白名单学习数据；
// 摄像头、代码沙箱、未保存草稿与本地背景图都不进入同步包。
import { reactive } from 'vue'
import { SYNC_KEYS, sanitizeSyncData } from '../../../../shared/account/syncKeys.js'

const API_BASE = typeof __API_BASE__ !== 'undefined' ? __API_BASE__ : ''
const OFFLINE = typeof __OFFLINE__ !== 'undefined' && __OFFLINE__
const META_KEY = 'account-sync-meta-v1'
const BACKUP_KEY = 'account-local-backup-v1'
const SYNC_EVERY = 12_000

export const account = reactive({
  supported: !OFFLINE,
  ready: false,
  entered: false,
  user: null,
  revision: 0,
  updatedAt: 0,
  lastSyncAt: 0,
  syncing: false,
  busy: false,
  needsResolve: false,
  error: ''
})

let syncTimer = 0
let applying = false
let listenersBound = false

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    return value ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 本机存储满时同步元信息失败，不影响本局 */
  }
}

async function request(pathname, options = {}) {
  if (OFFLINE) return { status: 0, data: { ok: false, reason: '离线版不支持账号同步' } }
  try {
    const res = await fetch(`${API_BASE}${pathname}`, {
      credentials: 'include',
      cache: 'no-store',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    })
    const data = await res.json().catch(() => ({}))
    return { status: res.status, data }
  } catch (e) {
    return { status: 0, data: { ok: false, reason: '无法连接账号服务器：' + (e?.message || '网络错误') } }
  }
}

export function collectSnapshot() {
  const data = {}
  for (const key of SYNC_KEYS) {
    const value = localStorage.getItem(key)
    if (value !== null) data[key] = value
  }
  return data
}

export function snapshotSummary(data = collectSnapshot()) {
  const keys = Object.keys(data)
  let bytes = 0
  for (const [key, value] of Object.entries(data)) bytes += key.length + String(value).length
  return { keys: keys.length, bytes }
}

function snapshotHash(data) {
  const text = JSON.stringify(Object.keys(data).sort().map((key) => [key, data[key]]))
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function readMeta() {
  const meta = readJson(META_KEY, null)
  return meta && typeof meta === 'object' ? meta : null
}

function writeMeta(userId, revision, data) {
  writeJson(META_KEY, {
    userId,
    revision: Number(revision) || 0,
    hash: snapshotHash(data),
    syncedAt: Date.now()
  })
}

export function applySnapshot(data = {}) {
  const before = collectSnapshot()
  if (Object.keys(before).length) {
    writeJson(BACKUP_KEY, { at: Date.now(), userId: account.user?.id || '', data: before })
  }
  applying = true
  try {
    for (const key of SYNC_KEYS) {
      if (Object.prototype.hasOwnProperty.call(data, key)) localStorage.setItem(key, String(data[key]))
      else localStorage.removeItem(key)
    }
    writeMeta(account.user?.id || '', account.revision, data)
  } finally {
    applying = false
  }
}

export async function pushSnapshot({ keepalive = false } = {}) {
  if (!account.user || applying) return { ok: false, skipped: true }
  const snapshot = collectSnapshot()
  const cleaned = sanitizeSyncData(snapshot)
  if (!cleaned.ok) return { ok: false, reason: cleaned.reason }
  account.syncing = true
  const res = await request('/api/user/data', {
    method: 'PUT',
    body: JSON.stringify({ data: cleaned.data }),
    keepalive
  })
  account.syncing = false
  if (res.data?.ok) {
    account.revision = res.data.revision
    account.updatedAt = res.data.updatedAt
    account.lastSyncAt = Date.now()
    writeMeta(account.user.id, res.data.revision, cleaned.data)
    return { ok: true, revision: res.data.revision, bytes: res.data.bytes }
  }
  account.error = res.data?.reason || '同步失败'
  return { ok: false, reason: account.error, status: res.status }
}

export async function syncNow() {
  if (!account.user || applying) return { ok: false, skipped: true }
  if (account.needsResolve) return { ok: false, reason: '请先确认使用云端还是本机数据' }
  const meta = readMeta()
  const local = collectSnapshot()
  const localHash = snapshotHash(local)
  if (meta?.userId === account.user.id) {
    const cloud = await request('/api/user/data')
    if (cloud.data?.ok && cloud.data.hasData && Number(cloud.data.revision) > Number(meta.revision || 0)) {
      // 云端已被另一台设备更新：以云端为准，先把本机快照备份后再刷新。
      account.revision = Number(cloud.data.revision) || 0
      account.updatedAt = Number(cloud.data.updatedAt) || 0
      applySnapshot(cloud.data.data || {})
      return { ok: true, pulled: true, reload: true }
    }
    if (meta.hash === localHash) return { ok: true, skipped: true }
  }
  return pushSnapshot()
}

export async function initAccount() {
  if (OFFLINE) {
    account.ready = true
    account.entered = true
    return
  }
  const res = await request('/api/auth/me')
  account.ready = true
  if (!res.data?.ok) {
    account.user = null
    account.entered = false
    return
  }
  account.user = res.data.user
  account.revision = Number(res.data.revision) || 0
  account.updatedAt = Number(res.data.updatedAt) || 0

  const meta = readMeta()
  const local = collectSnapshot()
  const hasLocal = Object.keys(local).length > 0
  if (meta?.userId === account.user.id) {
    account.entered = true
    if (Number(res.data.revision) > Number(meta.revision || 0)) {
      const cloud = await request('/api/user/data')
      if (cloud.data?.ok && cloud.data.hasData) {
        account.revision = Number(cloud.data.revision) || 0
        account.updatedAt = Number(cloud.data.updatedAt) || 0
        applySnapshot(cloud.data.data || {})
        window.location.reload()
        return
      }
    }
    startSync()
    return
  }
  if (hasLocal && res.data.hasData) {
    account.needsResolve = true
    account.entered = false
    return
  }
  if (!hasLocal && res.data.hasData) {
    const cloud = await request('/api/user/data')
    if (cloud.data?.ok && cloud.data.hasData) {
      applySnapshot(cloud.data.data || {})
      window.location.reload()
    }
    return
  }
  account.entered = true
  startSync()
}

function onVisibility() {
  if (document.visibilityState === 'hidden') syncNow()
}
function onPageHide() {
  syncNow()
}

export function startSync() {
  if (OFFLINE || !account.user) return
  if (!syncTimer) {
    syncTimer = setInterval(() => { syncNow() }, SYNC_EVERY)
  }
  if (!listenersBound) {
    listenersBound = true
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
  }
}

function stopSync() {
  if (syncTimer) clearInterval(syncTimer)
  syncTimer = 0
}

export async function loginAccount(email, password) {
  account.busy = true
  account.entered = false
  account.error = ''
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  })
  account.busy = false
  if (!res.data?.ok) {
    account.error = res.data?.reason || '登录失败'
    return { ok: false, reason: account.error }
  }
  account.user = res.data.user
  account.revision = Number(res.data.revision) || 0
  account.updatedAt = Number(res.data.updatedAt) || 0
  return res.data
}

export async function registerAccount(email, username, password) {
  account.busy = true
  account.entered = false
  account.error = ''
  const res = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, username, password })
  })
  account.busy = false
  if (!res.data?.ok) {
    account.error = res.data?.reason || '注册失败'
    return { ok: false, reason: account.error }
  }
  account.user = res.data.user
  account.revision = 0
  account.updatedAt = 0
  return res.data
}

export async function useCloudData(authResult) {
  account.user = authResult.user
  account.revision = Number(authResult.revision) || 0
  account.updatedAt = Number(authResult.updatedAt) || 0
  account.needsResolve = false
  account.entered = true
  applySnapshot(authResult.data || {})
  return { ok: true }
}

export async function useLocalData(authResult) {
  account.user = authResult.user
  account.revision = Number(authResult.revision) || 0
  account.needsResolve = false
  const pushed = await pushSnapshot()
  if (pushed.ok) account.entered = true
  return pushed
}

export async function fetchCloudData() {
  const res = await request('/api/user/data')
  if (!res.data?.ok) return { ok: false, reason: res.data?.reason || '读取云端数据失败' }
  return res.data
}

export async function logoutAccount() {
  await request('/api/auth/logout', { method: 'POST' })
  stopSync()
  account.user = null
  account.revision = 0
  account.updatedAt = 0
  account.lastSyncAt = 0
  account.needsResolve = false
  account.entered = false
}

export function applyReloadTarget(next) {
  const target = String(next || '/')
  if (target.startsWith('/runner/') || target.startsWith('/island/')) {
    window.location.replace(target)
    return
  }
  const path = target.startsWith('/') ? target : '/'
  window.location.replace(`/#${path === '/' ? '/' : path}`)
}

export function isLoggedIn() {
  return !!account.user
}