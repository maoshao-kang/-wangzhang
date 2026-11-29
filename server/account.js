// 学习点：公网可部署的轻量账号与数据同步。
// 密码用 scrypt 加盐哈希，会话用 HttpOnly 签名 Cookie；用户数据按账号分文件存 JSON。
import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './store.js'
import { sanitizeSyncData } from '../shared/account/syncKeys.js'

const ACCOUNT_DIR = path.join(DATA_DIR, 'accounts')
const USER_DATA_DIR = path.join(ACCOUNT_DIR, 'user-data')
const ACCOUNTS_FILE = path.join(ACCOUNT_DIR, 'accounts.json')
const SECRET_FILE = path.join(ACCOUNT_DIR, 'session-secret.txt')
const COOKIE = 'smsid'
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5.-]{2,24}$/

fs.mkdirSync(USER_DATA_DIR, { recursive: true })

function readJson(file, fallback) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    return data ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(file, data) {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

function loadAccounts() {
  const data = readJson(ACCOUNTS_FILE, { schemaVersion: 1, users: [] })
  return Array.isArray(data.users) ? data.users : []
}

function saveAccounts(users) {
  writeJson(ACCOUNTS_FILE, { schemaVersion: 1, updatedAt: Date.now(), users })
}

function sessionSecret() {
  try {
    const saved = fs.readFileSync(SECRET_FILE, 'utf8').trim()
    if (saved.length >= 32) return saved
  } catch {
    /* 首次启动时生成 */
  }
  const secret = crypto.randomBytes(48).toString('hex')
  fs.writeFileSync(SECRET_FILE, secret, { encoding: 'utf8', mode: 0o600 })
  return secret
}

const SECRET = sessionSecret()

function parseCookies(header = '') {
  const out = {}
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const key = part.slice(0, i).trim()
    if (!key) continue
    out[key] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function isHttps(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
  return req.secure || proto === 'https'
}

function setAuthCookie(req, res, token) {
  const parts = [`${COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(SESSION_TTL / 1000)}`]
  if (isHttps(req)) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

function clearAuthCookie(req, res) {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (isHttps(req)) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

function signToken(userId) {
  const payload = { uid: userId, iat: Date.now(), exp: Date.now() + SESSION_TTL }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url')
  return `${body}.${sig}`
}

function verifyToken(token) {
  const [body, sig] = String(token || '').split('.')
  if (!body || !sig) return null
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!payload?.uid || !payload.exp || payload.exp < Date.now()) return null
    return payload
  } catch {
    return null
  }
}

function readBearer(req) {
  const raw = String(req.headers.authorization || '')
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : ''
}

function readUser(req) {
  const cookies = parseCookies(req.headers.cookie)
  const payload = verifyToken(cookies[COOKIE] || readBearer(req))
  if (!payload) return null
  const user = loadAccounts().find((u) => u.id === payload.uid)
  return user ? publicUser(user) : null
}

function publicUser(user) {
  return { id: user.id, email: user.email, username: user.username, createdAt: user.createdAt }
}

function normalizeEmail(email) {
  const value = String(email || '').trim().toLowerCase()
  return { value, key: value }
}

function normalizeUsername(username) {
  const value = String(username || '').trim()
  return { value, key: value.toLowerCase() }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex')
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'hex')
  const y = Buffer.from(String(b || ''), 'hex')
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y)
}

function dataPath(userId) {
  return path.join(USER_DATA_DIR, `${userId}.json`)
}

function readUserData(userId) {
  const raw = readJson(dataPath(userId), null)
  if (!raw || typeof raw !== 'object') {
    return { data: null, revision: 0, updatedAt: 0, hasData: false }
  }
  return {
    data: raw.data && typeof raw.data === 'object' ? raw.data : null,
    revision: Number(raw.revision) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
    hasData: !!raw.data && Object.keys(raw.data).length > 0
  }
}

function writeUserData(userId, data) {
  const prev = readUserData(userId)
  const record = {
    schemaVersion: 1,
    revision: prev.revision + 1,
    updatedAt: Date.now(),
    data
  }
  writeJson(dataPath(userId), record)
  return record
}

const attempts = new Map()

function attemptKey(req, usernameKey) {
  return `${req.ip || req.socket?.remoteAddress || 'unknown'}|${usernameKey}`
}

function tooManyAttempts(key) {
  const row = attempts.get(key)
  if (!row) return false
  if (row.resetAt < Date.now()) {
    attempts.delete(key)
    return false
  }
  return row.count >= 8
}

function noteFailure(key) {
  const now = Date.now()
  const row = attempts.get(key)
  if (!row || row.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 })
  } else {
    row.count += 1
  }
  if (attempts.size > 4000) {
    for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k)
  }
}

function validatePassword(password) {
  const pwd = String(password || '')
  if (pwd.length < 6 || pwd.length > 72) return { ok: false, reason: '密码长度需为 6–72 位' }
  return { ok: true, password: pwd }
}

function validateLogin(body) {
  const email = normalizeEmail(body?.email)
  if (!EMAIL_RE.test(email.value)) return { ok: false, reason: '请输入正确的邮箱地址' }
  const pwd = validatePassword(body?.password)
  if (!pwd.ok) return pwd
  return { ok: true, email, password: pwd.password }
}

function validateRegister(body) {
  const email = normalizeEmail(body?.email)
  if (!EMAIL_RE.test(email.value)) return { ok: false, reason: '请输入正确的邮箱地址' }
  const name = normalizeUsername(body?.username)
  if (!USERNAME_RE.test(name.value)) return { ok: false, reason: '用户名需为 2–24 位字母、数字、中文、下划线、点或短横线' }
  const pwd = validatePassword(body?.password)
  if (!pwd.ok) return pwd
  return { ok: true, email, name, password: pwd.password }
}

export function registerAccountRoutes(app) {
  const router = express.Router()
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  router.post('/auth/register', (req, res) => {
    const check = validateRegister(req.body)
    if (!check.ok) return res.status(400).json({ ok: false, reason: check.reason })
    const key = attemptKey(req, check.email.key)
    if (tooManyAttempts(key)) return res.status(429).json({ ok: false, reason: '尝试次数过多，请 10 分钟后再试' })
    const users = loadAccounts()
    if (users.some((u) => u.emailKey === check.email.key)) {
      return res.status(409).json({ ok: false, reason: '这个邮箱已经注册过，请直接登录' })
    }
    if (users.some((u) => u.usernameKey === check.name.key)) {
      return res.status(409).json({ ok: false, reason: '这个用户名已被占用，换一个吧' })
    }
    const salt = crypto.randomBytes(16).toString('hex')
    const user = {
      id: `u-${crypto.randomBytes(8).toString('hex')}`,
      email: check.email.value,
      emailKey: check.email.key,
      username: check.name.value,
      usernameKey: check.name.key,
      salt,
      passwordHash: hashPassword(check.password, salt),
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    users.push(user)
    saveAccounts(users)
    setAuthCookie(req, res, signToken(user.id))
    res.json({ ok: true, user: publicUser(user), data: null, revision: 0, updatedAt: 0, hasData: false })
  })

  router.post('/auth/login', (req, res) => {
    const check = validateLogin(req.body)
    if (!check.ok) return res.status(400).json({ ok: false, reason: check.reason })
    const key = attemptKey(req, check.email.key)
    if (tooManyAttempts(key)) return res.status(429).json({ ok: false, reason: '尝试次数过多，请 10 分钟后再试' })
    const user = loadAccounts().find((u) => u.emailKey === check.email.key)
    if (!user || !safeEqualHex(hashPassword(check.password, user.salt), user.passwordHash)) {
      noteFailure(key)
      return res.status(401).json({ ok: false, reason: '邮箱或密码不正确' })
    }
    attempts.delete(key)
    const data = readUserData(user.id)
    setAuthCookie(req, res, signToken(user.id))
    res.json({
      ok: true,
      user: publicUser(user),
      data: data.data,
      revision: data.revision,
      updatedAt: data.updatedAt,
      hasData: data.hasData
    })
  })

  router.post('/auth/logout', (req, res) => {
    clearAuthCookie(req, res)
    res.json({ ok: true })
  })

  router.get('/auth/me', (req, res) => {
    const user = readUser(req)
    if (!user) return res.status(401).json({ ok: false, reason: '未登录' })
    const data = readUserData(user.id)
    res.json({
      ok: true,
      user,
      revision: data.revision,
      updatedAt: data.updatedAt,
      hasData: data.hasData
    })
  })

  router.get('/user/data', (req, res) => {
    const user = readUser(req)
    if (!user) return res.status(401).json({ ok: false, reason: '请先登录' })
    const data = readUserData(user.id)
    res.json({ ok: true, user, data: data.data, revision: data.revision, updatedAt: data.updatedAt, hasData: data.hasData })
  })

  function saveData(req, res) {
    const user = readUser(req)
    if (!user) return res.status(401).json({ ok: false, reason: '请先登录' })
    const cleaned = sanitizeSyncData(req.body?.data)
    if (!cleaned.ok) return res.status(400).json({ ok: false, reason: cleaned.reason })
    const record = writeUserData(user.id, cleaned.data)
    res.json({ ok: true, revision: record.revision, updatedAt: record.updatedAt, bytes: cleaned.bytes })
  }

  router.put('/user/data', saveData)
  router.post('/user/data', saveData)

  app.use('/api', router)
}

export function accountStats() {
  try {
    return loadAccounts().length
  } catch {
    return 0
  }
}