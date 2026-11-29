// 学习点：昵称 / 角色 / 错题本都只存本机；联机身份用房间 token 识别，不需要注册。
import { reactive } from 'vue'

const KEY = 'runner-profile'
const MAX_WRONG = 200

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || 'null')
    return data && typeof data === 'object' ? data : null
  } catch {
    return null
  }
}

const saved = read()
const CHARACTER_IDS = ['chatgpt', 'claude', 'gemini', 'grok', 'deepseek', 'glm', 'qwen', 'kimi', 'wenxin', 'doubao']
export const profile = reactive({
  schemaVersion: 1,
  nickname: String(saved?.nickname || '').slice(0, 12),
  character: CHARACTER_IDS.includes(saved?.character) ? saved.character : 'deepseek',
  wrongs: Array.isArray(saved?.wrongs) ? saved.wrongs.slice(0, MAX_WRONG) : [],
  updatedAt: saved?.updatedAt || Date.now()
})

function persist() {
  profile.updatedAt = Date.now()
  try {
    localStorage.setItem(KEY, JSON.stringify(profile))
  } catch {
    /* 存储满时仍可继续游戏 */
  }
}

export function setProfile(patch = {}) {
  if (typeof patch.nickname === 'string') profile.nickname = patch.nickname.replace(/[<>]/g, '').slice(0, 12)
  if (typeof patch.character === 'string') profile.character = patch.character
  persist()
}

export function addWrong(record) {
  if (!record || !record.id) return
  const item = {
    id: String(record.id),
    stem: String(record.stem || '').slice(0, 300),
    type: record.type || 'choice',
    your: String(record.your || '').slice(0, 300),
    correct: String(record.correct || '').slice(0, 400),
    explain: String(record.explain || '').slice(0, 500),
    module: String(record.module || ''),
    points: Array.isArray(record.points) ? record.points : [],
    at: Date.now(),
    source: 'runner'
  }
  const idx = profile.wrongs.findIndex((w) => w.id === item.id)
  if (idx >= 0) profile.wrongs.splice(idx, 1)
  profile.wrongs.unshift(item)
  if (profile.wrongs.length > MAX_WRONG) profile.wrongs.length = MAX_WRONG
  persist()
}

export function clearWrongs() {
  profile.wrongs = []
  persist()
}

export function useProfile() {
  return { profile, setProfile, addWrong, clearWrongs }
}