<script setup lang="ts">
import { computed, ref } from 'vue';
import { excerpt } from '../../utils/excerpt';

const { data, pending, refresh } = useStories();
const session = useUserSession();
const studio = useStudio();

const stories = computed(() => data.value?.items ?? []);
const loadError = computed(() => data.value?.error);

const busy = ref<string | null>(null);
const actionError = ref('');

function formatDate(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tagsOf(s: object): string[] {
  const raw: unknown = (s as { tags?: unknown }).tags;
  return Array.isArray(raw) ? (raw as unknown[]).filter((t): t is string => typeof t === 'string') : [];
}

function keyOf(s: { documentId?: string; id: number }): string {
  return s.documentId ?? String(s.id);
}

async function remove(s: { documentId?: string; id: number }) {
  if (busy.value) return;
  busy.value = keyOf(s);
  actionError.value = '';
  try {
    await studio.request(`/v1/stories/${encodeURIComponent(keyOf(s))}`, { method: 'DELETE' });
    await refresh();
  } catch (e: any) {
    actionError.value = e?.message ? `删除失败：${e.message}` : '删除失败，故事已保留，请稍后重试';
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="stories">
    <h2 class="stories__heading">梦的另一种可能</h2>

    <ErrorBlock v-if="actionError" variant="card" :title="actionError" role="alert" />

    <div v-if="pending && stories.length === 0" class="stories__list" aria-busy="true">
      <div v-for="n in 3" :key="n" class="story-card">
        <AppSkeleton width="40%" :height="14" />
        <AppSkeleton width="60%" :height="20" />
        <AppSkeleton :height="14" />
      </div>
      <p class="stories__sr">正在加载故事…</p>
    </div>

    <template v-else>
      <EmptyState
        v-if="stories.length === 0 && !loadError"
        title="还没有故事。"
        description="Owner 登录后，可以在「梦境手记」中勾选几场梦作为灵感，创作第一个故事"
      />

      <div class="stories__list">
        <article v-for="s in stories" :key="keyOf(s)" class="story-card">
          <NuxtLink :to="`/stories/${keyOf(s)}`" class="story-card__link">
            <div class="story-card__meta">
              <span>{{ formatDate(s.createdAt) }}</span>
              <AppTag v-for="t in tagsOf(s)" :key="t" size="sm">{{ t }}</AppTag>
            </div>
            <div class="story-card__title">{{ s.title || '未命名的故事' }}</div>
            <div class="story-card__summary">{{ excerpt(s.content ?? '') }}</div>
            <div class="story-card__meta">来源 {{ s.sourceDreams.length }} 场梦</div>
          </NuxtLink>
          <div v-if="session.isLoggedIn.value" class="story-card__actions">
            <AppButton
              variant="danger"
              size="sm"
              :disabled="busy !== null"
              :loading="busy === keyOf(s)"
              loading-text="删除中…"
              @click="remove(s)"
            >
              删除
            </AppButton>
          </div>
        </article>
      </div>

      <ErrorBlock
        v-if="loadError"
        variant="card"
        title="故事加载失败，已显示部分内容。"
        retryable
        retry-label="重试"
        role="alert"
        @retry="refresh()"
      />
    </template>
  </div>
</template>

<style scoped>
.stories__heading {
  margin: 0 0 16px;
}
.stories__list {
  display: grid;
  gap: 12px;
  margin-bottom: 16px;
}
.stories__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.story-card {
  display: grid;
  gap: 8px;
  padding: 16px;
  background: var(--ink-850);
  border: 1px solid var(--ink-700);
  border-radius: 16px;
  transition:
    background-color var(--dur-1) var(--ease-out),
    border-color var(--dur-1) var(--ease-out);
}
.story-card:hover {
  background: var(--ink-800);
  border-color: var(--ink-600);
}
.story-card__link {
  display: grid;
  gap: 8px;
  color: inherit;
  text-decoration: none;
}
.story-card__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-meta);
  color: var(--text-2);
}
.story-card__title {
  font-size: var(--fs-h3);
  font-weight: var(--fw-medium);
  color: var(--text-1);
}
.story-card__summary {
  color: var(--text-2);
  line-height: 1.7;
}
.story-card__actions {
  display: flex;
}
</style>
