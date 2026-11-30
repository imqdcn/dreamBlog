<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { StepTrace, TraceEntry } from '../../../types/dream';
import { linkifyAnswer } from '../../../utils/linkify';
import {
  formatCost,
  formatDateTime,
  formatMs,
  isIncomplete,
  terminationLabel,
  toolStatusLabel,
} from '../../../utils/agent-labels';

const route = useRoute();
const runId = route.params.runId as string;
const session = useUserSession();
const studio = useStudio();
const { data: dreams } = useDreams();

const run = ref<any>(null);
const loading = ref(false);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    run.value = await studio.request(`/v1/agent/runs/${encodeURIComponent(runId)}`);
  } catch (e: any) {
    run.value = null;
    error.value = e?.status === 404 ? '未找到这条运行记录。' : e?.message || '运行详情加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (session.isLoggedIn.value) void load();
});

/** 仅 step 条目，按步骤序号升序（需求 13.5） */
const steps = computed<StepTrace[]>(() => {
  const t = run.value?.trace;
  if (!Array.isArray(t)) return [];
  return (t as TraceEntry[])
    .filter((e): e is StepTrace => e?.kind === 'step')
    .slice()
    .sort((a, b) => a.step - b.step);
});

const totalTokens = computed(() => (run.value?.promptTokens ?? 0) + (run.value?.completionTokens ?? 0));
const answerSegments = computed(() =>
  linkifyAnswer(String(run.value?.finalAnswer ?? ''), (dreams.value ?? []) as any[])
);
</script>

<template>
  <div class="run">
    <AppButton variant="ghost" size="sm" to="/assistant/runs" class="run__back">← 返回运行记录</AppButton>
    <EmptyState v-if="!session.isLoggedIn.value" icon="sparkles" title="仅 Owner 登录后可查看运行详情。" />
    <div v-else-if="loading" class="surface run__card" aria-busy="true">
      <AppSkeleton width="40%" :height="14" />
      <AppSkeleton :height="24" />
      <AppSkeleton :height="80" />
    </div>
    <ErrorBlock v-else-if="error" variant="card" :title="error" role="alert" />

    <article v-else-if="run" class="surface run__card">
      <div class="run__meta">
        <span>{{ formatDateTime(run.createdAt) }}</span>
        <AppTag size="sm" :variant="isIncomplete(run.terminationReason) ? 'warning' : 'neutral'">
          {{ terminationLabel(run.terminationReason) }}
        </AppTag>
      </div>
      <h1 class="run__title">{{ run.question }}</h1>

      <p v-if="isIncomplete(run.terminationReason)" class="run__warn" role="status">回答可能不完整</p>
      <div class="well run__answer"><template v-for="(seg, i) in answerSegments" :key="i"><NuxtLink
            v-if="seg.type === 'dreamLink'"
            :to="seg.to"
            class="run__dream-link"
          >{{ seg.text }}</NuxtLink><template v-else>{{ seg.text }}</template></template></div>

      <p class="page-meta">
        共 {{ run.stepCount ?? steps.length }} 步 · 总 token {{ totalTokens }} · 估算成本
        {{ formatCost(run.estimatedCost) }} · 耗时 {{ formatMs(run.durationMs) }}
      </p>

      <div class="eyebrow">时间线</div>
      <p v-if="steps.length === 0" class="run__muted">没有步骤记录。</p>
      <ol v-else class="well run__trace">
        <li v-for="s in steps" :key="s.step">
          <div>
            第 {{ s.step }} 步<span v-if="s.llm?.aborted">（已中止）</span> · LLM 耗时 {{ formatMs(s.llm?.durationMs) }}
          </div>
          <ul>
            <li v-for="(t, i) in s.toolCalls ?? []" :key="t.callId ?? i">
              {{ t.name }}：{{ toolStatusLabel(t.status) }} · 工具耗时 {{ formatMs(t.durationMs) }}
            </li>
            <li v-if="!s.toolCalls || s.toolCalls.length === 0">无工具调用</li>
          </ul>
        </li>
      </ol>
    </article>
  </div>
</template>

<style scoped>
.run { display: flex; flex-direction: column; gap: 16px; padding-block: 24px 48px; }
.run__back { align-self: flex-start; }
.run__card { display: flex; flex-direction: column; gap: 12px; padding: 20px; }
.run__meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--fs-meta); color: var(--text-3); }
.run__title { font-size: var(--fs-h2); font-weight: var(--fw-semibold); color: var(--text-1); }
.run__warn { color: var(--amber-300); font-size: var(--fs-meta); }
.run__muted { color: var(--text-2); }
.run__answer { padding: 14px 16px; white-space: pre-wrap; line-height: 1.7; color: var(--text-1); }
.run__dream-link { color: var(--teal-400); text-decoration: underline; }
.run__dream-link:hover { color: var(--teal-300); }
.run__trace {
  margin: 0; padding: 12px 12px 12px 32px; list-style: decimal;
  font-family: var(--font-mono); font-size: 13px; color: var(--text-2);
  display: flex; flex-direction: column; gap: 8px;
}
.run__trace ul { list-style: none; padding-left: 8px; margin-top: 4px; }
</style>
