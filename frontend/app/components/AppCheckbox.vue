<script setup lang="ts">
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{ modelValue?: boolean; label: string; disabled?: boolean }>(), {
  modelValue: false,
  disabled: false,
});
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
function onChange(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).checked);
}
</script>
<template>
  <label class="app-check" :class="{ 'is-disabled': disabled }">
    <span class="app-check__box">
      <input v-bind="$attrs" type="checkbox" :checked="modelValue" :disabled="disabled" @change="onChange" />
      <AppIcon class="app-check__icon" name="check" :size="12" />
    </span>
    <span class="app-check__label">{{ label }}</span>
  </label>
</template>
<style scoped>
.app-check { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 14px; color: var(--text-2); }
.app-check.is-disabled { cursor: not-allowed; color: var(--text-3); }
.app-check__box { position: relative; width: 18px; height: 18px; flex: none; display: inline-flex; }
.app-check__box input {
  appearance: none; -webkit-appearance: none; margin: 0; width: 18px; height: 18px; cursor: inherit;
  background: var(--ink-900); border: 1px solid var(--border-control); border-radius: 5px;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
}
.app-check__box input:hover:not(:disabled) { border-color: var(--border-control-hover); }
.app-check__box input:checked { background: var(--teal-500); border-color: var(--teal-500); }
.app-check__box input:focus-visible { border-color: var(--teal-400); box-shadow: var(--focus-field-ring); outline: none; }
.app-check__box input:disabled { background: var(--ink-850); border-color: var(--ink-600); }
.app-check__icon {
  position: absolute; inset: 3px; color: var(--text-inverse); pointer-events: none; display: none;
}
.app-check__box input:checked + .app-check__icon { display: block; }
</style>
