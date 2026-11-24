<script setup lang="ts">
defineOptions({ inheritAttrs: false });
withDefaults(
  defineProps<{ modelValue?: string; value: string; name: string; label: string; disabled?: boolean }>(),
  { modelValue: undefined, disabled: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
</script>
<template>
  <label class="app-radio" :class="{ 'is-disabled': disabled }">
    <input
      v-bind="$attrs"
      type="radio"
      :name="name"
      :value="value"
      :checked="modelValue === value"
      :disabled="disabled"
      @change="emit('update:modelValue', value)"
    />
    <span class="app-radio__label">{{ label }}</span>
  </label>
</template>
<style scoped>
.app-radio { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 14px; color: var(--text-2); }
.app-radio.is-disabled { cursor: not-allowed; color: var(--text-3); }
.app-radio input {
  appearance: none; -webkit-appearance: none; margin: 0; flex: none; width: 18px; height: 18px;
  border-radius: 50%; cursor: inherit; background: var(--ink-900);
  border: 1px solid var(--border-control);
  transition: border-color 0.15s, box-shadow 0.15s;
}
.app-radio input:hover:not(:disabled) { border-color: var(--border-control-hover); }
.app-radio input:checked {
  border: 2px solid var(--teal-500);
  background: radial-gradient(circle, var(--teal-500) 0 4px, transparent 4.5px);
}
.app-radio input:focus-visible { border-color: var(--teal-400); box-shadow: var(--focus-field-ring); outline: none; }
.app-radio input:disabled { background-color: var(--ink-850); border-color: var(--ink-600); }
</style>
