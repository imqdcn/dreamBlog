<script setup lang="ts">
import { computed } from 'vue';
import { ICONS, type IconName } from '~/utils/icons';

const props = withDefaults(
  defineProps<{
    name: IconName;
    size?: number;
    label?: string;
  }>(),
  { size: 16, label: undefined },
);

const icon = computed(() => (Object.prototype.hasOwnProperty.call(ICONS, props.name) ? ICONS[props.name] : null));

if (import.meta.dev && !icon.value) {
  console.warn(`[AppIcon] 未知图标名称: ${String(props.name)}`);
}

const a11y = computed(() =>
  props.label ? { role: 'img', 'aria-label': props.label } : { 'aria-hidden': true as const },
);
</script>

<template>
  <component
    :is="icon"
    v-if="icon"
    :size="size"
    stroke="currentColor"
    v-bind="a11y"
  />
  <svg
    v-else
    xmlns="http://www.w3.org/2000/svg"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    v-bind="a11y"
  />
</template>
