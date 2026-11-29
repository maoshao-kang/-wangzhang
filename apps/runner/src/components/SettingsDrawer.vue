<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { fieldsOf } from '@plane/settings/schema.js'
import { useSettings, resetAudioVisual } from '@plane/settings/store.js'
import { toast } from '@plane/ui/toast.js'
import SettingsFields from '@plane/components/SettingsFields.vue'
import KeybindingsPanel from '@plane/components/KeybindingsPanel.vue'
import QuizBuilder from '@plane/components/QuizBuilder.vue'
import { usePractice, difficultyLabel } from '../store/practice.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  tab: { type: String, default: 'settings' },
  online: { type: Boolean, default: false },
  running: { type: Boolean, default: false },
  room: { type: Object, default: null },
  selfId: { type: String, default: '' },
  socket: { type: Object, default: null },
  specLibrary: { type: Object, default: () => ({ presets: [], specs: [] }) },
  practiceSpec: { type: Object, default: null },
  practiceQuestions: { type: Array, default: () => [] },
  practiceModules: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'update:practice-spec', 'reset-practice-spec'])

const settings = useSettings('runner')
const practice = usePractice()
const activeTab = ref(props.tab === 'custom' ? 'custom' : 'settings')
const busy = ref(false)
const specChoice = ref('')

const roomFields = computed(() => fieldsOf('runner', 'custom').filter((f) => f.scope === 'room'))
const botFields = computed(() => fieldsOf('runner', 'practice'))
const avFields = computed(() => fieldsOf('runner', 'av'))
const isHost = computed(() => !!props.room && props.room.hostId === props.selfId)
const roomConfig = computed(() => props.room?.config || {})
const customTitle = computed(() => {
  if (activeTab.value !== 'custom') return '设置'
  return props.online ? '自定义房间规则' : '单机规则 · 题单 · 人机'
})

const draft = reactive({})
watch(
  () => [props.open, roomConfig.value, props.room?.version],
  () => syncDraft(),
  { deep: true, immediate: true }
)
watch(
  () => props.tab,
  (v) => {
    if (v === 'custom') activeTab.value = 'custom'
    else if (v === 'settings') activeTab.value = 'settings'
  }
)
watch(
  () => props.open,
  (v) => {
    if (v) activeTab.value = props.tab === 'custom' ? 'custom' : 'settings'
  }
)

function syncDraft() {
  for (const f of roomFields.value) {
    const v = roomConfig.value[f.key]
    draft[f.key] = Array.isArray(v) ? [...v] : (v ?? f.default)
  }
}

function changeField(key, value) {
  if (!isHost.value) return
  draft[key] = value
}

function applyRoom() {
  if (!props.socket || !props.room || !isHost.value) return
  const patch = {}
  for (const f of roomFields.value) {
    if (JSON.stringify(draft[f.key]) !== JSON.stringify(roomConfig.value[f.key])) patch[f.key] = draft[f.key]
  }
  if (!Object.keys(patch).length) {
    toast('没有改动需要应用', 'info')
    return
  }
  busy.value = true
  props.socket.emit('room:settings', { patch }, (res) => {
    busy.value = false
    if (!res?.ok) {
      toast(res?.reason || '服务端拒绝了这次修改', 'error', 3600)
      syncDraft()
      return
    }
    toast('规则已同步到全房', 'success')
  })
}

function resetRoom() {
  if (!isHost.value || !props.socket) return
  const patch = {}
  for (const f of roomFields.value) patch[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  if (f2defaultsIdentical(patch)) {
    toast('当前已经是默认规则', 'info')
    return
  }
  busy.value = true
  props.socket.emit('room:settings', { patch }, (res) => {
    busy.value = false
    if (!res?.ok) toast(res?.reason || '恢复默认失败', 'error')
    else toast('房间规则已恢复默认', 'success')
  })
}

function f2defaultsIdentical(patch) {
  return Object.keys(patch).every((k) => JSON.stringify(patch[k]) === JSON.stringify(roomConfig.value[k]))
}

const specOptions = computed(() => {
  const builtin = (props.specLibrary?.presets || []).map((p) => ({ id: p.id, title: p.title, tag: '内置' }))
  const saved = (props.specLibrary?.specs || []).map((s) => ({ id: s.id, title: s.title || '未命名题单', tag: s.nickname || '已上传' }))
  return [...builtin, ...saved]
})

watch(
  () => props.open,
  (v) => {
    if (v) specChoice.value = props.room?.specId || props.specLibrary?.presets?.[0]?.id || ''
  }
)

function applySpec() {
  if (!props.socket || !props.room || !isHost.value || !specChoice.value) return
  busy.value = true
  props.socket.emit('room:setSpec', { specId: specChoice.value }, (res) => {
    busy.value = false
    if (!res?.ok) {
      toast(res?.reason || '题单应用失败', 'error', 3600)
      return
    }
    toast(`题单已生效：${res.spec?.title || specChoice.value}${res.removedCode ? `，移除 ${res.removedCode} 道代码题` : ''}`, 'success', 3600)
  })
}

function changeAv(key, value) {
  settings.setField(key, value)
  if (key === 'masterVolume' || key === 'sfxVolume') {
    import('../audio.js').then((m) => m.setAudioVolumes({ [key === 'masterVolume' ? 'master' : 'sfx']: value }))
  }
}

function resetAv() {
  const values = resetAudioVisual('runner')
  Object.assign(settings.values, values)
  toast('音画设置已恢复默认', 'success')
}

function changePractice(key, value) {
  practice.setField(key, value)
}

function resetPractice() {
  practice.reset()
  toast('单机规则已恢复默认（5 关 / 3 命 / 3 名人机）', 'success')
}

const auditRows = computed(() => (props.room?.audit || []).slice().reverse().slice(0, 8))
const applyLabel = { live: '立即', nextLevel: '下一关', nextQuestion: '下一题', nextRun: '下一局' }

function fmtChange(c) {
  const f = roomFields.value.find((x) => x.key === c.key)
  const label = f?.label || c.key
  if (c.key === 'skillTypes') {
    const names = { shield: '护盾', slow: '时缓', magnet: '磁铁', star: '无敌星' }
    return `${label}：${(c.before || []).map((x) => names[x] || x).join('/') || '无'} → ${(c.after || []).map((x) => names[x] || x).join('/') || '无'}`
  }
  return `${label}：${String(c.before)} → ${String(c.after)}`
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="drawer-mask" @click="emit('close')"></div>
    <aside v-if="open" class="drawer" role="dialog" aria-label="自定义与设置">
      <header class="drawer-head">
        <h3>{{ customTitle }}</h3>
        <button class="icon-btn" type="button" aria-label="关闭" @click="emit('close')">✕</button>
      </header>
      <div class="drawer-tabs">
        <button type="button" :class="{ on: activeTab === 'custom' }" @click="activeTab = 'custom'">
          {{ online ? '自定义' : '单机规则' }}
        </button>
        <button type="button" :class="{ on: activeTab === 'settings' }" @click="activeTab = 'settings'">设置</button>
      </div>

      <div class="drawer-body">
        <template v-if="activeTab === 'custom'">
          <template v-if="online">
            <div class="drawer-section">
              <div class="rn-row wrap" style="margin-bottom: 8px">
                <span class="rn-chip" :class="isHost ? 'green' : 'dim'">{{ isHost ? '房主可编辑' : '访客只读' }}</span>
                <span class="rn-chip" :class="room?.customRules ? 'amber' : 'dim'">{{ room?.customRules ? '本局：自定义规则' : '本局：默认规则' }}</span>
                <span class="rn-chip dim">v{{ room?.version || 1 }}</span>
              </div>
              <p class="drawer-note">
                联机不暂停全场。改生命 / 关卡数会在下一关生效，其余标了「立即」的字段直接生效；
                每次改动都会记录谁在何时把旧值改成了新值。恢复默认不会清除「本局已自定义」标记。
              </p>
            </div>

            <div class="drawer-section">
              <h4>题单（下一题生效）</h4>
              <select v-model="specChoice" class="rn-input" :disabled="!isHost">
                <option v-for="s in specOptions" :key="s.id" :value="s.id">{{ s.title }} · {{ s.tag }}</option>
              </select>
              <div class="rn-row" style="margin-top: 8px">
                <button class="rn-btn sm primary" type="button" :disabled="!isHost || busy" @click="applySpec">应用题单</button>
                <span class="rn-tiny rn-muted">当前：{{ room?.spec?.title || '—' }}</span>
              </div>
              <p class="drawer-note">
                题量 {{ room?.spec?.count || 0 }} · 代码题已剔除 {{ room?.spec?.removedCode || 0 }} 道。
                同一题池每位玩家独立乱序，用尽后自动洗牌并在 HUD 标「已轮换」。
              </p>
            </div>

            <div class="drawer-section">
              <h4>玩法与时限</h4>
              <SettingsFields :fields="roomFields" :values="draft" :readonly-all="!isHost" @change="changeField" />
            </div>

            <div v-if="auditRows.length" class="drawer-section">
              <h4>房间审计（最近 {{ auditRows.length }} 条）</h4>
              <div class="audit-list">
                <div v-for="(a, i) in auditRows" :key="i" class="audit-row">
                  <b>{{ a.by }}</b> · {{ new Date(a.at).toLocaleTimeString('zh-CN', { hour12: false }) }} · {{ a.note }}
                  <template v-if="a.changes?.length">
                    <br />{{ a.changes.map(fmtChange).join('；') }}
                  </template>
                </div>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="drawer-section">
              <div class="rn-row wrap" style="margin-bottom: 8px">
                <span class="rn-chip green">本机保存</span>
                <span class="rn-chip amber">人机 {{ practice.values.botCount }} 名</span>
                <span class="rn-chip dim">{{ difficultyLabel(practice.values.botDifficulty) }}</span>
              </div>
              <p class="drawer-note">
                单机修改会立即保存到本机，不需要服务器；生命、关卡数在下一关或下一局对齐。
                人机数量与难度下一局生效。作答、暂停或看关卡结算时，人机会一起停下等你。
              </p>
            </div>

            <div class="drawer-section">
              <h4>玩法与时限</h4>
              <SettingsFields :fields="roomFields" :values="practice.values" @change="changePractice" />
            </div>

            <div class="drawer-section">
              <h4>单机题单</h4>
              <p class="drawer-note">
                可按知识球、知识点、题型、难度抽题，也可以在「固定题目」里直接勾选题目；支持代码题。
                题单只存本机，开局后修改下一局生效。
              </p>
              <QuizBuilder
                v-if="practiceSpec"
                :spec="practiceSpec"
                :questions="practiceQuestions"
                :modules="practiceModules"
                allow-code
                @update:spec="emit('update:practice-spec', $event)"
              />
              <button class="rn-btn sm ghost" type="button" style="margin-top: 10px" @click="emit('reset-practice-spec')">恢复默认题单</button>
            </div>

            <div class="drawer-section">
              <h4>人机对手</h4>
              <SettingsFields :fields="botFields" :values="practice.values" @change="changePractice" />
              <button class="rn-btn sm ghost" type="button" style="margin-top: 10px" @click="resetPractice">恢复默认单机规则</button>
              <p class="drawer-note">
                单机题单默认包含全部题型（含代码题），代码只在本地 Worker / iframe 沙箱中运行。
                人机不会答题，走到知识门会停留几秒后自动通过。
              </p>
            </div>
          </template>
        </template>

        <template v-else>
          <section class="drawer-section">
            <h4>按键绑定</h4>
            <p class="drawer-note">
              用 event.code 记录，与输入法 / 键盘布局无关；每项 1–2 键，Esc 保留为系统键。
              {{ online && running ? '联机跑动中键位只读，请在大厅、死亡答题或结算时修改。' : '键位只存本机，不会同步给房间。' }}
            </p>
            <KeybindingsPanel game="runner" :locked="online && running" />
          </section>
          <section class="drawer-section">
            <h4>音画（本机）</h4>
            <SettingsFields :fields="avFields" :values="settings.values" :show-apply="false" @change="changeAv" />
            <button class="rn-btn sm ghost" type="button" @click="resetAv">恢复默认音画</button>
            <p class="drawer-note">音画只影响本机；翻转时只有角色转身，镜头与页面始终竖直，晕 3D 可开启「减少动态」。</p>
          </section>
        </template>
      </div>

      <footer v-if="activeTab === 'custom' && online" class="drawer-foot">
        <button class="rn-btn ghost" type="button" :disabled="!isHost || busy" @click="resetRoom">恢复默认</button>
        <button class="rn-btn primary rn-grow" type="button" :disabled="!isHost || busy" @click="applyRoom">应用并同步全房</button>
      </footer>
    </aside>
  </Teleport>
</template>

<style scoped>
select.rn-input { padding: 9px 10px; }
.drawer-body :deep(.sf-label) { color: #c7dcec; }
</style>