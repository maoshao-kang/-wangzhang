<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { CHARACTER_LIST, CHAR_MAP } from '../game/characters.js'

const props = defineProps({
  room: { type: Object, required: true },
  selfId: { type: String, default: '' },
  connected: { type: Boolean, default: true },
  busy: { type: Boolean, default: false }
})
const emit = defineEmits(['ready', 'start', 'leave', 'open-drawer', 'copy'])

const nowTick = ref(Date.now())
const timer = setInterval(() => (nowTick.value = Date.now()), 250)
onBeforeUnmount(() => clearInterval(timer))

const self = computed(() => props.room?.players?.find((p) => p.id === props.selfId) || null)
const isHost = computed(() => props.room?.hostId === props.selfId)
const onlinePlayers = computed(() => (props.room?.players || []).filter((p) => p.connected))
const readyCount = computed(() => onlinePlayers.value.filter((p) => p.ready).length)
const canStart = computed(() => {
  if (!isHost.value || !props.connected) return false
  if (props.room.state === 'countdown') return false
  if (onlinePlayers.value.length < 2) return false
  if (props.room.state === 'lobby' && !onlinePlayers.value.every((p) => p.ready)) return false
  return true
})
const startHint = computed(() => {
  if (props.room.state === 'countdown') return '倒计时中…'
  if (onlinePlayers.value.length < 2) return '至少 2 名在线玩家才能开赛（可开两个浏览器页签测试）'
  if (props.room.state === 'lobby' && !onlinePlayers.value.every((p) => p.ready)) return `还有 ${onlinePlayers.value.length - readyCount.value} 人未准备`
  if (!isHost.value) return '等待房主开始'
  if (props.room.state === 'finished') return '上一局已结算，房主可直接再开一组'
  return '人数与准备状态已就绪'
})
const countdownLeft = computed(() => {
  if (props.room.state !== 'countdown') return 0
  return Math.max(0, Math.ceil((props.room.countdownEndsAt - nowTick.value) / 1000))
})
const seats = computed(() => {
  const list = [...props.room.players]
  const empty = Math.max(0, 8 - list.length)
  return { list, empty }
})
const rules = computed(() => {
  const c = props.room.config || {}
  return [
    { k: '关卡', v: `${c.levelsPerMatch || 5} 关` },
    { k: '生命', v: c.infiniteLives ? '无限' : `${c.lives} 条` },
    { k: '每关时限', v: c.levelTimeLimit ? `${c.levelTimeLimit}s` : '不限时' },
    { k: '答题时限', v: `${c.questionTimeChoice || 20}s` },
    { k: '终点知识门', v: c.knowledgeGate ? '开' : '关' }
  ]
})
const readySelf = computed(() => !!self.value?.ready)
const inviteLink = computed(() => `${window.location.origin}/runner/?room=${props.room.code}`)

function charOf(id) {
  return CHAR_MAP[id] || CHARACTER_LIST[0]
}
function colorOf(id) {
  return '#' + charOf(id).color.toString(16).padStart(6, '0')
}
function copy(text) {
  emit('copy', text)
}
async function copyCode() {
  emit('copy', props.room.code)
}
</script>

<template>
  <div class="rv-shell">
    <header class="rv-head">
      <a class="rn-back" href="/">← 平台首页</a>
      <div class="rv-title">
        <span class="rv-dot"></span>
        <h1>联机房间</h1>
        <span class="rn-chip" :class="connected ? 'green' : 'red'">{{ connected ? '已连接' : '连接断开' }}</span>
      </div>
      <div class="rn-row">
        <button class="rn-btn sm ghost" type="button" @click="emit('open-drawer', 'settings')">设置</button>
        <button class="rn-btn sm danger" type="button" @click="emit('leave')">离开房间</button>
      </div>
    </header>

    <main class="rv-main">
      <section class="glass rv-code-card">
        <div>
          <p class="rn-kicker">房间码 · 6 位</p>
          <div class="rv-code">{{ room.code }}</div>
          <p class="rn-tiny rn-muted">把房间码或邀请链接发给同学；刷新页面会凭 token 自动重连（30 秒内有效）。</p>
        </div>
        <div class="rv-code-actions">
          <button class="rn-btn sm primary" type="button" @click="copyCode">复制房间码</button>
          <button class="rn-btn sm ghost" type="button" @click="copy(inviteLink)">复制邀请链接</button>
          <span class="rn-chip" :class="room.customRules ? 'amber' : 'dim'">{{ room.customRules ? '自定义规则' : '默认规则' }}</span>
        </div>
      </section>

      <div class="rv-grid">
        <section class="glass rv-players">
          <div class="rv-sec-head">
            <h2>玩家 <span class="rn-muted">{{ room.players.length }}/8</span></h2>
            <span class="rn-tiny rn-muted">个人排名，不分队 · 同关同屏但互不碰撞</span>
          </div>
          <div class="rv-seat-grid">
            <article
              v-for="p in seats.list"
              :key="p.id"
              class="rv-seat glass"
              :class="{ me: p.id === selfId, off: !p.connected, ready: p.ready }"
            >
              <span class="rv-orb" :style="{ '--c': colorOf(p.character) }"></span>
              <div class="rv-seat-main">
                <div class="rv-seat-name">
                  {{ p.nickname }}
                  <span v-if="p.id === room.hostId" class="rv-crown" title="房主">房主</span>
                  <span v-if="p.id === selfId" class="rn-chip cyan" style="font-size: 9px; padding: 0 5px">你</span>
                </div>
                <div class="rn-tiny rn-muted">{{ charOf(p.character).short }}{{ p.connected ? '' : ' · 掉线中' }}</div>
              </div>
              <span class="rn-chip" :class="!p.connected ? 'dim' : p.ready ? 'green' : 'dim'">
                {{ !p.connected ? '离线' : p.ready ? '已准备' : '未准备' }}
              </span>
            </article>
            <div v-for="n in seats.empty" :key="'e' + n" class="rv-seat glass empty">
              <span class="rv-orb empty"></span>
              <span class="rn-tiny rn-muted">空位 · 等同学加入</span>
            </div>
          </div>
        </section>

        <aside class="rv-side">
          <section class="glass rv-side-card">
            <h2>本局规则</h2>
            <div class="rv-rule-list">
              <div v-for="r in rules" :key="r.k"><span>{{ r.k }}</span><b>{{ r.v }}</b></div>
            </div>
            <div class="rv-spec">
              <p class="rn-kicker">题单</p>
              <p class="rv-spec-title">{{ room.spec?.title || '—' }}</p>
              <p class="rn-tiny rn-muted">
                可答 {{ room.spec?.count || 0 }} 题 · 代码题剔除 {{ room.spec?.removedCode || 0 }} 道
              </p>
              <p class="rn-tiny rn-muted">同一题池每名玩家独立乱序；服务端判分，发题不含答案。</p>
            </div>
            <button class="rn-btn sm ghost wfull" type="button" @click="emit('open-drawer', 'custom')">
              {{ isHost ? '自定义房间规则' : '查看房间规则' }}
            </button>
          </section>

          <section class="glass rv-side-card rv-how">
            <h2>怎么玩</h2>
            <ol>
              <li>一键翻转重力，躲开上下两轨的尖刺 / 激光 / 锯片 / 无人机 / 断桥。</li>
              <li>接芯片 +10 分、答题答对 +50 分，终点知识门再 +50。</li>
              <li>3 条命，死亡立刻答 1 题；答对原地复活并给 2 秒护盾。</li>
              <li>5 关按完成数 → 总用时 → 芯片 → 答对题数排名。</li>
            </ol>
          </section>
        </aside>
      </div>
    </main>

    <footer class="rv-foot glass">
      <div class="rv-foot-info">
        <span class="rn-chip" :class="onlinePlayers.length >= 2 ? 'green' : 'amber'">在线 {{ onlinePlayers.length }} 人</span>
        <span class="rn-chip dim">已准备 {{ readyCount }}/{{ onlinePlayers.length }}</span>
        <span class="rn-tiny rn-muted">{{ startHint }}</span>
      </div>
      <div class="rn-row">
        <button
          v-if="room.state !== 'finished'"
          class="rn-btn ghost"
          type="button"
          :disabled="busy"
          @click="emit('ready', !readySelf)"
        >{{ readySelf ? '取消准备' : '我已准备' }}</button>
        <button
          v-if="isHost"
          class="rn-btn primary lg"
          type="button"
          :disabled="!canStart || busy"
          @click="emit('start')"
        >开始比赛</button>
        <span v-else class="rn-chip dim">等待房主开始</span>
      </div>
    </footer>

    <div v-if="room.state === 'countdown'" class="rv-countdown">
      <div class="rv-cd-card glass">
        <p class="rn-kicker">全员就位 · 比赛即将开始</p>
        <div class="rv-cd-num">{{ countdownLeft || 3 }}</div>
        <p class="rn-tiny rn-muted">联机模式不暂停全场，死亡答题时其他人继续跑。</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rv-shell { min-height: 100vh; display: flex; flex-direction: column; max-width: 1360px; margin: 0 auto; padding: 18px clamp(12px, 3vw, 28px) 24px; gap: 14px; }
.rv-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; justify-content: space-between; }
.rv-title { display: flex; align-items: center; gap: 10px; }
.rv-title h1 { font-size: 18px; margin: 0; letter-spacing: 0.04em; }
.rv-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--cyan); box-shadow: 0 0 10px var(--cyan); }
.rv-main { display: flex; flex-direction: column; gap: 14px; flex: 1; }
.rv-code-card { display: flex; justify-content: space-between; align-items: center; gap: 18px; padding: 16px 20px; flex-wrap: wrap; }
.rv-code { font-family: var(--mono); font-size: clamp(30px, 4vw, 44px); letter-spacing: 0.28em; color: var(--cyan); text-shadow: 0 0 24px rgba(87, 242, 255, 0.45); line-height: 1.1; }
.rv-code-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rv-grid { display: grid; grid-template-columns: 1fr 330px; gap: 14px; align-items: start; }
.rv-players { padding: 18px; }
.rv-sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.rv-sec-head h2 { margin: 0; font-size: 15px; }
.rv-seat-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.rv-seat { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--glass-b); transition: border-color 0.2s; }
.rv-seat.me { border-color: rgba(87, 242, 255, 0.5); background: rgba(87, 242, 255, 0.05); }
.rv-seat.off { opacity: 0.55; }
.rv-seat.empty { border-style: dashed; opacity: 0.5; }
.rv-seat-main { flex: 1; min-width: 0; }
.rv-seat-name { font-size: 13px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; overflow: hidden; }
.rv-crown { font-size: 9.5px; color: #ffb84d; border: 1px solid rgba(255, 184, 77, 0.45); border-radius: 4px; padding: 0 5px; }
.rv-orb { width: 34px; height: 34px; border-radius: 50%; flex: none; background: radial-gradient(circle at 34% 30%, #fff, var(--c) 40%, rgba(6, 19, 31, 0.9) 100%); box-shadow: 0 0 14px color-mix(in srgb, var(--c) 55%, transparent); }
.rv-orb.empty { background: rgba(255, 255, 255, 0.06); box-shadow: none; }
.rv-side { display: flex; flex-direction: column; gap: 14px; }
.rv-side-card { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.rv-side-card h2 { margin: 0; font-size: 14px; }
.rv-rule-list { display: flex; flex-direction: column; gap: 6px; }
.rv-rule-list div { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); }
.rv-rule-list b { color: #dff3ff; font-weight: 600; }
.rv-spec { border-top: 1px dashed var(--glass-b); padding-top: 10px; }
.rv-spec p { margin: 4px 0; }
.rv-spec-title { font-size: 13px; color: var(--amber); }
.rv-how ol { margin: 0; padding-left: 18px; font-size: 11.5px; line-height: 1.85; color: var(--muted); }
.wfull { width: 100%; }
.rv-foot { position: sticky; bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 16px; flex-wrap: wrap; }
.rv-foot-info { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rv-countdown { position: fixed; inset: 0; display: grid; place-items: center; background: rgba(3, 9, 18, 0.72); backdrop-filter: blur(4px); z-index: 60; }
.rv-cd-card { padding: 28px 44px; text-align: center; }
.rv-cd-num { font-family: var(--mono); font-size: 84px; color: var(--cyan); text-shadow: 0 0 40px rgba(87, 242, 255, 0.6); line-height: 1.05; animation: cdPulse 1s infinite; }
@keyframes cdPulse { 50% { transform: scale(1.08); } }
@media (max-width: 960px) {
  .rv-grid { grid-template-columns: 1fr; }
  .rv-side { order: -1; }
  .rv-side-card.rv-how { display: none; }
}
@media (max-width: 640px) {
  .rv-seat-grid { grid-template-columns: 1fr; }
  .rv-head .rn-row { width: 100%; justify-content: flex-end; }
  .rv-code { letter-spacing: 0.16em; }
  .rv-code-card { padding: 14px; }
  .rv-foot { position: static; flex-direction: column; align-items: stretch; }
  .rv-foot .rn-row { display: flex; gap: 8px; }
  .rv-foot .rn-btn { flex: 1; }
}
</style>