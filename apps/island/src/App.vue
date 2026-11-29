<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import LobbyView from './views/LobbyView.vue'
import GameView from './views/GameView.vue'
import EditorView from './views/EditorView.vue'
import SettingsDrawer from './components/SettingsDrawer.vue'
import ToastHost from '@plane/components/ToastHost.vue'
import AuthGate from '@plane/account/AuthGate.vue'
import { useSettings } from '@plane/settings/store.js'
import { useKeybindings } from '@plane/settings/keybindings.js'
import { toast } from '@plane/ui/toast.js'
import { useIslandProgress } from './stores/island.js'
import { playSfx, setAudio } from './game/sound.js'

const screen = ref('lobby')
const activeLevel = ref(null)
const gameKey = ref(0)
const editorLevelId = ref('')
const gameRef = ref(null)
const drawer = reactive({ open: false, tab: 'custom' })
let pauseForDrawer = false

const { allLevels } = useIslandProgress()
const settings = useSettings('island')
const { bindings } = useKeybindings('island')

function startGame(level) {
  if (!level) return
  activeLevel.value = level
  gameKey.value += 1
  screen.value = 'game'
}
function restartGame() {
  gameKey.value += 1
}
function backToLobby() {
  screen.value = 'lobby'
  activeLevel.value = null
}
function openEditor(levelId = '') {
  editorLevelId.value = levelId
  screen.value = 'editor'
}
function playFromEditor(level) {
  if (!level) return
  startGame(level)
}
function nextLevel() {
  const list = allLevels()
  const idx = list.findIndex((l) => l.levelId === activeLevel.value?.levelId)
  if (idx >= 0 && idx < list.length - 1) startGame(list[idx + 1])
  else {
    toast('已经是最后一关，回到大厅选一关继续', 'info')
    backToLobby()
  }
}
function openDrawer(tab = 'custom') {
  drawer.tab = tab
  drawer.open = true
  if (screen.value === 'game' && gameRef.value) {
    pauseForDrawer = !!gameRef.value.pauseForSettings()
  }
}
function closeDrawer() {
  drawer.open = false
  if (screen.value === 'game' && gameRef.value && pauseForDrawer) {
    gameRef.value.resumeFromSettings()
  }
  pauseForDrawer = false
}
function onSettingChange(key, value) {
  if (!settings.setField(key, value)) {
    toast('这个值超出范围，已忽略', 'warn')
    return
  }
  playSfx('click')
}
function resetIslandSettings() {
  settings.reset()
  playSfx('click')
  toast('玩法与音画设置已恢复默认', 'success')
}
function onGlobalKey(e) {
  if (e.key !== 'Escape') return
  if (drawer.open) {
    e.preventDefault()
    closeDrawer()
  } else if (screen.value === 'game') {
    e.preventDefault()
    openDrawer('av')
  }
}

watch(
  () => [settings.values.masterVolume, settings.values.sfxVolume],
  () => setAudio({ masterVolume: settings.values.masterVolume, sfxVolume: settings.values.sfxVolume, sound: true }),
  { immediate: true }
)

onMounted(() => window.addEventListener('keydown', onGlobalKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey))
</script>

<template>
  <AuthGate>
    <div class="island-app" :class="{ 'in-game': screen === 'game' }">
      <LobbyView
      v-if="screen === 'lobby'"
      @play="startGame"
      @edit="openEditor"
      @open-settings="openDrawer"
    />

    <GameView
      v-else-if="screen === 'game' && activeLevel"
      ref="gameRef"
      :key="gameKey"
      :level="activeLevel"
      :settings="settings.values"
      :bindings="bindings"
      @exit="backToLobby"
      @restart="restartGame"
      @next="nextLevel"
      @open-settings="openDrawer"
      @edit="openEditor"
    />

    <EditorView
      v-else-if="screen === 'editor'"
      :initial-level-id="editorLevelId"
      :key="editorLevelId || 'new'"
      @exit="screen = 'lobby'"
      @play="playFromEditor"
    />

    <SettingsDrawer
      :open="drawer.open"
      :tab="drawer.tab"
      :values="settings.values"
      :game-active="screen === 'game'"
      @close="closeDrawer"
      @change="onSettingChange"
      @reset="resetIslandSettings"
    />

    <ToastHost />
    </div>
  </AuthGate>
</template>
