<script setup lang="ts">
import { computed } from 'vue';
import { formatStatsMeta } from '../utils/dream-format';
import {
  buildCalendarOption,
  buildEmotionBarOption,
  buildTrendOption,
  buildWordcloudOption,
} from '../utils/chart-options';
import { useChartTokens } from '../composables/useChartTokens';

const { data: dreams, pending } = useDreams();

const hasData = computed(() => (dreams.value?.length ?? 0) > 0);
const meta = computed(() => (hasData.value ? formatStatsMeta(dreams.value ?? []) : ''));

// canvas 无法解析 CSS 变量，令牌在客户端读取一次
const tokens = useChartTokens();

const trendOption = computed(() => buildTrendOption(dreams.value ?? [], tokens));
const emotionBarOption = computed(() => buildEmotionBarOption(dreams.value ?? [], tokens));
const wordcloudOption = computed(() => buildWordcloudOption(dreams.value ?? [], tokens));
const calendarOption = computed(() => buildCalendarOption(dreams.value ?? [], tokens));
</script>

<template>
  <div>
    <h1 class="page-title">统计</h1>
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
      title="还没有足够的数据生成统计，先去记录一些梦境吧"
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
