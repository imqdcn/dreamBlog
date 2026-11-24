<script setup lang="ts">
defineOptions({ inheritAttrs: false });
withDefaults(
  defineProps<{
    modelValue?: string;
    size?: 'md' | 'lg';
    invalid?: boolean;
    disabled?: boolean;
    id?: string;
  }>(),
  { modelValue: '', size: 'md', invalid: false, disabled: false, id: undefined },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
function onInput(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).value);
}
</script>
<template>
  <input
    v-bind="$attrs"
    :id="id"
    class="app-input"
    :class="`app-input--${size}`"
    :value="modelValue"
    :disabled="disabled"
    :aria-invalid="invalid ? 'true' : undefined"
    @input="onInput"
  />
</template>
<style scoped>
.app-input {
  box-sizing: border-box; width: 100%; padding: 0 12px;
  background: var(--ink-900); color: var(--text-1);
  border: 1px solid var(--border-control); border-radius: 10px;
  font: inherit; font-size: 14px; outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.app-input--md { height: 36px; }
.app-input--lg { height: 44px; font-size: 15px; }
.app-input::placeholder { color: var(--text-3); }
.app-input:hover:not(:disabled) { border-color: var(--border-control-hover); }
.app-input:focus { border-color: var(--teal-400); box-shadow: var(--focus-field-ring); }
.app-input[aria-invalid='true'] { border-color: var(--clay-500); }
.app-input:disabled {
  background: var(--ink-850); border-color: var(--ink-600); color: var(--text-3); cursor: not-allowed;
}
</style>
