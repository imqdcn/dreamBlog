<script setup lang="ts">
import { computed } from 'vue';
import { linkifyAnswer } from '../../utils/linkify';
import { validateQuestion } from '../../utils/question';
import { formatCost, isIncomplete, terminationLabel, toolStatusLabel } from '../../utils/agent-labels';

const session = useUserSession();
const run = useAgentRun();
const { data: dreams } = useDreams();

const progress = computed(() => run.progress.value);
const result = computed(() => progress.value?.result);
const steps = computed(() => progress.value?.steps ?? []);
const answerSegments = computed(() =>
  result.value ? linkifyAnswer(result.value.answer ?? '', (dreams.value ?? []) as any[]) : []
);

async function ask() {
  const v = validateQuestion(run.question.value);
  if (!v.ok) {
    run.error.value = v.error; // 本地拒绝，不发送请求
    return;
  }
  await run.submit();
}

</script>

<template>
  <div class="assistant">
    <h1 class="page-title">梦境分析助手</h1>
    <EmptyState
      v-if="!session.isLoggedIn.value"
      icon="sparkles"
      title="仅 Owner 登录后可使用梦境分析助手。"
    />

    <template v-else>
      <p class="assistant__link"><AppButton variant="ghost" size="sm" to="/assistant/runs">查看运行记录 →</AppButton></p>

      <form class="surface assistant__card" @submit.prevent="ask">
        <label for="agent-question" class="eyebrow">向助手提问</label>
        <AppTextarea
          id="agent-question"
          v-model="run.question.value"
          :rows="3"
          maxlength="500"
          placeholder="例如：最近一个月我的梦境情绪有什么变化？"
        />
        <div class="assistant__actions">
          <AppButton type="submit" variant="primary" :disabled="run.running.value">
            {{ run.running.value ? '运行中…' : '提问' }}
          </AppButton>
          <AppButton
            v-if="run.running.value"
            variant="secondary"
            :disabled="run.cancelling.value"
            @click="run.cancel()"
          >
            {{ run.cancelling.value ? '取消中…' : '取消' }}
          </AppButton>
        </div>
      </form>

      <ErrorBlock v-if="run.error.value" variant="card" :title="run.error.value" role="alert" />

      <section v-if="steps.length || run.running.value" class="surface assistant__card" aria-live="polite">
        <div class="eyebrow">进度</div>
        <p v-if="run.running.value && steps.length === 0" class="assistant__muted">正在启动…</p>
        <ul class="assistant__steps">
          <li v-for="s in steps" :key="s.step">
            <span v-if="s.phase === 'thinking' && run.running.value">第 {{ s.step }} 步推理中</span>
            <span v-else>第 {{ s.step }} 步</span>
            <span v-if="s.aborted">（已中止）</span>
            <ul v-if="s.tools.length" class="assistant__tools">
              <li v-for="(t, i) in s.tools" :key="i">{{ t.name }}：{{ toolStatusLabel(t.status) }}</li>
            </ul>
          </li>
        </ul>
      </section>

      <section v-if="result" class="surface assistant__card">
        <div class="eyebrow">回答</div>
        <div class="assistant__reason">
          <AppTag :variant="isIncomplete(result.terminationReason) ? 'warning' : 'neutral'">
            {{ terminationLabel(result.terminationReason) }}
          </AppTag>
          <span v-if="isIncomplete(result.terminationReason)" class="assistant__warn" role="status">回答可能不完整</span>
        </div>

        <div class="well assistant__answer"><template v-for="(seg, i) in answerSegments" :key="i"><NuxtLink
              v-if="seg.type === 'dreamLink'"
              :to="seg.to"
              class="assistant__dream-link"
            >{{ seg.text }}</NuxtLink><template v-else>{{ seg.text }}</template></template></div>

        <p class="page-meta">
          共 {{ result.stepCount }} 步 · 总 token {{ result.totalTokens }} · 估算成本 {{ formatCost(result.estimatedCost) }}
        </p>

        <details v-if="steps.length" class="assistant__trace">
          <summary>Trace</summary>
          <ol class="well assistant__trace-body">
            <li v-for="s in steps" :key="s.step">
              第 {{ s.step }} 步<span v-if="s.aborted">（已中止）</span>
              <ul>
                <li v-for="(t, i) in s.tools" :key="i">{{ t.name }}：{{ toolStatusLabel(t.status) }}</li>
                <li v-if="s.tools.length === 0">无工具调用</li>
              </ul>
            </li>
          </ol>
        </details>
      </section>

      <section v-else-if="!run.running.value && steps.length" class="surface assistant__card">
        <p>运行已停止，已保留已展示的 Trace。</p>
        <details class="assistant__trace">
          <summary>Trace</summary>
          <ol class="well assistant__trace-body">
            <li v-for="s in steps" :key="s.step">
              第 {{ s.step }} 步<span v-if="s.aborted">（已中止）</span>
              <ul>
                <li v-for="(t, i) in s.tools" :key="i">{{ t.name }}：{{ toolStatusLabel(t.status) }}</li>
              </ul>
            </li>
          </ol>
        </details>
      </section>
    </template>
  </div>
</template>

<style scoped>
.assistant { display: flex; flex-direction: column; gap: 16px; padding-block: 24px 48px; }
.assistant__link { margin: 0; }
.assistant__card { display: flex; flex-direction: column; gap: 12px; padding: 20px; }
.assistant__actions { display: flex; gap: 8px; }
.assistant__muted { color: var(--text-2); }
.assistant__steps, .assistant__tools { display: flex; flex-direction: column; gap: 6px; margin: 0; }
.assistant__tools { padding-left: 16px; margin-top: 4px; color: var(--text-2); font-size: var(--fs-meta); }
.assistant__reason { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.assistant__warn { color: var(--amber-300); font-size: var(--fs-meta); }
.assistant__answer { padding: 14px 16px; white-space: pre-wrap; line-height: 1.7; color: var(--text-1); }
.assistant__dream-link { color: var(--teal-400); text-decoration: underline; }
.assistant__dream-link:hover { color: var(--teal-300); }
.assistant__trace summary { cursor: pointer; color: var(--text-2); font-size: var(--fs-meta); }
.assistant__trace-body {
  margin: 8px 0 0; padding: 12px 12px 12px 32px; list-style: decimal;
  font-family: var(--font-mono); font-size: 13px; color: var(--text-2);
  display: flex; flex-direction: column; gap: 8px;
}
.assistant__trace-body ul { list-style: none; padding-left: 8px; margin-top: 4px; }
</style>
