// 学习点：单机人机只是本地模拟的「幽灵选手」，共用赛道的速度与长度公式，
// 不参与碰撞、不联网、不判题。人机只在玩家真正跑动时前进，答题和暂停时一起停下。
import { lengthOf, mulberry32, speedOf } from './track.js'
import { CHARACTER_LIST } from './characters.js'

const BOT_NAMES = ['小智', '小算', '小核', '小模', '小云', '小图', '小灵']
const BOT_PROFILES = {
  easy: { speed: 0.86, gate: 3.8 },
  normal: { speed: 0.94, gate: 2.8 },
  hard: { speed: 1.02, gate: 2.0 }
}
const CHIP_STEP = 17

export function createBots({ count = 0, difficulty = 'normal', seed = 1, playerCharacter = 'deepseek' } = {}) {
  const n = Math.max(0, Math.min(7, Math.round(Number(count) || 0)))
  if (!n) return []
  const profile = BOT_PROFILES[difficulty] || BOT_PROFILES.normal
  const others = CHARACTER_LIST.map((c) => c.id).filter((id) => id !== playerCharacter)
  const pool = others.length ? others : CHARACTER_LIST.map((c) => c.id)
  const rng = mulberry32((Number(seed) || 1) ^ 0x9e3779b9)
  return Array.from({ length: n }, (_, i) => {
    const r = mulberry32((Number(seed) + (i + 1) * 104729) >>> 0)
    return {
      id: `practice-bot-${i + 1}`,
      nickname: `人机·${BOT_NAMES[i % BOT_NAMES.length]}`,
      character: pool[i % pool.length],
      bot: true,
      level: 1,
      distance: (i + 1) * 2,
      gravity: i % 2 === 0 ? 'top' : 'bottom',
      finishedLevels: 0,
      totalTime: 0,
      levelTime: 0,
      chips: 0,
      chipBase: 0,
      correct: 0,
      wrong: 0,
      finished: false,
      eliminated: false,
      gateTriggered: false,
      gateWait: 0,
      gatePending: false,
      speedMul: profile.speed + (r() - 0.5) * 0.04,
      chipMul: 0.74 + r() * 0.32,
      gateDelay: profile.gate + r() * 1.4,
      flipIn: 1.4 + r() * 3.2,
      rng
    }
  })
}

function finishLevel(bot, timedOut, totalLevels) {
  bot.totalTime += bot.levelTime
  bot.chipBase = Math.floor(bot.chips)
  if (!timedOut) bot.finishedLevels += 1
  bot.levelTime = 0
  bot.distance = 0
  bot.gateTriggered = false
  bot.gateWait = 0
  bot.gatePending = false
  if (bot.level >= totalLevels) {
    bot.finished = true
    bot.level = totalLevels
  } else {
    bot.level += 1
    bot.flipIn = 1.2 + bot.rng() * 2.6
  }
}

/**
 * 按玩家实际跑动的时间推进人机；dt 为 0 时保持原地。
 * 人机会自动翻转、收集芯片、在知识门前停留，并遵守每关时限。
 */
export function stepBots(bots, dt, { rules = {}, totalLevels = 5 } = {}) {
  if (!Array.isArray(bots) || !bots.length || dt <= 0) return
  const total = Math.max(1, Math.min(10, Math.round(Number(totalLevels) || 5)))
  const limit = Number(rules.levelTimeLimit) || 0

  for (const bot of bots) {
    if (bot.finished) continue

    if (bot.gateWait > 0) {
      bot.gateWait = Math.max(0, bot.gateWait - dt)
      if (bot.gateWait === 0 && bot.gatePending) {
        bot.gatePending = false
        bot.correct += 1
      }
      continue
    }

    const finish = lengthOf(bot.level)
    bot.levelTime += dt
    bot.distance += speedOf(bot.level) * bot.speedMul * dt
    bot.chips = bot.chipBase + Math.floor(bot.distance / CHIP_STEP * bot.chipMul)

    bot.flipIn -= dt
    if (bot.flipIn <= 0) {
      bot.gravity = bot.gravity === 'top' ? 'bottom' : 'top'
      bot.flipIn = 2.2 + bot.rng() * 3.4
    }

    if (rules.knowledgeGate && !bot.gateTriggered && bot.distance >= finish - 6) {
      bot.distance = finish - 6
      bot.gateTriggered = true
      bot.gateWait = bot.gateDelay
      bot.gatePending = true
      continue
    }

    if (bot.distance >= finish) {
      finishLevel(bot, false, total)
      continue
    }

    if (limit && bot.levelTime >= limit) {
      finishLevel(bot, true, total)
    }
  }
}

export function botGhosts(bots = []) {
  return bots.map((bot) => ({
    id: bot.id,
    nickname: bot.nickname,
    character: bot.character,
    level: bot.level,
    distance: bot.distance,
    gravity: bot.gravity,
    eliminated: false,
    finished: bot.finished
  }))
}

export function botRow(bot, final = false) {
  const time = bot.totalTime + (bot.finished ? 0 : bot.levelTime)
  return {
    id: bot.id,
    nickname: bot.nickname,
    character: bot.character,
    finishedLevels: bot.finishedLevels,
    levelReached: bot.level,
    level: bot.level,
    distance: bot.distance,
    totalTime: Math.round(time * 1000),
    chips: Math.floor(bot.chips),
    correct: bot.correct,
    wrong: bot.wrong,
    score: Math.round(bot.chips * 10 + bot.correct * 50),
    status: bot.finished ? 'finished' : (final ? 'unfinished' : 'running'),
    connected: true,
    bot: true
  }
}

function progressOf(row) {
  if (row.status === 'finished') return (row.finishedLevels || 0) + 1
  const fraction = Math.min(0.999, Math.max(0, (row.distance || 0) / Math.max(1, lengthOf(row.level || 1))))
  return (row.finishedLevels || 0) + fraction
}

/** 单机排名：完成进度优先，同进度比用时、芯片和答对数 */
export function rankParticipants(rows = []) {
  return [...rows].sort((a, b) => {
    const diff = progressOf(b) - progressOf(a)
    if (Math.abs(diff) > 1e-6) return diff
    const ta = Number(a.totalTime) || 0
    const tb = Number(b.totalTime) || 0
    if (ta !== tb) return ta - tb
    if ((b.chips || 0) !== (a.chips || 0)) return (b.chips || 0) - (a.chips || 0)
    return (b.correct || 0) - (a.correct || 0)
  }).map((row, i) => ({ ...row, rank: i + 1 }))
}