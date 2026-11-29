// 学习点：一个 Node 进程同时提供静态页面、HTTP 上传接口与 Socket.IO 房间服务，
// 学生浏览器打开 http://老师电脑IP:3000 就能玩，不需要安装任何东西。
import express from 'express'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Server as SocketServer } from 'socket.io'
import qrcode from 'qrcode-terminal'
import { initRooms, listRoomSummaries } from './rooms.js'
import { store, DATA_DIR } from './store.js'
import { registerAccountRoutes, accountStats } from './account.js'
import {
  PRESETS, resolveForServer, resolveSpecByIdOrObject, saveUploadedSpec, savedSpecs,
  normalizeQuestion, normalizeSpec, validateQuestion, specMetaOf, allQuestionsForServer
} from './quiz.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.join(here, '..')
const DIST = path.join(repoRoot, 'dist')
const PLANE_DIST = path.join(DIST, 'plane')
const RUNNER_DIST = path.join(DIST, 'runner')
const ISLAND_DIST = path.join(DIST, 'island')
const PORT = Number(process.env.PORT) || 3000

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(express.json({ limit: '4mb' }))

const DEV_ORIGINS = new Set([
  'http://localhost:5173', 'http://127.0.0.1:5173',
  'http://localhost:5174', 'http://127.0.0.1:5174',
  'http://localhost:5175', 'http://127.0.0.1:5175'
])
app.use('/api', (req, res, next) => {
  const origin = String(req.headers.origin || '')
  if (DEV_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Vary', 'Origin')
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})
registerAccountRoutes(app)

const server = http.createServer(app)
const io = new SocketServer(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  maxHttpBufferSize: 512 * 1024
})

initRooms(io)

function version() {
  try {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version || '2.0.0'
  } catch {
    return '2.0.0'
  }
}

function ok(res, data) {
  res.json({ ok: true, ...data })
}

function fail(res, status, reason) {
  res.status(status).json({ ok: false, reason })
}

app.get('/api/health', (req, res) => {
  ok(res, {
    service: 'ai-learning-game-platform',
    version: version(),
    now: Date.now(),
    built: {
      plane: fs.existsSync(path.join(PLANE_DIST, 'index.html')),
      runner: fs.existsSync(path.join(RUNNER_DIST, 'index.html')),
      island: fs.existsSync(path.join(ISLAND_DIST, 'index.html'))
    },
    rooms: listRoomSummaries().length,
    questions: allQuestionsForServer().length,
    specs: savedSpecs().length,
    accounts: accountStats()
  })
})

app.get('/api/quiz/presets', (req, res) => {
  ok(res, {
    presets: PRESETS,
    specs: savedSpecs().map((s) => ({ id: s.id, title: s.meta?.title || s.spec?.title, nickname: s.nickname, meta: s.meta })),
    stats: {
      total: allQuestionsForServer().length,
      byType: allQuestionsForServer().reduce((acc, q) => {
        acc[q.type] = (acc[q.type] || 0) + 1
        return acc
      }, {})
    }
  })
})

app.post('/api/quiz/validate', (req, res) => {
  const raw = req.body?.spec || req.body
  if (!raw || typeof raw !== 'object') return fail(res, 400, '缺少题单对象')
  const resolved = resolveForServer(raw)
  res.json({
    ok: !resolved.error,
    reason: resolved.error,
    available: resolved.available,
    missing: resolved.missing,
    typeCount: resolved.typeCount,
    sourceCount: resolved.sourceCount,
    removedCode: resolved.removedCode,
    title: resolved.spec.title || '未命名题单'
  })
})

app.post('/api/quiz/specs', (req, res) => {
  const nickname = String(req.body?.nickname || req.body?.token || '').slice(0, 16)
  const raw = req.body?.spec || req.body
  if (!raw || typeof raw !== 'object') return fail(res, 400, '缺少题单对象')
  const result = saveUploadedSpec(raw, nickname)
  if (!result.ok) return fail(res, 400, result.reason)
  ok(res, { specId: result.specId, meta: result.meta, removedCode: result.meta.removedCode })
})

app.get('/api/quiz/specs', (req, res) => {
  const nickname = String(req.query.nickname || '')
  const list = savedSpecs()
    .filter((s) => !nickname || s.nickname === nickname)
    .map((s) => ({ id: s.id, title: s.meta?.title || s.spec?.title, nickname: s.nickname, meta: s.meta, createdAt: s.createdAt }))
  ok(res, { specs: list })
})

function upsertQuestions(rawList, nickname) {
  const all = store.loadQuestions()
  const accepted = []
  const rejected = []
  const idMap = {}

  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i]
    const q = normalizeQuestion(raw, { source: 'user' })
    if (!q) {
      rejected.push({ index: i, reasons: ['题目对象为空或格式错误'] })
      continue
    }
    const originalId = String(raw.id || q.id)
    q.source = 'user'
    q.author = String(q.author || nickname || '').slice(0, 16)
    q.updatedAt = Date.now()
    const errors = validateQuestion(q)
    if (errors.length) {
      rejected.push({
        index: i,
        id: originalId,
        stem: String(q.stem || '').slice(0, 40),
        reasons: errors
      })
      continue
    }
    const same = all.find((x) => x.id === q.id)
    if (same && JSON.stringify(same) !== JSON.stringify(q)) {
      q.id = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    }
    const idx = all.findIndex((x) => x.id === q.id)
    if (idx >= 0) all[idx] = q
    else all.unshift(q)
    idMap[originalId] = q.id
    accepted.push(q.id)
  }
  if (accepted.length) store.saveQuestions(all.slice(0, 2000))
  return { accepted, rejected, idMap }
}

app.post('/api/questions', (req, res) => {
  const nickname = String(req.body?.nickname || req.body?.token || '').slice(0, 16)
  if (nickname.trim().length < 1) return fail(res, 400, '请提供昵称 token')
  const raw = req.body?.questions || (req.body?.question ? [req.body.question] : null)
  if (!Array.isArray(raw) || !raw.length) return fail(res, 400, '缺少题目（question / questions）')
  if (raw.length > 100) return fail(res, 400, '一次最多上传 100 道题')
  const result = upsertQuestions(raw, nickname)
  if (!result.accepted.length) {
    return res.status(400).json({ ok: false, reason: '没有通过校验的题目', rejected: result.rejected })
  }
  ok(res, {
    ids: result.accepted,
    idMap: result.idMap,
    accepted: result.accepted.length,
    rejected: result.rejected,
    total: store.loadQuestions().length
  })
})

app.post('/api/knowledge', (req, res) => {
  const nickname = String(req.body?.nickname || req.body?.token || '').slice(0, 16)
  const modules = req.body?.modules
  if (!Array.isArray(modules) || !modules.length) return fail(res, 400, '缺少 modules 数组')
  if (modules.length > 3) return fail(res, 400, '用户模块最多 3 个')
  const cleaned = []
  for (const m of modules) {
    if (!m || typeof m !== 'object' || !m.moduleId || !m.moduleName) continue
    cleaned.push({
      moduleId: String(m.moduleId).slice(0, 12),
      moduleName: String(m.moduleName).slice(0, 30),
      order: Number(m.order) || 99,
      builtin: false,
      summary: String(m.summary || '').slice(0, 200),
      points: (Array.isArray(m.points) ? m.points : []).map((p) => ({
        id: String(p.id || ''),
        name: String(p.name || '').slice(0, 40),
        summary: String(p.summary || '').slice(0, 200),
        bullets: (Array.isArray(p.bullets) ? p.bullets : []).map((b) => String(b).slice(0, 200)),
        pitfalls: (Array.isArray(p.pitfalls) ? p.pitfalls : []).map((b) => String(b).slice(0, 200)),
        snippet: String(p.snippet || '').slice(0, 4000)
      })),
      nickname,
      updatedAt: Date.now()
    })
  }
  if (!cleaned.length) return fail(res, 400, '没有合法的用户模块')
  const existing = store.loadKnowledge()
  const ids = new Set(cleaned.map((m) => m.moduleId))
  const next = [...existing.filter((m) => !ids.has(m.moduleId)), ...cleaned]
  store.saveKnowledge(next.slice(0, 30))
  ok(res, { saved: cleaned.length })
})

/** 题库工坊发布：题目 + 题单一起入库，题单里的本地题 id 会按映射改写 */
app.post('/api/bank/publish', (req, res) => {
  const nickname = String(req.body?.nickname || req.body?.token || '无昵称').slice(0, 16)
  const questions = Array.isArray(req.body?.questions) ? req.body.questions : []
  const specs = Array.isArray(req.body?.specs) ? req.body.specs : []
  if (!questions.length && !specs.length) return fail(res, 400, '没有可发布的题目或题单')
  let questionResult = { accepted: [], rejected: [], idMap: {} }
  if (questions.length) questionResult = upsertQuestions(questions, nickname)
  if (questions.length && !questionResult.accepted.length) {
    return res.status(400).json({ ok: false, reason: '题目全部未通过校验', rejected: questionResult.rejected })
  }
  const publishedSpecs = []
  for (const raw of specs.slice(0, 20)) {
    const spec = normalizeSpec(raw)
    if (Array.isArray(spec.questionIds) && spec.questionIds.length) {
      spec.questionIds = spec.questionIds.map((id) => questionResult.idMap[id] || id)
    }
    spec.title = String(spec.title || '').slice(0, 40)
    const saved = saveUploadedSpec(spec, nickname)
    if (saved.ok) publishedSpecs.push({ specId: saved.specId, title: saved.meta.title })
  }
  ok(res, {
    nickname,
    questionIds: questionResult.accepted,
    accepted: questionResult.accepted.length,
    rejected: questionResult.rejected,
    specs: publishedSpecs,
    warnings: questionResult.rejected.map((r) => `第 ${r.index + 1} 题：${r.reasons.join('；')}`)
  })
})

app.get('/api/rooms', (req, res) => {
  ok(res, { rooms: listRoomSummaries() })
})

// ---------- 静态页面 ----------
function sendMissingBuild(res, which) {
  res.status(503).type('html').send(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>尚未构建</title>
<body style="background:#050b16;color:#d7e6f2;font-family:Segoe UI,Microsoft YaHei;padding:40px;line-height:1.9">
<h1 style="color:#57f2ff">还没有找到 ${which} 的构建产物</h1>
<p>请先在项目根目录执行：</p>
<pre style="background:#0b1a2c;padding:16px;border:1px solid rgba(87,242,255,.25);border-radius:10px">npm install
npm run build</pre>
<p>然后重新运行 <code>npm start</code>（或双击 启动游戏.bat）。</p>
<p><a style="color:#ffb84d" href="/api/health">查看服务状态</a></p>
</body></html>`)
}

const hasPlane = fs.existsSync(path.join(PLANE_DIST, 'index.html'))
const hasRunner = fs.existsSync(path.join(RUNNER_DIST, 'index.html'))

if (hasPlane) {
  app.use(express.static(PLANE_DIST, { index: 'index.html', maxAge: '5m' }))
  app.get('/', (req, res) => res.sendFile(path.join(PLANE_DIST, 'index.html')))
} else {
  app.get('/', (req, res) => sendMissingBuild(res, '主站（飞机大战 / 展厅 / 题库工坊）'))
}

if (hasRunner) {
  // 只重定向不带斜杠的 /runner，避免与 express.static 的目录跳转互相循环
  app.get(/^\/runner$/, (req, res) => res.redirect('/runner/'))
  app.use('/runner', express.static(RUNNER_DIST, { index: 'index.html', maxAge: '5m' }))
  app.get('/runner/*', (req, res) => res.sendFile(path.join(RUNNER_DIST, 'index.html')))
} else {
  app.get(['/runner', '/runner/*'], (req, res) => sendMissingBuild(res, '联机跑酷'))
}

const hasIsland = fs.existsSync(path.join(ISLAND_DIST, 'index.html'))

if (hasIsland) {
  app.get(/^\/island$/, (req, res) => res.redirect('/island/'))
  app.use('/island', express.static(ISLAND_DIST, { index: 'index.html', maxAge: '5m' }))
  app.get('/island/*', (req, res) => res.sendFile(path.join(ISLAND_DIST, 'index.html')))
} else {
  app.get(['/island', '/island/*'], (req, res) => sendMissingBuild(res, '超级AI · 知识冒险岛'))
}

function lanAddresses() {
  const out = []
  const nets = os.networkInterfaces()
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address)
    }
  }
  return out
}

let listenPort = PORT

function announce(port) {
  const ips = lanAddresses()
  const primary = ips[0] || 'localhost'
  console.log('')
  console.log('  ╔════════════════════════════════════════════════╗')
  console.log('  ║   AI 学习游戏平台 · 服务已启动                 ║')
  console.log('  ╚════════════════════════════════════════════════╝')
  console.log(`  本机访问：   http://localhost:${port}/`)
  console.log(`  联机跑酷：   http://localhost:${port}/runner/`)
  console.log(`  超级AI：     http://localhost:${port}/island/`)
  for (const ip of ips) {
    console.log(`  局域网地址： http://${ip}:${port}/runner/`)
  }
  console.log(`  构建状态：   主站 ${hasPlane ? '✓' : '✗ 未构建'}   跑酷 ${hasRunner ? '✓' : '✗ 未构建'}   超级AI ${hasIsland ? '✓' : '✗ 未构建'}`)
  console.log(`  服务端数据： ${DATA_DIR}/*.json · 账号在 ${DATA_DIR}/accounts/`)
  console.log('  关闭服务：   Ctrl + C')
  console.log('')
  if (ips.length) {
    qrcode.generate(`http://${primary}:${port}/runner/`, { small: true })
    console.log('  手机扫码进入联机跑酷（需与老师电脑同一局域网）')
  }
}

// 3000 被占用时自动向后找空端口，避免老师在课堂上手动排查
function startListening(port, attemptsLeft = 12) {
  const onError = (err) => {
    server.off('error', onError)
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      console.warn(`  端口 ${port} 已被占用，改用 ${port + 1} 再试…`)
      startListening(port + 1, attemptsLeft - 1)
    } else {
      console.error(`  服务启动失败：${err.message}`)
      process.exit(1)
    }
  }
  server.once('error', onError)
  server.listen(port, '0.0.0.0', () => {
    server.off('error', onError)
    listenPort = port
    announce(port)
  })
}

startListening(PORT)

process.on('SIGINT', () => {
  console.log(`\n  正在关闭服务（端口 ${listenPort}）…`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 800)
})