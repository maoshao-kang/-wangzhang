// 学习点：房间的分数、生命、判题全部由服务端结算；
// 客户端只上报位置与关键事件，改本地数值不会影响排名。
import crypto from 'node:crypto'
import {
  resolveSpecByIdOrObject, sanitizeForPlayer, grade, answerText, shuffle, specMetaOf
} from './quiz.js'
import {
  defaultRoomConfig, applyRoomPatch, isDefaultConfig, questionTimeOf, normalizeConfig, ROOM_DEFAULTS
} from './rules.js'
import { store } from './store.js'

const MAX_PLAYERS = 8
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CHARACTERS = ['chatgpt', 'claude', 'gemini', 'grok', 'deepseek', 'glm', 'qwen', 'kimi', 'wenxin', 'doubao']
const DEFAULT_SPEC = 'preset-mixed'
const RECONNECT_MS = 30_000
const NOBODY_CLOSE_MS = 60_000
const IDLE_CLOSE_MS = 30 * 60_000

export const rooms = new Map()
const tokenIndex = new Map()

function randomCode() {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = ''
    for (let i = 0; i < 6; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]
    if (!rooms.has(code)) return code
  }
  return `R${Date.now().toString(36).slice(-5).toUpperCase()}`
}

function uid(prefix) {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`
}

function cleanNickname(raw) {
  const text = String(raw ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12)
  return text || `玩家${crypto.randomInt(10, 99)}`
}

function cleanCharacter(raw) {
  return CHARACTERS.includes(raw) ? raw : CHARACTERS[crypto.randomInt(CHARACTERS.length)]
}

function channel(code) {
  return `room:${code}`
}

function reply(ack, payload) {
  if (typeof ack === 'function') {
    try {
      ack(payload)
    } catch {
      /* 客户端回调异常不影响服务端 */
    }
  }
}

function touch(room) {
  room.lastActivity = Date.now()
}

function playerPublic(room, p) {
  return {
    id: p.id,
    nickname: p.nickname,
    character: p.character,
    ready: p.ready,
    connected: p.connected,
    left: p.left,
    isHost: p.id === room.hostId,
    lives: p.infiniteLives ? '∞' : p.lives,
    score: p.score,
    chips: p.chips,
    correct: p.correct,
    wrong: p.wrong,
    finished: p.finished,
    eliminated: p.eliminated,
    dnf: p.dnf,
    level: p.level,
    distance: Math.round(p.distance)
  }
}

export function roomState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    state: room.state,
    config: room.config,
    version: room.version,
    spec: room.specMeta,
    specId: room.specId,
    customRules: room.customRules,
    levelsPerMatch: room.config.levelsPerMatch,
    players: [...room.players.values()].filter((p) => !p.left).map((p) => playerPublic(room, p)),
    audit: room.audit.slice(-12),
    countdownEndsAt: room.countdownEndsAt || 0,
    lastResult: room.state === 'finished' ? room.lastResult : null
  }
}

function broadcastState(room) {
  touch(room)
  room.io.to(channel(room.code)).emit('room:state', roomState(room))
}

function findCtx(socket) {
  const code = socket.data.roomCode
  if (!code) return null
  const room = rooms.get(code)
  if (!room) return null
  const player = room.players.get(socket.data.playerId)
  if (!player || player.left) return null
  return { room, player }
}

function computeRanking(room) {
  const list = [...room.players.values()].map((p) => ({
    id: p.id,
    nickname: p.nickname,
    character: p.character,
    isHost: p.id === room.hostId,
    finishedLevels: p.finishedLevels,
    levelReached: p.finished ? p.finishedLevels : p.level,
    totalTime: Math.round(p.totalTime + (p.finished ? 0 : p.runningTime)),
    chips: p.chips,
    correct: p.correct,
    wrong: p.wrong,
    score: p.score,
    status: p.dnf ? 'dnf' : p.eliminated ? 'eliminated' : p.finished ? 'finished' : 'running',
    connected: p.connected
  }))
  list.sort((a, b) => {
    if (b.finishedLevels !== a.finishedLevels) return b.finishedLevels - a.finishedLevels
    if (a.totalTime !== b.totalTime) return a.totalTime - b.totalTime
    if (b.chips !== a.chips) return b.chips - a.chips
    if (b.correct !== a.correct) return b.correct - a.correct
    return a.nickname.localeCompare(b.nickname, 'zh')
  })
  return list.map((p, i) => ({ ...p, rank: i + 1 }))
}

function snapshot(room) {
  return {
    t: Date.now(),
    players: [...room.players.values()].filter((p) => !p.left).map((p) => ({
      id: p.id,
      nickname: p.nickname,
      character: p.character,
      level: p.level,
      distance: Math.round(p.distance),
      gravity: p.gravity,
      alive: p.alive,
      connected: p.connected,
      lives: p.infiniteLives ? '∞' : p.lives,
      score: p.score,
      chips: p.chips,
      finished: p.finished,
      eliminated: p.eliminated,
      dnf: p.dnf,
      rank: 0
    })),
    ranking: computeRanking(room).slice(0, 8)
  }
}

function refreshScores(player) {
  player.score = player.chips * 10 + player.correct * 50 + player.gateBonus
}

function audit(room, by, changes, note = '') {
  const entry = {
    at: new Date().toISOString(),
    by,
    changes,
    note,
    state: room.state
  }
  room.audit.push(entry)
  if (room.audit.length > 50) room.audit.splice(0, room.audit.length - 50)
  return entry
}

function markCustom(room) {
  room.customRules = true
}

function startIntervals(room) {
  if (room.tick) return
  let count = 0
  room.tick = setInterval(() => {
    count += 1
    if (room.state === 'running') {
      const snap = snapshot(room)
      room.io.to(channel(room.code)).emit('match:snapshot', snap)
      if (count % 10 === 0) checkLevelTimeouts(room)
      if (count % 4 === 0) checkAllDone(room)
    } else if (room.state === 'finished' && count % 20 === 0) {
      // 结算后低频保活，便于断线重连拿结果
    }
    if (count % 200 === 0) {
      const now = Date.now()
      if (now - room.lastActivity > IDLE_CLOSE_MS) destroyRoom(room, '房间 30 分钟无活动，已自动关闭')
      else if (room.zeroSince && now - room.zeroSince > NOBODY_CLOSE_MS) destroyRoom(room, '房间无人 60 秒，已自动关闭')
    }
  }, 50)
}

function stopIntervals(room) {
  clearInterval(room.tick)
  room.tick = null
}

function destroyRoom(room, reason) {
  if (!rooms.has(room.code)) return
  stopIntervals(room)
  clearTimeout(room.countdownTimer)
  clearTimeout(room.gateTimer)
  for (const p of room.players.values()) {
    clearTimeout(p.disconnectTimer)
    if (p.currentQuiz?.timer) clearTimeout(p.currentQuiz.timer)
    tokenIndex.delete(p.token)
  }
  room.io.to(channel(room.code)).emit('room:closed', { reason })
  room.io.socketsLeave(channel(room.code))
  rooms.delete(room.code)
}

function systemMessage(room, text, tone = 'info') {
  room.io.to(channel(room.code)).emit('room:notice', { text, tone, at: Date.now() })
}

function migrateHost(room) {
  const current = room.players.get(room.hostId)
  if (current && current.connected && !current.left) return
  const candidates = [...room.players.values()]
    .filter((p) => p.connected && !p.left)
    .sort((a, b) => a.joinedAt - b.joinedAt)
  const next = candidates[0]
  if (!next) return
  room.hostId = next.id
  audit(room, 'system', [{ key: 'host', before: current?.nickname || '', after: next.nickname }], '房主转移')
  room.io.to(channel(room.code)).emit('room:hostChanged', {
    hostId: next.id,
    nickname: next.nickname,
    reason: '原房主离开或掉线'
  })
  broadcastState(room)
  systemMessage(room, `${next.nickname} 成为新房主`, 'warn')
}

function syncZeroSince(room) {
  const anyOnline = [...room.players.values()].some((p) => p.connected && !p.left)
  if (anyOnline) room.zeroSince = 0
  else if (!room.zeroSince) room.zeroSince = Date.now()
}

function createPlayer(socket, room, { nickname, character, token }) {
  const player = {
    id: uid('p'),
    token: token || uid('t'),
    socketId: socket.id,
    nickname,
    character,
    connected: true,
    joinedAt: Date.now(),
    ready: false,
    lives: room.config.lives,
    infiniteLives: room.config.infiniteLives,
    level: 1,
    distance: 0,
    gravity: 'top',
    alive: true,
    score: 0,
    chips: 0,
    correct: 0,
    wrong: 0,
    gateBonus: 0,
    finished: false,
    eliminated: false,
    dnf: false,
    left: false,
    finishedLevels: 0,
    totalTime: 0,
    runningTime: 0,
    levelStartedAt: 0,
    checkpoint: { level: 1, index: 0, distance: 0 },
    checkpointIndex: 0,
    pool: [],
    poolIndex: 0,
    rotationCount: 0,
    currentQuiz: null,
    deathAt: 0,
    lastStateAt: 0,
    lastChipAt: 0,
    disconnectTimer: null
  }
  room.players.set(player.id, player)
  tokenIndex.set(player.token, { code: room.code, playerId: player.id })
  socket.data.roomCode = room.code
  socket.data.playerId = player.id
  socket.join(channel(room.code))
  return player
}

function scheduleDisconnect(room, player) {
  clearTimeout(player.disconnectTimer)
  player.disconnectTimer = setTimeout(() => {
    const p = room.players.get(player.id)
    if (!p || p.connected) return
    if (room.state === 'running' && !p.finished && !p.eliminated) {
      p.dnf = true
      p.eliminated = true
      p.alive = false
      p.runningTime = p.levelStartedAt ? Date.now() - p.levelStartedAt : 0
      clearQuiz(p)
      audit(room, 'system', [{ key: 'connection', before: '在线', after: '超时淘汰' }], `${p.nickname} 断线超过 30 秒`)
      room.io.to(channel(room.code)).emit('player:eliminated', {
        playerId: p.id,
        nickname: p.nickname,
        reason: '断线超过 30 秒，按淘汰处理'
      })
    } else if (room.state === 'lobby') {
      removePlayerFully(room, p)
    }
    syncZeroSince(room)
    broadcastState(room)
    checkAllDone(room)
  }, RECONNECT_MS)
}

function removePlayerFully(room, player) {
  tokenIndex.delete(player.token)
  room.players.delete(player.id)
  clearTimeout(player.disconnectTimer)
  clearQuiz(player)
  if (room.hostId === player.id) migrateHost(room)
}

function clearQuiz(player) {
  if (player.currentQuiz?.timer) clearTimeout(player.currentQuiz.timer)
  player.currentQuiz = null
}

function drawQuestion(room, player) {
  if (!player.pool.length) return null
  let rotated = false
  if (player.poolIndex >= player.pool.length) {
    player.pool = shuffle(player.pool)
    player.poolIndex = 0
    player.rotationCount += 1
    rotated = true
  }
  const q = player.pool[player.poolIndex]
  player.poolIndex += 1
  return { q, rotated }
}

function askQuestion(room, player, reason) {
  if (room.state !== 'running') return
  if (player.currentQuiz || player.eliminated || player.finished || player.dnf || !player.connected) return
  const drawn = drawQuestion(room, player)
  if (!drawn) return
  const { q, rotated } = drawn
  const duration = questionTimeOf(room.config, q.type)
  const deadline = Date.now() + duration * 1000
  const quiz = {
    id: uid('q'),
    question: q,
    public: sanitizeForPlayer(q),
    reason,
    duration,
    startedAt: Date.now(),
    deadline,
    answered: false,
    rotated,
    timer: null
  }
  player.currentQuiz = quiz
  if (reason === 'gate') player.gateWaiting = true
  const socket = room.io.sockets.sockets.get(player.socketId)
  const payload = {
    quizId: quiz.id,
    reason,
    rotated,
    duration,
    deadline,
    level: player.level,
    lives: player.infiniteLives ? '∞' : player.lives,
    question: quiz.public
  }
  if (socket) socket.emit('quiz:ask', payload)
  quiz.timer = setTimeout(() => finishQuiz(room, player, quiz.id, null, true), duration * 1000)
  touch(room)
}

function finishQuiz(room, player, quizId, answer, timedOut) {
  const quiz = player.currentQuiz
  if (!quiz || quiz.id !== quizId || quiz.answered) return
  quiz.answered = true
  clearTimeout(quiz.timer)
  const usedMs = Date.now() - quiz.startedAt
  const late = !timedOut && usedMs > quiz.duration * 1000 + 300
  const isTimeout = timedOut || late
  const res = isTimeout ? { correct: false, expected: answerText(quiz.question) } : grade(quiz.question, answer)

  const payload = {
    quizId: quiz.id,
    reason: quiz.reason,
    correct: !!res.correct,
    timedOut: isTimeout,
    expected: res.expected || answerText(quiz.question),
    explain: quiz.question.explain || '',
    matched: res.matched || [],
    need: res.need || 0,
    blanks: (res.blanks || []).map((b) => ({ id: b.id, user: b.user, ok: b.ok })),
    rotated: !!quiz.rotated,
    duration: quiz.duration,
    lives: player.infiniteLives ? '∞' : player.lives,
    infiniteLives: player.infiniteLives,
    score: player.score,
    correctCount: player.correct,
    wrongCount: player.wrong
  }

  if (quiz.reason === 'gate') {
    if (res.correct) {
      player.correct += 1
      refreshScores(player)
      player.gateWaiting = false
      payload.gatePassed = true
      payload.retryAfter = 0
      payload.score = player.score
      payload.correctCount = player.correct
    } else {
      player.wrong += 1
      player.gateWaiting = false
      payload.gatePassed = false
      payload.gateRetry = true
      payload.retryAfter = 5
      payload.wrongCount = player.wrong
      // 知识门答错不扣命，5 秒后服务端自动再问一道
      clearTimeout(room.gateTimer)
      room.gateTimer = setTimeout(() => {
        if (player.gateWaiting || player.finished || player.eliminated) return
        askQuestion(room, player, 'gate')
      }, 5000)
    }
    player.currentQuiz = null
    const socket = room.io.sockets.sockets.get(player.socketId)
    if (socket) socket.emit('quiz:result', payload)
    return
  }

  if (res.correct) {
    player.correct += 1
    player.alive = true
    player.shieldUntil = Date.now() + 2000
    player.shieldDuration = 2
    payload.reviveShield = 2
  } else {
    player.wrong += 1
    if (!player.infiniteLives) player.lives -= 1
    if (!player.infiniteLives && player.lives <= 0) {
      player.lives = 0
      player.eliminated = true
      player.alive = false
      payload.eliminated = true
    } else {
      player.alive = true
      player.shieldUntil = Date.now() + 1500
      player.shieldDuration = 1.5
      payload.reviveShield = 1.5
    }
  }
  refreshScores(player)
  payload.lives = player.infiniteLives ? '∞' : player.lives
  payload.score = player.score
  payload.eliminated = !!payload.eliminated
  payload.revive = {
    level: player.checkpoint.level,
    checkpointIndex: player.checkpoint.index,
    distance: player.checkpoint.distance,
    shield: payload.reviveShield || 0
  }
  player.currentQuiz = null
  const socket = room.io.sockets.sockets.get(player.socketId)
  if (socket) socket.emit('quiz:result', payload)
  if (payload.eliminated) {
    room.io.to(channel(room.code)).emit('player:eliminated', {
      playerId: player.id,
      nickname: player.nickname,
      reason: '生命耗尽',
      rank: computeRanking(room).find((r) => r.id === player.id)?.rank || 0
    })
  }
  broadcastState(room)
  checkAllDone(room)
}

function checkLevelTimeouts(room) {
  if (room.state !== 'running') return
  const limit = room.config.levelTimeLimit
  if (!limit) return
  const now = Date.now()
  for (const p of room.players.values()) {
    if (!p.connected || p.finished || p.eliminated || p.dnf || p.left) continue
    if (p.currentQuiz) continue
    if (now - p.levelStartedAt >= limit * 1000 + 500) {
      advanceLevel(room, p, true)
    }
  }
}

function advanceLevel(room, player, timedOut) {
  if (player.finished || player.eliminated || player.dnf) return
  const elapsed = player.levelStartedAt ? Date.now() - player.levelStartedAt : 0
  player.totalTime += Math.min(elapsed, Math.max(0, room.config.levelTimeLimit || 900) * 1000 + 60_000)
  if (!timedOut) player.finishedLevels += 1
  if (player.level >= room.config.levelsPerMatch) {
    player.finished = true
    player.alive = false
    player.runningTime = 0
    const socket = room.io.sockets.sockets.get(player.socketId)
    if (socket) {
      socket.emit('player:matchDone', {
        finishedLevels: player.finishedLevels,
        totalTime: player.totalTime,
        timedOut
      })
    }
  } else {
    player.level += 1
    player.levelStartedAt = Date.now()
    player.checkpoint = { level: player.level, index: 0, distance: 0 }
    player.checkpointIndex = 0
    player.distance = 0
    player.gravity = 'top'
    player.gateWaiting = false
    if (!player.infiniteLives && player.lives > room.config.lives) player.lives = room.config.lives
    const socket = room.io.sockets.sockets.get(player.socketId)
    if (socket) {
      socket.emit('player:levelAdvanced', {
        level: player.level,
        timedOut: !!timedOut,
        lives: player.infiniteLives ? '∞' : player.lives,
        config: room.config
      })
    }
  }
  refreshScores(player)
  broadcastState(room)
  checkAllDone(room)
}

function checkAllDone(room) {
  if (room.state !== 'running') return
  const players = [...room.players.values()].filter((p) => !p.left)
  if (!players.length) return
  const done = players.every((p) => p.finished || p.eliminated || p.dnf)
  if (done) finishMatch(room)
}

function finishMatch(room) {
  if (room.state !== 'running') return
  room.state = 'finished'
  room.finishedAt = Date.now()
  clearTimeout(room.countdownTimer)
  const results = computeRanking(room)
  const payload = {
    results,
    customRules: room.customRules,
    spec: room.specMeta,
    startedAt: room.startedAt,
    finishedAt: room.finishedAt,
    levelsPerMatch: room.config.levelsPerMatch
  }
  room.lastResult = payload
  room.io.to(channel(room.code)).emit('match:finish', payload)
  const auditRecord = {
    code: room.code,
    startedAt: new Date(room.startedAt).toISOString(),
    finishedAt: new Date(room.finishedAt).toISOString(),
    customRules: room.customRules,
    spec: room.specMeta?.title || '',
    config: room.config,
    audit: room.audit,
    results
  }
  store.appendAudit(auditRecord)
  broadcastState(room)
  for (const p of room.players.values()) clearQuiz(p)
}

function resetPlayerForMatch(room, player) {
  clearQuiz(player)
  player.ready = false
  player.lives = room.config.lives
  player.infiniteLives = room.config.infiniteLives
  player.level = 1
  player.distance = 0
  player.gravity = 'top'
  player.alive = true
  player.score = 0
  player.chips = 0
  player.correct = 0
  player.wrong = 0
  player.gateBonus = 0
  player.finished = false
  player.eliminated = false
  player.dnf = false
  player.left = false
  player.finishedLevels = 0
  player.totalTime = 0
  player.runningTime = 0
  player.levelStartedAt = Date.now()
  player.checkpoint = { level: 1, index: 0, distance: 0 }
  player.checkpointIndex = 0
  player.pool = shuffle(room.questions || [])
  player.poolIndex = 0
  player.rotationCount = 0
  player.deathAt = 0
  player.lastStateAt = 0
  player.lastChipAt = 0
  player.shieldUntil = 0
}

function beginMatch(room) {
  if (room.state !== 'countdown') return
  const connected = [...room.players.values()].filter((p) => p.connected && !p.left)
  if (connected.length < 2) {
    room.state = 'lobby'
    room.countdownEndsAt = 0
    systemMessage(room, '开赛失败：在线玩家不足 2 人', 'warn')
    broadcastState(room)
    return
  }
  // 掉线玩家按 DNF 留档，不参与本局
  for (const p of room.players.values()) {
    if (!p.connected) {
      p.dnf = true
      p.eliminated = true
      p.alive = false
      p.totalTime = 0
      p.finishedLevels = 0
    }
  }
  room.state = 'running'
  room.startedAt = Date.now()
  room.seed = crypto.randomInt(1, 999999)
  room.countdownEndsAt = 0
  room.customRules = !isDefaultConfig(room.config) || room.specId !== DEFAULT_SPEC || room.customRules
  for (const p of connected) resetPlayerForMatch(room, p)
  room.io.to(channel(room.code)).emit('match:start', {
    config: room.config,
    levelsPerMatch: room.config.levelsPerMatch,
    spec: room.specMeta,
    customRules: room.customRules,
    startedAt: room.startedAt,
    serverNow: Date.now(),
    seed: room.seed
  })
  broadcastState(room)
  audit(room, 'system', [{ key: 'state', before: 'lobby', after: 'running' }], '比赛开始')
  touch(room)
}

export function initRooms(io) {
  io.on('connection', (socket) => {
    socket.on('room:create', (payload = {}, ack) => {
      if (socket.data.roomCode) {
        reply(ack, { ok: false, reason: '请先离开当前房间再创建新房间' })
        return
      }
      const nickname = cleanNickname(payload.nickname)
      const character = cleanCharacter(payload.character)
      const code = randomCode()
      const room = {
        code,
        io,
        hostId: '',
        state: 'lobby',
        config: defaultRoomConfig(),
        version: 1,
        players: new Map(),
        specId: DEFAULT_SPEC,
        questions: [],
        specMeta: null,
        customRules: false,
        audit: [],
        createdAt: Date.now(),
        lastActivity: Date.now(),
        zeroSince: 0,
        countdownTimer: null,
        gateTimer: null,
        tick: null,
        lastResult: null,
        seed: 1
      }
      const spec = resolveSpecByIdOrObject({ specId: DEFAULT_SPEC })
      if (!spec.ok) {
        reply(ack, { ok: false, reason: spec.reason })
        return
      }
      room.questions = spec.questions
      room.specMeta = specMetaOf(spec, DEFAULT_SPEC)
      const player = createPlayer(socket, room, { nickname, character })
      room.hostId = player.id
      rooms.set(code, room)
      startIntervals(room)
      audit(room, nickname, [{ key: 'room', before: '', after: code }], '创建房间')
      reply(ack, { ok: true, room: roomState(room), selfId: player.id, token: player.token })
      broadcastState(room)
    })

    socket.on('room:join', (payload = {}, ack) => {
      if (socket.data.roomCode) {
        reply(ack, { ok: false, reason: '已经在一个房间内，请先离开' })
        return
      }
      const token = String(payload.token || '')
      if (token) {
        const hit = tokenIndex.get(token)
        if (!hit) {
          reply(ack, { ok: false, reason: '房间已失效：服务端可能已重启，请重新创建房间', expired: true })
          return
        }
        const room = rooms.get(hit.code)
        const player = room?.players.get(hit.playerId)
        if (!room || !player || player.left) {
          reply(ack, { ok: false, reason: '房间已失效，请重新加入', expired: true })
          return
        }
        if (player.connected && player.socketId !== socket.id) {
          reply(ack, { ok: false, reason: '该身份已在别处连接' })
          return
        }
        clearTimeout(player.disconnectTimer)
        player.socketId = socket.id
        player.connected = true
        player.lastSeen = Date.now()
        socket.data.roomCode = room.code
        socket.data.playerId = player.id
        socket.join(channel(room.code))
        syncZeroSince(room)
        touch(room)
        const state = roomState(room)
        reply(ack, {
          ok: true, room: state, selfId: player.id, token: player.token,
          resumed: true, match: room.state === 'running' ? {
            config: room.config,
            levelsPerMatch: room.config.levelsPerMatch,
            spec: room.specMeta,
            customRules: room.customRules,
            startedAt: room.startedAt,
            serverNow: Date.now(),
            seed: room.seed,
            you: {
              level: player.level,
              distance: Math.round(player.distance),
              gravity: player.gravity,
              lives: player.infiniteLives ? '∞' : player.lives,
              infiniteLives: player.infiniteLives,
              alive: player.alive,
              eliminated: player.eliminated,
              finished: player.finished,
              shieldRemaining: Math.max(0, Math.round(((player.shieldUntil || 0) - Date.now()) / 100) / 10),
              levelStartedAt: player.levelStartedAt,
              quiz: player.currentQuiz ? {
                quizId: player.currentQuiz.id,
                reason: player.currentQuiz.reason,
                duration: player.currentQuiz.duration,
                deadline: player.currentQuiz.deadline,
                remaining: Math.max(0, player.currentQuiz.deadline - Date.now()),
                rotated: player.currentQuiz.rotated,
                question: player.currentQuiz.public
              } : null
            }
          } : null
        })
        socket.emit('room:notice', { text: '已重连，进度已恢复', tone: 'success' })
        broadcastState(room)
        // 掉线时服务端会清掉未答的题：重连后若仍处于死亡 / 知识门状态，补发一道题
        if (room.state === 'running' && !player.currentQuiz && !player.eliminated && !player.finished && !player.dnf) {
          const reason = player.wasQuizReason === 'gate' ? 'gate' : 'death'
          if (!player.alive || player.pendingDeath) {
            player.pendingDeath = true
            setTimeout(() => {
              player.pendingDeath = false
              if (room.state === 'running' && player.connected && !player.currentQuiz && !player.eliminated) {
                askQuestion(room, player, reason)
              }
            }, 400)
          }
        }
        return
      }

      const code = String(payload.code || '').trim().toUpperCase()
      const room = rooms.get(code)
      if (!room) {
        reply(ack, { ok: false, reason: '房间不存在或已失效，请核对 6 位房间码', expired: true })
        return
      }
      if (room.state !== 'lobby') {
        reply(ack, { ok: false, reason: '比赛进行中，暂不能加入；请等本局结束' })
        return
      }
      if ([...room.players.values()].filter((p) => !p.left).length >= MAX_PLAYERS) {
        reply(ack, { ok: false, reason: '房间已满（最多 8 人）' })
        return
      }
      const nickname = cleanNickname(payload.nickname)
      const character = cleanCharacter(payload.character)
      const player = createPlayer(socket, room, { nickname, character })
      audit(room, nickname, [{ key: 'player', before: '', after: '加入' }], `${nickname} 加入房间`)
      reply(ack, { ok: true, room: roomState(room), selfId: player.id, token: player.token })
      broadcastState(room)
      systemMessage(room, `${nickname} 加入了房间`, 'success')
    })

    socket.on('room:ready', (payload = {}) => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      if (room.state !== 'lobby') return
      player.ready = !!payload.ready
      touch(room)
      broadcastState(room)
    })

    socket.on('room:setSpec', (payload = {}, ack) => {
      const ctx = findCtx(socket)
      if (!ctx) return reply(ack, { ok: false, reason: '不在房间内' })
      const { room, player } = ctx
      if (room.hostId !== player.id) return reply(ack, { ok: false, reason: '只有房主可以更换题单' })
      if (room.state === 'countdown') return reply(ack, { ok: false, reason: '倒计时中不能换题单' })
      const resolved = resolveSpecByIdOrObject({
        specId: payload.specId,
        spec: payload.spec && typeof payload.spec === 'object' ? payload.spec : undefined,
        fallbackPreset: room.specId || DEFAULT_SPEC
      })
      if (!resolved.ok) {
        reply(ack, { ok: false, reason: resolved.reason })
        return
      }
      room.questions = resolved.questions
      room.specId = resolved.id
      room.specMeta = specMetaOf(resolved, resolved.id)
      if (resolved.id !== DEFAULT_SPEC) markCustom(room)
      for (const p of room.players.values()) {
        p.pool = shuffle(room.questions)
        p.poolIndex = 0
      }
      audit(room, player.nickname, [{ key: 'spec', before: '旧题单', after: room.specMeta.title }], '更换题单')
      room.io.to(channel(room.code)).emit('room:spec', {
        specId: room.specId,
        spec: room.specMeta,
        customRules: room.customRules,
        removedCode: resolved.removedCode
      })
      if (resolved.removedCode) {
        systemMessage(room, `已移除 ${resolved.removedCode} 道代码题（联机不支持代码题）`, 'warn')
      }
      broadcastState(room)
      reply(ack, { ok: true, specId: room.specId, spec: room.specMeta, removedCode: resolved.removedCode })
    })

    socket.on('room:settings', (payload = {}, ack) => {
      const ctx = findCtx(socket)
      if (!ctx) {
        reply(ack, { ok: false, reason: '不在房间内' })
        return
      }
      const { room, player } = ctx
      if (room.hostId !== player.id) {
        const fail = { ok: false, reason: '只有房主可以修改房间规则' }
        reply(ack, fail)
        socket.emit('room:settings:ack', fail)
        return
      }
      if (room.state === 'countdown') {
        const fail = { ok: false, reason: '倒计时中不能修改规则' }
        reply(ack, fail)
        socket.emit('room:settings:ack', fail)
        return
      }
      const beforeLives = room.config.lives
      const result = applyRoomPatch(room.config, payload.patch || payload)
      if (!result.ok) {
        const fail = { ok: false, reason: result.reason }
        reply(ack, fail)
        socket.emit('room:settings:ack', fail)
        return
      }
      if (!result.changed.length) {
        const noop = { ok: true, config: room.config, version: room.version, changed: [] }
        reply(ack, noop)
        socket.emit('room:settings:ack', noop)
        return
      }
      room.config = result.config
      room.version += 1
      markCustom(room)
      // 生命提高：立即补差；降低：下一关生效；无限生命立即同步
      if (result.config.lives > beforeLives) {
        for (const p of room.players.values()) {
          if (p.left || p.eliminated || p.finished) continue
          p.lives += result.config.lives - beforeLives
        }
      }
      for (const p of room.players.values()) {
        if (p.left) continue
        p.infiniteLives = result.config.infiniteLives
      }
      const entry = audit(room, player.nickname, result.changed, '修改房间规则')
      const payloadOut = {
        version: room.version,
        config: room.config,
        by: player.nickname,
        changed: result.changed,
        customRules: room.customRules,
        at: entry.at
      }
      room.io.to(channel(room.code)).emit('room:settings', payloadOut)
      const ackPayload = { ok: true, ...payloadOut }
      reply(ack, ackPayload)
      socket.emit('room:settings:ack', ackPayload)
      broadcastState(room)
      touch(room)
    })

    socket.on('room:start', (payload = {}, ack) => {
      const ctx = findCtx(socket)
      if (!ctx) return reply(ack, { ok: false, reason: '不在房间内' })
      const { room, player } = ctx
      if (room.hostId !== player.id) return reply(ack, { ok: false, reason: '只有房主可以开始比赛' })
      if (!['lobby', 'finished'].includes(room.state)) {
        return reply(ack, { ok: false, reason: room.state === 'countdown' ? '正在倒计时' : '比赛已在进行中' })
      }
      const connected = [...room.players.values()].filter((p) => p.connected && !p.left)
      if (connected.length < 2) return reply(ack, { ok: false, reason: '至少需要 2 名在线玩家' })
      if (connected.length > MAX_PLAYERS) return reply(ack, { ok: false, reason: '房间人数超过上限' })
      if (room.state === 'lobby' && !connected.every((p) => p.ready)) {
        return reply(ack, { ok: false, reason: '还有玩家未准备' })
      }
      if (!room.questions.length) return reply(ack, { ok: false, reason: '题单为空，无法开赛' })
      room.state = 'countdown'
      room.countdownEndsAt = Date.now() + 3000
      room.customRules = !isDefaultConfig(room.config) || room.specId !== DEFAULT_SPEC
      room.audit.push({
        at: new Date().toISOString(),
        by: player.nickname,
        changes: [],
        note: '开始倒计时（3 秒）',
        state: 'countdown'
      })
      room.io.to(channel(room.code)).emit('match:countdown', { seconds: 3, endsAt: room.countdownEndsAt })
      broadcastState(room)
      reply(ack, { ok: true, countdown: 3 })
      clearTimeout(room.countdownTimer)
      room.countdownTimer = setTimeout(() => beginMatch(room), 3000)
    })

    socket.on('room:leave', (payload = {}, ack) => {
      const ctx = findCtx(socket)
      if (!ctx) return reply(ack, { ok: true })
      const { room, player } = ctx
      if (room.state === 'running' && !player.finished && !player.eliminated && !player.dnf) {
        player.dnf = true
        player.eliminated = true
        player.alive = false
        player.left = true
        player.dnfTime = Date.now() - player.levelStartedAt
        clearQuiz(player)
        room.io.to(channel(room.code)).emit('player:eliminated', {
          playerId: player.id,
          nickname: player.nickname,
          reason: '主动离开，本局 DNF'
        })
        audit(room, player.nickname, [{ key: 'state', before: 'running', after: 'dnf' }], '主动离开房间')
        tokenIndex.delete(player.token)
        socket.leave(channel(room.code))
        socket.data.roomCode = null
        socket.data.playerId = null
        if (room.hostId === player.id) migrateHost(room)
        broadcastState(room)
        checkAllDone(room)
        reply(ack, { ok: true, dnf: true })
        return
      }
      socket.leave(channel(room.code))
      socket.data.roomCode = null
      socket.data.playerId = null
      removePlayerFully(room, player)
      syncZeroSince(room)
      audit(room, player.nickname, [{ key: 'player', before: 'in', after: 'left' }], '离开房间')
      broadcastState(room)
      checkAllDone(room)
      reply(ack, { ok: true })
    })

    socket.on('player:state', (payload = {}) => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      if (room.state !== 'running' || player.finished || player.eliminated || player.dnf) return
      const now = Date.now()
      if (now - player.lastStateAt < 55) return
      player.lastStateAt = now
      const distance = Number(payload.distance)
      if (Number.isFinite(distance)) {
        const max = (now - (player.startedAtLevel || player.levelStartedAt)) / 1000 * 40 + 60
        if (distance >= 0 && distance <= max) player.distance = Math.max(player.distance, distance)
        else if (distance >= 0 && distance < max + 500) player.distance = distance
      }
      if (payload.gravity === 'top' || payload.gravity === 'bottom') player.gravity = payload.gravity
      const chips = Number(payload.chips)
      if (Number.isInteger(chips) && chips >= player.chips && chips - player.chips <= 6) {
        player.chips = chips
        refreshScores(player)
      }
      touch(room)
    })

    socket.on('player:checkpoint', (payload = {}) => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      if (room.state !== 'running' || player.finished || player.eliminated || player.dnf) return
      const index = Number(payload.index)
      const distance = Number(payload.distance)
      if (!Number.isInteger(index) || index < 1 || index > 2) return
      if (!Number.isFinite(distance) || distance < 0) return
      if (index <= player.checkpointIndex) return
      const elapsed = (Date.now() - player.levelStartedAt) / 1000
      const levelSpeed = 9 + player.level * 1.5
      // 反作弊：不允许超过理论最大速度 15%
      if (distance > elapsed * levelSpeed * 1.15 + 60) {
        socket.emit('player:warn', { text: '检查点与速度不符，本检查点未生效' })
        return
      }
      player.checkpointIndex = index
      player.checkpoint = { level: player.level, index, distance }
      touch(room)
    })

    socket.on('player:died', (payload = {}) => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      if (room.state !== 'running' || player.eliminated || player.finished || player.dnf) return
      if (player.currentQuiz || player.pendingDeath) return
      player.alive = false
      player.deathAt = Date.now()
      player.pendingDeath = true
      const distance = Number(payload.distance)
      if (Number.isFinite(distance) && distance >= 0) {
        player.distance = Math.max(player.checkpoint.distance, Math.min(distance, player.distance + 30))
      }
      socket.emit('player:diedAck', { lives: player.infiniteLives ? '∞' : player.lives })
      room.io.to(channel(room.code)).emit('match:snapshot', snapshot(room))
      setTimeout(() => {
        if (room.state !== 'running' || !player.connected) return
        player.pendingDeath = false
        askQuestion(room, player, 'death')
      }, 600)
    })

    socket.on('gate:ask', () => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      if (room.state !== 'running' || !room.config.knowledgeGate) return
      if (player.finished || player.eliminated || player.dnf || player.currentQuiz) return
      player.alive = false
      askQuestion(room, player, 'gate')
    })

    socket.on('quiz:answer', (payload = {}, ack) => {
      const ctx = findCtx(socket)
      if (!ctx) return reply(ack, { ok: false, reason: '不在房间内' })
      const { room, player } = ctx
      const quiz = player.currentQuiz
      if (!quiz || quiz.id !== payload.quizId) return reply(ack, { ok: false, reason: '题目已过期' })
      if (quiz.answered) return reply(ack, { ok: false, reason: '本题已经提交过' })
      if (quiz.reason === 'gate' && !player.gateWaiting) return reply(ack, { ok: false, reason: '知识门状态异常' })
      finishQuiz(room, player, quiz.id, payload.answer, false)
      reply(ack, { ok: true })
    })

    socket.on('player:levelDone', (payload = {}) => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      if (room.state !== 'running' || player.finished || player.eliminated || player.dnf) return
      if (player.currentQuiz) return
      if (Number(payload.level) && Number(payload.level) !== player.level) return
      const timedOut = !!payload.timedOut
      advanceLevel(room, player, timedOut)
    })

    socket.on('net:ping', (_payload, ack) => {
      if (typeof ack === 'function') ack({ now: Date.now() })
    })

    socket.on('disconnect', () => {
      const ctx = findCtx(socket)
      if (!ctx) return
      const { room, player } = ctx
      player.connected = false
      player.socketId = null
      player.ready = false
      player.wasQuizReason = player.currentQuiz?.reason || ''
      clearQuiz(player)
      if (room.state === 'lobby') {
        player.ready = false
      }
      syncZeroSince(room)
      if (room.hostId === player.id) migrateHost(room)
      scheduleDisconnect(room, player)
      broadcastState(room)
      systemMessage(room, `${player.nickname} 掉线，30 秒内可重连`, 'warn')
    })
  })

  setInterval(() => {
    for (const room of rooms.values()) {
      if (Date.now() - room.lastActivity > IDLE_CLOSE_MS) {
        destroyRoom(room, '房间 30 分钟无活动，已自动关闭')
      } else if (room.zeroSince && Date.now() - room.zeroSince > NOBODY_CLOSE_MS) {
        destroyRoom(room, '房间无人 60 秒，已自动关闭')
      }
    }
  }, 15_000)
}

export function listRoomSummaries() {
  return [...rooms.values()].map((room) => ({
    code: room.code,
    state: room.state,
    players: [...room.players.values()].filter((p) => p.connected && !p.left).length,
    host: room.players.get(room.hostId)?.nickname || '',
    spec: room.specMeta?.title || ''
  }))
}

export { DEFAULT_SPEC, CHARACTERS, MAX_PLAYERS }