<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { formatCost, formatDateTime, formatMs, terminationLabel } from '../../../utils/agent-labels';

interface RunItem {
  runId?: string;
  documentId?: string;
  question: string;
  terminationReason: string;
  totalTokens: number;
  estimatedCost: number;
  durationMs: number;
  createdAt?: string;
}

const session = useUserSession();
const studio = useStudio();

const items = ref<RunItem[]>([]);
const page = ref(1);
const pageCount = ref(1);
const loading = ref(false);
const error = ref('');

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await studio.request<{ items?: RunItem[]; pagination?: { pageCount?: number } }>('/v1/agent/runs', {
      query: { page: p },
    });
    items.value = Array.isArray(res?.items) ? res.items : [];
    page.value = p;
    pageCount.value = res?.pagination?.pageCount ?? 1;
  } catch (e: any) {
    error.value = e?.message || '运行记录加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (session.isLoggedIn.value) void load(1);
});
</script>

<template>
  <div class="runs">
    <AppButton variant="ghost" size="sm" to="/assistant" class="runs__back">← 返回梦境分析助手</AppButton>
    <h1 class="page-title">运行记录</h1>
    <EmptyState v-if="!session.isLoggedIn.value" icon="sparkles" title="仅 Owner 登录后可查看运行记录。" />

    <template v-else>
      <ErrorBlock
        v-if="error"
        variant="card"
        :title="error"
        retryable
        role="alert"
        @retry="load(page)"
      />
      <div v-else-if="loading && items.length === 0" class="runs__list" aria-busy="true">
        <div v-for="n in 3" :key="n" class="runs__card">
          <AppSkeleton width="40%" :height="14" />
          <AppSkeleton :height="18" />
          <AppSkeleton width="60%" :height="14" />
        </div>
      </div>
      <EmptyState v-else-if="items.length === 0" icon="sparkles" title="还没有运行记录。" />

      <div class="runs__list">
        <div v-for="r in items" :key="r.runId ?? r.documentId" class="runs__card">
          <NuxtLink v-if="r.runId" :to="`/assistant/runs/${encodeURIComponent(r.runId)}`" class="runs__link">
            <div class="runs__meta">
              <span>{{ formatDateTime(r.createdAt) }}</span>
              <AppTag size="sm">{{ terminationLabel(r.terminationReason) }}</AppTag>
            </div>
            <div class="runs__title">{{ r.question }}</div>
            <div class="runs__meta">
              总 token {{ r.totalTokens }} · 估算成本 {{ formatCost(r.estimatedCost) }} · 耗时 {{ formatMs(r.durationMs) }}
            </div>
          </NuxtLink>
        </div>
      </div>

      <div v-if="pageCount > 1" class="runs__pager">
        <AppButton variant="secondary" size="sm" :disabled="loading || page <= 1" @click="load(page - 1)">上一页</AppButton>
        <span class="page-meta">第 {{ page }} / {{ pageCount }} 页</span>
        <AppButton variant="secondary" size="sm" :disabled="loading || page >= pageCount" @click="load(page + 1)">下一页</AppButton>
      </div>
    </template>
  </div>
</template>

<style scoped>
.runs { display: flex; flex-direction: column; gap: 16px; padding-block: 24px 48px; }
.runs__back { align-self: flex-start; }
.runs__list { display: flex; flex-direction: column; gap: 12px; }
.runs__card {
  display: flex; flex-direction: column; gap: 8px; padding: 16px 20px;
  background: var(--ink-850); border: 1px solid var(--ink-700); border-radius: 16px;
}
.runs__link { display: flex; flex-direction: column; gap: 8px; color: inherit; text-decoration: none; }
.runs__card:hover { background: var(--ink-800); }
.runs__meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--fs-meta); color: var(--text-3); }
.runs__title { color: var(--text-1); font-size: var(--fs-body); font-weight: var(--fw-medium); }
.runs__pager { display: flex; align-items: center; justify-content: center; gap: 12px; }
</style>
