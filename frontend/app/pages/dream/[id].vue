<script setup lang="ts">
definePageMeta({ width: 'prose' });
import { formatDateTime } from '../../utils/dream-format';
import { ENTRY_TYPE_META } from '../../types/dream';

const route = useRoute();
const config = useRuntimeConfig();
const session = useUserSession();
const baseUrl = config.public.strapiUrl as string;
const id = route.params.id as string;

const { data: dream, pending, error } = await useAsyncData(`dream-${id}`, () =>
  fetchDream(baseUrl, id, {
    token: session.token.value,
    onUnauthorized: () => session.sessionExpired(),
  })
);
</script>

<template>
  <div class="dream-detail">
    <NuxtLink to="/" class="dream-detail__back">
      <AppIcon name="arrow-left" :size="16" />
      <span>返回日记流</span>
    </NuxtLink>

    <div v-if="pending" class="dream-detail__loading" role="status">
      <p class="dream-detail__loading-text">加载中…</p>
      <AppSkeleton height="38px" width="70%" />
      <AppSkeleton height="20px" width="40%" />
      <AppSkeleton height="96px" />
    </div>

    <ErrorBlock v-else-if="error || !dream" variant="block" title="未找到这条记录。" />

    <article v-else class="dream-detail__body">
      <h1 class="dream-detail__title">{{ dream.title || '未命名的梦' }}</h1>

      <div class="dream-detail__meta">
        <AppTag variant="neutral" size="sm">{{ ENTRY_TYPE_META[dream.entryType ?? 'dream'].label }}</AppTag>
        <EmotionPill :emotion="dream.emotion" />
        <span class="dream-detail__date">{{ formatDateTime(dream.dreamedAt || dream.createdAt) }}</span>
        <AppTag
          v-if="(dream.entryType ?? 'dream') === 'dream' && typeof dream.clarity === 'number'"
          variant="neutral"
          size="sm"
        >
          清晰度 {{ dream.clarity }}/5
        </AppTag>
      </div>

      <p v-if="dream.summary" class="dream-detail__summary">{{ dream.summary }}</p>

      <section v-if="dream.keywords && dream.keywords.length" class="dream-detail__section">
        <div class="eyebrow">关键词</div>
        <div class="dream-detail__tags">
          <AppTag v-for="k in dream.keywords" :key="k" variant="neutral">{{ k }}</AppTag>
        </div>
      </section>

      <section class="dream-detail__section">
        <div class="eyebrow">原始口述</div>
        <div class="well dream-detail__raw">{{ dream.rawContent }}</div>
      </section>
    </article>
  </div>
</template>

<style scoped>
.dream-detail__back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 20px;
  font-size: 14px;
  color: var(--text-2);
  text-decoration: none;
}
.dream-detail__back:hover {
  color: var(--text-1);
}
.dream-detail__loading {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.dream-detail__loading-text {
  margin: 0;
  font-size: var(--fs-ui);
  color: var(--text-3);
}
.dream-detail__body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.dream-detail__title {
  margin: 0;
  font-size: 38px;
  font-weight: 500;
  line-height: 1.25;
  color: var(--text-1);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dream-detail__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.dream-detail__date {
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.dream-detail__summary {
  margin: 0;
  font-size: 16px;
  line-height: 1.8;
  color: var(--text-2);
}
.dream-detail__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dream-detail__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.dream-detail__raw {
  padding: 16px;
  border: 1px solid var(--ink-600);
  border-radius: 10px;
  font-size: 15px;
  line-height: 1.8;
  color: var(--text-1);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
