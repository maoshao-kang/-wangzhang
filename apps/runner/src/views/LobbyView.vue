<script setup>
import { computed, ref } from 'vue'
import AccountNav from '@plane/account/AccountNav.vue'
import { CHARACTER_LIST } from '../game/characters.js'
import { usePractice, difficultyLabel } from '../store/practice.js'

const props = defineProps({
  profile: { type: Object, required: true },
  connected: { type: Boolean, default: false },
  serverOnline: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  initialCode: { type: String, default: '' },
  practiceTitle: { type: String, default: '全部本机题目' },
  practiceCount: { type: Number, default: 0 }
})
const emit = defineEmits(['update-profile', 'practice', 'create', 'join', 'practice-settings', 'practice-spec'])

const practiceStore = usePractice()
const practice = practiceStore.values
const code = ref(String(props.initialCode || '').toUpperCase().slice(0, 6))
const nickname = ref(props.profile.nickname || '')
const error = ref('')

const practiceChips = computed(() => {
  const v = practice
  return [
    `回合 ${v.levelsPerMatch} 关`,
    `生命 ${v.infiniteLives ? '无限' : v.lives}`,
    v.levelTimeLimit ? `每关 ${v.levelTimeLimit}s` : '每关不限时',
    `人机 ${v.botCount} · ${difficultyLabel(v.botDifficulty)}`,
    `知识门${v.knowledgeGate ? '开' : '关'}`
  ]
})

function setBotCount(e) {
  practiceStore.setField('botCount', Number(e.target.value))
}
function setBotDifficulty(e) {
  practiceStore.setField('botDifficulty', e.target.value)
}

const chars = computed(() => CHARACTER_LIST.map((c) => ({
  ...c,
  cssColor: `#${c.color.toString(16).padStart(6, '0')}`,
  cssAccent: `#${c.accent.toString(16).padStart(6, '0')}`,
  image: `${import.meta.env.BASE_URL}${c.file}`
})))

function setCharacter(id) {
  emit('update-profile', { character: id })
}

function commitNickname() {
  emit('update-profile', { nickname: nickname.value.trim() || '玩家' })
  nickname.value = nickname.value.trim() || '玩家'
}

function cleanCode(v) {
  code.value = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
}

function doCreate() {
  error.value = ''
  commitNickname()
  if (!nickname.value.trim()) {
    error.value = '请先填昵称'
    return
  }
  emit('create', { nickname: nickname.value.trim(), character: props.profile.character })
}

function doJoin() {
  error.value = ''
  commitNickname()
  if (code.value.length !== 6) {
    error.value = '房间码是 6 位字母 / 数字'
    return
  }
  if (!nickname.value.trim()) {
    error.value = '请先填昵称'
    return
  }
  emit('join', { code: code.value, nickname: nickname.value.trim(), character: props.profile.character })
}

function startPractice() {
  commitNickname()
  emit('practice')
}
</script>

<template>
  <div class="lobby">
    <div class="rn-shell">
      <nav class="rn-nav">
        <div class="rn-brand">
          <div class="rn-brand-mark">◇</div>
          <div>
            <h1>C · 联机重力跑酷</h1>
            <p>GRAVITY RUNNER · AI LEARNING GAME PLATFORM</p>
          </div>
        </div>
        <div class="rn-nav-actions">
          <AccountNav next="/runner/" />
          <span class="rn-net" :class="connected && serverOnline ? 'on' : 'off'">
            {{ connected && serverOnline ? '联机服务在线' : '联机服务未连接' }}
          </span>
          <a class="rn-back" href="/">← 返回主站</a>
        </div>
      </nav>

      <header class="hero">
        <div>
          <p class="rn-eyebrow">MODULE C / 2.5D SIDE VIEW</p>
          <h2>一个翻转键，跑过五段知识赛道。</h2>
          <p class="hero-sub">
            上下两面跑道，中间是空的。空格翻转重力，撞到障碍就答一道题；
            答对了在检查点复活，答错了扣一条命。联机同场是个人排名，不分组队。
          </p>
          <p class="hero-homage">
            致敬 4399《宇宙酷跑3》与 G-Switch：霓虹城市、双轨翻转、旋转刺球均为教学同人重绘，机制与关卡原创，非官方、不商用。
          </p>
        </div>
        <div class="hero-stats">
          <div><b>5</b><span>默认关卡</span></div>
          <div><b>3</b><span>默认生命</span></div>
          <div><b>2–8</b><span>同房人数</span></div>
          <div><b>20Hz</b><span>快照同步</span></div>
        </div>
      </header>

      <div class="lobby-grid">
        <section class="rn-panel char-panel">
          <h3 class="rn-panel-title">① 选择角色</h3>
          <p class="rn-panel-sub">十个角色只改外观，不改数值。角色立绘来自跑酷角色素材包，教学同人，非官方，不商用。</p>
          <div class="char-grid">
            <button
              v-for="c in chars"
              :key="c.id"
              type="button"
              class="char-card"
              :class="{ on: profile.character === c.id }"
              :style="{ '--c': c.cssColor, '--a': c.cssAccent }"
              @click="setCharacter(c.id)"
            >
              <span class="char-thumb">
                <img :src="c.image" :alt="c.name" loading="lazy" />
              </span>
              <strong>{{ c.short }}</strong>
              <span class="char-desc">{{ c.desc }}</span>
            </button>
          </div>
          <div class="rn-field nick-field">
            <label>昵称（联机房间内显示，最多 12 字）</label>
            <input v-model="nickname" class="rn-input" maxlength="12" placeholder="例如：前端小队长" @blur="commitNickname" />
          </div>
          <p class="rn-hint">按键：空格 / 点击 / 触屏翻转 · O 打开单机规则 / 联机自定义 · ESC 打开设置 · 联机跑动中只读键位。</p>
        </section>

        <section class="mode-col">
          <div class="rn-panel mode-card online-card">
            <div class="rn-between rn-row">
              <h3 class="rn-panel-title">② 联机同房</h3>
              <span class="rn-chip" :class="connected && serverOnline ? 'green' : 'red'">
                {{ connected && serverOnline ? '在线' : '离线' }}
              </span>
            </div>
            <p class="rn-panel-sub">房主创建房间，把 6 位房间码投屏即可。所有分数 / 生命 / 判题由服务端结算，客户端改数值无效。</p>
            <div class="rn-field">
              <label>6 位房间码</label>
              <input
                class="rn-input code"
                :value="code"
                maxlength="6"
                inputmode="latin"
                placeholder="ABC123"
                @input="cleanCode($event.target.value)"
                @keydown.enter="doJoin"
              />
            </div>
            <div class="rn-row join-row">
              <button class="rn-btn primary rn-grow" type="button" :disabled="busy || !connected || !serverOnline" @click="doJoin">
                加入房间
              </button>
              <button class="rn-btn amber" type="button" :disabled="busy || !connected || !serverOnline" @click="doCreate">
                创建房间
              </button>
            </div>
            <p v-if="error" class="rn-error">{{ error }}</p>
            <p v-if="!connected || !serverOnline" class="rn-hint offline-hint">
              未连接到联机服务。老师端在项目根目录运行
              <code>npm start</code>（或双击 启动游戏.bat），学生打开
              <code>http://老师电脑IP:3000/runner/</code>。
            </p>
            <div class="mode-features">
              <span class="rn-chip dim">服务端判题</span>
              <span class="rn-chip dim">断线 30 秒重连</span>
              <span class="rn-chip dim">幽灵 100ms 插值</span>
              <span class="rn-chip dim">房主自定义规则</span>
            </div>
          </div>

          <div class="rn-panel mode-card practice-card">
            <div class="rn-between rn-row">
              <h3 class="rn-panel-title">单机练习 / 人机同场</h3>
              <span class="rn-chip cream">无需服务器</span>
            </div>
            <p class="rn-panel-sub">
              规则存本机 · 最多 7 名本地人机 · 答题时人机一起暂停。
            </p>
            <div class="practice-rules">
              <span v-for="c in practiceChips" :key="c">{{ c }}</span>
            </div>
            <div class="practice-spec-row">
              <span class="practice-spec-kicker">单机题单</span>
              <b class="practice-spec-title">{{ practiceTitle }}</b>
              <span class="practice-spec-count">{{ practiceCount }} 题</span>
              <button class="rn-btn sm ghost" type="button" @click="emit('practice-spec')">指定题目</button>
            </div>
            <div class="practice-actions">
              <button class="rn-btn green rn-grow" type="button" @click="startPractice">
                {{ practice.botCount ? `开始单机练习 · ${practice.botCount} 名人机 →` : '开始单机练习 →' }}
              </button>
              <button class="rn-btn ghost" type="button" @click="emit('practice-settings')">规则与题单</button>
            </div>
            <div class="practice-bot-box">
              <div class="bot-row">
                <span class="bot-label">人机对手</span>
                <input
                  class="bot-range"
                  type="range"
                  min="0"
                  max="7"
                  step="1"
                  :value="practice.botCount"
                  @input="setBotCount"
                />
                <b class="bot-count">{{ practice.botCount }} 名</b>
              </div>
              <div class="bot-row" v-if="practice.botCount > 0">
                <span class="bot-label">难度</span>
                <select class="rn-input bot-select" :value="practice.botDifficulty" @change="setBotDifficulty">
                  <option value="easy">简单（跑得慢）</option>
                  <option value="normal">普通（接近真人）</option>
                  <option value="hard">困难（速度更快）</option>
                </select>
                <span class="rn-tiny rn-muted">答题时人机会停下等你</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section class="how-strip">
        <div><span class="num">01</span><b>创建 / 加入</b><p>房主选题单，全员准备，3 秒倒计时开赛。</p></div>
        <div><span class="num">02</span><b>翻转跑酷</b><p>上下双轨、尖刺 / 激光 / 锯片 / 无人机 / 旋转刺球 / 断口。</p></div>
        <div><span class="num">03</span><b>死亡答题</b><p>答对回检查点并获得 2 秒护盾，答错扣命。</p></div>
        <div><span class="num">04</span><b>个人排名</b><p>完成关数 → 总用时 → 芯片数 → 答对数。</p></div>
      </section>

      <footer class="lobby-foot">
        <span>AI 学习游戏平台 · 模块 C</span>
        <span class="dim">本地数据只保存在浏览器 · 房间数据由老师电脑上的 Node 服务托管</span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 28px;
  align-items: end;
  margin: 8px 0 26px;
  padding: 10px 4px;
}
.hero h2 {
  margin: 8px 0 10px;
  font-size: clamp(26px, 3.4vw, 38px);
  line-height: 1.24;
  letter-spacing: 0.04em;
  background: linear-gradient(100deg, #e6fbff, #57f2ff 45%, #e3cd9f);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.hero-sub { margin: 0; max-width: 620px; color: var(--text-dim); font-size: 12.5px; line-height: 1.9; }
.hero-homage { margin: 8px 0 0; max-width: 620px; color: rgba(227, 205, 159, 0.72); font-size: 10.5px; line-height: 1.7; letter-spacing: 0.02em; }
.hero-stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.hero-stats div {
  border: 1px solid var(--line);
  background: rgba(87, 242, 255, 0.04);
  border-radius: 10px;
  padding: 9px 14px;
  min-width: 96px;
}
.hero-stats b { display: block; font-family: var(--mono); font-size: 20px; color: var(--cyan); line-height: 1.3; }
.hero-stats span { font-size: 10px; color: var(--text-dim); letter-spacing: 0.08em; }

.lobby-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(320px, 0.85fr); gap: 16px; align-items: start; }
.mode-col { display: flex; flex-direction: column; gap: 16px; }
.mode-card { padding: 20px; }
.join-row { margin-top: 2px; }
.offline-hint { margin-top: 12px; border-left: 2px solid rgba(255, 184, 77, 0.4); padding-left: 9px; }
.offline-hint code { color: var(--amber); font-size: 10px; }
.mode-features { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 14px; }

.char-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.char-card {
  appearance: none;
  border: 1px solid var(--line-soft);
  background: rgba(4, 12, 22, 0.45);
  border-radius: 12px;
  padding: 9px 6px 9px;
  color: var(--text);
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  transition: 0.16s;
  position: relative;
  overflow: hidden;
}
.char-card:hover { border-color: color-mix(in srgb, var(--c) 55%, transparent); transform: translateY(-2px); }
.char-card.on {
  border-color: var(--c);
  background: color-mix(in srgb, var(--c) 12%, transparent);
  box-shadow: 0 0 20px color-mix(in srgb, var(--c) 22%, transparent), inset 0 0 20px color-mix(in srgb, var(--c) 6%, transparent);
}
.char-thumb {
  width: 100%;
  height: 76px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  filter: drop-shadow(0 5px 10px rgba(0, 0, 0, 0.45));
}
.char-thumb img { height: 76px; max-width: 100%; object-fit: contain; }
.char-card.on .char-thumb { filter: drop-shadow(0 0 9px color-mix(in srgb, var(--c) 60%, transparent)); }
.char-card strong { font-size: 11px; font-weight: 600; letter-spacing: 0.02em; }
.char-desc { font-size: 9px; color: var(--text-dim); text-align: center; line-height: 1.45; min-height: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.nick-field { margin-top: 16px; margin-bottom: 0; }

.practice-rules { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 10px; }
.practice-rules span {
  font-size: 10px;
  color: var(--cream);
  border: 1px dashed rgba(227, 205, 159, 0.35);
  border-radius: 999px;
  padding: 3px 9px;
}
.practice-spec-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  margin: 0 0 10px;
  padding: 7px 9px;
  border: 1px solid rgba(87, 242, 255, 0.16);
  border-radius: 9px;
  background: rgba(4, 12, 22, 0.42);
}
.practice-spec-kicker { flex: none; font-size: 9.5px; letter-spacing: 0.12em; color: var(--text-dim); }
.practice-spec-title { flex: 1; min-width: 120px; font-size: 11.5px; font-weight: 600; color: var(--cyan); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.practice-spec-count { flex: none; font-family: var(--mono); font-size: 10.5px; color: var(--amber); }
.practice-spec-row .rn-btn { flex: none; }
.practice-bot-box {
  border: 1px solid rgba(87, 242, 255, 0.14);
  border-radius: 10px;
  background: rgba(4, 12, 22, 0.4);
  padding: 8px 12px;
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.bot-row { display: flex; align-items: center; gap: 9px; min-height: 24px; }
.bot-label { flex: none; width: 58px; font-size: 11px; color: var(--text-dim); }
.bot-range { flex: 1; min-width: 0; accent-color: var(--cyan); cursor: pointer; }
.bot-count { flex: none; min-width: 34px; text-align: right; font-family: var(--mono); font-size: 11.5px; color: var(--cyan); font-weight: 500; }
.bot-select { flex: 1; min-width: 0; padding: 6px 8px; font-size: 11.5px; }
.practice-actions { display: flex; gap: 8px; align-items: stretch; }
.practice-card { padding: 16px 20px 12px; }
.practice-actions .rn-btn.ghost { flex: none; }

.how-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-top: 18px;
}
.how-strip > div {
  border: 1px solid var(--line-soft);
  border-radius: 11px;
  padding: 13px 14px;
  background: rgba(4, 12, 22, 0.35);
}
.how-strip .num { display: block; font-family: var(--mono); font-size: 10px; color: var(--amber); letter-spacing: 0.1em; }
.how-strip b { display: block; font-size: 12px; margin: 2px 0 4px; }
.how-strip p { margin: 0; font-size: 10.5px; color: var(--text-dim); line-height: 1.65; }
.lobby-foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 26px;
  padding-top: 14px;
  border-top: 1px solid var(--line-soft);
  font-size: 10px;
  color: var(--text-dim);
  flex-wrap: wrap;
}
@media (max-width: 1080px) {
  .lobby-grid { grid-template-columns: 1fr; }
  .hero { grid-template-columns: 1fr; align-items: start; }
  .hero-stats { grid-template-columns: repeat(4, auto); justify-content: start; }
  .how-strip { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 720px) {
  .char-grid { grid-template-columns: repeat(4, 1fr); }
  .char-card:last-child { grid-column: span 1; }
  .hero-stats { grid-template-columns: repeat(2, 1fr); width: 100%; }
  .hero-stats div { min-width: 0; }
  .how-strip { grid-template-columns: 1fr; }
  .char-thumb, .char-thumb img { height: 58px; }
  .char-desc { display: none; }
  .lobby-foot span:last-child { display: none; }
}
</style>