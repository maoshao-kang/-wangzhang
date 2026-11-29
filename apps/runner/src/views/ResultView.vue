<script setup>
import { computed } from 'vue'
import { CHAR_MAP } from '../game/characters.js'

const props = defineProps({
  result: { type: Object, required: true },
  mode: { type: String, default: 'practice' },
  selfId: { type: String, default: '' },
  isHost: { type: Boolean, default: false },
  connected: { type: Boolean, default: true },
  busy: { type: Boolean, default: false },
  profile: { type: Object, required: true },
  wrongs: { type: Array, default: () => [] },
  roomCode: { type: String, default: '' }
})
const emit = defineEmits(['rematch', 'room', 'leave', 'replay', 'lobby'])

const isPractice = computed(() => props.mode === 'practice' || !!props.result.practice)
const results = computed(() => (Array.isArray(props.result.results) ? props.result.results : []))
const effectiveSelfId = computed(() => (isPractice.value ? (props.result.selfId || 'practice-self') : props.selfId))
const selfRow = computed(() => {
  return results.value.find((r) => r.isSelf || r.id === effectiveSelfId.value) || results.value[0] || null
})
const specTitle = computed(() => props.result.spec?.title || '混合题单')
const durationText = computed(() => {
  const ms = Number(selfRow.value?.totalTime)
  if (Number.isFinite(ms) && ms > 0) return fmtTime(ms)
  const start = Number(props.result.startedAt) || 0
  const end = Number(props.result.finishedAt) || 0
  if (!start || !end) return '—'
  return fmtTime(end - start)
})
const wrongList = computed(() => (props.wrongs || []).slice(0, 10))
const statusText = (s) => ({
  finished: '完赛',
  eliminated: '淘汰',
  dnf: 'DNF',
  unfinished: '未完赛',
  running: '进行中'
}[s] || s)
const heroTitle = computed(() => {
  if (isPractice.value) {
    if (selfRow.value?.status === 'eliminated') return '练习结束 · 生命耗尽'
    const rank = selfRow.value?.rank || 1
    const total = results.value.length
    if (total > 1 && rank === 1) return '本组第一，跑得漂亮'
    if (total > 1) return `练习完成 · 本组第 ${rank}`
    return `${props.result.levelsPerMatch || 5} 关练习完成`
  }
  const rank = selfRow.value?.rank || results.value.findIndex((r) => r.id === effectiveSelfId.value) + 1
  if (rank === 1 && selfRow.value?.status === 'finished') return '本组第一，跑得漂亮'
  return selfRow.value?.status === 'finished' ? '本组完赛' : '本组结算'
})
function isSelfRow(r) {
  return !!r?.isSelf || r?.id === effectiveSelfId.value
}

function fmtTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0.0s'
  return `${(ms / 1000).toFixed(1)}s`
}
function statusClass(s) {
  return ['finished', 'eliminated', 'dnf', 'unfinished'].includes(s) ? s : ''
}
function charColor(id) {
  const color = CHAR_MAP[id]?.color
  return Number.isFinite(color) ? `#${color.toString(16).padStart(6, '0')}` : '#57f2ff'
}
</script>

<template>
  <div class="result-page">
    <div class="result-shell">
      <header class="result-top">
        <button v-if="isPractice" class="rn-back" type="button" @click="emit('lobby')">← 返回大厅</button>
        <span v-else class="rn-back">房间 {{ roomCode }}</span>
        <div class="rn-row wrap">
          <span class="rn-chip" :class="isPractice ? 'cream' : 'green'">{{ isPractice ? '单机练习' : '联机同房' }}</span>
          <span v-if="result.customRules" class="rn-chip amber">自定义规则</span>
          <span v-if="isPractice && result.botCount" class="rn-chip cyan">{{ result.botCount }} 名人机</span>
          <span class="rn-chip dim">{{ specTitle }}</span>
        </div>
      </header>

      <section class="result-hero">
        <p class="rn-kicker">MATCH RESULT / 个人排名</p>
        <h2>{{ heroTitle }}</h2>
        <p v-if="isPractice">
          {{ result.botCount ? '人机由本机模拟，不联网；成绩只保存在本机，错题已自动加入错题本。' : '本组成绩只保存在本机；错题已自动加入错题本，可回到主站题库工坊查看。' }}
        </p>
        <p v-else>个人排名，不分队。名次依次比较：完成关数 → 总用时 → 芯片数 → 答对数。</p>
      </section>

      <section class="glass result-main">
        <div v-if="selfRow" class="result-self">
          <div class="result-rank-big">
            <span>RANK</span>
            <b>#{{ selfRow.rank || 1 }}</b>
          </div>
          <div class="result-self-name">
            <span class="result-orb" :style="{ '--c': charColor(selfRow.character) }"></span>
            <div>
              <h3>{{ selfRow.nickname }}<span v-if="isSelfRow(selfRow)" class="rn-chip cyan" style="margin-left: 8px">你</span></h3>
              <p>{{ isPractice ? '本地练习' + (result.botCount ? ` · ${result.botCount} 名人机` : '') + ' · 错题本自动记录' : statusText(selfRow.status) + ' · ' + specTitle }}</p>
            </div>
          </div>
          <div class="result-hero-score">
            <span>总分</span>
            <b>{{ selfRow.score ?? 0 }}</b>
          </div>
        </div>

        <div class="result-cards">
          <div class="result-card"><span>完成关数</span><b>{{ selfRow?.finishedLevels ?? 0 }}/{{ result.levelsPerMatch || 5 }}</b></div>
          <div class="result-card"><span>总用时</span><b>{{ durationText }}</b></div>
          <div class="result-card"><span>芯片</span><b>{{ selfRow?.chips ?? 0 }}</b></div>
          <div class="result-card"><span>答对 / 答错</span><b>{{ selfRow?.correct ?? 0 }} / {{ selfRow?.wrong ?? 0 }}</b></div>
        </div>

        <div class="result-table-wrap">
          <table class="result-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>玩家</th>
                <th>完成关数</th>
                <th>用时</th>
                <th>芯片</th>
                <th>答对</th>
                <th>答错</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in results" :key="r.id" :class="{ self: isSelfRow(r) }">
                <td><span class="result-rank">{{ r.rank || i + 1 }}</span></td>
                <td>
                  <span class="result-orb sm" :style="{ '--c': charColor(r.character) }"></span>
                  {{ r.nickname }}
                  <span v-if="isSelfRow(r)" class="rn-chip cyan" style="font-size: 9px; padding: 0 5px">你</span>
                  <span v-else-if="r.bot" class="rn-chip amber" style="font-size: 9px; padding: 0 5px">人机</span>
                  <span v-else-if="r.isHost" class="rn-chip dim" style="font-size: 9px; padding: 0 5px">房主</span>
                </td>
                <td class="mono">{{ r.finishedLevels }} / {{ result.levelsPerMatch || 5 }}</td>
                <td class="mono">{{ fmtTime(r.totalTime) }}</td>
                <td class="mono">{{ r.chips }}</td>
                <td class="mono green">{{ r.correct }}</td>
                <td class="mono red">{{ r.wrong }}</td>
                <td><span class="result-status" :class="statusClass(r.status)">{{ statusText(r.status) }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>

        <p class="result-note">
          <template v-if="isPractice">
            单机模式含代码题，代码只在本地 Worker / iframe 沙箱中执行，不联网发送。
            <template v-if="result.botCount">人机不会答题，终点知识门只停留几秒；答题、暂停与结算时人机会一起停下。</template>
          </template>
          <template v-else>所有分数、生命与判题由服务端结算；离开或断线超过 30 秒会按 DNF 记录。</template>
        </p>
      </section>

      <section class="glass result-wrong">
        <div class="rn-between rn-row">
          <h3 class="rn-panel-title">错题回看</h3>
          <span class="rn-chip dim">最近 {{ wrongList.length }} 题</span>
        </div>
        <p v-if="!wrongList.length" class="rn-small rn-muted empty-wrong">本组没有新增错题。保持住，下一组继续。</p>
        <div v-else class="wrong-list">
          <article v-for="(w, i) in wrongList" :key="w.id + '-' + i" class="wrong-item">
            <b>{{ i + 1 }}. {{ w.stem }}</b>
            <div class="wrong-line"><span class="dim">你的作答：</span>{{ w.your }}</div>
            <div class="wrong-line"><span class="dim">正确答案：</span><span class="green">{{ w.correct }}</span></div>
            <div v-if="w.explain" class="wrong-explain">{{ w.explain }}</div>
            <div v-if="w.points?.length" class="rn-tiny rn-muted">知识点：{{ w.points.join(' / ') }}</div>
          </article>
        </div>
        <p class="rn-hint">错题已写入本机错题本（最多 200 条）；主站「题库工坊」可按知识球或知识点复习。</p>
      </section>

      <footer class="result-actions">
        <template v-if="isPractice">
          <button class="rn-btn primary lg" type="button" :disabled="busy" @click="emit('replay')">再练一组</button>
          <button class="rn-btn ghost lg" type="button" @click="emit('lobby')">回到大厅</button>
        </template>
        <template v-else>
          <button v-if="isHost" class="rn-btn primary lg" type="button" :disabled="busy || !connected" @click="emit('rematch')">
            {{ busy ? '准备中…' : '再来一组' }}
          </button>
          <button class="rn-btn ghost lg" type="button" :disabled="!connected" @click="emit('room')">回到房间</button>
          <button class="rn-btn danger lg" type="button" @click="emit('leave')">离开房间</button>
        </template>
      </footer>
      <p v-if="!isPractice && !connected" class="rn-error" style="text-align: center">连接已断开，正在自动重连；重连后可继续操作。</p>
    </div>
  </div>
</template>

<style scoped>
.result-page { min-height: 100vh; padding: 18px 0 40px; }
.result-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.result-main { padding: 22px 24px; }
.result-self {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line-soft);
}
.result-rank-big {
  width: 92px;
  height: 92px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  border: 1px solid rgba(255, 184, 77, 0.4);
  background: radial-gradient(circle at 50% 20%, rgba(255, 184, 77, 0.16), rgba(8, 18, 32, 0.8));
  box-shadow: 0 0 28px rgba(255, 184, 77, 0.12) inset;
}
.result-rank-big span { font-size: 9px; letter-spacing: 0.22em; color: var(--text-dim); }
.result-rank-big b { font-family: var(--mono); font-size: 34px; color: var(--amber); line-height: 1.2; }
.result-self-name { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 200px; }
.result-self-name h3 { margin: 0; font-size: 19px; color: var(--cream); font-weight: 600; }
.result-self-name p { margin: 3px 0 0; font-size: 11.5px; color: var(--text-dim); }
.result-orb {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 28%, #ffffff88 0 8%, transparent 9%), radial-gradient(circle at 42% 30%, var(--c), color-mix(in srgb, var(--c) 30%, #050b16) 80%);
  border: 1px solid color-mix(in srgb, var(--c) 60%, transparent);
  box-shadow: 0 0 14px color-mix(in srgb, var(--c) 35%, transparent);
}
.result-orb.sm { width: 20px; height: 20px; display: inline-block; vertical-align: -4px; margin-right: 4px; }
.result-hero-score { text-align: right; margin-left: auto; }
.result-hero-score span { display: block; font-size: 10px; letter-spacing: 0.14em; color: var(--text-dim); }
.result-hero-score b { font-family: var(--mono); font-size: 32px; color: var(--cyan); line-height: 1.2; text-shadow: 0 0 18px rgba(87, 242, 255, 0.25); }
.result-table-wrap { overflow-x: auto; }
.result-note {
  margin: 14px 0 0;
  font-size: 10.5px;
  color: var(--text-dim);
  border-left: 2px solid var(--cyan-dim);
  padding-left: 9px;
  line-height: 1.8;
}
.result-wrong { margin-top: 16px; padding: 20px 24px; }
.empty-wrong { margin: 8px 0 0; }
.wrong-line { margin-top: 2px; font-size: 11.5px; }
.wrong-explain { margin-top: 4px; color: var(--text-dim); font-size: 11px; line-height: 1.7; }
.result-actions {
  display: flex;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 22px;
}
@media (max-width: 680px) {
  .result-main, .result-wrong { padding: 16px; }
  .result-rank-big { width: 72px; height: 72px; }
  .result-rank-big b { font-size: 26px; }
  .result-hero-score { margin-left: 0; width: 100%; text-align: left; }
  .result-hero-score b { font-size: 26px; }
  .result-table { font-size: 11px; }
  .result-table th, .result-table td { padding: 7px 6px; }
}
</style>