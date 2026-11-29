<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  account,
  loginAccount,
  registerAccount,
  useCloudData,
  useLocalData,
  fetchCloudData,
  collectSnapshot,
  snapshotSummary
} from './authClient.js'

const mode = ref('login')
const form = reactive({ email: '', username: '', password: '' })
const error = ref('')
const phase = ref('')
const showPassword = ref(false)
const conflict = ref(null)
const busy = computed(() => account.busy || !!phase.value)

const isLogin = computed(() => mode.value === 'login')
const canSubmit = computed(() => {
  if (busy.value || conflict.value) return false
  if (!form.email.trim() || !form.password) return false
  if (!isLogin.value && !form.username.trim()) return false
  return true
})
const localSummary = computed(() => snapshotSummary(collectSnapshot()))

function switchMode(next) {
  if (busy.value) return
  mode.value = next
  error.value = ''
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

function formatTime(ts) {
  if (!ts) return '未知时间'
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return '未知时间'
  }
}

async function beginConflict(authResult, cloudData) {
  phase.value = ''
  account.needsResolve = true
  account.entered = false
  conflict.value = {
    auth: authResult,
    local: snapshotSummary(collectSnapshot()),
    cloud: snapshotSummary(cloudData || {}),
    cloudUpdatedAt: authResult.updatedAt || 0
  }
}

async function afterLogin(result) {
  const local = collectSnapshot()
  const localHas = Object.keys(local).length > 0
  const cloudHas = !!result.hasData && !!result.data && Object.keys(result.data).length > 0
  if (cloudHas && localHas) {
    await beginConflict(result, result.data)
    return
  }
  if (cloudHas) {
    phase.value = '正在载入云端学习数据…'
    await useCloudData(result)
    window.location.reload()
    return
  }
  phase.value = '正在准备你的学习空间…'
  const pushed = await useLocalData(result)
  if (!pushed.ok) {
    phase.value = ''
    error.value = pushed.reason || '本机数据同步失败，请稍后重试'
    return
  }
  phase.value = ''
}

async function submit() {
  if (!canSubmit.value) return
  error.value = ''
  const email = form.email.trim()
  const password = form.password
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    error.value = '请输入正确的邮箱地址'
    return
  }
  if (password.length < 6) {
    error.value = '密码至少 6 位'
    return
  }
  if (!isLogin.value) {
    const username = form.username.trim()
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5.-]{2,24}$/.test(username)) {
      error.value = '用户名需为 2–24 位，支持中文、字母、数字、下划线、点和短横线'
      return
    }
    phase.value = '正在创建账号…'
    const result = await registerAccount(email, username, password)
    if (!result.ok) {
      phase.value = ''
      error.value = result.reason || '注册失败'
      return
    }
    phase.value = '正在保存本机学习数据…'
    const pushed = await useLocalData(result)
    if (!pushed.ok) {
      phase.value = ''
      error.value = pushed.reason || '账号已创建，但本机数据同步失败，请重试登录'
      return
    }
    phase.value = ''
    return
  }

  phase.value = '正在登录…'
  const result = await loginAccount(email, password)
  if (!result.ok) {
    phase.value = ''
    error.value = result.reason || '登录失败'
    return
  }
  await afterLogin(result)
}

async function chooseCloud() {
  if (!conflict.value || busy.value) return
  phase.value = '正在用云端数据替换本机…'
  await useCloudData(conflict.value.auth)
  window.location.reload()
}

async function chooseLocal() {
  if (!conflict.value || busy.value) return
  phase.value = '正在用本机数据覆盖云端…'
  const pushed = await useLocalData(conflict.value.auth)
  if (!pushed.ok) {
    phase.value = ''
    error.value = pushed.reason || '覆盖云端失败，请稍后再试'
    return
  }
  conflict.value = null
  phase.value = ''
}

onMounted(async () => {
  if (!account.user?.id || !account.needsResolve || conflict.value) return
  const cloud = await fetchCloudData()
  if (!cloud.ok) {
    error.value = cloud.reason || '读取云端数据失败'
    return
  }
  await beginConflict({
    user: account.user,
    revision: cloud.revision,
    updatedAt: cloud.updatedAt,
    data: cloud.data,
    hasData: cloud.hasData
  }, cloud.data)
})
</script>

<template>
  <div class="auth-page">
    <div class="auth-bg" aria-hidden="true">
      <i class="orb o1"></i><i class="orb o2"></i><i class="orb o3"></i>
      <div class="grid-floor"></div>
      <span
        v-for="n in 28"
        :key="n"
        class="star"
        :style="{
          left: `${(n * 37) % 100}%`,
          top: `${(n * 61) % 100}%`,
          opacity: 0.18 + (n % 5) * 0.11,
          animationDelay: `${n * -0.17}s`,
          animationDuration: `${3.2 + (n % 4) * 0.9}s`
        }"
      ></span>
    </div>

    <section class="auth-hero">
      <div class="auth-brand">
        <span class="brand-symbol">◇</span>
        <div>
          <b>星码实验室</b>
          <span>AI LEARNING GAME PLATFORM</span>
        </div>
      </div>
      <div class="hero-copy">
        <p class="hero-kicker">ACCOUNT · CLOUD SYNC · KNOWLEDGE</p>
        <h1>登录后，<br /><span>学习进度跟着你走。</span></h1>
        <p class="hero-desc">
          题库、知识点、错题、题单、游戏成绩与设置会同步到账号。
          换一台电脑或手机登录同一个邮箱，继续上次的星际演练。
        </p>
        <ul class="hero-points">
          <li><i></i>邮箱账号，注册后用户名固定</li>
          <li><i></i>云端保存学习数据，不保存摄像头画面</li>
          <li><i></i>离线单文件版仍可本机游玩</li>
        </ul>
      </div>
    </section>

    <section class="auth-card-wrap">
      <div class="auth-card">
        <div v-if="conflict" class="conflict-view">
          <div class="card-kicker">DATA MERGE</div>
          <h2>发现两份学习数据</h2>
          <p class="card-sub">这个账号已有云端数据，本机也有未同步的数据。请选择保留哪一份，另一份会先备份到本机。</p>
          <div class="merge-grid">
            <div class="merge-box cloud">
              <span>☁ 云端</span>
              <b>{{ formatTime(conflict.cloudUpdatedAt) }}</b>
              <small>{{ conflict.cloud.keys }} 项 · {{ formatBytes(conflict.cloud.bytes) }}</small>
            </div>
            <div class="merge-box local">
              <span>▣ 本机</span>
              <b>当前设备</b>
              <small>{{ conflict.local.keys }} 项 · {{ formatBytes(conflict.local.bytes) }}</small>
            </div>
          </div>
          <p v-if="error" class="auth-error">{{ error }}</p>
          <div class="merge-actions">
            <button class="auth-submit" type="button" :disabled="busy" @click="chooseCloud">
              {{ busy ? '处理中…' : '使用云端数据' }}
            </button>
            <button class="auth-ghost" type="button" :disabled="busy" @click="chooseLocal">用本机覆盖云端</button>
          </div>
          <p class="auth-note">选择云端会刷新页面并载入账号数据；选择本机后，本机数据将成为账号最新版本。</p>
        </div>

        <form v-else class="auth-form" @submit.prevent="submit">
          <div class="auth-tabs">
            <button type="button" :class="{ on: mode === 'login' }" :disabled="busy" @click="switchMode('login')">登录</button>
            <button type="button" :class="{ on: mode === 'register' }" :disabled="busy" @click="switchMode('register')">注册</button>
          </div>

          <div class="card-kicker">{{ isLogin ? 'WELCOME BACK' : 'CREATE ACCOUNT' }}</div>
          <h2>{{ isLogin ? '继续你的星际学习' : '创建你的学习账号' }}</h2>
          <p class="card-sub">{{ isLogin ? '使用邮箱和密码登录，进入后自动同步学习数据。' : '注册只需要邮箱、用户名和密码，用户名注册后不可修改。' }}</p>

          <label class="auth-field">
            <span>邮箱</span>
            <div class="input-wrap">
              <b>@</b>
              <input v-model="form.email" type="email" autocomplete="email" placeholder="you@example.com" :disabled="busy" />
            </div>
          </label>

          <label v-if="!isLogin" class="auth-field">
            <span>用户名 <em>注册后固定</em></span>
            <div class="input-wrap">
              <b>◇</b>
              <input v-model="form.username" type="text" autocomplete="username" maxlength="24" placeholder="例如：前端小队长" :disabled="busy" />
            </div>
          </label>

          <label class="auth-field">
            <span>密码</span>
            <div class="input-wrap">
              <b>✦</b>
              <input v-model="form.password" :type="showPassword ? 'text' : 'password'" :autocomplete="isLogin ? 'current-password' : 'new-password'" maxlength="72" placeholder="至少 6 位" :disabled="busy" />
              <button class="eye" type="button" :aria-label="showPassword ? '隐藏密码' : '显示密码'" @click="showPassword = !showPassword">{{ showPassword ? '◉' : '◎' }}</button>
            </div>
          </label>

          <p v-if="error" class="auth-error">{{ error }}</p>
          <p v-if="phase" class="auth-phase"><i></i>{{ phase }}</p>

          <button class="auth-submit" type="submit" :disabled="!canSubmit">
            {{ busy ? (phase || '请稍候…') : (isLogin ? '登录并进入' : '注册并进入') }}
          </button>

          <p class="auth-note">
            {{ isLogin ? '还没有账号？' : '已经有账号？' }}
            <button type="button" class="link" :disabled="busy" @click="switchMode(isLogin ? 'register' : 'login')">
              {{ isLogin ? '立即注册' : '去登录' }}
            </button>
          </p>
          <p class="auth-note privacy">账号数据仅用于同步本平台学习内容；摄像头画面只在浏览器本地处理，不会上传。</p>
        </form>
      </div>
    </section>
  </div>
</template>

<style scoped>
.auth-page {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(360px, 0.92fr);
  gap: clamp(20px, 4vw, 64px);
  align-items: center;
  padding: clamp(22px, 5vw, 70px);
  overflow: auto;
  background:
    radial-gradient(900px 540px at 12% 8%, rgba(87, 242, 255, 0.16), transparent 65%),
    radial-gradient(720px 520px at 88% 86%, rgba(255, 184, 77, 0.12), transparent 68%),
    linear-gradient(135deg, #020813 0%, #061529 52%, #030a14 100%);
  color: #eaf7ff;
}
.auth-bg { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
.orb { position: absolute; border-radius: 50%; filter: blur(2px); opacity: 0.7; }
.orb.o1 { width: 440px; height: 440px; left: -170px; top: -120px; border: 1px solid rgba(87, 242, 255, 0.22); box-shadow: inset 0 0 100px rgba(87, 242, 255, 0.06); }
.orb.o2 { width: 280px; height: 280px; right: 8%; top: 9%; border: 1px dashed rgba(255, 184, 77, 0.25); animation: spin 36s linear infinite; }
.orb.o3 { width: 160px; height: 160px; right: 25%; bottom: 8%; border: 1px solid rgba(157, 255, 106, 0.18); }
.grid-floor {
  position: absolute;
  left: -15%; right: -15%; bottom: -32%;
  height: 58%;
  background-image: linear-gradient(rgba(87, 242, 255, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(87, 242, 255, 0.08) 1px, transparent 1px);
  background-size: 46px 46px;
  transform: perspective(620px) rotateX(62deg);
  transform-origin: center top;
  mask-image: linear-gradient(to bottom, transparent, #000 34%, transparent 92%);
}
.star {
  position: absolute;
  width: 2px; height: 2px; border-radius: 50%;
  background: #fff;
  animation-name: twinkle;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}
@keyframes twinkle { 50% { opacity: 0.08; transform: scale(0.6); } }
@keyframes spin { to { transform: rotate(360deg); } }

.auth-hero { position: relative; z-index: 1; max-width: 620px; padding-left: clamp(0px, 2vw, 26px); }
.auth-brand { display: flex; align-items: center; gap: 13px; }
.brand-symbol {
  width: 48px; height: 48px; display: grid; place-items: center;
  border-radius: 14px; border: 1px solid rgba(255, 184, 77, 0.46);
  background: linear-gradient(145deg, rgba(255, 184, 77, 0.16), rgba(255, 184, 77, 0.03));
  color: #ffbf5f; font-size: 25px;
  box-shadow: 0 0 30px rgba(255, 184, 77, 0.12);
}
.auth-brand b { display: block; font-size: 17px; letter-spacing: 0.12em; }
.auth-brand span { display: block; margin-top: 4px; font-family: var(--mono, monospace); font-size: 8px; letter-spacing: 0.24em; color: #55708a; }
.hero-copy { margin-top: clamp(30px, 7vh, 74px); }
.hero-kicker { margin: 0 0 16px; font-family: var(--mono, monospace); font-size: 10px; letter-spacing: 0.26em; color: #57f2ff; }
.hero-copy h1 { margin: 0; font-size: clamp(36px, 4.8vw, 62px); line-height: 1.15; letter-spacing: -0.03em; }
.hero-copy h1 span { color: #57f2ff; text-shadow: 0 0 36px rgba(87, 242, 255, 0.28); }
.hero-desc { max-width: 520px; margin: 20px 0 0; font-size: clamp(12px, 1.1vw, 14px); line-height: 1.9; color: #8aa6bc; }
.hero-points { display: flex; flex-direction: column; gap: 10px; margin: 26px 0 0; padding: 0; list-style: none; font-size: 12px; color: #a9c3d6; }
.hero-points li { display: flex; align-items: center; gap: 9px; }
.hero-points i { width: 6px; height: 6px; border-radius: 50%; background: #9dff6a; box-shadow: 0 0 9px rgba(157, 255, 106, 0.7); flex: none; }

.auth-card-wrap { position: relative; z-index: 2; display: flex; justify-content: center; }
.auth-card {
  width: min(446px, 100%);
  padding: clamp(22px, 3.2vw, 32px);
  border: 1px solid rgba(87, 242, 255, 0.24);
  border-radius: 22px;
  background: linear-gradient(160deg, rgba(10, 26, 45, 0.96), rgba(4, 12, 23, 0.985));
  box-shadow: 0 34px 90px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.04);
  backdrop-filter: blur(18px);
}
.auth-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
  margin-bottom: 24px;
  padding: 4px;
  border-radius: 12px;
  background: rgba(3, 10, 19, 0.68);
  border: 1px solid rgba(87, 242, 255, 0.1);
}
.auth-tabs button {
  padding: 9px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #6f8aa2;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.18s;
}
.auth-tabs button.on { color: #04121c; background: linear-gradient(135deg, #57f2ff, #9adfff); font-weight: 700; box-shadow: 0 6px 22px rgba(87, 242, 255, 0.2); }
.auth-tabs button:disabled { opacity: 0.6; cursor: wait; }
.card-kicker { font-family: var(--mono, monospace); font-size: 9px; letter-spacing: 0.24em; color: #57f2ff; }
.auth-card h2 { margin: 8px 0 0; font-size: 23px; line-height: 1.35; letter-spacing: -0.02em; }
.card-sub { margin: 8px 0 20px; font-size: 11.5px; line-height: 1.75; color: #7f9ab5; }
.auth-field { display: flex; flex-direction: column; gap: 7px; margin-top: 14px; }
.auth-field > span { font-size: 11px; color: #a1b8ca; }
.auth-field em { margin-left: 5px; font-style: normal; font-size: 9.5px; color: #6d879f; }
.input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 11px;
  border: 1px solid rgba(87, 242, 255, 0.18);
  border-radius: 11px;
  background: rgba(2, 9, 17, 0.72);
  transition: border-color 0.18s, box-shadow 0.18s;
}
.input-wrap:focus-within { border-color: rgba(87, 242, 255, 0.62); box-shadow: 0 0 0 3px rgba(87, 242, 255, 0.08); }
.input-wrap b { flex: none; width: 15px; text-align: center; color: #4f8399; font-size: 12px; font-weight: 500; }
.input-wrap input { flex: 1; min-width: 0; height: 42px; border: 0; outline: none; background: transparent; color: #eaf7ff; font: inherit; font-size: 13px; }
.input-wrap input::placeholder { color: #3e5d75; }
.input-wrap input:-webkit-autofill { -webkit-text-fill-color: #eaf7ff; -webkit-box-shadow: 0 0 0 1000px #061321 inset; }
.eye { flex: none; padding: 4px; border: 0; background: transparent; color: #6d879f; font-size: 15px; cursor: pointer; }
.auth-error { margin: 14px 0 0; padding: 9px 11px; border-radius: 9px; border: 1px solid rgba(255, 62, 99, 0.35); background: rgba(255, 62, 99, 0.08); color: #ffb3c2; font-size: 11px; line-height: 1.6; }
.auth-phase { display: flex; align-items: center; gap: 8px; margin: 14px 0 0; font-size: 11px; color: #57f2ff; }
.auth-phase i { width: 12px; height: 12px; border-radius: 50%; border: 2px solid rgba(87, 242, 255, 0.2); border-top-color: #57f2ff; animation: spin 0.7s linear infinite; }
.auth-submit {
  width: 100%;
  margin-top: 20px;
  padding: 12px 16px;
  border: 0;
  border-radius: 12px;
  background: linear-gradient(135deg, #57f2ff, #8ce7ff 54%, #b8f4ff);
  color: #03101c;
  font: inherit;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.04em;
  cursor: pointer;
  box-shadow: 0 14px 38px rgba(87, 242, 255, 0.24);
  transition: transform 0.16s, box-shadow 0.16s, opacity 0.16s;
}
.auth-submit:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 18px 42px rgba(87, 242, 255, 0.3); }
.auth-submit:disabled { opacity: 0.55; cursor: wait; }
.auth-note { margin: 14px 0 0; text-align: center; font-size: 10.5px; line-height: 1.7; color: #6d879f; }
.auth-note.privacy { margin-top: 9px; color: #506b84; }
.auth-note .link { padding: 0; border: 0; background: transparent; color: #57f2ff; font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }

.conflict-view h2 { margin: 8px 0 0; font-size: 22px; }
.merge-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 18px 0 4px; }
.merge-box { display: flex; flex-direction: column; gap: 5px; padding: 13px; border: 1px solid rgba(87, 242, 255, 0.16); border-radius: 12px; background: rgba(3, 10, 19, 0.55); }
.merge-box.local { border-color: rgba(255, 184, 77, 0.24); }
.merge-box span { font-size: 10px; color: #57f2ff; letter-spacing: 0.08em; }
.merge-box.local span { color: #ffb84d; }
.merge-box b { font-size: 11px; font-weight: 600; color: #cfe6f5; }
.merge-box small { font-size: 10px; color: #6d879f; }
.merge-actions { display: grid; gap: 8px; margin-top: 16px; }
.auth-ghost { width: 100%; padding: 11px 14px; border: 1px solid rgba(255, 184, 77, 0.34); border-radius: 11px; background: transparent; color: #ffcf7d; font: inherit; font-size: 12px; cursor: pointer; }
.auth-ghost:hover { background: rgba(255, 184, 77, 0.07); }
.auth-ghost:disabled { opacity: 0.55; cursor: wait; }

@media (max-width: 900px) {
  .auth-page { grid-template-columns: 1fr; align-content: start; padding: 22px 16px 32px; }
  .auth-hero { padding: 4px 4px 0; }
  .hero-copy { margin-top: 24px; }
  .hero-copy h1 { font-size: clamp(30px, 8.5vw, 40px); }
  .hero-desc { margin-top: 12px; }
  .hero-points { display: none; }
  .auth-card-wrap { margin-top: 18px; }
  .auth-card { border-radius: 18px; }
  .orb.o2, .grid-floor { display: none; }
}
</style>