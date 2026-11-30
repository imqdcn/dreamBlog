<script setup lang="ts">
import { computed, ref } from 'vue';
import { buildMonthGrid } from '../utils/calendar';
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES, type EntryType } from '../types/dream';
const { data: dreams, pending, error, refresh } = useDreams();

type Filter = 'all' | EntryType;
const filter = ref<Filter>('all');
const filters: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  ...ENTRY_TYPE_VALUES.map((t) => ({ value: t as Filter, label: ENTRY_TYPE_META[t].label })),
];
const filtered = computed(() =>
  filter.value === 'all'
    ? (dreams.value ?? [])
    : (dreams.value ?? []).filter((d) => (d.entryType ?? 'dream') === filter.value),
);

const now = new Date();
const year = ref(now.getFullYear());
const month = ref(now.getMonth() + 1); // 1-12
const selectedDate = ref<string | null>(null);

// 加载失败时不构建网格，因此不会渲染任何数量标注
const cells = computed(() =>
  error.value ? [] : buildMonthGrid(filtered.value, year.value, month.value),
);
/** 月首日是星期几（0=周日），用于前置空白格 */
const leadingBlanks = computed(() => new Date(year.value, month.value - 1, 1).getDay());
const selectedCell = computed(() => cells.value.find((c) => c.date === selectedDate.value) ?? null);

function shiftMonth(delta: number) {
  let m = month.value + delta;
  let y = year.value;
  if (m < 1) {
    m = 12;
    y -= 1;
  } else if (m > 12) {
    m = 1;
    y += 1;
  }
  year.value = y;
  month.value = m;
  selectedDate.value = null;
}

function selectCell(c: { date: string; count: number }) {
  if (c.count > 0) selectedDate.value = c.date;
}
</script>

<template>
  <div>
    <h2 class="page-title">梦境日历</h2>

    <div v-if="pending" class="cal-loading">
      <p class="page-meta">正在加载梦境日历…</p>
      <AppSkeleton height="320px" />
    </div>
    <ErrorBlock
      v-else-if="error"
      variant="block"
      role="alert"
      title="加载失败，请确认后端已启动且可访问。"
      :description="error.message"
      retryable
      @retry="refresh()"
    />
    <template v-else>
      <div class="cal-filters" role="tablist" aria-label="按类型筛选">
        <button
          v-for="item in filters"
          :key="item.value"
          type="button"
          role="tab"
          class="cal-filters__tab"
          :class="{ 'cal-filters__tab--on': filter === item.value }"
          :aria-selected="filter === item.value"
          @click="filter = item.value"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="cal-nav">
        <AppButton variant="secondary" size="sm" aria-label="上一月" @click="shiftMonth(-1)">‹ 上一月</AppButton>
        <strong class="cal-title">{{ year }} 年 {{ month }} 月</strong>
        <AppButton variant="secondary" size="sm" aria-label="下一月" @click="shiftMonth(1)">下一月 ›</AppButton>
      </div>

      <div class="cal-grid" role="grid">
        <div v-for="w in ['日', '一', '二', '三', '四', '五', '六']" :key="w" class="cal-head">{{ w }}</div>
        <div v-for="n in leadingBlanks" :key="`b${n}`" class="cal-cell cal-cell--blank" />
        <button
          v-for="c in cells"
          :key="c.date"
          type="button"
          class="cal-cell"
          :class="{ 'cal-cell--has': c.count > 0, 'cal-cell--active': c.date === selectedDate }"
          :disabled="c.count === 0"
          @click="selectCell(c)"
        >
          <span>{{ Number(c.date.slice(8)) }}</span>
          <span v-if="c.count > 0" class="cal-count">{{ c.count }}</span>
        </button>
      </div>

      <div v-if="selectedCell" class="cal-list">
        <h3 class="cal-list__date">{{ selectedCell.date }}</h3>
        <NuxtLink
          v-for="d in selectedCell.dreams"
          :key="d.id"
          :to="`/dream/${d.documentId ?? d.id}`"
          class="surface cal-item"
        >
          <span class="cal-item__meta">{{ selectedCell.date }}</span>
          <AppTag variant="neutral" size="sm">{{ ENTRY_TYPE_META[d.entryType ?? 'dream'].label }}</AppTag>
          <span class="cal-item__title">{{ d.title || '未命名的记录' }}</span>
        </NuxtLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cal-loading {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.cal-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: var(--sp-3);
}
.cal-filters__tab {
  padding: 6px 14px;
  border: 1px solid var(--ink-600);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.cal-filters__tab--on {
  border-color: var(--teal-400);
  color: var(--teal-300);
}
.cal-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-3);
}
.cal-title {
  color: var(--text-1);
  font-weight: var(--fw-semibold);
}
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}
.cal-head {
  text-align: center;
  color: var(--text-3);
  font-size: var(--fs-meta);
}
.cal-cell {
  position: relative;
  box-sizing: border-box;
  min-width: 44px;
  min-height: 56px;
  padding: 6px;
  border-radius: var(--r-md);
  border: 1px solid transparent;
  background: var(--ink-850);
  color: var(--text-3);
  font-family: inherit;
  font-size: var(--fs-ui);
  text-align: left;
  cursor: default;
}
.cal-cell--blank {
  background: transparent;
}
.cal-cell--has {
  background: var(--teal-tint);
  color: var(--text-1);
  cursor: pointer;
}
.cal-cell--has:hover {
  background: var(--teal-tint-strong);
}
.cal-cell--active,
.cal-cell--active:hover {
  border-color: var(--teal-400);
}
.cal-cell:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}
.cal-count {
  position: absolute;
  right: 6px;
  bottom: 4px;
  min-width: 18px;
  padding: 0 5px;
  color: var(--teal-300);
  font-size: var(--fs-micro);
  font-weight: var(--fw-semibold);
  text-align: right;
}
.cal-list {
  margin-top: var(--sp-4);
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.cal-list__date {
  margin: 0;
  color: var(--text-2);
  font-size: var(--fs-ui);
  font-weight: var(--fw-medium);
}
.cal-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 44px;
  padding: var(--sp-3) var(--sp-4);
  color: var(--text-1);
  text-decoration: none;
}
.cal-item:hover {
  background: var(--ink-800);
}
.cal-item__meta {
  color: var(--text-3);
  font-size: var(--fs-micro);
}
.cal-item__title {
  font-size: var(--fs-body);
  font-weight: var(--fw-semibold);
}
@media (max-width: 768px) {
  .cal-grid {
    gap: 4px;
  }
  .cal-cell {
    min-width: 44px;
    min-height: 44px;
    padding: 4px;
  }
  .cal-count {
    right: 4px;
    bottom: 2px;
  }
}
</style>
