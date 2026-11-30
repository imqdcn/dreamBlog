<script setup lang="ts">
import { ref } from 'vue';
import type { Dream, EntryType } from '../types/dream';
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES } from '../types/dream';
import { StudioError, MSG_UNAVAILABLE } from '../composables/useStudio';

const props = defineProps<{ dreams: Dream[] }>();
const emit = defineEmits<{ (e: 'changed'): void }>();

const studio = useStudio();
const busy = ref<string | null>(null);
const error = ref('');
const typeChoice = ref<Record<string, EntryType>>({});

const keyOf = (d: Dream) => d.documentId ?? String(d.id);

function choiceOf(d: Dream): EntryType {
  const id = keyOf(d);
  return typeChoice.value[id] ?? d.entryType ?? 'dream';
}

function onTypeChange(d: Dream, event: Event) {
  const value = (event.target as HTMLSelectElement | null)?.value;
  if (value === 'dream' || value === 'mood' || value === 'diary') {
    typeChoice.value[keyOf(d)] = value;
  }
}

function describe(e: unknown): string {
  return e instanceof StudioError ? (e.status === 0 ? MSG_UNAVAILABLE : e.message) : '操作失败';
}

async function confirm(d: Dream, withType: boolean) {
  const id = keyOf(d);
  busy.value = id;
  error.value = '';
  try {
    const body = withType ? { entryType: choiceOf(d) } : {};
    await studio.request(`/v1/dreams/${encodeURIComponent(id)}/confirm`, { method: 'POST', body });
    emit('changed');
  } catch (e) {
    error.value = describe(e);
  } finally {
    busy.value = null;
  }
}

async function discard(d: Dream) {
  const id = keyOf(d);
  busy.value = id;
  error.value = '';
  try {
    await studio.request(`/v1/dreams/${encodeURIComponent(id)}`, { method: 'DELETE' });
    emit('changed');
  } catch (e) {
    error.value = describe(e);
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <section v-if="dreams.length" class="pending surface" aria-label="待确认的记录">
    <h2 class="pending__title">待确认（{{ dreams.length }}）</h2>
    <p class="pending__hint">这些记录来自小智的模糊触发，确认后才会进入日记流与统计。</p>
    <ErrorBlock v-if="error" variant="card" :title="error" role="alert" />
    <article v-for="d in dreams" :key="keyOf(d)" class="pending__item">
      <div class="pending__meta">
        <AppTag variant="neutral" size="sm">{{ ENTRY_TYPE_META[d.entryType ?? 'dream'].label }}</AppTag>
        <span class="pending__excerpt">{{ d.rawContent.slice(0, 80) }}{{ d.rawContent.length > 80 ? '…' : '' }}</span>
      </div>
      <div class="pending__actions">
        <AppButton variant="primary" size="sm" :disabled="busy === keyOf(d)" @click="confirm(d, false)">确认</AppButton>
        <select class="pending__select" :value="choiceOf(d)" :aria-label="`改类型后确认 ${keyOf(d)}`" @change="onTypeChange(d, $event)">
          <option v-for="t in ENTRY_TYPE_VALUES" :key="t" :value="t">{{ ENTRY_TYPE_META[t].label }}</option>
        </select>
        <AppButton variant="secondary" size="sm" :disabled="busy === keyOf(d)" @click="confirm(d, true)">改类型确认</AppButton>
        <AppButton variant="secondary" size="sm" :disabled="busy === keyOf(d)" @click="discard(d)">丢弃</AppButton>
      </div>
    </article>
  </section>
</template>

<style scoped>
.pending {
  padding: 16px 20px;
  margin-bottom: 20px;
}
.pending__title {
  margin: 0;
  font-size: var(--fs-h3);
  color: var(--text-1);
}
.pending__hint {
  margin: 6px 0 12px;
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.pending__item {
  padding: 12px 0;
  border-top: 1px solid var(--ink-700);
}
.pending__meta {
  display: flex;
  gap: 10px;
  align-items: baseline;
}
.pending__excerpt {
  font-size: var(--fs-body);
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.pending__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}
.pending__select {
  padding: 4px 8px;
  border: 1px solid var(--ink-600);
  border-radius: 8px;
  background: var(--ink-800);
  color: var(--text-1);
  font-family: inherit;
  font-size: var(--fs-meta);
}
</style>
