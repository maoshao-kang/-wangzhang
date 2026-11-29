// 学习点：所有可调参数集中声明，面板根据这份 schema 自动生成，
// 每个字段标 apply（生效时机）与 scope（本机 / 房间）。

export const APPLY_LABEL = {
  live: '立即生效',
  nextQuestion: '下一题生效',
  nextLevel: '下一关生效',
  nextRun: '下一局生效'
}

const avFields = (withMusic = true) => [
  { key: 'masterVolume', label: '总音量', type: 'range', min: 0, max: 100, step: 1, default: 70, apply: 'live', scope: 'local' },
  { key: 'sfxVolume', label: '音效音量', type: 'range', min: 0, max: 100, step: 1, default: 80, apply: 'live', scope: 'local' },
  ...(withMusic ? [{ key: 'musicVolume', label: '音乐音量', type: 'range', min: 0, max: 100, step: 1, default: 40, apply: 'live', scope: 'local' }] : []),
  {
    key: 'quality', label: '画质', type: 'select', default: 'auto', apply: 'live', scope: 'local',
    options: [{ value: 'auto', label: '自动' }, { value: 'high', label: '高（含泛光）' }, { value: 'low', label: '低' }]
  },
  { key: 'screenShake', label: '震屏效果', type: 'toggle', default: true, apply: 'live', scope: 'local' },
  { key: 'reduceMotion', label: '减少动态（护眼）', type: 'toggle', default: false, apply: 'live', scope: 'local' }
]

export const SETTINGS_SCHEMA = {
  plane: {
    label: '飞机大战',
    custom: [
      {
        key: 'difficulty', label: '难度', type: 'select', default: 2, apply: 'nextRun', scope: 'local',
        options: [{ value: 1, label: '简单（有护盾）' }, { value: 2, label: '标准' }, { value: 3, label: '挑战' }],
        help: '影响护盾、弹速、小兵数量与词核狂暴时机；下一局生效。'
      },
      { key: 'questionTimeChoice', label: '选择题时限（秒）', type: 'range', min: 5, max: 60, step: 5, default: 20, apply: 'nextQuestion', scope: 'local', help: '只影响之后打开的题目；当前这题倒计时不变。' },
      { key: 'questionTimeFill', label: '填空题时限（秒）', type: 'range', min: 5, max: 90, step: 5, default: 25, apply: 'nextQuestion', scope: 'local', help: '只影响之后打开的题目；当前这题倒计时不变。' },
      { key: 'questionTimeShort', label: '问答题时限（秒）', type: 'range', min: 10, max: 120, step: 5, default: 25, apply: 'nextQuestion', scope: 'local', help: '只影响之后打开的题目；当前这题倒计时不变。' },
      { key: 'bossHpRate', label: '词核强度（%）', type: 'range', min: 50, max: 200, step: 10, default: 100, apply: 'nextRun', scope: 'local', help: '100% 时词核血量为 25 × max(1, 题量 − 1)；越高越难击穿，下一局生效。' },
      { key: 'enemyDensity', label: '敌方飞机密度', type: 'range', min: 0, max: 12, step: 1, default: 9, apply: 'live', scope: 'local', help: '只影响之后生成的小兵，场上已有的不消失。' },
      { key: 'bulletDensity', label: '弹幕密度', type: 'range', min: 0, max: 5, step: 1, default: 3, apply: 'live', scope: 'local', help: '只影响之后的弹幕波次。' },
      { key: 'playerHP', label: '玩家生命上限', type: 'range', min: 1, max: 100, step: 1, default: 100, apply: 'live', scope: 'local', help: '提高上限补差，降低时当前生命取较小值。' },
      { key: 'dropRate', label: '掉落概率（%）', type: 'range', min: 0, max: 30, step: 1, default: 10, apply: 'live', scope: 'local', help: '只影响之后的掉落。' },
      { key: 'gameSpeed', label: '战斗速度', type: 'range', min: 0.8, max: 1.5, step: 0.05, default: 1, apply: 'live', scope: 'local', help: '只缩放敌人 / 子弹 / 背景，不缩放题目倒计时与输入。' },
      { key: 'questionCount', label: '题量', type: 'range', min: 1, max: 10, step: 1, default: 5, apply: 'nextRun', scope: 'local', help: '本局词核血量不重算，下一局词核血量按题量与「词核强度」重新生成。' }
    ],
    av: avFields(true)
  },
  hall: {
    label: '知识展厅',
    custom: [
      { key: 'practiceCount', label: '练习题量', type: 'range', min: 3, max: 10, step: 1, default: 3, apply: 'nextRun', scope: 'local', help: '每次「练习这个知识点」生成的题目数量。' },
      { key: 'jsTimeout', label: 'JS 运行超时（秒）', type: 'range', min: 1, max: 5, step: 1, default: 2, apply: 'nextRun', scope: 'local' },
      { key: 'vueTimeout', label: 'Vue 运行超时（秒）', type: 'range', min: 1, max: 5, step: 1, default: 3, apply: 'nextRun', scope: 'local' },
      { key: 'showReference', label: '练习时显示参考答案', type: 'toggle', default: false, apply: 'live', scope: 'local' },
      { key: 'gestureEnabled', label: '隔空手势', type: 'toggle', default: false, apply: 'live', scope: 'local', help: '默认关闭；开启后由本地 MediaPipe Hands 识手，青色关节点 / 橙色骨架只画在摄像头小窗里，页面上只出现准星与粒子聚焦。食指移动准星，张开手掌旋转，捏合 / 握拳选中，双手分合缩放。摄像头画面只在本机分析，不上传、不录制。' }
    ],
    av: avFields(true)
  },
  runner: {
    label: '重力跑酷',
    custom: [
      { key: 'levelTimeLimit', label: '每关时限（秒）', type: 'range', min: 0, max: 180, step: 30, default: 90, apply: 'live', scope: 'room', help: '0 表示不限时；缩短后剩余时间不低于 10 秒。' },
      { key: 'lives', label: '生命数', type: 'range', min: 1, max: 5, step: 1, default: 3, apply: 'nextLevel', scope: 'room', help: '下一关生效；提高时全员补差。' },
      { key: 'infiniteLives', label: '无限生命', type: 'toggle', default: false, apply: 'live', scope: 'room' },
      { key: 'levelsPerMatch', label: '每组关卡数', type: 'range', min: 1, max: 10, step: 1, default: 5, apply: 'nextLevel', scope: 'room', help: '超过 5 关按五套主题循环并继续加速。' },
      { key: 'skillDensity', label: '技能密度', type: 'range', min: 0, max: 3, step: 1, default: 1, apply: 'live', scope: 'room', help: '只影响之后生成的技能，全部自动触发。' },
      {
        key: 'skillTypes', label: '技能类型', type: 'multi', default: ['shield', 'slow', 'magnet'], apply: 'live', scope: 'room',
        options: [{ value: 'shield', label: '护盾' }, { value: 'slow', label: '时缓' }, { value: 'magnet', label: '磁铁' }, { value: 'star', label: '无敌星' }]
      },
      { key: 'questionTimeChoice', label: '选择题时限（秒）', type: 'range', min: 10, max: 30, step: 1, default: 20, apply: 'nextQuestion', scope: 'room' },
      { key: 'questionTimeFill', label: '填空题时限（秒）', type: 'range', min: 10, max: 30, step: 1, default: 20, apply: 'nextQuestion', scope: 'room' },
      { key: 'questionTimeShort', label: '问答题时限（秒）', type: 'range', min: 15, max: 45, step: 1, default: 30, apply: 'nextQuestion', scope: 'room' },
      {
        key: 'knowledgeGate', label: '知识门（终点答题）', type: 'toggle', default: false, apply: 'live', scope: 'room',
        help: '每关终点答 1 题，答对通过并 +50 分；答错等 5 秒重试，不扣命。'
      }
    ],
    practice: [
      {
        key: 'botCount', label: '人机对手数量', type: 'range', min: 0, max: 7, step: 1, default: 3,
        apply: 'nextRun', scope: 'local',
        help: '0 表示纯练习；人机由本机模拟，不联网。下一局生效。'
      },
      {
        key: 'botDifficulty', label: '人机难度', type: 'select', default: 'normal', apply: 'nextRun', scope: 'local',
        options: [
          { value: 'easy', label: '简单（跑得慢）' },
          { value: 'normal', label: '普通（接近真人）' },
          { value: 'hard', label: '困难（速度更快）' }
        ],
        help: '影响人机速度与终点停留时间；人机不会答题。'
      }
    ],
    av: [
      ...avFields(true)
    ]
  },
  island: {
    label: '超级AI',
    custom: [
      { key: 'enemiesEnabled', label: '敌人开关', type: 'toggle', default: true, apply: 'live', scope: 'local', help: '关闭后场上敌人立即隐藏，不再造成伤害。' },
      { key: 'enemyLimit', label: '敌人密度上限', type: 'range', min: 0, max: 8, step: 1, default: 8, apply: 'nextLevel', scope: 'local', help: '只影响之后开始的关卡，不瞬间清场或堆怪。' },
      { key: 'hazardsEnabled', label: '危险区开关', type: 'toggle', default: true, apply: 'live', scope: 'local', help: '关闭后水面 / 岩浆伤害与风场停止，平台碰撞不变。' },
      { key: 'maxHp', label: '生命上限（心）', type: 'range', min: 1, max: 5, step: 1, default: 3, apply: 'nextLevel', scope: 'local', help: '下一关生效；无限生命开启时仍显示上限。自建关卡以关卡工坊里的角色属性为准。' },
      { key: 'infiniteHp', label: '无限生命', type: 'toggle', default: false, apply: 'live', scope: 'local', help: '开启后不再扣心，仍保留失误与答题记录。' },
      { key: 'mechSpeed', label: '机关速度', type: 'range', min: 0.5, max: 2, step: 0.1, default: 1, apply: 'live', scope: 'local', help: '只缩放移动平台、齿轮与上升岩浆。' },
      { key: 'bossEnabled', label: 'Boss 战开关', type: 'toggle', default: true, apply: 'live', scope: 'local', help: '关闭后第五关 Boss 直接退场，星核之门开启。' },
      { key: 'questionTimer', label: '题目倒计时', type: 'toggle', default: true, apply: 'nextQuestion', scope: 'local', help: '关闭后答题不超时。' },
      { key: 'questionTimeChoice', label: '选择题时限（秒）', type: 'range', min: 10, max: 60, step: 5, default: 20, apply: 'nextQuestion', scope: 'local' },
      { key: 'questionTimeFill', label: '填空题时限（秒）', type: 'range', min: 10, max: 60, step: 5, default: 20, apply: 'nextQuestion', scope: 'local' },
      { key: 'questionTimeShort', label: '问答题时限（秒）', type: 'range', min: 15, max: 90, step: 5, default: 20, apply: 'nextQuestion', scope: 'local' }
    ],
    av: avFields(true)
  }
}

export function fieldsOf(module, group = 'custom') {
  return SETTINGS_SCHEMA[module]?.[group] || []
}

export function allFields(module) {
  return [...(SETTINGS_SCHEMA[module]?.custom || []), ...(SETTINGS_SCHEMA[module]?.av || [])]
}

export function defaultsOf(module) {
  const out = {}
  for (const f of allFields(module)) out[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  return out
}

export function findField(module, key) {
  return allFields(module).find((f) => f.key === key)
}

/** 校验单个值，返回 {ok, value}；越界直接拒绝，不静默截断 */
export function validateValue(field, value) {
  if (!field) return { ok: false }
  if (field.type === 'range') {
    const n = Number(value)
    if (!Number.isFinite(n) || n < field.min || n > field.max) return { ok: false }
    return { ok: true, value: n }
  }
  if (field.type === 'toggle') return { ok: true, value: !!value }
  if (field.type === 'select') {
    const hit = field.options.find((o) => String(o.value) === String(value))
    return hit ? { ok: true, value: hit.value } : { ok: false }
  }
  if (field.type === 'multi') {
    if (!Array.isArray(value)) return { ok: false }
    const allowed = field.options.map((o) => o.value)
    const clean = [...new Set(value.filter((v) => allowed.includes(v)))]
    return { ok: true, value: clean }
  }
  return { ok: false }
}

export function fieldUnit(field) {
  if (field.type !== 'range') return ''
  if (/Rate$|Volume$/.test(field.key)) return '%'
  if (/Speed$/.test(field.key)) return '×'
  if (/Time|Timeout|Limit/.test(field.key)) return '秒'
  return ''
}