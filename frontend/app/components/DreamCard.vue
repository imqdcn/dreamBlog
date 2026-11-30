<script setup lang="ts">
import { computed } from 'vue';
import { ENTRY_TYPE_META, type Dream } from '../types/dream';
import { resolveEmotion } from '../utils/emotion';
import { dreamExcerpt, formatDateTime, formatMonthDay } from '../utils/dream-format';

const props = defineProps<{ dream: Dream }>();

const to = computed(() => `/dream/${props.dream.documentId ?? props.dream.id}`);
const rawDate = computed(() => props.dream.dreamedAt || props.dream.createdAt);
const emotionKey = computed(() => resolveEmotion(props.dream.emotion));
const keywords = computed(() => (props.dream.keywords ?? []).slice(0, 5));
</script>

<template>
  <NuxtLink :to="to" class="dc">
    <span
      class="dc__bar"
      aria-hidden="true"
      :style="{ background: `var(--emotion-${emotionKey})` }"
    />
    <div class="dc__meta">
      <AppTag variant="neutral" size="sm">{{ ENTRY_TYPE_META[dream.entryType ?? 'dream'].label }}</AppTag>
      <span class="dc__pill-lg"><EmotionPill :emotion="dream.emotion" /></span>
      <span class="dc__pill-sm"><EmotionPill :emotion="dream.emotion" size="sm" /></span>
      <span class="dc__date dc__date--full">{{ formatDateTime(rawDate) }}</span>
      <span class="dc__date dc__date--short">{{ formatMonthDay(rawDate) }}</span>
      <AppTag v-if="(dream.entryType ?? 'dream') === 'dream' && typeof dream.clarity === 'number'" variant="neutral" size="sm">
        清晰度 {{ dream.clarity }}/5
      </AppTag>
      <AppTag v-if="!dream.aiProcessed" variant="warning" size="sm">未加工</AppTag>
    </div>
    <div class="dc__title">{{ dream.title || '未命名的梦' }}</div>
    <div class="dc__summary">{{ dreamExcerpt(dream) }}</div>
    <div class="dc__foot">
      <div class="dc__keywords">
        <AppTag v-for="k in keywords" :key="k" size="sm">{{ k }}</AppTag>
      </div>
      <span class="dc__hint" aria-hidden="true">详情</span>
    </div>
  </NuxtLink>
</template>

<style scoped>
.dc {
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-height: 192px;
  padding: 20px 24px;
  overflow: hidden;
  background: var(--ink-850);
  border: 1px solid var(--ink-700);
  border-radius: var(--r-lg);
  color: var(--text-1);
  text-decoration: none;
}
.dc:hover {
  background: var(--ink-800);
  border-color: var(--ink-600);
}
.dc__bar {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 3px;
  opacity: 0.6;
}
.dc__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 24px;
}
.dc__pill-sm {
  display: none;
}
.dc__date {
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.dc__date--short {
  display: none;
}
.dc__title {
  margin-top: 12px;
  font-size: 18px;
  font-weight: var(--fw-semibold);
  line-height: 28px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dc__summary {
  margin-top: 4px;
  font-size: var(--fs-body);
  line-height: 1.6;
  color: var(--text-2);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}
.dc__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding-top: 12px;
}
.dc__keywords {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.dc__hint {
  flex: none;
  font-size: var(--fs-meta);
  color: var(--teal-400);
}

@media (max-width: 768px) {
  .dc {
    min-height: 176px;
    padding: 16px;
    border-radius: 14px;
  }
  .dc__pill-lg {
    display: none;
  }
  .dc__pill-sm {
    display: inline-flex;
  }
  .dc__date--full {
    display: none;
  }
  .dc__date--short {
    display: inline;
    font-size: var(--fs-micro);
  }
  .dc__title {
    font-size: 17px;
  }
  .dc__summary {
    font-size: 14px;
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }
}
</style>
