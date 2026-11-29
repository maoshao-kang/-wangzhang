<script setup>
import { computed, ref, watch } from 'vue'
import SettingsFields from '@plane/components/SettingsFields.vue'
import KeybindingsPanel from '@plane/components/KeybindingsPanel.vue'
import { fieldsOf } from '@plane/settings/schema.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  tab: { type: String, default: 'custom' },
  values: { type: Object, default: () => ({}) },
  gameActive: { type: Boolean, default: false }
})
const emit = defineEmits(['close', 'change', 'reset'])

const activeTab = ref(props.tab)
watch(() => props.tab, (v) => { activeTab.value = v })
const customFields = fieldsOf('island', 'custom')
const avFields = fieldsOf('island', 'av')
const tabs = [
  { key: 'custom', label: '玩法规则' },
  { key: 'av', label: '音画' },
  { key: 'keys', label: '键位' }
]
const title = computed(() => tabs.find((t) => t.key === activeTab.value)?.label || '设置')
</script>

<template>
  <Teleport to="body">
    <Transition name="drw">
      <div v-if="open" class="drw-layer">
        <div class="drw-backdrop" @click="emit('close')"></div>
        <aside class="drw-panel" role="dialog" aria-modal="true" :aria-label="title">
          <header class="drw-head">
            <div>
              <p class="drw-kicker">SUPER AI · LIVE CONFIG</p>
              <h2>{{ title }}</h2>
              <p class="drw-sub">即时生效项会直接作用在当前关卡；标注“下一关”的规则在下次开始时读取。</p>
            </div>
            <button class="drw-close" type="button" aria-label="关闭设置" @click="emit('close')">✕</button>
          </header>

          <nav class="drw-tabs">
            <button
              v-for="t in tabs"
              :key="t.key"
              type="button"
              class="drw-tab"
              :class="{ on: activeTab === t.key }"
              @click="activeTab = t.key"
            >{{ t.label }}</button>
          </nav>

          <div class="drw-body island-scroll">
            <SettingsFields
              v-if="activeTab === 'custom'"
              :fields="customFields"
              :values="values"
              @change="(k, v) => emit('change', k, v)"
            />
            <SettingsFields
              v-else-if="activeTab === 'av'"
              :fields="avFields"
              :values="values"
              @change="(k, v) => emit('change', k, v)"
            />
            <KeybindingsPanel v-else game="island" :locked="false" />
          </div>

          <footer class="drw-foot">
            <button class="island-btn sm ghost" type="button" @click="emit('reset')">恢复默认玩法</button>
            <span class="drw-note">Esc 关闭 · 自定义规则不写入题库</span>
            <button class="island-btn sm primary" type="button" @click="emit('close')">完成</button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drw-layer { position: fixed; inset: 0; z-index: 1250; pointer-events: none; }
.drw-backdrop {
  position: absolute;
  inset: 0;
  pointer-events: auto;
  background: rgba(2, 8, 16, 0.45);
  backdrop-filter: blur(3px);
}
.drw-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(390px, 94vw);
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  background: linear-gradient(180deg, rgba(9, 24, 41, 0.985), rgba(4, 11, 21, 0.995));
  border-left: 1px solid rgba(87, 242, 255, 0.24);
  box-shadow: -24px 0 70px rgba(0, 0, 0, 0.55);
}
.drw-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 18px 18px 10px;
  border-bottom: 1px solid rgba(87, 242, 255, 0.1);
}
.drw-kicker { margin: 0 0 4px; font-family: var(--mono); font-size: 9px; letter-spacing: 0.2em; color: #55708a; }
.drw-head h2 { margin: 0; font-size: 17px; letter-spacing: 0.04em; color: #eaf7ff; }
.drw-sub { margin: 6px 0 0; font-size: 10.5px; line-height: 1.65; color: #64809a; max-width: 300px; }
.drw-close {
  border: 1px solid rgba(87, 242, 255, 0.22);
  background: rgba(87, 242, 255, 0.06);
  color: #bdefff;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  cursor: pointer;
  flex: none;
}
.drw-tabs { display: flex; gap: 6px; padding: 10px 18px 0; }
.drw-tab {
  flex: 1;
  padding: 7px 8px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.16);
  background: transparent;
  color: #7f9ab5;
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.drw-tab.on { color: #06131f; background: #57f2ff; border-color: #57f2ff; font-weight: 700; }
.drw-body { flex: 1; overflow: auto; padding: 4px 18px 16px; }
.drw-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px max(12px, env(safe-area-inset-bottom));
  border-top: 1px solid rgba(87, 242, 255, 0.1);
  background: rgba(3, 9, 18, 0.6);
}
.drw-note { flex: 1; font-size: 9.5px; color: #4f6b85; line-height: 1.5; }
.drw-enter-active, .drw-leave-active { transition: opacity 0.2s ease; }
.drw-enter-active .drw-panel, .drw-leave-active .drw-panel { transition: transform 0.24s ease; }
.drw-enter-from, .drw-leave-to { opacity: 0; }
.drw-enter-from .drw-panel, .drw-leave-to .drw-panel { transform: translateX(100%); }
@media (max-width: 520px) {
  .drw-panel { width: 100vw; border-left: none; }
  .drw-head { padding-top: max(18px, env(safe-area-inset-top)); }
}
</style>
