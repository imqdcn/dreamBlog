<script setup lang="ts">
import { computed, ref } from 'vue';
import { formatJournalMeta } from '../utils/dream-format';
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES, type EntryType } from '../types/dream';

const { data: dreams, pending, error, refresh } = useDreams();
const { data: pendingDreams, refresh: refreshPending } = usePendingDreams();

type Filter = 'all' | EntryType;
const filter = ref<Filter>('all');

const confirmed = computed(() => (dreams.value ?? []).filter((d) => d.status !== 'pending'));
const visible = computed(() =>
  filter.value === 'all' ? confirmed.value : confirmed.value.filter((d) => (d.entryType ?? 'dream') === filter.value),
);
const meta = computed(() => formatJournalMeta(visible.value));
const count = computed(() => visible.value.length);
const hasAny = computed(() => confirmed.value.length > 0);
const pendingCount = computed(() => pendingDreams.value?.length ?? 0);

const filters: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  ...ENTRY_TYPE_VALUES.map((t) => ({ value: t, label: ENTRY_TYPE_META[t].label })),
];

async function onPendingChanged() {
  await Promise.all([refresh(), refreshPending()]);
}
</script>

<template>
  <div>
    <h1 class="page-title">日记流</h1>
    <p v-if="meta" class="page-meta">
      <span class="meta-full">{{ meta }}</span>
      <span class="meta-short">共 {{ count }} 条</span>
    </p>

    <PendingEntriesPanel v-if="pendingCount > 0" :dreams="pendingDreams ?? []" @changed="onPendingChanged" />

    <div class="filters" role="tablist" aria-label="按类型筛选">
      <button
        v-for="f in filters"
        :key="f.value"
        type="button"
        role="tab"
        class="filters__tab"
        :class="{ 'filters__tab--on': filter === f.value }"
        :aria-selected="filter === f.value"
        @click="filter = f.value"
      >
        {{ f.label }}
      </button>
    </div>

    <div v-if="pending" class="dream-list" role="status">
      <span class="sr-only">正在加载记录…</span>
      <DreamCardSkeleton v-for="n in 3" :key="n" />
    </div>

    <ErrorBlock
      v-else-if="error"
      variant="block"
      title="加载失败，请确认后端已启动且可访问。"
      :description="error.message"
    />

    <EmptyState
      v-else-if="!visible.length"
      :title="hasAny ? '这个类型下还没有记录。' : '还没有任何记录。'"
      description="点击下方「记录」手动输入，或在小屋里用语音输入后提交。"
    />

    <div v-else class="dream-list">
      <DreamCard v-for="d in visible" :key="d.documentId ?? d.id" :dream="d" />
    </div>
  </div>
</template>

<style scoped>
.dream-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 24px;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.filters__tab {
  padding: 6px 14px;
  border: 1px solid var(--ink-600);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.filters__tab--on {
  border-color: var(--teal-400);
  color: var(--teal-300);
}
.meta-short {
  display: none;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 768px) {
  .meta-full {
    display: none;
  }
  .meta-short {
    display: inline;
  }
}
</style>
