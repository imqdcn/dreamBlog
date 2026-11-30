<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'neutral' | 'accent' | 'warning';
    size?: 'md' | 'sm';
    removable?: boolean;
    removeLabel?: string;
  }>(),
  { variant: 'neutral', size: 'md', removable: false, removeLabel: '移除标签' },
);

const emit = defineEmits<{ (e: 'remove'): void }>();
</script>

<template>
  <span :class="['app-tag', `app-tag--${variant}`, `app-tag--${size}`]">
    <slot />
    <button
      v-if="removable"
      type="button"
      class="app-tag__remove"
      :aria-label="removeLabel"
      @click="emit('remove')"
    >
      <AppIcon name="x" :size="12" />
    </button>
  </span>
</template>

<style scoped>
.app-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
}
.app-tag--sm {
  height: 20px;
  padding: 0 8px;
  font-size: 11px;
}
.app-tag--neutral {
  background: var(--ink-750);
  color: var(--text-2);
}
.app-tag--accent {
  background: var(--teal-tint);
  color: var(--teal-400);
}
.app-tag--warning {
  background: var(--amber-tint);
  color: var(--amber-300);
}
.app-tag__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.app-tag__remove:hover {
  color: var(--clay-500);
}
</style>
