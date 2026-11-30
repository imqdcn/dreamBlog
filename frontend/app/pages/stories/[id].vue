<script setup lang="ts">
definePageMeta({ width: 'prose' });
import { computed, ref } from 'vue';
import { normalizeStory } from '../../composables/useStories';

const route = useRoute();
const config = useRuntimeConfig();
const baseUrl = (config.public.strapiUrl as string).replace(/\/$/, '');
const id = route.params.id as string;
const session = useUserSession();
const studio = useStudio();

const { data: story, pending, error } = await useAsyncData(`story-${id}`, async () => {
  try {
    const res = (await ($fetch as unknown as (u: string, o?: Record<string, unknown>) => Promise<unknown>)(
      `${baseUrl}/api/stories/${encodeURIComponent(id)}`,
      {
        params: { populate: 'sourceDreams' },
        headers: session.token.value ? { Authorization: `Bearer ${session.token.value}` } : undefined,
      },
    )) as { data?: any };
    return res.data ? normalizeStory(res.data) : null;
  } catch (e) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    if (status === 401) session.sessionExpired();
    throw e;
  }
});

const deleting = ref(false);
const deleteError = ref('');

function formatDate(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const tags = computed<string[]>(() => {
  const t = (story.value as any)?.tags;
  return Array.isArray(t) ? t.filter((x: unknown): x is string => typeof x === 'string') : [];
});

/** 来源列表以 sourceSnapshot 为准（保持顺序），用实时 sourceDreams 判断是否仍存在 */
const sources = computed(() => {
  const s = story.value;
  if (!s) return [];
  const live = new Set(s.sourceDreams.map((d) => d.documentId));
  const snapshot = Array.isArray((s as any).sourceSnapshot) ? ((s as any).sourceSnapshot as any[]) : [];
  return snapshot.map((x) => ({
    documentId: String(x?.documentId ?? ''),
    title: typeof x?.title === 'string' && x.title ? x.title : '未命名的梦',
    exists: live.has(x?.documentId),
  }));
});

async function remove() {
  if (deleting.value) return;
  deleting.value = true;
  deleteError.value = '';
  try {
    await studio.request(`/v1/stories/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await navigateTo('/stories');
  } catch (e: any) {
    deleteError.value = e?.message ? `删除失败：${e.message}` : '删除失败，故事已保留，请稍后重试';
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <div class="story">
    <AppButton to="/stories" variant="ghost" size="sm" icon="arrow-left">返回故事列表</AppButton>

    <div v-if="pending" class="story__loading" aria-busy="true">
      <AppSkeleton width="40%" :height="14" />
      <AppSkeleton width="70%" :height="28" />
      <AppSkeleton :height="120" />
      <p class="story__sr">加载中…</p>
    </div>
    <EmptyState v-else-if="error || !story" title="未找到这个故事。" icon="circle-alert" />

    <article v-else class="story__article">
      <div class="story__meta">
        <span>{{ formatDate(story.createdAt) }}</span>
        <AppTag v-for="t in tags" :key="t" size="sm">{{ t }}</AppTag>
      </div>

      <h1 class="story__title">{{ story.title || '未命名的故事' }}</h1>

      <div class="story__body">{{ story.content }}</div>

      <div class="story__label">来源 {{ sources.length }} 场梦</div>
      <ul v-if="sources.length" class="story__sources">
        <li v-for="(src, i) in sources" :key="`${src.documentId}-${i}`">
          <NuxtLink v-if="src.exists" :to="`/dream/${src.documentId}`">{{ src.title }}</NuxtLink>
          <span v-else class="story__missing">该梦已不存在</span>
        </li>
      </ul>

      <div v-if="session.isLoggedIn.value" class="story__actions">
        <ErrorBlock v-if="deleteError" variant="card" :title="deleteError" role="alert" />
        <AppButton
          variant="danger"
          :disabled="deleting"
          :loading="deleting"
          loading-text="删除中…"
          @click="remove"
        >
          删除故事
        </AppButton>
      </div>
    </article>
  </div>
</template>

<style scoped>
.story__loading,
.story__article {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}
.story__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.story__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-meta);
  color: var(--text-2);
}
.story__title {
  margin: 0;
  font-size: var(--fs-h2);
  color: var(--text-1);
}
.story__body {
  font-size: 16px;
  line-height: 1.8;
  color: var(--text-1);
  white-space: pre-wrap;
}
.story__label {
  margin-top: 8px;
  font-size: var(--fs-meta);
  color: var(--text-2);
}
.story__sources {
  margin: 0;
  padding-left: 20px;
  display: grid;
  gap: 4px;
}
.story__sources a {
  color: var(--teal-400);
}
.story__missing {
  color: var(--text-3);
}
.story__actions {
  display: grid;
  gap: 12px;
  justify-items: start;
  margin-top: 8px;
}
</style>
