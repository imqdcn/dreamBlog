<script setup lang="ts">
import { computed, ref } from 'vue';
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES, type EntryType } from '../types/dream';
import { formatStatsMeta } from '../utils/dream-format';
import {
  buildCalendarOption,
  buildEmotionBarOption,
  buildTrendOption,
  buildWordcloudOption,
} from '../utils/chart-options';
import { useChartTokens } from '../composables/useChartTokens';

const { data: dreams, pending } = useDreams();

const entryType = ref<EntryType>('dream');
const scoped = computed(() =>
  (dreams.value ?? []).filter((d) => d.status !== 'pending' && (d.entryType ?? 'dream') === entryType.value),
);

const hasData = computed(() => scoped.value.length > 0);
const meta = computed(() => (hasData.value ? formatStatsMeta(scoped.value) : ''));

// canvas 无法解析 CSS 变量，令牌在客户端读取一次
const tokens = useChartTokens();

const trendOption = computed(() => buildTrendOption(scoped.value, tokens));
const emotionBarOption = computed(() => buildEmotionBarOption(scoped.value, tokens));
const wordcloudOption = computed(() => buildWordcloudOption(scoped.value, tokens));
const calendarOption = computed(() => buildCalendarOption(scoped.value, tokens));
</script>

<template>
  <div>
    <h1 class="page-title">统计</h1>
    <div class="stats-filters" role="tablist" aria-label="统计类型">
      <button
        v-for="t in ENTRY_TYPE_VALUES"
        :key="t"
        type="button"
        role="tab"
        class="stats-filters__tab"
        :class="{ 'stats-filters__tab--on': entryType === t }"
        :aria-selected="entryType === t"
        @click="entryType = t"
      >
        {{ ENTRY_TYPE_META[t].label }}
      </button>
    </div>
    <p v-if="meta" class="page-meta">{{ meta }}</p>

    <div v-if="pending" role="status">
      <p class="stats-loading">正在统计…</p>
      <div class="stats-grid" aria-hidden="true">
        <ChartCard v-for="title in ['情绪趋势', '情绪分布', '关键词云', '梦境日历']" :key="title" :title="title">
          <AppSkeleton height="100%" />
        </ChartCard>
      </div>
    </div>

    <EmptyState
      v-else-if="!hasData"
      :title="`还没有足够的${ENTRY_TYPE_META[entryType].label}数据生成统计，先去记录一些吧`"
    />

    <div v-else class="stats-grid">
      <ChartCard title="情绪趋势">
        <BaseChart :option="trendOption" />
      </ChartCard>
      <ChartCard title="情绪分布">
        <BaseChart :option="emotionBarOption" />
      </ChartCard>
      <ChartCard title="关键词云">
        <BaseChart :option="wordcloudOption" />
      </ChartCard>
      <ChartCard title="梦境日历">
        <div class="calendar-scroll">
          <BaseChart :option="calendarOption" :min-width="840" />
        </div>
      </ChartCard>
    </div>
  </div>
</template>

<style scoped>
.stats-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: var(--sp-3);
}
.stats-filters__tab {
  padding: 6px 14px;
  border: 1px solid var(--ink-600);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.stats-filters__tab--on {
  border-color: var(--teal-400);
  color: var(--teal-300);
}
.stats-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 448px));
  gap: 24px;
  margin-top: 24px;
}
.stats-loading {
  margin: 24px 0 0;
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.calendar-scroll {
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
}
@media (max-width: 768px) {
  .stats-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
