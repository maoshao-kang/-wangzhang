<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ConfirmDialog from '@plane/components/ConfirmDialog.vue'
import AccountNav from '@plane/account/AccountNav.vue'
import { useBank } from '@plane/stores/questionBank.js'
import { toast } from '@plane/ui/toast.js'
import { CHARACTER_LIST, CHAR_MAP, characterArtUrl } from '../game/characters.js'
import { DEFAULT_LEVELS, normalizeLevel } from '../game/levels.js'
import { useIslandProgress, profile, saveProfile, deleteCustomLevel, exportLevelJson, importCustomLevel } from '../stores/island.js'
import { listBackgrounds } from '../stores/backgrounds.js'
import { playSfx } from '../game/sound.js'

const emit = defineEmits(['play', 'edit', 'open-settings'])

const { allQuestions } = useBank()
const { progress, customLevels, totalStars, clearedLevels, levelRecord, allLevels } = useIslandProgress()
const fileInput = ref(null)
const pendingDelete = ref(null)
const bgMap = ref({})
const nickname = ref(profile.nickname)
let objectUrls = []

const levels = computed(() => allLevels())
const builtinCount = DEFAULT_LEVELS.length
const bankCount = computed(() => allQuestions.value.length)
const character = computed(() => CHAR_MAP[profile.character] || CHARACTER_LIST[0])
const customCount = computed(() => customLevels.length)
const starMax = computed(() => levels.value.length * 3)

const homeHref = computed(() => {
  if (import.meta.env.DEV) return 'http://localhost:5173/#/'
  try {
    return new URL('../', document.baseURI).href
  } catch {
    return '/'
  }
})

function bgUrl(level) {
  return bgMap.value[level.levelId] || assetUrl(level.bgImage)
}
function assetUrl(path) {
  if (!path) return ''
  try {
    return new URL(path.replace(/^\/+/, ''), document.baseURI).href
  } catch {
    return path
  }
}
function starsOf(levelId) {
  return Math.max(0, Number(levelRecord(levelId)?.stars) || 0)
}
function recordOf(levelId) {
  return levelRecord(levelId)
}
function isCustom(level) {
  return String(level.levelId).startsWith('custom-')
}

function start(level) {
  playSfx('click')
  emit('play', normalizeLevel(level))
}
function edit(level) {
  playSfx('click')
  emit('edit', level?.levelId || '')
}
function charArt(c) {
  return characterArtUrl(c)
}
function pickCharacter(id) {
  if (profile.character === id) return
  saveProfile({ character: id })
  playSfx('coin')
}
function saveNickname() {
  saveProfile({ nickname: nickname.value })
  playSfx('click')
  toast('昵称已保存', 'success')
}
function askDelete(level) {
  pendingDelete.value = level
}
function confirmDelete() {
  const level = pendingDelete.value
  pendingDelete.value = null
  if (!level) return
  const res = deleteCustomLevel(level.levelId)
  if (res.ok) {
    toast('自建关卡已删除（自定义背景仍可在编辑器中清理）', 'success')
    refreshBackgrounds()
  } else {
    toast(res.reason || '删除失败', 'error')
  }
}
function exportCustom(level) {
  try {
    const blob = new Blob([exportLevelJson(level)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${level.levelId}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1200)
    toast('关卡 JSON 已导出', 'success')
  } catch {
    toast('导出失败', 'error')
  }
}
function triggerImport() {
  fileInput.value?.click()
}
async function onImportFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    toast('关卡 JSON 不能超过 2MB', 'warn')
    return
  }
  let text = ''
  try {
    text = await file.text()
  } catch {
    toast('文件读取失败', 'error')
    return
  }
  const res = importCustomLevel(text)
  if (!res.ok) {
    toast(res.reason || '导入失败', 'error')
    return
  }
  toast(`已导入「${res.level.levelName}」`, 'success')
  playSfx('gate')
}
async function refreshBackgrounds() {
  const rows = await listBackgrounds()
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls = []
  const next = {}
  for (const row of rows) {
    if (!row?.blob) continue
    const url = URL.createObjectURL(row.blob)
    objectUrls.push(url)
    next[row.levelId] = url
  }
  bgMap.value = next
}

onMounted(() => {
  refreshBackgrounds()
})
onBeforeUnmount(() => {
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls = []
})
</script>

<template>
  <div class="lobby deep-space">
    <header class="lobby-head">
      <a class="brand" :href="homeHref">
        <span class="brand-glyph">超</span>
        <span class="brand-text">
          <b>超级AI</b>
          <small>知识冒险岛 · SUPER AI ISLAND</small>
        </span>
      </a>
      <nav class="lobby-nav">
        <a href="#levels">关卡</a>
        <a href="#characters">角色</a>
        <a href="#workshop">工坊</a>
      </nav>
      <div class="head-actions">
        <AccountNav next="/island/" />
        <span class="bank-pill" :class="{ warn: !bankCount }">题库 {{ bankCount }}</span>
        <button class="island-btn sm ghost" type="button" @click="emit('open-settings', 'custom')">玩法规则</button>
        <button class="island-btn sm ghost" type="button" @click="emit('open-settings', 'av')">设置</button>
        <a class="island-btn sm" :href="homeHref">返回平台</a>
      </div>
    </header>

    <main class="lobby-wrap">
      <section class="hero">
        <div class="hero-copy">
          <p class="eyebrow"><span></span> MODULE D · 2.5D QUIZ ADVENTURE</p>
          <h1>把课堂知识<br />变成一场<span class="hl">横版闯关</span></h1>
          <p class="lead">
            5 张主题地图，内置知识点与自建知识球共用同一套题库。顶开书页、穿过知识门、打败错题吞噬者，
            每一道题都来自平台题库，答错自动进入错题本。
          </p>
          <div class="hero-cta">
            <button class="island-btn primary lg" type="button" @click="start(levels[0])">开始第一关 <span>→</span></button>
            <button class="island-btn lg" type="button" @click="edit('')">新建关卡</button>
            <button class="island-btn lg ghost" type="button" @click="triggerImport">导入 JSON</button>
          </div>
          <div class="hero-stats">
            <div><b>{{ clearedLevels }}</b><span>已通关</span></div>
            <div><b>{{ totalStars }}<small>/{{ starMax }}</small></b><span>收集星星</span></div>
            <div><b>{{ progress.totalRuns }}</b><span>总挑战次数</span></div>
          </div>
          <p v-if="!bankCount" class="bank-warn">
            题库还是空的：先去平台「题库工坊」导入或新建题目，否则书页无法出题。
          </p>
        </div>

        <aside class="hero-side glass">
          <p class="side-kicker">SELECT YOUR AI PARTNER</p>
          <div class="avatar-stage" :style="{ '--c': '#' + character.color.toString(16).padStart(6, '0'), '--a': '#' + character.accent.toString(16).padStart(6, '0') }">
            <div class="avatar-orbit"></div>
            <img class="avatar-figure" :src="charArt(character)" :alt="character.name" draggable="false" />
            <span class="avatar-name">{{ character.name }}</span>
            <span class="avatar-tip">10 个角色只改外观，速度与跳跃完全一致</span>
          </div>
          <p class="avatar-desc">{{ character.desc }} · {{ character.short }}</p>
          <div class="nick-row">
            <input v-model="nickname" maxlength="12" placeholder="昵称（可选）" @keydown.enter="saveNickname" />
            <button class="island-btn sm ghost" type="button" @click="saveNickname">保存</button>
          </div>
        </aside>
      </section>

      <section id="levels" class="section">
        <div class="section-head">
          <div>
            <p class="eyebrow"><span></span> 01 / FIVE ISLANDS</p>
            <h2>五座知识岛，每座都有新的机关</h2>
          </div>
          <p class="section-note">书籍提示：先答对书页方块，知识门才会打开；Boss 关需要连续答对 3 题。</p>
        </div>
        <div class="level-grid">
          <article v-for="(level, i) in levels" :key="level.levelId" class="level-card" :class="'theme-' + level.theme">
            <div class="level-cover" :style="{ backgroundImage: `url('${bgUrl(level)}')` }">
              <span class="level-index">L{{ String(i + 1).padStart(2, '0') }}</span>
              <span v-if="isCustom(level)" class="custom-tag">自建</span>
              <div class="level-cover-shade"></div>
              <div class="cover-meta">
                <span>{{ level.chapter }}</span>
                <span>难度 {{ level.difficulty }}</span>
                <span>{{ level.parTime }}s 参考</span>
              </div>
            </div>
            <div class="level-body">
              <div class="level-title-row">
                <h3>{{ level.levelName }}</h3>
                <span class="stars" :aria-label="`${starsOf(level.levelId)} 星`">
                  <i v-for="s in 3" :key="s" :class="{ on: s <= starsOf(level.levelId) }">★</i>
                </span>
              </div>
              <p class="level-sub">
                {{ (level.questionSpec?.count || 0) }} 题 · 最高 {{ recordOf(level.levelId)?.bestScore || 0 }} 分
              </p>
              <div class="level-actions">
                <button class="island-btn sm primary" type="button" @click="start(level)">进入关卡</button>
                <button class="island-btn sm ghost" type="button" @click="edit(level)">编辑</button>
                <template v-if="isCustom(level)">
                  <button class="island-btn sm ghost" type="button" @click="exportCustom(level)">导出</button>
                  <button class="island-btn sm danger" type="button" @click="askDelete(level)">删除</button>
                </template>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section id="characters" class="section">
        <div class="section-head compact">
          <div>
            <p class="eyebrow"><span></span> 02 / AI PARTNERS</p>
            <h2>选择陪你闯关的 AI 角色</h2>
          </div>
          <p class="section-note">立绘取自跑酷角色素材包，不使用任何官方 Logo 或原版素材。</p>
        </div>
        <div class="char-grid">
          <button
            v-for="c in CHARACTER_LIST"
            :key="c.id"
            type="button"
            class="char-card"
            :class="{ on: profile.character === c.id }"
            :style="{ '--c': '#' + c.color.toString(16).padStart(6, '0'), '--a': '#' + c.accent.toString(16).padStart(6, '0') }"
            @click="pickCharacter(c.id)"
          >
            <img class="char-pic" :src="charArt(c)" :alt="c.name" draggable="false" />
            <b>{{ c.name }}</b>
            <small>{{ c.short }}</small>
          </button>
        </div>
      </section>

      <section id="workshop" class="section workshop">
        <div class="workshop-card glass">
          <div>
            <p class="eyebrow"><span></span> 03 / LEVEL WORKSHOP</p>
            <h2>自己搭一座岛</h2>
            <p class="section-note">
              编辑平台、危险区、触发器、敌人与机关；支持导入 / 导出 JSON、可达性检查、本地背景上传。
              自建关卡和背景只保存在本机，不会上传服务器。
            </p>
          </div>
          <div class="workshop-actions">
            <button class="island-btn primary" type="button" @click="edit('')">新建关卡</button>
            <button class="island-btn" type="button" @click="triggerImport">导入 JSON</button>
            <button v-if="customCount" class="island-btn ghost" type="button" @click="start(customLevels[0])">继续自建关卡</button>
            <span class="workshop-count">已保存 {{ customCount }} 个自建关卡 · 自定义背景上限 10 张</span>
          </div>
        </div>
      </section>

      <footer class="lobby-foot">
        <p>超级AI · 知识冒险岛 · 题目与进度保存在浏览器本地</p>
        <p>摄像头、背景图与关卡数据均不上传；代码题在隔离沙箱中运行。</p>
      </footer>
    </main>

    <input ref="fileInput" class="hidden-file" type="file" accept="application/json,.json" @change="onImportFile" />
    <ConfirmDialog
      :open="!!pendingDelete"
      title="删除自建关卡"
      :message="`确定删除「${pendingDelete?.levelName || ''}」吗？删除后无法恢复，关卡成绩也会保留在本地记录中。`"
      confirm-text="删除"
      danger
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
  </div>
</template>

<style scoped>
.lobby { min-height: 100vh; display: flex; flex-direction: column; }
.lobby-head {
  position: sticky;
  top: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 13px clamp(16px, 3.6vw, 48px);
  border-bottom: 1px solid rgba(87, 242, 255, 0.12);
  background: rgba(5, 11, 22, 0.86);
  backdrop-filter: blur(14px);
}
.brand { display: flex; align-items: center; gap: 11px; text-decoration: none; }
.brand-glyph {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  color: #201305;
  font-weight: 800;
  font-size: 17px;
  background: linear-gradient(145deg, #ffd37a, #ff9a3d);
  box-shadow: 0 0 22px rgba(255, 184, 77, 0.35);
}
.brand-text { display: flex; flex-direction: column; line-height: 1.2; }
.brand-text b { font-size: 16px; letter-spacing: 0.12em; color: #f4fbff; }
.brand-text small { font-size: 8px; letter-spacing: 0.18em; color: #5b7892; margin-top: 4px; }
.lobby-nav { display: flex; gap: 2px; flex: 1; }
.lobby-nav a { color: #8fa8bd; text-decoration: none; font-size: 12px; padding: 6px 12px; border-radius: 7px; }
.lobby-nav a:hover { color: #dff3ff; background: rgba(87, 242, 255, 0.06); }
.head-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.bank-pill {
  font-size: 10px;
  color: #9dff6a;
  border: 1px solid rgba(157, 255, 106, 0.3);
  background: rgba(157, 255, 106, 0.05);
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}
.bank-pill.warn { color: #ffb84d; border-color: rgba(255, 184, 77, 0.35); background: rgba(255, 184, 77, 0.06); }

.lobby-wrap { width: min(1240px, 100%); margin: 0 auto; padding: 0 clamp(16px, 3.6vw, 48px) 42px; }

.hero {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  gap: clamp(24px, 5vw, 60px);
  align-items: center;
  padding: clamp(34px, 6vw, 70px) 0 clamp(26px, 4vw, 48px);
}
.eyebrow {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 0;
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.2em;
  color: #617f99;
}
.eyebrow span { width: 26px; height: 1px; background: #ffb84d; box-shadow: 0 0 8px #ffb84d; }
.hero h1 {
  margin: 14px 0 16px;
  font-size: clamp(34px, 5vw, 58px);
  line-height: 1.12;
  letter-spacing: 0.01em;
  color: #f2fbff;
}
.hero h1 .hl {
  color: #ffcf87;
  text-shadow: 0 0 30px rgba(255, 184, 77, 0.35);
}
.lead { margin: 0; max-width: 560px; font-size: 13px; line-height: 1.95; color: #91aac0; }
.hero-cta { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 24px; }
.island-btn.lg { padding: 12px 20px; font-size: 13.5px; border-radius: 11px; }
.hero-stats { display: flex; gap: 26px; margin-top: 26px; }
.hero-stats div { display: flex; flex-direction: column; }
.hero-stats b { font-family: var(--mono); font-size: 24px; color: #eaf7ff; line-height: 1; }
.hero-stats small { font-size: 11px; color: #5b7892; }
.hero-stats span { font-size: 10px; color: #6d8aa4; margin-top: 6px; letter-spacing: 0.08em; }
.bank-warn {
  margin: 18px 0 0;
  padding: 9px 12px;
  max-width: 560px;
  border-radius: 8px;
  border: 1px solid rgba(255, 184, 77, 0.3);
  background: rgba(255, 184, 77, 0.06);
  color: #ffcf87;
  font-size: 11px;
  line-height: 1.7;
}

.hero-side { padding: 20px; border-radius: 18px; }
.side-kicker { margin: 0; font-family: var(--mono); font-size: 8.5px; letter-spacing: 0.22em; color: #55708a; }
.avatar-stage {
  position: relative;
  margin: 14px 0 0;
  height: 190px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--c) 35%, transparent);
  background:
    radial-gradient(180px 120px at 50% 38%, color-mix(in srgb, var(--c) 26%, transparent), transparent 70%),
    linear-gradient(165deg, rgba(9, 24, 41, 0.9), rgba(4, 10, 20, 0.95));
  display: grid;
  place-items: center;
  overflow: hidden;
}
.avatar-orbit {
  position: absolute;
  width: 150px;
  height: 150px;
  border-radius: 50%;
  border: 1px dashed color-mix(in srgb, var(--a) 45%, transparent);
  animation: spin 18s linear infinite;
}
.avatar-orbit::before, .avatar-orbit::after {
  content: '';
  position: absolute;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--a);
  box-shadow: 0 0 12px var(--a);
}
.avatar-orbit::before { top: -4px; left: 50%; }
.avatar-orbit::after { bottom: -4px; left: 20%; }
.avatar-figure {
  position: absolute;
  bottom: 28px;
  left: 50%;
  transform: translateX(-50%);
  height: 148px;
  max-width: 82%;
  object-fit: contain;
  filter: drop-shadow(0 12px 18px rgba(0, 0, 0, 0.55));
}
.avatar-name {
  position: absolute;
  top: 10px;
  left: 12px;
  padding: 2px 8px;
  border-radius: 99px;
  border: 1px solid color-mix(in srgb, var(--a) 40%, transparent);
  background: rgba(4, 12, 20, 0.62);
  font-size: 10px;
  color: #dff3ff;
  letter-spacing: 0.06em;
}
.avatar-tip { position: absolute; bottom: 9px; font-size: 9px; color: #5b7892; letter-spacing: 0.04em; }
.avatar-desc { margin: 12px 0 0; font-size: 11.5px; color: #9fb9cd; line-height: 1.7; }
.nick-row { display: flex; gap: 7px; margin-top: 12px; }
.nick-row input {
  flex: 1;
  min-width: 0;
  background: #071523;
  border: 1px solid rgba(87, 242, 255, 0.18);
  border-radius: 8px;
  color: #dff3ff;
  padding: 7px 10px;
  font: inherit;
  font-size: 12px;
  outline: none;
}
.nick-row input:focus { border-color: rgba(87, 242, 255, 0.5); }

.section { margin-top: clamp(36px, 6vw, 70px); }
.section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-bottom: 18px; flex-wrap: wrap; }
.section-head h2 { margin: 10px 0 0; font-size: clamp(21px, 2.8vw, 30px); color: #eef9ff; letter-spacing: 0.02em; }
.section-note { margin: 0; max-width: 520px; font-size: 11px; line-height: 1.8; color: #64809a; }

.level-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 13px; }
.level-card {
  border-radius: 15px;
  overflow: hidden;
  border: 1px solid rgba(87, 242, 255, 0.16);
  background: linear-gradient(170deg, rgba(10, 25, 42, 0.94), rgba(4, 10, 20, 0.96));
  display: flex;
  flex-direction: column;
  transition: transform 0.2s, border-color 0.2s, box-shadow 0.2s;
}
.level-card:hover { transform: translateY(-4px); border-color: rgba(255, 184, 77, 0.4); box-shadow: 0 22px 44px rgba(0, 0, 0, 0.35); }
.level-cover {
  position: relative;
  height: 104px;
  background-size: cover;
  background-position: center;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 8px;
}
.level-cover-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(3, 8, 16, 0.05), rgba(3, 8, 16, 0.82)); }
.level-index {
  position: relative;
  z-index: 1;
  font-family: var(--mono);
  font-size: 9px;
  color: #eaf7ff;
  background: rgba(4, 10, 20, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 5px;
  padding: 2px 6px;
}
.custom-tag { position: relative; z-index: 1; font-size: 9px; color: #201305; background: #ffcf87; border-radius: 5px; padding: 2px 6px; font-weight: 700; }
.cover-meta { position: absolute; z-index: 1; left: 8px; right: 8px; bottom: 7px; display: flex; gap: 7px; font-size: 8.5px; color: #c8e0ef; text-shadow: 0 1px 4px #000; }
.level-body { padding: 11px 12px 12px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.level-title-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.level-title-row h3 { margin: 0; font-size: 15px; color: #f0fbff; letter-spacing: 0.02em; }
.stars i { font-style: normal; font-size: 11px; color: rgba(255, 255, 255, 0.16); }
.stars i.on { color: #ffcf87; text-shadow: 0 0 9px rgba(255, 184, 77, 0.6); }
.level-sub { margin: 0; font-size: 9.5px; color: #64809a; }
.level-actions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: auto; padding-top: 4px; }
.level-actions .island-btn { flex: 1; }

.char-grid { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 8px; }
.char-card {
  border: 1px solid rgba(87, 242, 255, 0.13);
  border-radius: 11px;
  background: rgba(8, 20, 34, 0.8);
  color: #a9c1d4;
  padding: 10px 5px 9px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  transition: border-color 0.16s, transform 0.16s, background 0.16s;
}
.char-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--c) 55%, transparent); }
.char-card.on {
  border-color: var(--a);
  background: color-mix(in srgb, var(--c) 14%, rgba(8, 20, 34, 0.9));
  box-shadow: 0 0 18px color-mix(in srgb, var(--c) 22%, transparent);
}
.char-pic {
  width: 100%;
  height: 62px;
  object-fit: contain;
  object-position: center bottom;
  filter: drop-shadow(0 6px 9px rgba(0, 0, 0, 0.5));
}
.char-card b { font-size: 10px; color: #dff3ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.char-card small { font-size: 8px; color: #5b7892; }

.workshop-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 26px;
  padding: 24px;
  border-radius: 18px;
  flex-wrap: wrap;
}
.workshop-card h2 { margin: 9px 0 7px; font-size: 24px; color: #f1fbff; }
.workshop-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; }
.workshop-count { font-size: 10px; color: #5b7892; width: 100%; text-align: right; }

.lobby-foot { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding-top: 30px; font-size: 10px; color: #4a6781; }
.hidden-file { display: none; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 1180px) {
  .level-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .char-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .lobby-nav { display: none; }
  .hero { grid-template-columns: 1fr; }
  .hero-side { max-width: 420px; }
  .level-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 620px) {
  .lobby-head { gap: 10px; }
  .brand-text small { display: none; }
  .bank-pill { display: none; }
  .head-actions .island-btn { padding: 6px 8px; font-size: 10.5px; }
  .hero-stats { gap: 18px; }
  .level-grid { grid-template-columns: 1fr; }
  .level-cover { height: 124px; }
  .char-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .char-card { padding: 8px 3px; }
  .char-card b { font-size: 9px; }
  .workshop-actions { justify-content: flex-start; }
  .workshop-count { text-align: left; }
}
</style>
