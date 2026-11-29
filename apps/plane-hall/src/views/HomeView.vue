<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppModal from '../components/AppModal.vue'
import SettingsFields from '../components/SettingsFields.vue'
import AccountNav from '../account/AccountNav.vue'
import { useBank } from '../stores/questionBank.js'
import { useProgress } from '../stores/progress.js'
import { useSettings, resetAudioVisual } from '../settings/store.js'
import { fieldsOf } from '../settings/schema.js'
import { applyAudioSettings, playSfx } from '../audio.js'
import { toast } from '../ui/toast.js'

const router = useRouter()
const offline = __OFFLINE__
const { allKnowledge, allPoints, stats } = useBank()
const { overall, wrongCount, state } = useProgress()

const settings = useSettings('plane')
const avFields = fieldsOf('plane', 'av')
const settingsOpen = ref(false)

const settingsView = {
  get values() {
    return settings.values
  }
}

const progress = computed(() => overall())
const pointTotal = computed(() => allPoints.value.length)
const moduleTotal = computed(() => allKnowledge.value.length)
const pct = computed(() => {
  if (!pointTotal.value) return 0
  return Math.round((progress.value.seenPoints / pointTotal.value) * 100)
})
const CIRC = 2 * Math.PI * 52

const cards = [
  {
    id: 'A',
    to: '/plane',
    title: '3D 飞机大战',
    en: 'DOGFIGHT',
    accent: 'cyan',
    available: true,
    desc: '把概念塞进词核，用答案击穿它。四选一、填空、简答三种题型，答错自动进错题本。',
    bullets: ['答对开火 · 答错复盘', '实时调参 · 词核 BOSS', '键位可改 · 手机可玩']
  },
  {
    id: 'B',
    to: '/hall',
    title: '3D 知识展厅',
    en: 'KNOWLEDGE HALL',
    accent: 'amber',
    available: true,
    desc: '一颗颗知识球装着不同学科的知识点。读要点、跑示例、做练习，还能自己建球、建题与题单。',
    bullets: ['知识点 / 例题 / 练习 / 代码', 'JS 与 Vue 双沙箱运行', '题库工坊 · 导入导出']
  },
  {
    id: 'C',
    to: '/runner',
    title: '重力跑酷',
    en: 'GRAVITY RUN',
    accent: 'green',
    available: !offline,
    external: 'runner',
    desc: '一键翻转重力，在霓虹隧道里奔逃。答对复活、答错扣命，2–8 人房间实时竞速。',
    bullets: ['服务端权威判定', '6 位房间号联机', '断线 30 秒可重连']
  },
  {
    id: 'E',
    to: '/island',
    title: '超级AI',
    en: 'SUPER AI ISLAND',
    accent: 'violet',
    available: !offline,
    external: 'island',
    desc: '2.5D 横版知识冒险岛。操控 10 位 AI 智能体，跳过平台、顶开书页、答穿知识门，在星核城堡挑战错题吞噬者。',
    bullets: ['5 套关卡 · 4 种题型', 'Boss 三阶段答题战', '关卡编辑器 · 自定义背景']
  },
  {
    id: 'D',
    to: '/bank',
    title: '题库工坊',
    en: 'QUESTION WORKSHOP',
    accent: 'cream',
    available: true,
    desc: '自己出题、建题单、补知识点。四类题型共用一个编辑器，改完立刻进入展厅、飞机大战与超级AI。',
    bullets: ['选择 / 填空 / 问答 / 代码', '题单范围内随机抽题', '导入导出 · 分享 · 发布']
  }
]

// 联机跑酷与超级AI 都是独立构建，需要整页跳转
const runnerHref = import.meta.env.DEV ? 'http://localhost:5174/' : new URL('runner/', document.baseURI).href
const islandHref = import.meta.env.DEV ? 'http://localhost:5175/' : new URL('island/', document.baseURI).href
const runnerCard = cards.find((c) => c.id === 'C')
const islandCard = cards.find((c) => c.id === 'E')

function go(card) {
  playSfx('click')
  if (!card.available) {
    if (offline) {
      toast(
        card.external === 'island'
          ? '离线单文件不含超级AI：运行「启动游戏.bat」或 npm start，并先执行 npm run build:island'
          : '离线单文件不含联机跑酷：运行「启动游戏.bat」或 npm start 后可进入',
        'warn',
        4600
      )
    } else {
      toast(card.external === 'island' ? '超级AI 构建产物缺失：请运行 npm run build:island' : '跑酷房间暂不可用', 'warn', 4200)
    }
    return
  }
  if (card.external === 'runner') {
    window.location.href = runnerHref
    return
  }
  if (card.external === 'island') {
    window.location.href = islandHref
    return
  }
  router.push(card.to)
}

function onAvChange(key, value) {
  if (settings.setField(key, value)) {
    applyAudioSettings(settings.values)
    playSfx('click')
  }
}

function resetAv() {
  resetAudioVisual('plane')
  applyAudioSettings(settings.values)
  playSfx('click')
  toast('音画设置已恢复默认', 'success')
}

const avgAccuracy = computed(() => Math.round(progress.value.rate * 100))
const totalQuestions = computed(() => stats.value.total)
</script>

<template>
  <div class="home">
    <header class="site-head">
      <div class="brand">
        <span class="brand-glyph">◇</span>
        <div class="brand-text">
          <b>星码实验室</b>
          <span>AI LEARNING GAME PLATFORM</span>
        </div>
      </div>
      <nav class="site-nav">
        <router-link to="/" class="active">首页</router-link>
        <router-link to="/plane">空战</router-link>
        <router-link to="/hall">展厅</router-link>
        <router-link to="/bank">工坊</router-link>
        <a href="#/runner" @click.prevent="go(runnerCard)">跑酷</a>
        <a href="#/island" @click.prevent="go(islandCard)">超级AI</a>
      </nav>
      <div class="head-actions">
        <AccountNav next="/" />
        <span class="env-tag" :class="offline ? 'off' : 'on'">{{ offline ? '离线单文件' : '在线平台' }}</span>
        <button class="btn btn-ghost btn-sm" type="button" @click="settingsOpen = true">音画设置</button>
      </div>
    </header>

    <main class="wrap">
      <section class="hero">
        <div class="hero-copy">
          <p class="eyebrow"><span class="line"></span> KNOWLEDGE · MULTI-SUBJECT · 3D PLAYGROUND</p>
          <h1>把知识，<br />装进一场<span class="hl">星际演练</span></h1>
          <div class="hero-cta">
            <button class="btn btn-primary btn-lg" type="button" @click="go(cards[0])">进入飞机大战 <span class="arrow">→</span></button>
            <button class="btn btn-ghost btn-lg" type="button" @click="go(cards[1])">逛逛知识展厅</button>
            <button class="btn btn-ghost btn-lg" type="button" @click="go(islandCard)">挑战超级AI</button>
          </div>
          <div class="hero-meta">
            <span><i class="dot cyan"></i>本地优先，进度自动保存</span>
            <span><i class="dot amber"></i>{{ moduleTotal }} 知识球 / {{ pointTotal }} 知识点</span>
            <span><i class="dot green"></i>无需注册</span>
          </div>
        </div>

        <div class="hero-visual" aria-hidden="true">
          <div class="orbit-stage">
            <div class="orbit-ring r1"></div>
            <div class="orbit-ring r2"></div>
            <div class="orbit-ring r3"></div>
            <div class="orbit-core">
              <span class="core-main">知识</span>
              <span class="core-sub">KNOWLEDGE</span>
            </div>
            <div class="orbit-node n1"><b>A</b><span>空战</span></div>
            <div class="orbit-node n2"><b>B</b><span>展厅</span></div>
            <div class="orbit-node n3"><b>C</b><span>跑酷</span></div>
            <div class="orbit-node n4"><b>E</b><span>超级AI</span></div>
            <div class="scan-sweep"></div>
          </div>
          <div class="visual-tip">SYS / QUIZ ENGINE READY</div>
        </div>
      </section>

      <section class="progress-strip glass">
        <div class="ring-wrap">
          <svg viewBox="0 0 120 120" class="ring">
            <circle cx="60" cy="60" r="52" class="ring-bg" />
            <circle
              cx="60" cy="60" r="52" class="ring-fg"
              :stroke-dasharray="CIRC"
              :stroke-dashoffset="CIRC * (1 - pct / 100)"
              transform="rotate(-90 60 60)"
            />
          </svg>
          <div class="ring-center">
            <b>{{ progress.seenPoints }}<small>/{{ pointTotal }}</small></b>
            <span>已练知识点</span>
          </div>
        </div>
        <div class="strip-stats">
          <div class="stat-cell">
            <span class="stat-k">题库总量</span>
            <b class="stat-v">{{ totalQuestions }}</b>
            <span class="stat-s">内置 {{ stats.bySource.builtin }} + 自建 {{ stats.bySource.user }}</span>
          </div>
          <div class="stat-cell">
            <span class="stat-k">累计作答</span>
            <b class="stat-v">{{ progress.attempts }}</b>
            <span class="stat-s">答对 {{ progress.correct }} 次</span>
          </div>
          <div class="stat-cell">
            <span class="stat-k">正确率</span>
            <b class="stat-v" :class="{ good: avgAccuracy >= 70 }">{{ avgAccuracy }}<small>%</small></b>
            <span class="stat-s">按题目次数统计</span>
          </div>
          <div class="stat-cell">
            <span class="stat-k">待复习错题</span>
            <b class="stat-v warn">{{ wrongCount }}</b>
            <span class="stat-s">历史最高分 {{ state.records.planeBest || 0 }}</span>
          </div>
        </div>
        <div class="strip-side">
          <p>进度保存在浏览器 localStorage，换设备请用题库工坊导出 JSON。</p>
          <button class="btn btn-ghost btn-sm" type="button" @click="go(cards[1])">去练习 →</button>
        </div>
      </section>

      <section class="modules">
        <div class="section-head">
          <div>
            <p class="eyebrow"><span class="line"></span> 01 / FIVE ENTRIES</p>
            <h2>五个入口，同一套知识内核</h2>
          </div>
          <p class="section-note">选择一种节奏：打一局、跑一程，或者安静地读一章。</p>
        </div>
        <div class="card-grid">
          <article
            v-for="card in cards"
            :key="card.id"
            class="module-card"
            :class="[card.accent, { disabled: !card.available }]"
            @click="go(card)"
          >
            <div class="card-top">
              <span class="card-id">{{ card.id }}</span>
              <span class="card-en">{{ card.en }}</span>
              <span v-if="!card.available" class="tag tag-amber">需在线服务</span>
            </div>
            <h3>{{ card.title }}</h3>
            <p class="card-desc">{{ card.desc }}</p>
            <ul class="card-list">
              <li v-for="b in card.bullets" :key="b">{{ b }}</li>
            </ul>
            <span class="card-cta">{{ card.available ? '进入 →' : '了解如何启动 →' }}</span>
          </article>
        </div>
      </section>

      <section class="loop">
        <div class="loop-item">
          <span class="loop-no">01</span>
          <h4>读一章</h4>
          <p>在展厅里挑一颗知识球，再看球上的知识点摘要与易错点，也可以直接跑示例。</p>
        </div>
        <div class="loop-arrow">→</div>
        <div class="loop-item">
          <span class="loop-no">02</span>
          <h4>练一组</h4>
          <p>每个知识点都有配套题；选择题、填空、问答与代码，一套引擎判分。</p>
        </div>
        <div class="loop-arrow">→</div>
        <div class="loop-item">
          <span class="loop-no">03</span>
          <h4>复盘错题</h4>
          <p>错题自动进本，按知识球或知识点筛选重做，答对后标记「已掌握」。</p>
        </div>
      </section>

      <footer class="home-foot">
        <div>
          <p class="foot-brand">星码实验室 <span>v1.0</span></p>
          <p class="foot-note">题目与进度仅保存在本机；代码在隔离沙箱中运行，不联网、不上传。</p>
        </div>
        <div class="foot-right">
          <button class="btn btn-ghost btn-sm" type="button" @click="settingsOpen = true">音画设置</button>
          <span>{{ offline ? 'OFFLINE BUILD' : 'ONLINE BUILD' }}</span>
        </div>
      </footer>
    </main>

    <AppModal
      :open="settingsOpen"
      title="音画设置"
      subtitle="对本机生效，立即应用；各游戏的键位在游戏内设置中调整。"
      width="sm"
      @close="settingsOpen = false"
    >
      <SettingsFields :fields="avFields" :values="settingsView.values" @change="onAvChange" />
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="resetAv">恢复默认音画</button>
        <button class="btn btn-primary" type="button" @click="settingsOpen = false">完成</button>
      </template>
    </AppModal>
  </div>
</template>

<style scoped>
.home { min-height: 100vh; display: flex; flex-direction: column; }
.site-head {
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 16px clamp(18px, 4vw, 56px);
  border-bottom: 1px solid rgba(87, 242, 255, 0.1);
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(5, 11, 22, 0.82);
  backdrop-filter: blur(14px);
}
.brand { display: flex; align-items: center; gap: 10px; }
.brand-glyph {
  width: 36px; height: 36px;
  display: grid; place-items: center;
  color: #57f2ff; font-size: 20px;
  border: 1px solid rgba(87, 242, 255, 0.4);
  border-radius: 10px;
  background: rgba(87, 242, 255, 0.06);
  box-shadow: 0 0 18px rgba(87, 242, 255, 0.18) inset;
}
.brand-text { display: flex; flex-direction: column; line-height: 1.2; }
.brand-text b { font-size: 15px; letter-spacing: 0.12em; color: #f0f9ff; }
.brand-text span { font-size: 8.5px; letter-spacing: 0.22em; color: #55708a; margin-top: 3px; }
.site-nav { display: flex; gap: 4px; margin-left: 12px; flex: 1; }
.site-nav a {
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 12.5px;
  color: #8fa8bd;
  text-decoration: none;
  transition: all 0.16s;
}
.site-nav a:hover { color: #dff3ff; background: rgba(87, 242, 255, 0.06); }
.site-nav a.active, .site-nav a.router-link-exact-active { color: #57f2ff; background: rgba(87, 242, 255, 0.09); }
.head-actions { display: flex; align-items: center; gap: 10px; }
.env-tag {
  font-size: 10px; letter-spacing: 0.1em;
  padding: 3px 9px; border-radius: 999px; border: 1px solid;
  white-space: nowrap;
}
.env-tag.on { color: #9dff6a; border-color: rgba(157, 255, 106, 0.35); background: rgba(157, 255, 106, 0.06); }
.env-tag.off { color: #ffb84d; border-color: rgba(255, 184, 77, 0.35); background: rgba(255, 184, 77, 0.06); }

.wrap { width: min(1240px, 100%); margin: 0 auto; padding: 0 clamp(18px, 4vw, 56px) 40px; }

.hero {
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: clamp(24px, 5vw, 64px);
  align-items: center;
  padding: clamp(44px, 7vw, 96px) 0 clamp(30px, 5vw, 62px);
}
.eyebrow {
  display: flex; align-items: center; gap: 10px;
  margin: 0 0 14px;
  font-size: 10px; letter-spacing: 0.24em; color: #6d8aa4;
}
.eyebrow .line { width: 26px; height: 1px; background: linear-gradient(90deg, #57f2ff, transparent); }
.hero h1 {
  margin: 0;
  font-size: clamp(34px, 5.2vw, 60px);
  line-height: 1.16;
  letter-spacing: 0.01em;
  color: #f2fbff;
  font-weight: 800;
}
.hero h1 .hl {
  color: #57f2ff;
  text-shadow: 0 0 26px rgba(87, 242, 255, 0.45);
  position: relative;
  white-space: nowrap;
}
.lead {
  margin: 20px 0 0;
  max-width: 560px;
  font-size: 14px;
  line-height: 2;
  color: #93aec4;
}
.hero-cta { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 28px; }
.arrow { margin-left: 6px; transition: transform 0.18s; }
.btn-lg:hover .arrow { transform: translateX(3px); }
.hero-meta { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 24px; font-size: 11px; color: #6d8aa4; }
.hero-meta span { display: inline-flex; align-items: center; gap: 6px; }
.dot { width: 6px; height: 6px; border-radius: 50%; }
.dot.cyan { background: #57f2ff; box-shadow: 0 0 8px #57f2ff; }
.dot.amber { background: #ffb84d; box-shadow: 0 0 8px #ffb84d; }
.dot.green { background: #9dff6a; box-shadow: 0 0 8px #9dff6a; }

.hero-visual { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.orbit-stage {
  position: relative;
  width: min(380px, 76vw);
  aspect-ratio: 1;
  display: grid;
  place-items: center;
}
.orbit-ring {
  position: absolute;
  border-radius: 50%;
  border: 1px solid rgba(87, 242, 255, 0.18);
}
.r1 { inset: 8%; border-style: dashed; animation: spin 42s linear infinite; }
.r2 { inset: 20%; border-color: rgba(255, 184, 77, 0.18); animation: spin 28s linear infinite reverse; }
.r3 { inset: 32%; border-style: dotted; border-color: rgba(157, 255, 106, 0.2); animation: spin 18s linear infinite; }
.orbit-core {
  width: 27%;
  aspect-ratio: 1;
  border-radius: 50%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  border: 1px solid rgba(87, 242, 255, 0.5);
  background: radial-gradient(circle at 35% 30%, rgba(87, 242, 255, 0.22), rgba(5, 14, 26, 0.95) 68%);
  box-shadow: 0 0 50px rgba(87, 242, 255, 0.16), 0 0 0 10px rgba(87, 242, 255, 0.03);
  position: relative;
  z-index: 2;
}
.core-main { font-family: var(--mono, monospace); font-size: clamp(20px, 4vw, 30px); color: #eafcff; letter-spacing: 0.06em; }
.core-sub { font-size: 8px; letter-spacing: 0.3em; color: #57f2ff; margin-top: 2px; }
.orbit-node {
  position: absolute;
  width: 58px; height: 58px;
  border-radius: 50%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: rgba(6, 16, 30, 0.92);
  border: 1px solid rgba(87, 242, 255, 0.35);
  box-shadow: 0 0 24px rgba(87, 242, 255, 0.12);
  z-index: 3;
}
.orbit-node b { font-family: var(--mono, monospace); font-size: 16px; color: #57f2ff; line-height: 1; }
.orbit-node span { font-size: 9px; color: #8fa8bd; margin-top: 3px; letter-spacing: 0.1em; }
.n1 { top: 6%; left: 50%; transform: translateX(-50%); }
.n2 { bottom: 16%; left: 3%; border-color: rgba(255, 184, 77, 0.4); }
.n2 b { color: #ffb84d; }
.n3 { bottom: 16%; right: 3%; border-color: rgba(157, 255, 106, 0.4); }
.n3 b { color: #9dff6a; }
.n4 { top: 30%; right: -2%; border-color: rgba(201, 164, 255, 0.42); }
.n4 b { color: #c9a4ff; }
.scan-sweep {
  position: absolute;
  inset: 8%;
  border-radius: 50%;
  background: conic-gradient(from 0deg, transparent 0deg, rgba(87, 242, 255, 0.08) 30deg, transparent 70deg);
  animation: spin 12s linear infinite;
}
.visual-tip { font-family: var(--mono, monospace); font-size: 9px; letter-spacing: 0.22em; color: #47627c; }
@keyframes spin { to { transform: rotate(360deg); } }

.glass {
  border: 1px solid rgba(87, 242, 255, 0.14);
  background: linear-gradient(155deg, rgba(11, 26, 44, 0.72), rgba(4, 11, 21, 0.66));
  border-radius: 16px;
  backdrop-filter: blur(10px);
}
.progress-strip {
  display: grid;
  grid-template-columns: 150px 1fr 220px;
  gap: 20px;
  align-items: center;
  padding: 18px 24px;
}
.ring-wrap { position: relative; width: 116px; height: 116px; justify-self: center; }
.ring { width: 100%; height: 100%; }
.ring-bg { fill: none; stroke: rgba(87, 242, 255, 0.1); stroke-width: 6; }
.ring-fg { fill: none; stroke: #57f2ff; stroke-width: 6; stroke-linecap: round; filter: drop-shadow(0 0 4px rgba(87, 242, 255, 0.6)); transition: stroke-dashoffset 0.6s ease; }
.ring-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.ring-center b { font-family: var(--mono, monospace); font-size: 21px; color: #f0fbff; }
.ring-center b small { font-size: 11px; color: #6d8aa4; }
.ring-center span { font-size: 9.5px; letter-spacing: 0.1em; color: #6d8aa4; margin-top: 3px; }
.strip-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.stat-cell { display: flex; flex-direction: column; gap: 2px; padding-left: 14px; border-left: 1px solid rgba(87, 242, 255, 0.1); }
.stat-cell:first-child { border-left: none; padding-left: 0; }
.stat-k { font-size: 10px; color: #6d8aa4; letter-spacing: 0.08em; }
.stat-v { font-family: var(--mono, monospace); font-size: 22px; color: #eaf7ff; line-height: 1.2; }
.stat-v small { font-size: 11px; color: #6d8aa4; }
.stat-v.good { color: #9dff6a; }
.stat-v.warn { color: #ffb84d; }
.stat-s { font-size: 9.5px; color: #55708a; }
.strip-side { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.strip-side p { margin: 0; font-size: 10.5px; line-height: 1.65; color: #55708a; }

.modules { padding: clamp(40px, 6vw, 76px) 0 0; }
.section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px; margin-bottom: 22px; flex-wrap: wrap; }
.section-head h2 { margin: 0; font-size: clamp(22px, 3vw, 30px); color: #eef9ff; letter-spacing: 0.02em; }
.section-note { margin: 0; font-size: 12px; color: #6d8aa4; }
.card-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
.module-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 22px;
  min-height: 270px;
  border-radius: 16px;
  border: 1px solid rgba(87, 242, 255, 0.16);
  background: linear-gradient(165deg, rgba(9, 24, 40, 0.9), rgba(4, 10, 20, 0.92));
  cursor: pointer;
  overflow: hidden;
  transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.module-card::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(520px 180px at 100% 0%, rgba(87, 242, 255, 0.09), transparent 60%);
  pointer-events: none;
  opacity: 0.7;
}
.module-card.amber { border-color: rgba(255, 184, 77, 0.18); }
.module-card.amber::before { background: radial-gradient(520px 180px at 100% 0%, rgba(255, 184, 77, 0.1), transparent 60%); }
.module-card.green { border-color: rgba(157, 255, 106, 0.18); }
.module-card.green::before { background: radial-gradient(520px 180px at 100% 0%, rgba(157, 255, 106, 0.09), transparent 60%); }
.module-card.cream { border-color: rgba(227, 205, 159, 0.2); }
.module-card.cream::before { background: radial-gradient(520px 180px at 100% 0%, rgba(227, 205, 159, 0.1), transparent 60%); }
.module-card.violet { border-color: rgba(201, 164, 255, 0.22); }
.module-card.violet::before { background: radial-gradient(520px 180px at 100% 0%, rgba(201, 164, 255, 0.12), transparent 60%); }
.module-card:hover { transform: translateY(-4px); border-color: rgba(87, 242, 255, 0.45); box-shadow: 0 22px 50px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(87, 242, 255, 0.08) inset; }
.module-card.disabled { opacity: 0.66; }
.module-card.disabled:hover { transform: translateY(-2px); }
.card-top { display: flex; align-items: center; gap: 10px; }
.card-id {
  width: 34px; height: 34px;
  display: grid; place-items: center;
  border-radius: 9px;
  border: 1px solid rgba(87, 242, 255, 0.4);
  color: #57f2ff;
  font-family: var(--mono, monospace);
  font-size: 15px;
  background: rgba(87, 242, 255, 0.06);
}
.amber .card-id { color: #ffb84d; border-color: rgba(255, 184, 77, 0.4); background: rgba(255, 184, 77, 0.06); }
.green .card-id { color: #9dff6a; border-color: rgba(157, 255, 106, 0.4); background: rgba(157, 255, 106, 0.06); }
.cream .card-id { color: #e3cd9f; border-color: rgba(227, 205, 159, 0.4); background: rgba(227, 205, 159, 0.06); }
.violet .card-id { color: #c9a4ff; border-color: rgba(201, 164, 255, 0.4); background: rgba(201, 164, 255, 0.06); }
.card-en { font-family: var(--mono, monospace); font-size: 9px; letter-spacing: 0.18em; color: #4f6b85; flex: 1; }
.module-card h3 { margin: 4px 0 0; font-size: 19px; color: #f0fbff; letter-spacing: 0.03em; }
.card-desc { margin: 0; font-size: 12px; line-height: 1.8; color: #8ca6bc; flex: 1; }
.card-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.card-list li { font-size: 10.5px; color: #6d8aa4; padding-left: 12px; position: relative; }
.card-list li::before { content: '›'; position: absolute; left: 0; color: #57f2ff; }
.card-cta { margin-top: 6px; font-size: 11.5px; color: #57f2ff; letter-spacing: 0.06em; }
.amber .card-cta { color: #ffb84d; }
.green .card-cta { color: #9dff6a; }
.cream .card-cta { color: #e3cd9f; }
.violet .card-cta { color: #c9a4ff; }

.loop {
  display: flex;
  align-items: stretch;
  gap: 12px;
  margin: clamp(34px, 5vw, 60px) 0 0;
  padding: 20px;
  border-top: 1px solid rgba(87, 242, 255, 0.08);
  border-bottom: 1px solid rgba(87, 242, 255, 0.08);
}
.loop-item { flex: 1; padding: 4px 10px; }
.loop-no { font-family: var(--mono, monospace); font-size: 10px; color: #57f2ff; letter-spacing: 0.2em; }
.loop-item h4 { margin: 6px 0; font-size: 14px; color: #dcf0fe; }
.loop-item p { margin: 0; font-size: 11px; line-height: 1.75; color: #6d8aa4; }
.loop-arrow { display: flex; align-items: center; color: #35506a; font-size: 16px; }

.home-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding-top: 30px; flex-wrap: wrap; }
.foot-brand { margin: 0; font-size: 12px; color: #c7dcec; letter-spacing: 0.08em; }
.foot-brand span { color: #47627c; font-family: var(--mono, monospace); font-size: 10px; margin-left: 6px; }
.foot-note { margin: 6px 0 0; font-size: 10px; color: #4f6b85; }
.foot-right { display: flex; align-items: center; gap: 12px; font-family: var(--mono, monospace); font-size: 9px; color: #3f5a73; letter-spacing: 0.16em; }

@media (max-width: 1180px) {
  .card-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 980px) {
  .progress-strip { grid-template-columns: 130px 1fr; }
  .strip-side { grid-column: 1 / -1; flex-direction: row; align-items: center; justify-content: space-between; }
  .module-card { min-height: 0; }
}
@media (max-width: 820px) {
  .hero { grid-template-columns: 1fr; padding-top: 30px; }
  .hero-visual { order: -1; }
  .orbit-stage { width: min(290px, 72vw); }
  .site-nav { display: none; }
  .site-head { justify-content: space-between; }
  .strip-stats { grid-template-columns: 1fr 1fr; row-gap: 14px; }
  .stat-cell:nth-child(3) { border-left: none; padding-left: 0; }
  .loop { flex-direction: column; }
  .loop-arrow { display: none; }
}
@media (max-width: 560px) {
  .progress-strip { grid-template-columns: 1fr; justify-items: center; }
  .strip-stats { width: 100%; }
  .strip-side { flex-direction: column; align-items: flex-start; }
  .hero-cta .btn { flex: 1; justify-content: center; }
  .env-tag { display: none; }
  .hero-meta { gap: 10px; }
}
</style>