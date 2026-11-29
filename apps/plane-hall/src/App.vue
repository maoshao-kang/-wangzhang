<template>
  <div class="app-shell deep-space">
    <AuthGate>
      <router-view v-slot="{ Component }">
        <Transition name="page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </router-view>
    </AuthGate>
    <ToastHost />
  </div>
</template>

<script setup>
import ToastHost from './components/ToastHost.vue'
import AuthGate from './account/AuthGate.vue'
</script>

<style>
.app-shell { min-height: 100vh; position: relative; }
.page-enter-active, .page-leave-active { transition: opacity 0.18s ease; }
.page-enter-from, .page-leave-to { opacity: 0; }
</style>