<script setup lang="ts">
import { computed, ref } from 'vue';
import { selectFavorites } from '../utils/favorites';
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES, type EntryType } from '../types/dream';

const { data: dreams, pending, error, refresh } = useDreams();
const session = useUserSession();
const studio = useStudio();

type Filter = 'all' | EntryType;
const filter = ref<Filter>('all');
const allFavorites = computed(() => selectFavorites(dreams.value ?? []));
const favorites = computed(() =>
  filter.value === 'all'
    ? allFavorites.value
    : allFavorites.value.filter((d) => (d.entryType ?? 'dream') === filter.value),
);
const filters: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  ...ENTRY_TYPE_VALUES.map((t) => ({ value: t as Filter, label: ENTRY_TYPE_META[t].label })),
];

/** 正在取消珍藏的 documentId，防止重复提交 */
const busy = ref<string | null>(null);
const actionError = ref('');

function formatDate(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function excerpt(d: { summary?: string; rawContent: string }): string {
  const text = d.summary || d.rawContent || '';
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

async function unfavorite(d: { documentId?: string; id: number }) {
  const key = d.documentId ?? String(d.id);
  if (busy.value) return;
  busy.value = key;
  actionError.value = '';
  try {
    await studio.request(`/v1/dreams/${encodeURIComponent(key)}/favorite`, {
      method: 'PUT',
      body: { isFavorite: false },
    });
    await refresh();
  } catch (e: any) {
    actionError.value = e?.message || '取消珍藏失败，请稍后重试';
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="fav-page">
    <h2 class="fav-title">珍藏的记录</h2>

    <div class="fav-filters" role="tablist" aria-label="按类型筛选">
      <button
        v-for="item in filters"
        :key="item.value"
        type="button"
        role="tab"
        class="fav-filters__tab"
        :class="{ 'fav-filters__tab--on': filter === item.value }"
        :aria-selected="filter === item.value"
        @click="filter = item.value"
      >
        {{ item.label }}
      </button>
    </div>

    <div v-if="pending" class="fav-list" role="status" aria-live="polite">
      <span class="sr-only">正在加载珍藏的梦…</span>
      <div v-for="n in 3" :key="n" class="dream-surface fav-skeleton">
        <AppSkeleton width="40%" :height="14" />
        <AppSkeleton width="70%" :height="20" />
        <AppSkeleton width="100%" :height="14" />
      </div>
    </div>

    <ErrorBlock
      v-else-if="error"
      variant="block"
      title="加载失败，请确认后端已启动且可访问。"
      :description="error.message"
    />

    <EmptyState
      v-else-if="favorites.length === 0"
      :title="allFavorites.length ? '这个类型下还没有珍藏。' : '还没有珍藏的记录。'"
      description="在记录卡片上点击「珍藏」，喜欢的记录就会出现在这里。"
    />

    <template v-else>
      <ErrorBlock v-if="actionError" variant="card" :title="actionError" role="alert" />
      <div class="fav-list">
        <article v-for="d in favorites" :key="d.id" class="dream-surface fav-card">
          <NuxtLink :to="`/dream/${d.documentId ?? d.id}`" class="fav-link">
            <div class="fav-meta">
              <EmotionPill :emotion="d.emotion" />
              <span class="fav-date">{{ formatDate(d.dreamedAt || d.createdAt) }}</span>
            </div>
            <div class="fav-card-title">{{ d.title || '未命名的梦' }}</div>
            <div class="fav-summary">{{ excerpt(d) }}</div>
          </NuxtLink>
          <div v-if="session.isLoggedIn.value" class="fav-actions">
            <AppButton
              variant="secondary"
              size="sm"
              :disabled="busy !== null"
              @click="unfavorite(d)"
            >
              {{ busy === (d.documentId ?? String(d.id)) ? '处理中…' : '取消珍藏' }}
            </AppButton>
          </div>
        </article>
      </div>
    </template>
  </div>
</template>

<style scoped>
.fav-title {
  margin: 0 0 16px;
  color: var(--text-1);
}
.fav-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.fav-filters__tab {
  padding: 6px 14px;
  border: 1px solid var(--ink-600);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.fav-filters__tab--on {
  border-color: var(--teal-400);
  color: var(--teal-300);
}
.fav-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12px;
}
.dream-surface {
  position: relative;
  padding: 20px 24px;
  background: var(--ink-850);
  border: 1px solid var(--ink-700);
  border-radius: 16px;
  overflow: hidden;
}
.dream-surface:hover {
  background: var(--ink-800);
  border-color: var(--ink-600);
}
.fav-skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.fav-link {
  display: block;
  color: inherit;
  text-decoration: none;
}
.fav-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 24px;
}
.fav-date {
  color: var(--text-3);
  font-size: 13px;
}
.fav-card-title {
  margin-top: 10px;
  color: var(--text-1);
  font-size: 18px;
  font-weight: 600;
}
.fav-summary {
  margin-top: 6px;
  color: var(--text-2);
  font-size: 14px;
  line-height: 1.6;
}
.fav-actions {
  margin-top: 12px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
