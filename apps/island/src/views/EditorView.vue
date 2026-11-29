<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ConfirmDialog from '@plane/components/ConfirmDialog.vue'
import { toast } from '@plane/ui/toast.js'
import { useBank } from '@plane/stores/questionBank.js'
import { canonicalModuleId } from '@shared/quiz/balls.js'
import {
  allLevels,
  exportLevelJson,
  resolveLevel,
  saveCustomLevel
} from '../stores/island.js'
import {
  cloneLevel,
  normalizeLevel,
  checkReachable,
  characterProfile,
  levelWidth,
  questionPlan,
  PLATFORM_LIMIT
} from '../game/levels.js'
import {
  listBackgrounds,
  saveBackground,
  deleteBackground
} from '../stores/backgrounds.js'

const props = defineProps({
  initialLevelId: { type: String, default: '' }
})
const emit = defineEmits(['exit', 'play'])
const bank = useBank()
const { allKnowledge, allPoints } = bank

const TYPE_KEYS = ['choice', 'fill', 'short', 'code']
const TYPE_LABELS = { choice: '选择', fill: '填空', short: '问答', code: '代码' }
const PLATFORM_TYPES = [
  ['ground', '地面'], ['floating', '浮台'], ['oneway', '单向'], ['cloud', '云朵'], ['gear', '齿轮']
]
const HAZARD_TYPES = [['water', '水面'], ['lava', '熔岩'], ['void', '虚空']]
const ENEMY_TYPES = [['crawler', '墨滴怪'], ['bouncer', '错字虫'], ['flyer', '乱码蝶'], ['elite', '厚书守卫']]
const MECH_TYPES = [['movingPlatform', '升降台'], ['gear', '旋转齿轮'], ['wind', '风场']]
const BG_PRESETS = [
  ['levels/01-grass.webp', '知识草原'],
  ['levels/02-crystal.webp', '水晶瀑布'],
  ['levels/03-cloud.webp', '云端遗迹'],
  ['levels/04-lava.webp', '熔岩机关'],
  ['levels/05-starcore.webp', '星核城堡']
]

const draft = ref(null)
const templatePick = ref('')
const dirty = ref(false)
const reachResult = ref(null)
const confirmState = ref(null)
const bgRows = ref([])
const customBgUrl = ref('')
const bgInput = ref(null)
const jsonInput = ref(null)
const bgBroken = ref(false)
const bgBusy = ref(false)
let skipDirty = false
let bgObjectUrl = ''
let unmounted = false

const levelOptions = computed(() => allLevels())
const builtinOptions = computed(() => levelOptions.value.filter((l) => !l.levelId.startsWith('custom-')))
const customOptions = computed(() => levelOptions.value.filter((l) => l.levelId.startsWith('custom-')))
const charPreview = computed(() => characterProfile(draft.value || {}))
const platformCount = computed(() => draft.value?.platforms?.length || 0)
const bookCount = computed(() => (draft.value?.questionTriggers || []).filter((t) => t.triggerType === 'bookBlock').length)
const monsterCount = computed(() => (draft.value?.questionTriggers || []).filter((t) => t.triggerType === 'enemy').length)
const TRIGGER_TYPE_LABELS = { bookBlock: '书页方块', gate: '知识之门', boss: 'Boss 阶段', enemy: '答题怪物' }
const TRIGGER_MODE_LABELS = { bump: '顶头', touch: '触碰', interact: '按 E', auto: '自动' }
const planCount = computed(() => {
  try {
    return questionPlan(normalizeLevel(cloneLevel(draft.value || {}))).length
  } catch {
    return 0
  }
})
const previewWidth = computed(() => Math.max(48, levelWidth(draft.value || { platforms: [] })))
const defaultBgSrc = computed(() => {
  const path = String(draft.value?.bgImage || '').trim()
  if (!path) return ''
  try {
    return new URL(path, document.baseURI).href
  } catch {
    return path
  }
})
const bgSrc = computed(() => customBgUrl.value || defaultBgSrc.value)
const isCustomBg = computed(() => !!customBgUrl.value)
const endGateReady = computed(() => {
  if (!draft.value) return false
  if (draft.value.boss) return true
  return (draft.value.questionTriggers || []).some(
    (t) => t.triggerType === 'gate' && t.triggerId === draft.value.endPoint?.id
  )
})
const bossTriggerMissing = computed(() =>
  !!draft.value?.boss && !(draft.value.questionTriggers || []).some((t) => t.triggerType === 'boss')
)

function newLevelId() {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

function blankLevel() {
  return normalizeLevel({
    levelId: newLevelId(),
    levelName: '我的知识岛',
    chapter: '自建关卡',
    difficulty: 1,
    theme: 'grass',
    bgImage: 'levels/01-grass.webp',
    parTime: 150,
    width: 84,
    playerStart: { x: 3, y: 3 },
    checkpoints: [{ id: 'cp1', x: 30, y: 3 }],
    platforms: [
      { x: 0, y: 0, w: 30, h: 3, type: 'ground' },
      { x: 35, y: 0, w: 45, h: 3, type: 'ground' },
      { x: 10, y: 5.2, w: 7, h: 0.6, type: 'floating' }
    ],
    hazardZones: [{ x: 30, y: 0, w: 5, h: 2.2, type: 'water' }],
    questionTriggers: [
      {
        triggerId: 'qt1',
        x: 13,
        y: 5.8,
        triggerType: 'bookBlock',
        triggerMode: 'bump',
        questionConfig: { scope: { modules: ['1', '2'], points: [] }, questionType: TYPE_KEYS, count: 1, customQuestionList: null },
        onCorrect: 'unlock_gate + score+100 + hp+1',
        onWrong: 'hp-1, respawn_checkpoint'
      },
      {
        triggerId: 'finishGate',
        x: 76,
        y: 3,
        triggerType: 'gate',
        triggerMode: 'interact',
        questionConfig: { scope: { modules: [], points: [] }, questionType: TYPE_KEYS, count: 1, customQuestionList: null },
        onCorrect: 'open_gate',
        onWrong: 'hp-1, retry'
      }
    ],
    enemies: [],
    mechanisms: [],
    gates: [],
    boss: null,
    endPoint: { x: 77, y: 3, id: 'finishGate' },
    coins: [],
    rules: { maxHp: 3, jumpHeight: 2.5, moveSpeed: 6, respawnAtCheckpoint: true, allowInfiniteHp: false }
  })
}

function copyForEdit(level) {
  const copy = normalizeLevel(cloneLevel(level))
  copy.levelId = newLevelId()
  copy.levelName = `${String(copy.levelName || '未命名关卡').replace(/\s·\s自建$/, '')} · 自建`.slice(0, 24)
  copy.custom = true
  return copy
}

function initialDraft() {
  if (props.initialLevelId) {
    const base = resolveLevel(props.initialLevelId)
    if (base) {
      return props.initialLevelId.startsWith('custom-')
        ? normalizeLevel(cloneLevel(base))
        : copyForEdit(base)
    }
  }
  return blankLevel()
}
draft.value = initialDraft()

function replaceDraft(next, keepDirty = false) {
  skipDirty = true
  draft.value = next
  reachResult.value = null
  nextTick(() => {
    skipDirty = false
    if (!keepDirty) dirty.value = false
  })
}

function actAfterGuard(action, message = '当前关卡有未保存修改，继续操作会丢弃这些修改。') {
  if (!dirty.value) {
    action()
    return
  }
  confirmState.value = {
    title: '放弃未保存修改？',
    message,
    confirmText: '放弃修改',
    action
  }
}
function runConfirm() {
  const action = confirmState.value?.action
  confirmState.value = null
  action?.()
}

function requestExit() {
  actAfterGuard(() => emit('exit'), '当前关卡有未保存修改，离开工坊会丢弃这些修改。')
}
function newLevel() {
  actAfterGuard(() => {
    replaceDraft(blankLevel())
    templatePick.value = ''
    toast('已新建空白关卡', 'success')
  })
}
function loadPicked() {
  const id = templatePick.value
  if (!id) return
  actAfterGuard(() => {
    const base = resolveLevel(id)
    if (!base) {
      toast('没有找到这个关卡', 'error')
      return
    }
    const next = id.startsWith('custom-') ? normalizeLevel(cloneLevel(base)) : copyForEdit(base)
    replaceDraft(next)
    templatePick.value = ''
    toast(id.startsWith('custom-') ? '已载入自建关卡' : '已复制模板，保存后进入自建关卡列表', 'success')
  }, '当前关卡有未保存修改，载入其他模板会丢弃这些修改。')
}

function uniqueId(base, used) {
  let id = base
  let i = 2
  while (used.has(id)) id = `${base}${i++}`
  return id
}
function triggerIdSet() {
  return new Set((draft.value?.questionTriggers || []).map((t) => t.triggerId).filter(Boolean))
}
function nextTriggerId(base) {
  return uniqueId(base, triggerIdSet())
}

function addPlatform(type = 'floating') {
  if (platformCount.value >= PLATFORM_LIMIT) {
    toast(`平台总数不能超过 ${PLATFORM_LIMIT} 个`, 'warn')
    return
  }
  const list = draft.value.platforms
  const last = list[list.length - 1]
  const x = last ? Math.round((last.x + last.w + (type === 'ground' ? 0 : 3)) * 10) / 10 : 0
  const maxX = Math.max(0, previewWidth.value - 10)
  draft.value.platforms.push({
    x: Math.min(x, maxX),
    y: type === 'ground' ? 0 : 5,
    w: type === 'ground' ? 12 : 7,
    h: type === 'ground' ? 3 : 0.6,
    type
  })
}
function removePlatform(index) {
  draft.value.platforms.splice(index, 1)
}
function addHazard(type = 'lava') {
  const start = Number(draft.value.playerStart?.x) || 3
  draft.value.hazardZones.push({
    x: Math.round((start + 18 + draft.value.hazardZones.length * 8) * 10) / 10,
    y: 0,
    w: 6,
    h: 2.4,
    type,
    rising: null
  })
}
function toggleRising(h) {
  h.rising = h.rising ? null : { to: 2.6, speed: 0.18 }
}
function addCheckpoint() {
  const used = new Set((draft.value.checkpoints || []).map((c) => c.id))
  const id = uniqueId('cp', used)
  draft.value.checkpoints.push({
    id,
    x: Math.round(((Number(draft.value.playerStart?.x) || 3) + 18 + draft.value.checkpoints.length * 22) * 10) / 10,
    y: 3
  })
}
function addTrigger(type = 'bookBlock') {
  const used = triggerIdSet()
  let id =
    type === 'gate'
      ? uniqueId('finishGate', used)
      : type === 'boss'
        ? uniqueId('boss', used)
        : type === 'enemy'
          ? uniqueId('monster', used)
          : uniqueId('qt', used)
  const width = previewWidth.value
  const cfg = {
    scope: { modules: [], points: [] },
    questionType: TYPE_KEYS,
    count: type === 'boss' ? 3 : 1,
    customQuestionList: null
  }
  let x = Math.round(Math.min(width - 12, (Number(draft.value.playerStart?.x) || 3) + 12 + (draft.value.questionTriggers.length - 2) * 16) * 10) / 10
  let y = type === 'enemy' ? 3 : 5.6
  if (type === 'gate') {
    x = Number(draft.value.endPoint?.x) || width - 8
    y = Number(draft.value.endPoint?.y) || 3
    draft.value.endPoint.id = id
  }
  if (type === 'boss') {
    x = draft.value.boss?.x ? Math.max(1, draft.value.boss.x - 3) : width - 18
    y = 6.4
  }
  if (type === 'enemy') {
    x = Math.round(((Number(draft.value.playerStart?.x) || 3) + 18 + draft.value.enemies.length * 9) * 10) / 10
    y = 3
  }
  draft.value.questionTriggers.push({
    triggerId: id,
    x,
    y,
    triggerType: type,
    triggerMode: type === 'bookBlock' ? 'bump' : type === 'enemy' ? 'touch' : type === 'boss' ? 'auto' : 'interact',
    motion: null,
    enemyType: 'crawler',
    questionConfig: cfg,
    onCorrect:
      type === 'gate'
        ? 'open_gate'
        : type === 'boss'
          ? 'boss_damage'
          : type === 'enemy'
            ? 'defeat_enemy + score+100 + hp+1'
            : 'unlock_gate + score+100 + hp+1',
    onWrong:
      type === 'boss'
        ? 'boss_attack, hp-1'
        : type === 'gate'
          ? 'hp-1, retry'
          : type === 'enemy'
            ? 'hp-1, knockback'
            : 'hp-1, respawn_checkpoint'
  })
}
function removeTrigger(index) {
  draft.value.questionTriggers.splice(index, 1)
}
function ensureTriggerMode(t) {
  if (t.triggerType === 'enemy') t.triggerMode = 'touch'
  else if (t.triggerType === 'boss') t.triggerMode = 'auto'
  else if (t.triggerType === 'gate' && !['touch', 'interact'].includes(t.triggerMode)) t.triggerMode = 'interact'
  else if (t.triggerType === 'bookBlock' && !['bump', 'touch', 'interact'].includes(t.triggerMode)) t.triggerMode = 'bump'
}
function toggleTriggerMotion(t) {
  t.motion = t.motion ? null : { axis: 'x', range: 3, speed: 1 }
}
function setModules(t, field, text) {
  const list = String(text || '').split(/[,，\s]+/).filter(Boolean)
  t.questionConfig.scope[field] = field === 'modules' ? list.map(canonicalModuleId) : list.map(String)
}
function scopeBall(t) {
  const direct = canonicalModuleId((t.questionConfig.scope?.modules || [])[0] || '')
  if (direct) return direct
  const pid = (t.questionConfig.scope?.points || [])[0]
  if (!pid) return ''
  return allPoints.value.find((p) => String(p.id) === String(pid))?.moduleId || ''
}
function setScopeBall(t, id) {
  t.questionConfig.scope.modules = id ? [canonicalModuleId(id)] : []
  t.questionConfig.scope.points = []
}
function setFixedIds(t, text) {
  const list = String(text || '').split(/[,，\s]+/).filter(Boolean)
  t.questionConfig.customQuestionList = list.length ? list : null
}
function toggleType(t, key) {
  const types = t.questionConfig.questionType || []
  if (types.includes(key)) {
    if (types.length <= 1) {
      toast('每个答题点至少保留 1 种题型', 'warn')
      return
    }
    t.questionConfig.questionType = types.filter((x) => x !== key)
  } else {
    t.questionConfig.questionType = [...types, key]
  }
}
function addEnemy(type = 'crawler') {
  const base = Math.round(((Number(draft.value.playerStart?.x) || 3) + 14 + (draft.value.enemies.length || 0) * 9) * 10) / 10
  draft.value.enemies.push({
    x: base,
    y: 3,
    type,
    patrol: type === 'crawler' || type === 'elite' ? { min: Math.max(1, base - 5), max: base + 5 } : null,
    range: 4
  })
}
function ensurePatrol(e) {
  if ((e.type === 'crawler' || e.type === 'elite') && !e.patrol) e.patrol = { min: Math.max(1, e.x - 5), max: e.x + 5 }
}
function addMech(type = 'movingPlatform') {
  const m = {
    id: uniqueId(`m${(draft.value.mechanisms.length || 0) + 1}`, new Set((draft.value.mechanisms || []).map((x) => x.id))),
    type,
    x: Math.round(((Number(draft.value.playerStart?.x) || 3) + 20) * 10) / 10,
    y: 4,
    w: type === 'gear' ? 2.8 : 6,
    h: type === 'gear' ? 2.8 : 0.5,
    moveAxis: 'y',
    range: 2,
    speed: 1,
    force: 4
  }
  draft.value.mechanisms.push(m)
}
function addGate() {
  const used = new Set((draft.value.gates || []).map((g) => g.id))
  draft.value.gates.push({
    id: uniqueId('gate', used),
    x: Math.round((previewWidth.value * 0.55) * 10) / 10,
    y: 3,
    w: 1.1,
    h: 4.6,
    unlock: ''
  })
}
function toggleBoss(on) {
  if (!on) {
    draft.value.boss = null
    return
  }
  const start = Number(draft.value.playerStart?.x) || 3
  const width = previewWidth.value
  draft.value.boss = {
    x: Math.round((width - 18) * 10) / 10,
    y: 8.5,
    name: '错题吞噬者',
    phases: 3,
    triggerId: 'boss',
    arena: { minX: Math.max(1, width - 40), maxX: width }
  }
  if (!(draft.value.questionTriggers || []).some((t) => t.triggerType === 'boss')) {
    addTrigger('boss')
  }
}
function setBossArena(key, value) {
  if (!draft.value.boss) return
  if (!draft.value.boss.arena) draft.value.boss.arena = { minX: 1, maxX: previewWidth.value }
  draft.value.boss.arena[key] = Number(value) || 0
}

function validateLevel(level) {
  const errors = []
  if (!String(level.levelName || '').trim()) errors.push('请填写关卡名称')
  if ((level.platforms || []).length < 2) errors.push('至少需要 2 个平台')
  if ((level.platforms || []).length > PLATFORM_LIMIT) errors.push(`平台总数不能超过 ${PLATFORM_LIMIT} 个`)
  if (!(level.questionTriggers || []).some((t) => t.triggerType === 'bookBlock' || t.triggerType === 'enemy')) {
    errors.push('至少需要 1 个书页方块或答题怪物')
  }
  if (!Number.isFinite(Number(level.endPoint?.x)) || !Number.isFinite(Number(level.endPoint?.y))) errors.push('请填写终点坐标')
  if (!Number.isFinite(Number(level.playerStart?.x)) || !Number.isFinite(Number(level.playerStart?.y))) errors.push('请填写出生点坐标')
  const seen = new Set()
  for (const t of level.questionTriggers || []) {
    if (!t.triggerId) errors.push('答题触发点的 ID 不能为空')
    else if (seen.has(t.triggerId)) errors.push(`答题触发点 ID 重复：${t.triggerId}`)
    seen.add(t.triggerId)
    if (!(t.questionConfig?.questionType || []).length) errors.push(`答题点 ${t.triggerId || ''} 至少选择 1 种题型`)
  }
  if (level.boss && !(level.questionTriggers || []).some((t) => t.triggerType === 'boss')) {
    errors.push('启用 Boss 后必须添加一个 boss 类型的答题触发器')
  }
  if (!level.boss && !(level.questionTriggers || []).some((t) => t.triggerType === 'gate')) {
    errors.push('普通关卡需要终点知识门')
  }
  return errors
}

function prepareLevel() {
  const level = normalizeLevel(cloneLevel(draft.value))
  const triggers = level.questionTriggers || []
  const gates = triggers.filter((t) => t.triggerType === 'gate')
  const used = new Set(triggers.map((t) => t.triggerId).filter(Boolean))
  if (!level.boss && !gates.length) {
    const gateId = uniqueId('finishGate', used)
    const cfg = { scope: { modules: [], points: [] }, questionType: TYPE_KEYS, count: 1, customQuestionList: null }
    triggers.push({
      triggerId: gateId,
      x: Number(level.endPoint.x) || 1,
      y: Number(level.endPoint.y) || 3,
      triggerType: 'gate',
      triggerMode: 'interact',
      questionConfig: cfg,
      onCorrect: 'open_gate',
      onWrong: 'hp-1, retry'
    })
    level.endPoint.id = gateId
    level.questionTriggers = triggers
  } else if (gates.length && !gates.some((g) => g.triggerId === level.endPoint.id)) {
    level.endPoint.id = gates[gates.length - 1].triggerId
  }
  const errors = validateLevel(level)
  if (errors.length) return { ok: false, errors }
  return { ok: true, level }
}

function runCheck() {
  const built = prepareLevel()
  if (!built.ok) {
    reachResult.value = { ok: false, reason: built.errors[0], errors: built.errors }
    toast(built.errors[0], 'error', 4000)
    return null
  }
  const reach = checkReachable(built.level)
  reachResult.value = {
    ok: reach.ok,
    reason: reach.ok ? '终点可达，最低元素齐全，可以保存' : reach.reason,
    errors: reach.ok ? [] : [reach.reason]
  }
  toast(reachResult.value.reason, reach.ok ? 'success' : 'error', 3800)
  return built.level
}

function saveLevel() {
  const built = prepareLevel()
  if (!built.ok) {
    reachResult.value = { ok: false, reason: built.errors[0], errors: built.errors }
    toast(built.errors[0], 'error', 4200)
    return
  }
  const reach = checkReachable(built.level)
  if (!reach.ok) {
    reachResult.value = { ok: false, reason: reach.reason, errors: [reach.reason] }
    toast(reach.reason, 'error', 4200)
    return
  }
  const res = saveCustomLevel(built.level)
  if (!res.ok) {
    toast(res.reason || '保存失败', 'error')
    return
  }
  replaceDraft(res.level)
  reachResult.value = { ok: true, reason: '已保存到本机自建关卡列表', errors: [] }
  toast('关卡已保存，可在关卡大厅进入试玩', 'success', 3200)
}

function playtest() {
  const built = prepareLevel()
  if (!built.ok) {
    reachResult.value = { ok: false, reason: built.errors[0], errors: built.errors }
    toast(built.errors[0], 'error')
    return
  }
  const reach = checkReachable(built.level)
  if (!reach.ok) {
    reachResult.value = { ok: false, reason: reach.reason, errors: [reach.reason] }
    toast(reach.reason, 'error')
    return
  }
  emit('play', built.level)
}

function exportJson() {
  const built = prepareLevel()
  const level = built.ok ? built.level : normalizeLevel(cloneLevel(draft.value))
  const text = exportLevelJson(level)
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${String(level.levelName || 'island-level').replace(/[\\/:*?"<>|]/g, '_')}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
  toast(built.ok ? '已导出关卡 JSON' : '已导出草稿，保存前仍需修正校验问题', built.ok ? 'success' : 'warn')
}

async function onJsonFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    const text = await file.text()
    let raw = JSON.parse(text)
    if (raw?.level && typeof raw.level === 'object') raw = raw.level
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.platforms)) {
      toast('缺少 platforms 字段，不像是关卡 JSON', 'error', 4000)
      return
    }
    raw.levelId = newLevelId()
    raw.levelName = String(raw.levelName || '导入关卡').slice(0, 24)
    raw.custom = true
    const next = normalizeLevel(raw)
    actAfterGuard(() => {
      replaceDraft(next)
      templatePick.value = ''
      toast('已导入为草稿，请检查后保存', 'success', 3600)
    }, '当前关卡有未保存修改，导入会覆盖草稿。导入的关卡尚未保存。')
  } catch (err) {
    toast(err?.message === 'Unexpected token' ? 'JSON 解析失败' : (err?.message || '导入失败'), 'error', 4000)
  }
}

function pickBackground() {
  bgInput.value?.click()
}
async function onBgFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file || !draft.value) return
  bgBusy.value = true
  try {
    const res = await saveBackground(draft.value.levelId, file)
    if (!res.ok) {
      toast(res.reason, 'error', 4600)
      return
    }
    await refreshBackground()
    toast('自定义背景已保存，仅存于本机浏览器', 'success', 3200)
  } finally {
    bgBusy.value = false
  }
}
async function refreshBackground() {
  const rows = await listBackgrounds()
  if (unmounted) return
  bgRows.value = rows
  if (bgObjectUrl) URL.revokeObjectURL(bgObjectUrl)
  bgObjectUrl = ''
  customBgUrl.value = ''
  const row = rows.find((r) => r.levelId === draft.value?.levelId)
  if (row?.blob) {
    bgObjectUrl = URL.createObjectURL(row.blob)
    customBgUrl.value = bgObjectUrl
  }
  bgBroken.value = false
}
function restoreBackground() {
  if (!draft.value) return
  confirmState.value = {
    title: '恢复默认背景',
    message: '当前关卡的自定义背景会从本机 IndexedDB 删除，恢复模板自带的 5 张 WebP 背景。',
    confirmText: '恢复默认',
    action: async () => {
      const res = await deleteBackground(draft.value.levelId)
      if (!res.ok) {
        toast(res.reason, 'error')
        return
      }
      await refreshBackground()
      toast('已恢复默认背景', 'success')
    }
  }
}
function removeBgRow(row) {
  confirmState.value = {
    title: '删除自定义背景',
    message: `确定删除「${row.name || row.levelId}」吗？对应关卡会恢复默认背景。`,
    confirmText: '删除',
    action: async () => {
      const res = await deleteBackground(row.levelId)
      if (!res.ok) {
        toast(res.reason, 'error')
        return
      }
      await refreshBackground()
      toast('背景已删除', 'success')
    }
  }
}

function onKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    saveLevel()
  }
}

watch(draft, () => {
  if (!skipDirty) dirty.value = true
}, { deep: true })
watch(
  () => draft.value?.levelId,
  () => refreshBackground(),
  { immediate: true }
)
watch(defaultBgSrc, () => { bgBroken.value = false })
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  unmounted = true
  window.removeEventListener('keydown', onKeydown)
  if (bgObjectUrl) URL.revokeObjectURL(bgObjectUrl)
})
</script>

<template>
  <div class="editor-view">
    <header class="ed-top">
      <div class="ed-top-left">
        <button class="ed-back" type="button" @click="requestExit">←</button>
        <div class="ed-brand">
          <small>LEVEL WORKSHOP</small>
          <b>关卡工坊</b>
        </div>
        <span class="island-chip">{{ draft.levelId }}</span>
        <span v-if="dirty" class="island-chip amber">未保存</span>
      </div>
      <div class="ed-top-actions">
        <button class="island-btn sm" type="button" @click="jsonInput?.click()">导入 JSON</button>
        <button class="island-btn sm" type="button" @click="exportJson">导出 JSON</button>
        <button class="island-btn sm" type="button" @click="runCheck">可达性检查</button>
        <button class="island-btn sm" type="button" @click="playtest">试玩</button>
        <button class="island-btn sm primary" type="button" @click="saveLevel">保存关卡</button>
      </div>
    </header>

    <main class="ed-body">
      <aside class="ed-side">
        <section class="ed-card">
          <div class="ed-card-head"><h3>模板与关卡</h3></div>
          <select v-model="templatePick" class="ed-select">
            <option value="">选择默认模板或自建关卡</option>
            <optgroup label="默认模板（载入时自动复制）">
              <option v-for="l in builtinOptions" :key="l.levelId" :value="l.levelId">{{ l.levelName }} · {{ l.levelId }}</option>
            </optgroup>
            <optgroup label="我的自建关卡">
              <option v-for="l in customOptions" :key="l.levelId" :value="l.levelId">{{ l.levelName }} · {{ l.levelId }}</option>
            </optgroup>
          </select>
          <div class="ed-inline">
            <button class="island-btn sm" type="button" :disabled="!templatePick" @click="loadPicked">读取</button>
            <button class="island-btn sm ghost" type="button" @click="newLevel">新建空白</button>
          </div>
          <p class="ed-hint">编辑默认模板会先复制为自建关卡，不会改动 5 套内置模板。</p>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>背景图</h3>
            <span class="island-chip" :class="isCustomBg ? 'amber' : ''">{{ isCustomBg ? '自定义' : '默认' }}</span>
          </div>
          <div class="bg-preview">
            <img v-if="bgSrc && !bgBroken" :src="bgSrc" alt="关卡背景预览" @error="bgBroken = true" />
            <div v-else class="bg-fallback">
              <span>背景缺失</span>
              <small>游戏内会使用同色系程序化剪影兜底</small>
            </div>
            <i class="bg-scan"></i>
          </div>
          <div class="ed-inline">
            <button class="island-btn sm" type="button" :disabled="bgBusy" @click="pickBackground">{{ bgBusy ? '处理中…' : '上传背景' }}</button>
            <button class="island-btn sm ghost" type="button" :disabled="!isCustomBg" @click="restoreBackground">恢复默认</button>
          </div>
          <input ref="bgInput" class="hidden-input" type="file" accept="image/png,image/jpeg,image/webp" @change="onBgFile" />
          <p class="ed-hint">PNG / JPG / WebP · 单张 ≤ 5MB · 短边 ≥ 720px · 自动居中裁剪 16:9 · 最多 {{ bgRows.length }}/10 张。</p>
          <p class="ed-warn">请只上传自己绘制、拍摄或已获授权的图片；背景只在本机 IndexedDB 保存，不上传服务器，也不参与碰撞。</p>
          <details v-if="bgRows.length" class="bg-list">
            <summary>已存自定义背景 {{ bgRows.length }} / 10</summary>
            <div v-for="row in bgRows" :key="row.levelId" class="bg-row">
              <span>{{ row.name || row.levelId }}</span>
              <button type="button" @click="removeBgRow(row)">删除</button>
            </div>
          </details>
        </section>

        <section class="ed-card">
          <div class="ed-card-head"><h3>校验</h3></div>
          <ul class="check-list">
            <li :class="{ pass: platformCount >= 2 && platformCount <= PLATFORM_LIMIT }">平台 {{ platformCount }} / {{ PLATFORM_LIMIT }}（最少 2）</li>
            <li :class="{ pass: bookCount + monsterCount >= 1 }">答题点：书页 {{ bookCount }} · 怪物 {{ monsterCount }}（合计最少 1）</li>
            <li :class="{ pass: endGateReady }">终点知识门已匹配</li>
            <li :class="{ pass: !bossTriggerMissing }">Boss 触发器{{ bossTriggerMissing ? '缺失' : '正常' }}</li>
            <li class="dim">计划题量：{{ planCount }} 题；答对率 100% 三星、≥80% 两星</li>
          </ul>
          <div v-if="reachResult" class="reach-box" :class="{ ok: reachResult.ok }">
            <b>{{ reachResult.ok ? '检查通过' : '需要修正' }}</b>
            <span>{{ reachResult.reason }}</span>
            <ul v-if="reachResult.errors?.length > 1">
              <li v-for="(e, i) in reachResult.errors.slice(1)" :key="i">{{ e }}</li>
            </ul>
          </div>
          <div class="mini-map">
            <svg :viewBox="`0 0 ${previewWidth} 18`" preserveAspectRatio="none" aria-label="关卡平面预览">
              <rect x="0" y="0" width="100%" height="100%" fill="rgba(4,12,22,0.7)" />
              <rect
                v-for="(h, i) in draft.hazardZones"
                :key="'hz' + i"
                :x="Number(h.x) || 0"
                :y="18 - ((Number(h.y) || 0) + (Number(h.h) || 2))"
                :width="Number(h.w) || 2"
                :height="Number(h.h) || 2"
                class="mm-hazard"
                :class="h.type"
              />
              <rect
                v-for="(p, i) in draft.platforms"
                :key="'pf' + i"
                :x="Number(p.x) || 0"
                :y="18 - ((Number(p.y) || 0) + (Number(p.h) || 0.6))"
                :width="Number(p.w) || 2"
                :height="Math.max(0.35, Number(p.h) || 0.6)"
                class="mm-platform"
                :class="p.type"
              />
              <rect
                v-for="(m, i) in draft.mechanisms"
                :key="'mc' + i"
                :x="Number(m.x) || 0"
                :y="18 - ((Number(m.y) || 0) + (Number(m.h) || 0.5))"
                :width="Number(m.w) || 2"
                :height="Math.max(0.3, Number(m.h) || 0.5)"
                class="mm-mech"
              />
              <circle
                v-for="(c, i) in draft.checkpoints"
                :key="'cp' + i"
                :cx="Number(c.x) || 0"
                :cy="18 - (Number(c.y) || 0) - 1.8"
                r="0.32"
                class="mm-cp"
              />
              <circle
                v-for="(en, i) in draft.enemies"
                :key="'en' + i"
                :cx="Number(en.x) || 0"
                :cy="18 - (Number(en.y) || 0) - 0.7"
                r="0.38"
                class="mm-enemy"
              />
              <line
                v-for="(t, i) in draft.questionTriggers.filter((x) => x.motion)"
                :key="'tm' + i"
                :x1="Number(t.x) || 0"
                :y1="18 - (Number(t.y) || 0) - 0.55"
                :x2="(Number(t.x) || 0) + (t.motion?.axis === 'x' ? Number(t.motion?.range) || 0 : 0)"
                :y2="18 - (Number(t.y) || 0) - 0.55 - (t.motion?.axis === 'y' ? Number(t.motion?.range) || 0 : 0)"
                class="mm-motion"
              />
              <rect
                v-for="(t, i) in draft.questionTriggers"
                :key="'tr' + i"
                :x="(Number(t.x) || 0) - 0.55"
                :y="18 - (Number(t.y) || 0) - 1.1"
                width="1.1"
                height="1.1"
                class="mm-trigger"
                :class="[t.triggerType, { touch: t.triggerMode === 'touch' }]"
                transform-origin="center"
              />
              <rect
                :x="(Number(draft.endPoint.x) || 0) - 0.7"
                :y="18 - (Number(draft.endPoint.y) || 0) - 2.6"
                width="1.4"
                height="2.6"
                class="mm-end"
              />
              <circle :cx="Number(draft.playerStart.x) || 0" :cy="18 - (Number(draft.playerStart.y) || 0) - 0.6" r="0.45" class="mm-start" />
              <rect
                v-if="draft.boss"
                :x="(Number(draft.boss.x) || 0) - 1.4"
                :y="18 - (Number(draft.boss.y) || 0) - 1.4"
                width="2.8"
                height="2.8"
                class="mm-boss"
              />
            </svg>
          </div>
          <p class="ed-hint">绿色方块=平台，橙红=危险区，金色=答题点，青色三角起点，蓝框终点。图片只做视觉，碰撞以平台 JSON 为准。</p>
        </section>
      </aside>

      <div class="ed-main">
        <section class="ed-card">
          <div class="ed-card-head"><h3>基础信息</h3><span class="ed-sub">1 单位 ≈ 1 个角色身高</span></div>
          <div class="ed-grid">
            <label class="island-field name-field">关卡名称
              <input v-model="draft.levelName" maxlength="24" placeholder="我的知识岛" />
            </label>
            <label class="island-field">章节
              <input v-model="draft.chapter" maxlength="12" placeholder="自建关卡" />
            </label>
            <label class="island-field">主题
              <select v-model="draft.theme">
                <option value="grass">草原</option>
                <option value="crystal">水晶</option>
                <option value="cloud">云端</option>
                <option value="lava">熔岩</option>
                <option value="starcore">星核</option>
              </select>
            </label>
            <label class="island-field">难度
              <select v-model.number="draft.difficulty">
                <option :value="1">★</option>
                <option :value="2">★★</option>
                <option :value="3">★★★</option>
                <option :value="4">★★★★</option>
                <option :value="5">★★★★★</option>
              </select>
            </label>
            <label class="island-field">目标时间（秒）
              <input v-model.number="draft.parTime" type="number" min="30" step="10" />
            </label>
            <label class="island-field">关卡宽度
              <input v-model.number="draft.width" type="number" min="60" max="160" step="1" />
            </label>
            <label class="island-field">默认背景
              <select v-model="draft.bgImage">
                <option v-for="[path, name] in BG_PRESETS" :key="path" :value="path">{{ name }}</option>
                <option v-if="draft.bgImage && !BG_PRESETS.some(([p]) => p === draft.bgImage)" :value="draft.bgImage">自定义路径</option>
              </select>
            </label>
          </div>
          <div class="ed-grid three coord-row">
            <div class="coord-block">
              <span class="coord-title">出生点</span>
              <label class="island-num">x <input v-model.number="draft.playerStart.x" type="number" step="0.5" /></label>
              <label class="island-num">y <input v-model.number="draft.playerStart.y" type="number" step="0.5" /></label>
            </div>
            <div class="coord-block">
              <span class="coord-title">终点</span>
              <label class="island-num">x <input v-model.number="draft.endPoint.x" type="number" step="0.5" /></label>
              <label class="island-num">y <input v-model.number="draft.endPoint.y" type="number" step="0.5" /></label>
              <label class="island-num wide">id <input v-model="draft.endPoint.id" type="text" maxlength="20" /></label>
            </div>
            <div class="coord-block">
              <span class="coord-title">自动知识门</span>
              <p class="ed-hint tight">终点 id 需与 gate 类型答题点的 triggerId 一致；保存时会自动补齐并同步。</p>
            </div>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head"><h3>角色属性</h3><span class="ed-sub">随关卡保存 · 只影响本关</span></div>
          <div class="ed-grid">
            <label class="island-field">生命（心）
              <input v-model.number="draft.rules.maxHp" type="number" min="1" max="5" step="1" />
            </label>
            <label class="island-field">跳跃高度（格）
              <input v-model.number="draft.rules.jumpHeight" type="number" min="1.2" max="4.5" step="0.1" />
            </label>
            <label class="island-field">移动速度（格/秒）
              <input v-model.number="draft.rules.moveSpeed" type="number" min="3" max="9" step="0.5" />
            </label>
          </div>
          <p class="ed-hint">
            按住跳跃键最高 {{ charPreview.jumpHeight.toFixed(1) }} 格，平地满速可跨约 {{ charPreview.maxGap.toFixed(1) }} 格。
            自建关卡以这里为准；内置关卡仍跟随全局「生命上限」设置。
          </p>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>平台 <em>{{ platformCount }} / {{ PLATFORM_LIMIT }}</em></h3>
            <div class="ed-inline">
              <button class="island-btn sm" type="button" @click="addPlatform('ground')">+ 地面</button>
              <button class="island-btn sm" type="button" @click="addPlatform('floating')">+ 浮台</button>
              <button class="island-btn sm" type="button" @click="addPlatform('oneway')">+ 单向</button>
            </div>
          </div>
          <div class="ed-table">
            <div class="ed-tr head"><span>x</span><span>y</span><span>宽</span><span>高</span><span>类型</span><span></span></div>
            <div v-for="(p, i) in draft.platforms" :key="i" class="ed-tr">
              <input v-model.number="p.x" type="number" step="0.5" />
              <input v-model.number="p.y" type="number" step="0.5" />
              <input v-model.number="p.w" type="number" step="0.5" min="1" />
              <input v-model.number="p.h" type="number" step="0.1" min="0.4" />
              <select v-model="p.type">
                <option v-for="[v, label] in PLATFORM_TYPES" :key="v" :value="v">{{ label }}</option>
              </select>
              <button class="row-del" type="button" title="删除平台" @click="removePlatform(i)">删除</button>
            </div>
            <p v-if="!draft.platforms.length" class="ed-empty">至少添加 2 个平台</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>危险区 <em>{{ draft.hazardZones.length }}</em></h3>
            <div class="ed-inline">
              <button class="island-btn sm" type="button" @click="addHazard('water')">+ 水面</button>
              <button class="island-btn sm" type="button" @click="addHazard('lava')">+ 熔岩</button>
              <button class="island-btn sm" type="button" @click="addHazard('void')">+ 虚空</button>
            </div>
          </div>
          <div class="ed-table hazard-table">
            <div class="ed-tr head"><span>x</span><span>y</span><span>宽</span><span>高</span><span>类型</span><span></span></div>
            <div v-for="(h, i) in draft.hazardZones" :key="i" class="ed-tr">
              <input v-model.number="h.x" type="number" step="0.5" />
              <input v-model.number="h.y" type="number" step="0.5" />
              <input v-model.number="h.w" type="number" step="0.5" min="1" />
              <input v-model.number="h.h" type="number" step="0.1" min="0.4" />
              <select v-model="h.type">
                <option v-for="[v, label] in HAZARD_TYPES" :key="v" :value="v">{{ label }}</option>
              </select>
              <button class="row-del" type="button" @click="draft.hazardZones.splice(i, 1)">删除</button>
              <div class="row-extra">
                <label class="ed-check"><input type="checkbox" :checked="!!h.rising" @change="toggleRising(h)" /> 上升熔岩</label>
                <template v-if="h.rising">
                  <label class="island-num">到 <input v-model.number="h.rising.to" type="number" step="0.1" /></label>
                  <label class="island-num">速度 <input v-model.number="h.rising.speed" type="number" step="0.02" /></label>
                </template>
              </div>
            </div>
            <p v-if="!draft.hazardZones.length" class="ed-empty">没有危险区，掉落坑洞仍然会扣心并回检查点</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>答题触发点 <em>{{ draft.questionTriggers.length }}</em></h3>
            <div class="ed-inline">
              <button class="island-btn sm" type="button" @click="addTrigger('bookBlock')">+ 书页</button>
              <button class="island-btn sm" type="button" @click="addTrigger('enemy')">+ 怪物题</button>
              <button class="island-btn sm" type="button" @click="addTrigger('gate')">+ 知识门</button>
              <button class="island-btn sm" type="button" @click="addTrigger('boss')">+ Boss 题</button>
            </div>
          </div>
          <div class="trigger-list">
            <article v-for="(t, ti) in draft.questionTriggers" :key="ti" class="trigger-card">
              <div class="trigger-head">
                <span class="island-chip" :class="t.triggerType === 'boss' ? 'amber' : t.triggerType === 'gate' ? 'green' : t.triggerType === 'enemy' ? 'amber' : ''">
                  {{ TRIGGER_TYPE_LABELS[t.triggerType] || '书页方块' }}
                </span>
                <label class="island-field inline-field">ID
                  <input v-model="t.triggerId" maxlength="24" />
                </label>
                <label class="island-field inline-field">类型
                  <select v-model="t.triggerType" @change="ensureTriggerMode(t)">
                    <option value="bookBlock">书页</option>
                    <option value="enemy">答题怪物</option>
                    <option value="gate">知识门</option>
                    <option value="boss">Boss</option>
                  </select>
                </label>
                <button class="row-del" type="button" @click="removeTrigger(ti)">删除</button>
              </div>
              <div class="ed-grid tight-grid">
                <label class="island-field">x
                  <input v-model.number="t.x" type="number" step="0.5" />
                </label>
                <label class="island-field">y
                  <input v-model.number="t.y" type="number" step="0.5" />
                </label>
                <label v-if="t.triggerType === 'bookBlock'" class="island-field">触发方式
                  <select v-model="t.triggerMode">
                    <option value="bump">顶头触发</option>
                    <option value="touch">触碰即触发</option>
                    <option value="interact">按交互键</option>
                  </select>
                </label>
                <label v-else-if="t.triggerType === 'gate'" class="island-field">触发方式
                  <select v-model="t.triggerMode">
                    <option value="interact">按交互键</option>
                    <option value="touch">触碰即触发</option>
                  </select>
                </label>
                <label v-else-if="t.triggerType === 'enemy'" class="island-field">触发方式
                  <input value="触碰即触发" disabled />
                </label>
                <label v-else class="island-field">触发方式
                  <input value="靠近自动触发" disabled />
                </label>
                <label v-if="t.triggerType === 'enemy'" class="island-field">怪物类型
                  <select v-model="t.enemyType">
                    <option v-for="[key, name] in ENEMY_TYPES" :key="key" :value="key">{{ name }}</option>
                  </select>
                </label>
                <label v-if="t.triggerType === 'boss'" class="island-field">阶段题数
                  <input v-model.number="t.questionConfig.count" type="number" min="1" max="3" />
                </label>
                <label class="island-field span-2">知识球范围
                  <select :value="scopeBall(t)" @change="setScopeBall(t, $event.target.value)">
                    <option value="">全部知识球</option>
                    <option v-for="m in allKnowledge" :key="m.moduleId" :value="m.moduleId">{{ m.moduleName }}</option>
                  </select>
                </label>
                <label class="island-field span-2">单个知识点 ID（可选）
                  <input :value="(t.questionConfig.scope?.points || []).join(', ')" placeholder="例如 1.1 / 自定义知识点 ID" @input="setModules(t, 'points', $event.target.value)" />
                </label>
                <label class="island-field span-2">固定题目 ID（可选）
                  <input :value="(t.questionConfig.customQuestionList || []).join(', ')" placeholder="留空 = 按上方范围随机抽题" @input="setFixedIds(t, $event.target.value)" />
                </label>
              </div>
              <div v-if="t.triggerType === 'bookBlock' || t.triggerType === 'enemy'" class="row-extra">
                <label class="ed-check">
                  <input type="checkbox" :checked="!!t.motion" @change="toggleTriggerMotion(t)" /> 触发点来回移动
                </label>
                <template v-if="t.motion">
                  <label class="island-num">轴向
                    <select v-model="t.motion.axis">
                      <option value="x">左右</option>
                      <option value="y">上下</option>
                    </select>
                  </label>
                  <label class="island-num">距离
                    <input v-model.number="t.motion.range" type="number" min="0.5" max="12" step="0.5" />
                  </label>
                  <label class="island-num">速度
                    <input v-model.number="t.motion.speed" type="number" min="0.2" max="4" step="0.1" />
                  </label>
                </template>
              </div>
              <div class="type-row">
                <span class="type-label">题型</span>
                <button
                  v-for="key in TYPE_KEYS"
                  :key="key"
                  type="button"
                  class="type-chip"
                  :class="{ on: (t.questionConfig.questionType || []).includes(key) }"
                  @click="toggleType(t, key)"
                >{{ TYPE_LABELS[key] }}</button>
              </div>
              <p class="ed-hint">固定题目 ID 优先于范围抽题；题库空或 ID 不存在时会自动回退到同题型随机题。答对默认 +100 分并回 1 心，答错扣 1 心并写入错题本。答题怪物碰到就出题，答对后消失；触发点可设为触碰即答题，也可沿设定轴来回移动。</p>
            </article>
            <p v-if="!draft.questionTriggers.length" class="ed-empty">至少添加 1 个书页方块和 1 个终点知识门</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>检查点 <em>{{ draft.checkpoints.length }}</em></h3>
            <button class="island-btn sm" type="button" @click="addCheckpoint">+ 检查点</button>
          </div>
          <div class="ed-table cp-table">
            <div class="ed-tr head"><span>id</span><span>x</span><span>y</span><span></span></div>
            <div v-for="(c, i) in draft.checkpoints" :key="i" class="ed-tr">
              <input v-model="c.id" maxlength="16" />
              <input v-model.number="c.x" type="number" step="0.5" />
              <input v-model.number="c.y" type="number" step="0.5" />
              <button class="row-del" type="button" @click="draft.checkpoints.splice(i, 1)">删除</button>
            </div>
            <p v-if="!draft.checkpoints.length" class="ed-empty">没有检查点时死亡从出生点复活</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>敌人 <em>{{ draft.enemies.length }}</em></h3>
            <div class="ed-inline">
              <button v-for="[v, label] in ENEMY_TYPES" :key="v" class="island-btn sm" type="button" @click="addEnemy(v)">+ {{ label }}</button>
            </div>
          </div>
          <div class="enemy-list">
            <div v-for="(e, i) in draft.enemies" :key="i" class="enemy-row">
              <select v-model="e.type" class="enemy-type" @change="ensurePatrol(e)">
                <option v-for="[v, label] in ENEMY_TYPES" :key="v" :value="v">{{ label }}</option>
              </select>
              <label class="island-num">x <input v-model.number="e.x" type="number" step="0.5" /></label>
              <label class="island-num">y <input v-model.number="e.y" type="number" step="0.5" /></label>
              <template v-if="e.type === 'crawler' || e.type === 'elite'">
                <label class="island-num">巡逻左 <input :value="e.patrol?.min ?? 0" type="number" step="0.5" @input="ensurePatrol(e); e.patrol.min = Number($event.target.value) || 0" /></label>
                <label class="island-num">巡逻右 <input :value="e.patrol?.max ?? 0" type="number" step="0.5" @input="ensurePatrol(e); e.patrol.max = Number($event.target.value) || 0" /></label>
              </template>
              <label v-else-if="e.type === 'flyer'" class="island-num">范围 <input v-model.number="e.range" type="number" step="0.5" /></label>
              <span v-else class="ed-sub">原地弹跳</span>
              <button class="row-del" type="button" @click="draft.enemies.splice(i, 1)">删除</button>
            </div>
            <p v-if="!draft.enemies.length" class="ed-empty">没有敌人时关卡更偏练习；运行时可单独关闭敌人</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>动态机关 <em>{{ draft.mechanisms.length }}</em></h3>
            <div class="ed-inline">
              <button v-for="[v, label] in MECH_TYPES" :key="v" class="island-btn sm" type="button" @click="addMech(v)">+ {{ label }}</button>
            </div>
          </div>
          <div class="mech-list">
            <div v-for="(m, i) in draft.mechanisms" :key="i" class="mech-card">
              <div class="mech-head">
                <select v-model="m.type">
                  <option v-for="[v, label] in MECH_TYPES" :key="v" :value="v">{{ label }}</option>
                </select>
                <label class="island-num">id <input v-model="m.id" maxlength="16" /></label>
                <button class="row-del" type="button" @click="draft.mechanisms.splice(i, 1)">删除</button>
              </div>
              <div class="ed-grid tight-grid">
                <label class="island-field">x <input v-model.number="m.x" type="number" step="0.5" /></label>
                <label class="island-field">y <input v-model.number="m.y" type="number" step="0.5" /></label>
                <label class="island-field">宽 <input v-model.number="m.w" type="number" step="0.5" /></label>
                <label class="island-field">高 <input v-model.number="m.h" type="number" step="0.1" /></label>
                <template v-if="m.type === 'movingPlatform'">
                  <label class="island-field">方向
                    <select v-model="m.moveAxis"><option value="y">上下</option><option value="x">左右</option></select>
                  </label>
                  <label class="island-field">行程 <input v-model.number="m.range" type="number" step="0.2" /></label>
                </template>
                <label v-if="m.type === 'wind'" class="island-field">风力 <input v-model.number="m.force" type="number" step="0.5" /></label>
                <label class="island-field">速度 <input v-model.number="m.speed" type="number" step="0.1" /></label>
              </div>
            </div>
            <p v-if="!draft.mechanisms.length" class="ed-empty">升降台、齿轮、风场会让关卡更有变化</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>中途知识门 <em>{{ draft.gates.length }}</em></h3>
            <button class="island-btn sm" type="button" @click="addGate">+ 知识门</button>
          </div>
          <div class="ed-table gate-table">
            <div class="ed-tr head"><span>id</span><span>x</span><span>y</span><span>宽</span><span>高</span><span>解锁 triggerId</span><span></span></div>
            <div v-for="(g, i) in draft.gates" :key="i" class="ed-tr">
              <input v-model="g.id" maxlength="16" />
              <input v-model.number="g.x" type="number" step="0.5" />
              <input v-model.number="g.y" type="number" step="0.5" />
              <input v-model.number="g.w" type="number" step="0.1" min="0.6" />
              <input v-model.number="g.h" type="number" step="0.5" min="2" />
              <select v-model="g.unlock">
                <option value="">不自动解锁</option>
                <option v-for="t in draft.questionTriggers" :key="t.triggerId" :value="t.triggerId">{{ t.triggerId }}</option>
              </select>
              <button class="row-del" type="button" @click="draft.gates.splice(i, 1)">删除</button>
            </div>
            <p v-if="!draft.gates.length" class="ed-empty">中途知识门可以锁住通路，答对指定书页后开启</p>
          </div>
        </section>

        <section class="ed-card">
          <div class="ed-card-head">
            <h3>Boss（可选）</h3>
            <label class="ed-check"><input type="checkbox" :checked="!!draft.boss" @change="toggleBoss($event.target.checked)" /> 启用最终 Boss</label>
          </div>
          <div v-if="draft.boss" class="ed-grid">
            <label class="island-field">Boss 名称
              <input v-model="draft.boss.name" maxlength="16" />
            </label>
            <label class="island-field">阶段数
              <input v-model.number="draft.boss.phases" type="number" min="1" max="5" />
            </label>
            <label class="island-field">x <input v-model.number="draft.boss.x" type="number" step="0.5" /></label>
            <label class="island-field">y <input v-model.number="draft.boss.y" type="number" step="0.5" /></label>
            <label class="island-field">题目 triggerId
              <input v-model="draft.boss.triggerId" maxlength="20" />
            </label>
            <label class="island-field">战斗区左边界
              <input :value="draft.boss.arena?.minX ?? 1" type="number" step="0.5" @input="setBossArena('minX', $event.target.value)" />
            </label>
            <label class="island-field">战斗区右边界
              <input :value="draft.boss.arena?.maxX ?? previewWidth" type="number" step="0.5" @input="setBossArena('maxX', $event.target.value)" />
            </label>
          </div>
          <p v-if="draft.boss" class="ed-hint">Boss 每个阶段答对 1 题打掉 1 层护盾；全部击破后终点门直接开启。需要对应的 boss 类型答题触发器。</p>
          <p v-else class="ed-hint">不启用 Boss 时，终点知识门答对即通关。</p>
        </section>

        <footer class="ed-foot">
          <span>快捷键 Ctrl+S 保存 · 所有自定义关卡与背景仅保存在本机浏览器</span>
          <div class="ed-inline">
            <button class="island-btn" type="button" @click="requestExit">返回大厅</button>
            <button class="island-btn primary" type="button" @click="saveLevel">保存关卡</button>
          </div>
        </footer>
      </div>
    </main>

    <input ref="jsonInput" class="hidden-input" type="file" accept="application/json,.json" @change="onJsonFile" />

    <ConfirmDialog
      :open="!!confirmState"
      :title="confirmState?.title || '确认操作'"
      :message="confirmState?.message || ''"
      :confirm-text="confirmState?.confirmText || '确认'"
      danger
      @confirm="runConfirm"
      @cancel="confirmState = null"
    />
  </div>
</template>

<style scoped>
.editor-view { min-height: 100dvh; background: radial-gradient(circle at 20% 0%, rgba(20, 52, 78, 0.35), transparent 42%), #050b16; color: #dff3ff; }
.hidden-input { display: none; }
.ed-top {
  position: sticky;
  top: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 11px clamp(14px, 3vw, 30px);
  border-bottom: 1px solid rgba(87, 242, 255, 0.12);
  background: rgba(5, 11, 22, 0.9);
  backdrop-filter: blur(12px);
}
.ed-top-left, .ed-top-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ed-back { width: 34px; height: 34px; border-radius: 9px; border: 1px solid rgba(87, 242, 255, 0.24); background: rgba(8, 22, 38, 0.8); color: #bdefff; cursor: pointer; }
.ed-back:hover { border-color: rgba(87, 242, 255, 0.55); }
.ed-brand { display: flex; flex-direction: column; line-height: 1.1; margin-right: 4px; }
.ed-brand small { font-family: var(--mono); font-size: 8px; letter-spacing: 0.2em; color: #55708a; }
.ed-brand b { font-size: 16px; letter-spacing: 0.06em; }
.ed-body { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 16px; max-width: 1440px; margin: 0 auto; padding: 16px clamp(14px, 3vw, 30px) 48px; }
.ed-side { display: flex; flex-direction: column; gap: 12px; position: sticky; top: 76px; align-self: start; max-height: calc(100dvh - 92px); overflow-y: auto; padding-right: 2px; scrollbar-width: thin; scrollbar-color: rgba(87, 242, 255, 0.25) transparent; }
.ed-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ed-card { border: 1px solid rgba(87, 242, 255, 0.14); border-radius: 14px; padding: 14px; background: linear-gradient(160deg, rgba(9, 22, 38, 0.85), rgba(5, 12, 23, 0.92)); }
.ed-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.ed-card-head h3 { margin: 0; font-size: 13.5px; letter-spacing: 0.05em; color: #eaf7ff; display: flex; align-items: baseline; gap: 7px; }
.ed-card-head h3 em { font-style: normal; font-family: var(--mono); font-size: 10px; color: #64809a; }
.ed-sub { font-size: 10px; color: #64809a; }
.ed-inline { display: flex; gap: 6px; flex-wrap: wrap; }
.ed-hint { margin: 8px 0 0; font-size: 10px; line-height: 1.65; color: #64809a; }
.ed-hint.tight { margin: 4px 0 0; }
.ed-warn { margin: 6px 0 0; font-size: 9.5px; line-height: 1.65; color: #9a7c55; }
.ed-empty { margin: 8px 0 0; padding: 12px; border-radius: 8px; border: 1px dashed rgba(87, 242, 255, 0.14); font-size: 10.5px; color: #55708a; text-align: center; }
.ed-select { width: 100%; border-radius: 7px; border: 1px solid rgba(87, 242, 255, 0.18); background: #071523; color: #dff3ff; font: inherit; font-size: 11.5px; padding: 7px 9px; outline: none; margin-bottom: 8px; }
.ed-side .ed-card-head { margin-bottom: 8px; }
.ed-side .island-btn { flex: 1; }
.bg-preview { position: relative; aspect-ratio: 16 / 9; border-radius: 9px; overflow: hidden; border: 1px solid rgba(87, 242, 255, 0.18); background: #071321; margin-bottom: 8px; }
.bg-preview img { width: 100%; height: 100%; object-fit: cover; display: block; }
.bg-scan { position: absolute; inset: 0; background: linear-gradient(180deg, transparent 60%, rgba(3, 10, 18, 0.55)); pointer-events: none; }
.bg-fallback { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 4px; background: linear-gradient(150deg, #0d2a3c, #071018); color: #537089; font-size: 11px; }
.bg-fallback small { font-size: 9px; color: #3f5a72; }
.bg-list { margin-top: 9px; border-top: 1px dashed rgba(87, 242, 255, 0.12); padding-top: 7px; font-size: 10px; color: #7f9ab5; }
.bg-list summary { cursor: pointer; color: #8fb1c8; }
.bg-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.04); }
.bg-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bg-row button { border: none; background: none; color: #ff8fa3; font-size: 10px; cursor: pointer; }
.check-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; font-size: 10.5px; color: #9b7b69; }
.check-list li::before { content: '○ '; color: #6d554a; }
.check-list li.pass { color: #8fc6a1; }
.check-list li.pass::before { content: '● '; color: #9dff6a; }
.check-list li.dim { color: #55708a; margin-top: 3px; }
.check-list li.dim::before { content: ''; }
.reach-box { margin-top: 9px; padding: 8px 9px; border-radius: 8px; border: 1px solid rgba(255, 62, 99, 0.32); background: rgba(255, 62, 99, 0.06); display: flex; flex-direction: column; gap: 3px; }
.reach-box.ok { border-color: rgba(157, 255, 106, 0.28); background: rgba(157, 255, 106, 0.05); }
.reach-box b { font-size: 11px; color: #ff9aac; }
.reach-box.ok b { color: #b9ff94; }
.reach-box span { font-size: 9.5px; line-height: 1.6; color: #9fb6ca; }
.reach-box ul { margin: 4px 0 0; padding-left: 14px; font-size: 9.5px; color: #9fb6ca; }
.mini-map { margin-top: 9px; border-radius: 8px; overflow: hidden; border: 1px solid rgba(87, 242, 255, 0.12); }
.mini-map svg { display: block; width: 100%; height: auto; aspect-ratio: 16 / 7; }
.mm-platform { fill: #3d5d64; }
.mm-platform.ground { fill: #4c6a5a; }
.mm-platform.oneway { fill: rgba(87, 242, 255, 0.45); }
.mm-platform.cloud { fill: rgba(143, 198, 221, 0.5); }
.mm-platform.gear { fill: rgba(255, 184, 77, 0.45); }
.mm-hazard { fill: rgba(255, 62, 99, 0.55); }
.mm-hazard.water { fill: rgba(87, 146, 255, 0.55); }
.mm-hazard.void { fill: rgba(157, 106, 255, 0.4); }
.mm-mech { fill: rgba(255, 184, 77, 0.5); }
.mm-cp { fill: #ffcf87; }
.mm-enemy { fill: #ff6f86; }
.mm-trigger { fill: #ffcf87; }
.mm-trigger.gate { fill: #9dff6a; }
.mm-trigger.boss { fill: #ff3e63; }
.mm-trigger.enemy { fill: #ff6f86; }
.mm-trigger.touch { stroke: #57f2ff; stroke-width: 0.12; }
.mm-motion { stroke: rgba(87, 242, 255, 0.55); stroke-width: 0.08; stroke-dasharray: 0.35 0.25; }
.mm-end { fill: rgba(87, 242, 255, 0.75); }
.mm-start { fill: #57f2ff; }
.mm-boss { fill: rgba(255, 62, 99, 0.7); }
.ed-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.ed-grid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ed-grid.tight-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px; }
.ed-grid .name-field { grid-column: span 2; }
.ed-grid .span-2 { grid-column: span 2; }
.coord-row { margin-top: 10px; }
.coord-block { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; padding: 9px; border-radius: 9px; border: 1px solid rgba(87, 242, 255, 0.1); background: rgba(4, 12, 22, 0.4); }
.coord-title { width: 100%; font-size: 10px; letter-spacing: 0.08em; color: #8fb1c8; }
.island-num.wide input { width: 90px; }
.ed-table { display: flex; flex-direction: column; gap: 5px; overflow-x: auto; }
.ed-tr { display: grid; grid-template-columns: 66px 66px 66px 66px minmax(76px, 1fr) 44px; gap: 6px; align-items: center; min-width: 430px; }
.ed-tr.hazard-table, .hazard-table .ed-tr { grid-template-columns: 62px 62px 62px 62px minmax(72px, 1fr) 44px; }
.ed-tr.head { font-size: 9px; color: #55708a; letter-spacing: 0.06em; padding: 0 2px; }
.ed-tr input, .ed-tr select { width: 100%; border-radius: 6px; border: 1px solid rgba(87, 242, 255, 0.14); background: #071523; color: #d6eaf7; font: inherit; font-size: 11px; padding: 5px 6px; outline: none; }
.ed-tr input:focus, .ed-tr select:focus { border-color: rgba(87, 242, 255, 0.5); }
.row-extra { grid-column: 1 / -1; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; padding: 2px 2px 4px; font-size: 10px; color: #64809a; }
.row-extra .island-num { white-space: nowrap; flex-shrink: 0; }
.row-extra .ed-check { white-space: nowrap; }
.row-extra .island-num select { border-radius: 6px; border: 1px solid rgba(87, 242, 255, 0.16); background: #071523; color: #cfe8f8; font: inherit; font-size: 11px; padding: 4px 6px; outline: none; }
.row-del { border: 1px solid transparent; background: none; color: #9a6b76; font-size: 10px; cursor: pointer; padding: 4px 2px; border-radius: 5px; }
.row-del:hover { color: #ff8fa3; border-color: rgba(255, 62, 99, 0.3); }
.cp-table .ed-tr { grid-template-columns: 1fr 92px 92px 46px; min-width: 340px; }
.gate-table .ed-tr { grid-template-columns: 1fr 62px 62px 62px 62px 1.2fr 44px; min-width: 620px; }
.trigger-list, .mech-list, .enemy-list { display: flex; flex-direction: column; gap: 7px; }
.trigger-card, .mech-card { border: 1px solid rgba(87, 242, 255, 0.12); background: rgba(4, 12, 22, 0.45); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.trigger-head, .mech-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.trigger-head .inline-field { flex-direction: row; align-items: center; gap: 5px; font-size: 9.5px; }
.trigger-head .inline-field input { width: 110px; }
.trigger-head .inline-field select { width: 86px; }
.trigger-head .row-del, .mech-head .row-del { margin-left: auto; }
.enemy-row { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; padding: 6px 8px; border: 1px solid rgba(87, 242, 255, 0.1); border-radius: 8px; background: rgba(4, 12, 22, 0.4); }
.enemy-type { border-radius: 6px; border: 1px solid rgba(87, 242, 255, 0.14); background: #071523; color: #d6eaf7; font: inherit; font-size: 11px; padding: 5px 6px; }
.enemy-row .row-del { margin-left: auto; }
.mech-head select { border-radius: 6px; border: 1px solid rgba(87, 242, 255, 0.14); background: #071523; color: #d6eaf7; font: inherit; font-size: 11px; padding: 5px 7px; }
.type-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.type-label { font-size: 10px; color: #64809a; margin-right: 2px; }
.type-chip { border: 1px solid rgba(87, 242, 255, 0.16); background: rgba(87, 242, 255, 0.03); color: #6f8ba3; border-radius: 999px; padding: 3px 9px; font-size: 10px; cursor: pointer; }
.type-chip.on { border-color: rgba(87, 242, 255, 0.5); background: rgba(87, 242, 255, 0.12); color: #bdefff; }
.ed-check { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; color: #9fb6ca; cursor: pointer; }
.ed-check input { accent-color: #57f2ff; }
.ed-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 6px 2px; font-size: 9.5px; color: #55708a; }
@media (max-width: 1100px) {
  .ed-body { grid-template-columns: 260px minmax(0, 1fr); }
  .ed-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ed-grid.three { grid-template-columns: 1fr; }
  .ed-grid.tight-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ed-grid .span-2, .ed-grid .name-field { grid-column: span 2; }
}
@media (max-width: 820px) {
  .ed-body { grid-template-columns: 1fr; }
  .ed-side { position: static; max-height: none; order: 2; }
  .ed-main { order: 1; }
  .ed-top { position: static; }
  .ed-top-actions { width: 100%; }
  .ed-top-actions .island-btn { flex: 1; min-width: 90px; }
}
@media (max-width: 520px) {
  .ed-grid, .ed-grid.tight-grid { grid-template-columns: 1fr 1fr; }
  .ed-grid .span-2, .ed-grid .name-field { grid-column: span 2; }
  .ed-tr { grid-template-columns: 58px 58px 58px 58px minmax(70px, 1fr) 40px; }
  .cp-table .ed-tr { grid-template-columns: 1fr 74px 74px 42px; }
  .gate-table .ed-tr { grid-template-columns: 1fr 52px 52px 52px 52px 1fr 40px; }
  .ed-card { padding: 12px; }
  .enemy-row { gap: 6px; }
}
</style>
