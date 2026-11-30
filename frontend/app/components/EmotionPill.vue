<script setup lang="ts">
import { computed } from 'vue';
import { emotionMeta } from '../types/dream';
import { resolveEmotion } from '../utils/emotion';

const props = withDefaults(defineProps<{ emotion?: unknown; size?: 'md' | 'sm' }>(), {
  emotion: undefined,
  size: 'md',
});

const key = computed(() => resolveEmotion(props.emotion));
const meta = computed(() => emotionMeta(key.value === 'unknown' ? undefined : (key.value as never)));
</script>

<template>
  <span
    :class="['emo-pill', `emo-pill--${size}`]"
    :style="{ background: `var(--emotion-${key}-tint)`, color: `var(--emotion-${key})` }"
  >
    <span aria-hidden="true">{{ meta.emoji }}</span>
    <span>{{ meta.label }}</span>
  </span>
</template>

<style scoped>
.emo-pill {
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
.emo-pill--sm {
  height: 22px;
  padding: 0 8px;
  font-size: 11px;
}
</style>
