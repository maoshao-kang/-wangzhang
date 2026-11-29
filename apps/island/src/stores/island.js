// 学习点：冒险岛只保存「关卡成绩 + 自建关卡」，错题与知识点掌握度继续走平台全局 progress-v1。

import { computed, reactive } from 'vue'
import { DEFAULT_LEVELS, cloneLevel, defaultLevel, normalizeLevel } from '../game/levels.js'
import { CHARACTER_LIST } from '../game/characters.js'

const PROFILE_KEY = 'island-profile'
const PROGRESS_KEY = 'island-progress-v1'
const CUSTOM_KEY = 'island-custom-levels-v1'

function readJson(key, fallback) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || 'null')
    return data ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

const ids = new Set(CHARACTER_LIST.map((c) => c.id))
const savedProfile = readJson(PROFILE_KEY, {})
export const profile = reactive({
  character: ids.has(savedProfile?.character) ? savedProfile.character : 'deepseek',
  nickname: String(savedProfile?.nickname || '').slice(0, 12)
})

export function saveProfile(patch = {}) {
  if (patch.character && ids.has(patch.character)) profile.character = patch.character
  if (typeof patch.nickname === 'string') profile.nickname = patch.nickname.slice(0, 12)
  writeJson(PROFILE_KEY, { character: profile.character, nickname: profile.nickname })
}

const savedProgress = readJson(PROGRESS_KEY, {})
const progressState = reactive({
  levels: savedProgress?.levels && typeof savedProgress.levels === 'object' ? savedProgress.levels : {},
  totalRuns: Number(savedProgress?.totalRuns) || 0,
  bestScore: Number(savedProgress?.bestScore) || 0,
  updatedAt: Number(savedProgress?.updatedAt) || 0
})

function persistProgress() {
  progressState.updatedAt = Date.now()
  writeJson(PROGRESS_KEY, progressState)
}

export function recordLevelResult({ levelId, stars, score, time, correct, total, cleared }) {
  if (!levelId) return
  const prev = progressState.levels[levelId] || { stars: 0, bestScore: 0, clears: 0, bestTime: 0, lastAt: 0 }
  const next = {
    stars: Math.max(Number(prev.stars) || 0, Number(stars) || 0),
    bestScore: Math.max(Number(prev.bestScore) || 0, Math.round(Number(score) || 0)),
    clears: (Number(prev.clears) || 0) + (cleared ? 1 : 0),
    bestTime: prev.bestTime ? Math.min(prev.bestTime, Number(time) || prev.bestTime) : Number(time) || 0,
    correct: Number(correct) || 0,
    total: Number(total) || 0,
    lastAt: Date.now()
  }
  progressState.levels[levelId] = next
  progressState.totalRuns += 1
  progressState.bestScore = Math.max(progressState.bestScore, Math.round(Number(score) || 0))
  persistProgress()
}

export function resetLevelProgress(levelId) {
  if (!levelId) return
  delete progressState.levels[levelId]
  persistProgress()
}

export function levelRecord(levelId) {
  return progressState.levels[levelId] || { stars: 0, bestScore: 0, clears: 0, bestTime: 0 }
}

export const totalStars = computed(() =>
  Object.values(progressState.levels).reduce((sum, r) => sum + (Number(r.stars) || 0), 0)
)
export const clearedLevels = computed(() =>
  Object.values(progressState.levels).filter((r) => r.clears > 0).length
)

const customState = reactive({
  levels: (readJson(CUSTOM_KEY, []) || []).map((l) => normalizeLevel(l)).filter(Boolean)
})

function persistCustom() {
  writeJson(CUSTOM_KEY, customState.levels)
}

export function saveCustomLevel(raw) {
  const level = normalizeLevel(raw)
  if (!level.levelId.startsWith('custom-')) level.levelId = `custom-${Date.now().toString(36)}`
  const idx = customState.levels.findIndex((l) => l.levelId === level.levelId)
  if (idx >= 0) customState.levels.splice(idx, 1, level)
  else customState.levels.unshift(level)
  persistCustom()
  return { ok: true, level }
}

export function deleteCustomLevel(levelId) {
  const idx = customState.levels.findIndex((l) => l.levelId === levelId)
  if (idx < 0) return { ok: false, reason: '没有找到这个关卡' }
  customState.levels.splice(idx, 1)
  persistCustom()
  return { ok: true }
}

export function copyAsCustom(levelId) {
  const base = resolveLevel(levelId)
  if (!base) return { ok: false, reason: '没有找到这个关卡' }
  const copy = cloneLevel(base)
  copy.levelId = `custom-${Date.now().toString(36)}`
  copy.levelName = `${base.levelName} 副本`
  copy.custom = true
  return { ok: true, level: saveCustomLevel(copy).level }
}

export function importCustomLevel(jsonText) {
  let raw
  try {
    raw = JSON.parse(jsonText)
  } catch {
    return { ok: false, reason: 'JSON 格式错误，无法解析' }
  }
  if (raw?.level && typeof raw.level === 'object') raw = raw.level
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.platforms)) {
    return { ok: false, reason: '缺少 platforms 字段，不像是关卡 JSON' }
  }
  raw.levelId = `custom-${Date.now().toString(36)}`
  raw.custom = true
  return saveCustomLevel(raw)
}

export function exportLevelJson(level) {
  return JSON.stringify(level, null, 2)
}

export function allLevels() {
  return [
    ...DEFAULT_LEVELS.map((l) => normalizeLevel(l)),
    ...customState.levels.map((l) => normalizeLevel(l))
  ]
}

export function resolveLevel(levelId) {
  if (levelId) {
    const custom = customState.levels.find((l) => l.levelId === levelId)
    if (custom) return normalizeLevel(custom)
    const builtin = defaultLevel(levelId)
    if (builtin) return normalizeLevel(builtin)
  }
  return normalizeLevel(DEFAULT_LEVELS[0])
}

export function useIslandProgress() {
  return {
    progress: progressState,
    records: progressState.levels,
    customLevels: customState.levels,
    totalStars,
    clearedLevels,
    recordLevelResult,
    resetLevelProgress,
    levelRecord,
    saveCustomLevel,
    deleteCustomLevel,
    copyAsCustom,
    importCustomLevel,
    exportLevelJson,
    allLevels,
    resolveLevel
  }
}
