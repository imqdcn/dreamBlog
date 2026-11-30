<script setup lang="ts">
defineOptions({ inheritAttrs: false });
withDefaults(
  defineProps<{
    modelValue?: string;
    rows?: number;
    counter?: { text: string; over: boolean };
    invalid?: boolean;
    disabled?: boolean;
    id?: string;
  }>(),
  { modelValue: '', rows: 4, counter: undefined, invalid: false, disabled: false, id: undefined },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
function onInput(e: Event) {
  emit('update:modelValue', (e.target as HTMLTextAreaElement).value);
}
</script>
<template>
  <div class="app-textarea">
    <textarea
      v-bind="$attrs"
      :id="id"
      class="app-textarea__field"
      :class="{ 'has-counter': counter }"
      :rows="rows"
      :value="modelValue"
      :disabled="disabled"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="onInput"
    />
    <span v-if="counter" class="app-textarea__counter" :class="{ 'is-over': counter.over }">{{ counter.text }}</span>
  </div>
</template>
<style scoped>
.app-textarea { position: relative; width: 100%; }
.app-textarea__field {
  box-sizing: border-box; display: block; width: 100%; padding: 12px; resize: vertical;
  background: var(--ink-900); color: var(--text-1);
  border: 1px solid var(--border-control); border-radius: 10px;
  font: inherit; font-size: 15px; line-height: 1.6; outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.app-textarea__field.has-counter { padding-bottom: 28px; }
.app-textarea__field::placeholder { color: var(--text-3); }
.app-textarea__field:hover:not(:disabled) { border-color: var(--border-control-hover); }
.app-textarea__field:focus { border-color: var(--teal-400); box-shadow: var(--focus-field-ring); }
.app-textarea__field[aria-invalid='true'] { border-color: var(--clay-500); }
.app-textarea__field:disabled {
  background: var(--ink-850); border-color: var(--ink-600); color: var(--text-3); cursor: not-allowed;
}
.app-textarea__counter {
  position: absolute; right: 12px; bottom: 8px; font-size: 12px; color: var(--text-3); pointer-events: none;
}
.app-textarea__counter.is-over { color: var(--clay-500); }
</style>
