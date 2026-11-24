<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    width?: string | number;
    height?: string | number;
    pill?: boolean;
  }>(),
  { width: '100%', height: 16, pill: false },
);

const toCss = (v: string | number) => (typeof v === 'number' ? `${v}px` : v);
const style = computed(() => ({ width: toCss(props.width), height: toCss(props.height) }));
</script>

<template>
  <span class="app-skeleton" :class="{ 'app-skeleton--pill': pill }" :style="style" aria-hidden="true" />
</template>

<style scoped>
.app-skeleton {
  display: block;
  background: var(--ink-750);
  border-radius: 6px;
  animation: app-skeleton-pulse 1.6s ease-in-out infinite;
}
.app-skeleton--pill {
  border-radius: var(--r-pill);
}
@keyframes app-skeleton-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.55;
  }
}
@media (prefers-reduced-motion: reduce) {
  .app-skeleton {
    animation: none;
  }
}
</style>
