<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { StudioError, MSG_UNAVAILABLE } from '../composables/useStudio';
import { useFocusTrap } from '../composables/useFocusTrap';
import { counterState, validateDream } from '../utils/record-form';

const POLL_INTERVAL_MS = 2000;
const POLL_MAX_MS = 60000;

defineProps<{ studioUnavailable: boolean }>();
const emit = defineEmits<{
  (e: 'close'): void;
  /** 新梦已保存（含加工完成），父级刷新列表 */
  (e: 'saved'): void;
}>();

type Phase = 'idle' | 'submitting' | 'pending' | 'done' | 'failed' | 'timeout';

const studio = useStudio();
const text = ref('');
const phase = ref<Phase>('idle');
const error = ref('');
const documentId = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
let startedAt = 0;
let disposed = false;

const counter = computed(() => counterState(text.value));
const root = ref<HTMLElement | null>(null);
// 本组件仅在弹窗打开时由父级挂载，因此焦点陷阱随挂载注册
useFocusTrap(root, { onEscape: () => close() });

let prevOverflow = '';
onMounted(() => {
  prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
});

function stopPolling() {
  if (timer) clearTimeout(timer);
  timer = undefined;
}

function schedulePoll() {
  stopPolling();
  timer = setTimeout(poll, POLL_INTERVAL_MS);
}

async function poll() {
  if (disposed) return;
  if (Date.now() - startedAt >= POLL_MAX_MS) {
    phase.value = 'timeout';
    return;
  }
  try {
    const res = await studio.request<{ status: 'pending' | 'done' | 'failed'; error?: string }>(
      `/v1/dreams/${encodeURIComponent(documentId.value)}/enrichment`
    );
    if (disposed) return;
    if (res.status === 'done') {
      phase.value = 'done';
      emit('saved');
      return;
    }
    if (res.status === 'failed') {
      phase.value = 'failed';
      return;
    }
  } catch (e) {
    if (disposed) return;
    // 会话失效或服务不可用时停止轮询
    if (e instanceof StudioError && (e.status === 401 || e.status === 0)) {
      error.value = e.status === 0 ? MSG_UNAVAILABLE : e.message;
      phase.value = 'timeout';
      return;
    }
  }
  schedulePoll();
}

function beginPolling() {
  phase.value = 'pending';
  startedAt = Date.now();
  schedulePoll();
}

async function submit() {
  if (phase.value === 'submitting' || phase.value === 'pending') return;
  const msg = validateDream(text.value);
  if (msg) {
    error.value = msg;
    return;
  }
  error.value = '';
  phase.value = 'submitting';
  try {
    const res = await studio.request<{ dream: { documentId: string }; enrichment: string }>('/v1/dreams', {
      method: 'POST',
      body: { content: text.value },
    });
    documentId.value = res.dream.documentId;
    emit('saved');
    beginPolling();
  } catch (e) {
    phase.value = 'idle';
    error.value = e instanceof StudioError ? (e.status === 0 ? MSG_UNAVAILABLE : e.message) : '保存失败';
  }
}

async function retry() {
  error.value = '';
  try {
    await studio.request(`/v1/dreams/${encodeURIComponent(documentId.value)}/enrich`, { method: 'POST' });
    beginPolling();
  } catch (e) {
    error.value = e instanceof StudioError ? (e.status === 0 ? MSG_UNAVAILABLE : e.message) : '重试失败';
  }
}

function close() {
  stopPolling();
  emit('close');
}

onBeforeUnmount(() => {
  document.body.style.overflow = prevOverflow;
  disposed = true;
  stopPolling();
});
</script>

<template>
  <Teleport to="body">
    <div class="record">
      <div class="record__overlay" aria-hidden="true" @click="close" />
      <div ref="root" class="record__dialog" role="dialog" aria-modal="true" aria-label="记录一场梦">
        <h3 class="record__title">记录一场梦</h3>

        <p v-if="studioUnavailable" class="record__error" role="alert">服务暂不可用</p>

        <form v-if="phase === 'idle' || phase === 'submitting'" @submit.prevent="submit">
          <AppTextarea
            v-model="text"
            class="record__input"
            aria-label="梦的内容"
            placeholder="把昨晚的梦写下来…"
            :counter="counter"
            :disabled="phase === 'submitting'"
          />
          <p v-if="error" class="record__error" role="alert">{{ error }}</p>
          <div class="record__actions">
            <AppButton variant="secondary" size="lg" @click="close">取消</AppButton>
            <AppButton
              variant="primary"
              size="lg"
              type="submit"
              :loading="phase === 'submitting'"
              loading-text="保存中…"
              :disabled="studioUnavailable"
              class="record__save"
            >
              保存
            </AppButton>
          </div>
        </form>

        <div v-else class="record__status" role="status">
          <p v-if="phase === 'pending'" class="record__line">
            <span class="record__ring" aria-hidden="true" />梦已保存，AI 正在加工中…
          </p>
          <p v-else-if="phase === 'done'" class="record__line record__line--done">
            <AppIcon name="circle-check" :size="16" />已完成：标题、摘要与情绪已生成
          </p>
          <p v-else-if="phase === 'failed'" class="record__line record__line--failed">
            <AppIcon name="circle-alert" :size="16" />加工失败，原文已保留，可重试。
          </p>
          <p v-else class="record__line">加工仍在进行或状态暂不可用，稍后刷新页面查看。</p>
          <p v-if="error" class="record__error" role="alert">{{ error }}</p>
          <div class="record__actions">
            <AppButton v-if="phase === 'failed'" variant="primary" size="lg" @click="retry">重试加工</AppButton>
            <AppButton variant="secondary" size="lg" @click="close">关闭</AppButton>
          </div>
        </div>

        <button type="button" class="record__x" aria-label="关闭" @click="close">
          <AppIcon name="x" :size="20" />
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.record {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
}
.record__overlay {
  position: absolute;
  inset: 0;
  background: var(--overlay);
}
.record__dialog {
  position: relative;
  box-sizing: border-box;
  width: 560px;
  max-width: 100%;
  max-height: 100%;
  overflow-y: auto;
  padding: 24px;
  background: var(--ink-850);
  border: 1px solid var(--ink-600);
  border-radius: 20px;
  box-shadow: var(--shadow-dialog);
}
.record__title {
  margin: 0 0 16px;
  padding-right: 32px;
  font-size: var(--fs-h3);
  font-weight: 600;
  color: var(--text-1);
}
.record__input :deep(.app-textarea__field) {
  height: 240px;
  resize: none;
}
.record__actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 16px;
}
.record__save {
  font-weight: 500;
}
.record__error {
  margin: 8px 0 0;
  font-size: var(--fs-meta);
  color: var(--clay-500);
}
.record__line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--fs-body);
  color: var(--text-1);
}
.record__line--done :deep(svg) {
  color: var(--teal-300);
}
.record__line--failed :deep(svg) {
  color: var(--clay-500);
}
.record__ring {
  flex: none;
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  border: 2px solid var(--teal-400);
  border-right-color: transparent;
  border-radius: 50%;
  animation: record-spin 0.8s linear infinite;
}
@keyframes record-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .record__ring {
    animation-duration: 2.4s;
  }
}
.record__x {
  position: absolute;
  top: 20px;
  right: 20px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
}
.record__x:hover {
  color: var(--text-1);
}
.record__x:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
  border-radius: 4px;
}
</style>
