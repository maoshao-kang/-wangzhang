<script setup>
import { onMounted } from 'vue'
import { account, initAccount } from './authClient.js'
import LoginPanel from './LoginPanel.vue'

onMounted(() => {
  if (!account.ready) initAccount()
})
</script>

<template>
  <slot v-if="!account.supported" />
  <div v-else-if="!account.ready" class="auth-boot">
    <div class="boot-core"><i></i><i></i><i></i></div>
    <b>正在校验登录状态</b>
    <span>连接账号云端…</span>
  </div>
  <LoginPanel v-else-if="!account.entered" />
  <slot v-else />
</template>

<style scoped>
.auth-boot {
  position: fixed;
  inset: 0;
  z-index: 9998;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background:
    radial-gradient(700px 460px at 50% 30%, rgba(87, 242, 255, 0.13), transparent 68%),
    #030a14;
  color: #dff3ff;
}
.boot-core { position: relative; width: 78px; height: 78px; margin-bottom: 8px; }
.boot-core i {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1px solid rgba(87, 242, 255, 0.22);
  animation: bootSpin 2.4s linear infinite;
}
.boot-core i:nth-child(2) { inset: 10px; border-color: rgba(255, 184, 77, 0.36); animation-duration: 1.7s; animation-direction: reverse; }
.boot-core i:nth-child(3) { inset: 22px; border-color: rgba(157, 255, 106, 0.4); animation-duration: 1.1s; }
.boot-core::after {
  content: '◇';
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #57f2ff;
  font-size: 20px;
  text-shadow: 0 0 18px rgba(87, 242, 255, 0.65);
}
.auth-boot b { font-size: 13px; letter-spacing: 0.08em; }
.auth-boot span { font-size: 10px; letter-spacing: 0.16em; color: #55708a; }
@keyframes bootSpin { to { transform: rotate(360deg); } }
</style>