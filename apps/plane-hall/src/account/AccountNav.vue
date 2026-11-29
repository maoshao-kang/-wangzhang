<script setup>
import { computed } from 'vue'
import { account, syncNow, logoutAccount } from './authClient.js'
import { toast } from '../ui/toast.js'

const props = defineProps({
  next: { type: String, default: '/' },
  dark: { type: Boolean, default: false }
})

const loginHref = computed(() => `/#/login?next=${encodeURIComponent(props.next || '/')}`)
const label = computed(() => (account.needsResolve ? '确认同步' : '登录 / 同步'))

async function onSync() {
  const r = await syncNow()
  if (r.reload) {
    toast('已拉取云端最新数据，正在刷新…', 'success', 1800)
    window.location.reload()
    return
  }
  if (r.ok) toast(r.skipped ? '本机数据已是最新' : '已同步到账号云端', 'success', 2200)
  else toast(r.reason || '同步失败', 'warn', 3200)
}

async function onLogout() {
  await logoutAccount()
  toast('已退出账号，本机数据仍保留', 'success', 2200)
}
</script>

<template>
  <div v-if="account.supported" class="account-nav" :class="{ dark }">
    <template v-if="account.user">
      <span class="an-user" :title="`${account.user.username} · ${account.user.email || ''}`">
        <i class="an-dot" :class="{ warn: account.needsResolve, busy: account.syncing }"></i>
        {{ account.user.username }}
      </span>
      <a v-if="account.needsResolve" class="an-btn warn" :href="loginHref">数据待确认</a>
      <button v-else class="an-btn" type="button" :disabled="account.syncing" @click="onSync">
        {{ account.syncing ? '同步中…' : '同步' }}
      </button>
      <button class="an-btn ghost" type="button" @click="onLogout">退出</button>
    </template>
    <a v-else class="an-btn login" :href="loginHref">{{ account.ready ? label : '账号…' }}</a>
  </div>
</template>

<style scoped>
.account-nav { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.an-user {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 4px 8px;
  border: 1px solid rgba(87, 242, 255, 0.22);
  border-radius: 999px;
  font-size: 10.5px;
  color: #b7d5e8;
  background: rgba(4, 12, 22, 0.55);
}
.an-dot { width: 6px; height: 6px; border-radius: 50%; background: #9dff6a; box-shadow: 0 0 7px rgba(157, 255, 106, 0.7); flex: none; }
.an-dot.warn { background: #ffb84d; box-shadow: 0 0 7px rgba(255, 184, 77, 0.7); }
.an-dot.busy { background: #57f2ff; box-shadow: 0 0 7px rgba(87, 242, 255, 0.7); animation: anPulse 1s ease-in-out infinite; }
.an-btn {
  padding: 4px 9px;
  border: 1px solid rgba(87, 242, 255, 0.28);
  border-radius: 999px;
  background: rgba(87, 242, 255, 0.07);
  color: #57f2ff;
  font: inherit;
  font-size: 10.5px;
  line-height: 1.5;
  text-decoration: none;
  cursor: pointer;
}
.an-btn:hover { background: rgba(87, 242, 255, 0.13); }
.an-btn.ghost { border-color: rgba(139, 164, 184, 0.24); background: transparent; color: #8fa8bd; }
.an-btn.warn { border-color: rgba(255, 184, 77, 0.42); background: rgba(255, 184, 77, 0.08); color: #ffb84d; }
.an-btn.login { border-color: rgba(255, 184, 77, 0.38); background: rgba(255, 184, 77, 0.07); color: #ffcf7d; }
.an-btn:disabled { opacity: 0.55; cursor: wait; }
@keyframes anPulse { 50% { opacity: 0.4; } }
</style>