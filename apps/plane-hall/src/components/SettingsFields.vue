<script setup>
import { APPLY_LABEL, fieldUnit } from '../settings/schema.js'

const props = defineProps({
  fields: { type: Array, default: () => [] },
  values: { type: Object, default: () => ({}) },
  readonlyKeys: { type: Array, default: () => [] },
  readonlyAll: { type: Boolean, default: false },
  showApply: { type: Boolean, default: true },
  dense: { type: Boolean, default: false }
})
const emit = defineEmits(['change'])

function locked(field) {
  return props.readonlyAll || props.readonlyKeys.includes(field.key)
}

function fmt(field) {
  const v = props.values[field.key]
  const unit = fieldUnit(field)
  if (field.type === 'range') {
    const n = Number(v)
    const text = field.step && field.step < 1 ? n.toFixed(2) : String(n)
    return text + unit
  }
  if (field.type === 'select') {
    const hit = field.options?.find((o) => String(o.value) === String(v))
    return hit ? hit.label : String(v ?? '')
  }
  return String(v ?? '')
}

function onRange(field, e) {
  if (locked(field)) return
  emit('change', field.key, Number(e.target.value))
}
function onSelect(field, e) {
  if (locked(field)) return
  const hit = field.options?.find((o) => String(o.value) === e.target.value)
  emit('change', field.key, hit ? hit.value : e.target.value)
}
function onToggle(field) {
  if (locked(field)) return
  emit('change', field.key, !props.values[field.key])
}
function isOn(field, value) {
  const arr = props.values[field.key]
  return Array.isArray(arr) && arr.includes(value)
}
function toggleMulti(field, value) {
  if (locked(field)) return
  const arr = Array.isArray(props.values[field.key]) ? [...props.values[field.key]] : []
  const i = arr.indexOf(value)
  if (i >= 0) arr.splice(i, 1)
  else arr.push(value)
  emit('change', field.key, arr)
}
const APPLY_CLASS = { live: 'ap-live', nextQuestion: 'ap-question', nextLevel: 'ap-level', nextRun: 'ap-run' }
</script>

<template>
  <div class="sf-list" :class="{ dense }">
    <div v-for="f in fields" :key="f.key" class="sf-row" :class="{ locked: locked(f) }">
      <div class="sf-head">
        <span class="sf-label">{{ f.label }}</span>
        <span v-if="showApply && f.apply" class="sf-apply" :class="APPLY_CLASS[f.apply]">{{ APPLY_LABEL[f.apply] }}</span>
        <span v-if="locked(f)" class="sf-lock">只读</span>
        <span class="sf-value" v-if="f.type === 'range'">{{ fmt(f) }}</span>
      </div>

      <input
        v-if="f.type === 'range'"
        class="sf-range"
        type="range"
        :min="f.min"
        :max="f.max"
        :step="f.step || 1"
        :value="values[f.key]"
        :disabled="locked(f)"
        @input="onRange(f, $event)"
      />

      <select
        v-else-if="f.type === 'select'"
        class="sf-select"
        :value="String(values[f.key])"
        :disabled="locked(f)"
        @change="onSelect(f, $event)"
      >
        <option v-for="o in f.options" :key="String(o.value)" :value="String(o.value)">{{ o.label }}</option>
      </select>

      <button
        v-else-if="f.type === 'toggle'"
        type="button"
        class="sf-toggle"
        role="switch"
        :aria-checked="!!values[f.key]"
        :class="{ on: !!values[f.key] }"
        :disabled="locked(f)"
        @click="onToggle(f)"
      >
        <span class="sf-knob"></span>
        <span class="sf-toggle-text">{{ values[f.key] ? '开启' : '关闭' }}</span>
      </button>

      <div v-else-if="f.type === 'multi'" class="sf-chips">
        <button
          v-for="o in f.options"
          :key="o.value"
          type="button"
          class="sf-chip"
          :class="{ on: isOn(f, o.value) }"
          :disabled="locked(f)"
          @click="toggleMulti(f, o.value)"
        >{{ o.label }}</button>
      </div>

      <p v-if="f.help" class="sf-help">{{ f.help }}</p>
    </div>
    <p v-if="!fields.length" class="sf-empty">暂无可调参数</p>
  </div>
</template>

<style scoped>
.sf-list { display: flex; flex-direction: column; }
.sf-row { padding: 12px 0; border-bottom: 1px solid rgba(87, 242, 255, 0.07); }
.sf-row:last-child { border-bottom: 0; }
.sf-row.locked { opacity: 0.55; }
.sf-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
.sf-label { font-size: 12.5px; color: #c7dcec; }
.sf-apply { font-size: 9.5px; padding: 1px 6px; border-radius: 4px; border: 1px solid; letter-spacing: 0.02em; }
.ap-live { color: #9dff6a; border-color: rgba(157, 255, 106, 0.4); background: rgba(157, 255, 106, 0.06); }
.ap-question { color: #57f2ff; border-color: rgba(87, 242, 255, 0.4); background: rgba(87, 242, 255, 0.06); }
.ap-level { color: #ffb84d; border-color: rgba(255, 184, 77, 0.4); background: rgba(255, 184, 77, 0.06); }
.ap-run { color: #c9a4ff; border-color: rgba(201, 164, 255, 0.4); background: rgba(201, 164, 255, 0.06); }
.sf-lock { font-size: 9.5px; color: #ff8fa3; border: 1px solid rgba(255, 62, 99, 0.35); padding: 1px 5px; border-radius: 4px; }
.sf-value { margin-left: auto; font-family: var(--mono, monospace); font-size: 12px; color: #57f2ff; }
.sf-help { margin: 7px 0 0; font-size: 10.5px; line-height: 1.6; color: #64809a; }
.sf-range {
  width: 100%;
  height: 22px;
  appearance: none;
  background: transparent;
  cursor: pointer;
}
.sf-range:disabled { cursor: not-allowed; }
.sf-range::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, rgba(87, 242, 255, 0.6), rgba(87, 242, 255, 0.12)); }
.sf-range::-webkit-slider-thumb {
  appearance: none;
  width: 14px; height: 14px; margin-top: -5px;
  border-radius: 50%;
  background: #071523;
  border: 2px solid #57f2ff;
  box-shadow: 0 0 8px rgba(87, 242, 255, 0.6);
}
.sf-range::-moz-range-track { height: 4px; border-radius: 2px; background: rgba(87, 242, 255, 0.3); }
.sf-range::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: #071523; border: 2px solid #57f2ff; }
.sf-select {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(87, 242, 255, 0.2);
  background: #071523;
  color: #dff3ff;
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.sf-toggle {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  color: #7f9ab5;
}
.sf-toggle:disabled { cursor: not-allowed; }
.sf-knob {
  position: relative;
  width: 40px; height: 21px;
  border-radius: 999px;
  border: 1px solid rgba(87, 242, 255, 0.25);
  background: rgba(255, 255, 255, 0.05);
  transition: background 0.2s, border-color 0.2s;
}
.sf-knob::after {
  content: '';
  position: absolute;
  left: 2px; top: 2px;
  width: 15px; height: 15px;
  border-radius: 50%;
  background: #52708c;
  transition: left 0.2s, background 0.2s;
}
.sf-toggle.on .sf-knob { background: rgba(87, 242, 255, 0.25); border-color: rgba(87, 242, 255, 0.6); }
.sf-toggle.on .sf-knob::after { left: 21px; background: #57f2ff; box-shadow: 0 0 8px #57f2ff; }
.sf-toggle-text { font-size: 11.5px; }
.sf-toggle.on .sf-toggle-text { color: #57f2ff; }
.sf-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sf-chip {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(87, 242, 255, 0.2);
  background: transparent;
  color: #7f9ab5;
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.16s;
}
.sf-chip.on { color: #06131f; background: #57f2ff; border-color: #57f2ff; font-weight: 600; }
.sf-chip:disabled { cursor: not-allowed; }
.sf-empty { color: #64809a; font-size: 12px; text-align: center; padding: 20px 0; margin: 0; }
.dense .sf-row { padding: 9px 0; }
</style>