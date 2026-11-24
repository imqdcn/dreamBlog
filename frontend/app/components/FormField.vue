<script setup lang="ts">
withDefaults(defineProps<{ label?: string; for?: string; hint?: string; error?: string }>(), {
  label: undefined,
  for: undefined,
  hint: undefined,
  error: undefined,
});
</script>
<template>
  <div class="form-field">
    <label v-if="label" class="form-field__label" :for="$props.for">{{ label }}</label>
    <slot />
    <p v-if="error" class="form-field__error" role="alert">
      <AppIcon name="circle-alert" :size="14" />
      <span>{{ error }}</span>
    </p>
    <p v-if="hint" class="form-field__hint">{{ hint }}</p>
  </div>
</template>
<style scoped>
.form-field { display: flex; flex-direction: column; }
.form-field__label { font-size: 13px; color: var(--text-2); margin-bottom: 6px; }
.form-field__error {
  display: flex; align-items: center; gap: 6px;
  margin: 6px 0 0; font-size: 13px; color: var(--clay-500);
}
.form-field__hint { margin: 6px 0 0; font-size: 12px; color: var(--text-3); }
</style>
