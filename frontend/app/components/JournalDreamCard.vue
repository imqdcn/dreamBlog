<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ENTRY_TYPE_META, type Dream } from '../types/dream';
import { dreamDateKey } from '../utils/aggregate';
import { resolveEmotion } from '../utils/emotion';
import { fetchDream } from '../composables/useDreams';
import { StudioError, MSG_UNAVAILABLE } from '../composables/useStudio';

const props = defineProps<{
  dream: Dream;
  isOwner: boolean;
  /** 已选中为故事灵感 */
  checked: boolean;
  /** 勾选框禁用（已满 5 条且本条未选中） */
  checkboxDisabled: boolean;
  /** Studio 当前不可用 */
  studioUnavailable: boolean;
}>();

const emit = defineEmits<{
  (e: 'toggle-inspiration', checked: boolean): void;
  (e: 'favorite-changed', value: boolean): void;
  (e: 'tags-changed', tags: string[]): void;
  (e: 'deleted'): void;
}>();

const studio = useStudio();
const session = useUserSession();
const config = useRuntimeConfig();

const docKey = computed(() => props.dream.documentId ?? String(props.dream.id));
const dateText = computed(() => dreamDateKey(props.dream) ?? '');
const barColor = computed(
  () => `color-mix(in srgb, var(--emotion-${resolveEmotion(props.dream.emotion)}) 60%, transparent)`,
);

/* ---------- 读一读原梦 ---------- */
const rawOpen = ref(false);
const rawText = ref<string | null>(null);
const rawLoading = ref(false);
const rawError = ref('');

async function readOriginal() {
  if (rawLoading.value) return;
  if (rawOpen.value) {
    rawOpen.value = false;
    return;
  }
  rawError.value = '';
  if (rawText.value !== null) {
    rawOpen.value = true;
    return;
  }
  rawLoading.value = true;
  try {
    let text: string;
    if (props.dream.documentId) {
      const full = await fetchDream(config.public.strapiUrl as string, props.dream.documentId, {
        token: session.token.value,
        onUnauthorized: () => session.sessionExpired(),
      });
      if (!full) throw new Error('not found');
      text = full.rawContent;
    } else {
      text = props.dream.rawContent;
    }
    rawText.value = text;
    rawOpen.value = true;
  } catch {
    // 失败：仅提示，卡片展示内容保持不变
    rawError.value = '读取原梦失败，请稍后重试';
  } finally {
    rawLoading.value = false;
  }
}

/* ---------- Tag 编辑 ---------- */
const tags = ref<string[]>([...(props.dream.tags ?? [])]);
watch(
  () => props.dream.tags,
  (v) => {
    tags.value = [...(v ?? [])];
  }
);
const tagEditing = ref(false);
const tagInput = ref('');
const tagBusy = ref(false);
const tagError = ref('');

function describeError(e: unknown, fallback: string): string {
  if (e instanceof StudioError) return e.status === 0 ? MSG_UNAVAILABLE : e.message;
  return fallback;
}

async function patchTags(body: { add: string } | { remove: string }) {
  tagBusy.value = true;
  tagError.value = '';
  try {
    const res = await studio.request<{ tags: string[] }>(`/v1/dreams/${encodeURIComponent(docKey.value)}/tags`, {
      method: 'PATCH',
      body,
    });
    tags.value = Array.isArray(res?.tags) ? res.tags : tags.value;
    emit('tags-changed', [...tags.value]);
    return true;
  } catch (e) {
    tagError.value = describeError(e, 'Tag 更新失败');
    return false;
  } finally {
    tagBusy.value = false;
  }
}

async function addTag() {
  if (tagBusy.value) return;
  const value = tagInput.value.trim();
  if (value.length < 1) {
    tagError.value = 'Tag 不能为空';
    return;
  }
  if (value.length > 20) {
    tagError.value = 'Tag 不能超过 20 个字符';
    return;
  }
  if (!tags.value.includes(value) && tags.value.length >= 10) {
    tagError.value = '最多 10 个 Tag';
    return;
  }
  if (await patchTags({ add: value })) tagInput.value = '';
}

async function removeTag(t: string) {
  if (tagBusy.value) return;
  await patchTags({ remove: t });
}

/* ---------- 删除（三种类型都可用） ---------- */
const deleting = ref(false);
const deleteError = ref('');

async function removeEntry() {
  if (deleting.value) return;
  if (!confirm('删除后不可恢复，确认删除这条记录？')) return;
  deleting.value = true;
  deleteError.value = '';
  try {
    await studio.request(`/v1/dreams/${encodeURIComponent(docKey.value)}`, { method: 'DELETE' });
    emit('deleted');
  } catch (e) {
    deleteError.value = describeError(e, '删除失败');
  } finally {
    deleting.value = false;
  }
}

/* ---------- 珍藏 ---------- */
const favorite = ref(props.dream.isFavorite === true);
watch(
  () => props.dream.isFavorite,
  (v) => {
    favorite.value = v === true;
  }
);
const favBusy = ref(false);
const favError = ref('');

async function toggleFavorite() {
  if (favBusy.value) return;
  favBusy.value = true;
  favError.value = '';
  const target = !favorite.value;
  try {
    const res = await studio.request<{ isFavorite: boolean }>(
      `/v1/dreams/${encodeURIComponent(docKey.value)}/favorite`,
      { method: 'PUT', body: { isFavorite: target } }
    );
    favorite.value = typeof res?.isFavorite === 'boolean' ? res.isFavorite : target;
    emit('favorite-changed', favorite.value);
  } catch (e) {
    favError.value = describeError(e, '珍藏操作失败');
  } finally {
    favBusy.value = false;
  }
}
</script>

<template>
  <article class="dream-surface journal-card" :style="{ '--bar': barColor }">
    <div class="meta">
      <AppTag variant="neutral" size="sm">{{ ENTRY_TYPE_META[dream.entryType ?? 'dream'].label }}</AppTag>
      <EmotionPill :emotion="dream.emotion" />
      <span class="meta__date">{{ dateText }}</span>
      <AppCheckbox
        v-if="isOwner"
        class="inspire"
        label="作为故事灵感"
        :model-value="checked"
        :disabled="checkboxDisabled"
        @update:model-value="(v: boolean) => emit('toggle-inspiration', v)"
      />
    </div>

    <div class="title">{{ dream.title || '未命名的梦' }}</div>

    <div v-if="tags.length" class="tags">
      <AppTag
        v-for="t in tags"
        :key="t"
        variant="neutral"
        size="sm"
        :removable="isOwner && tagEditing"
        :remove-label="`移除 Tag ${t}`"
        @remove="!tagBusy && !studioUnavailable && removeTag(t)"
      >
        {{ t }}
      </AppTag>
    </div>

    <div class="actions">
      <button type="button" class="link-btn" :disabled="rawLoading" @click="readOriginal">
        {{ rawLoading ? '读取中…' : rawOpen ? '收起原梦' : '读一读原梦' }}
      </button>
      <NuxtLink :to="`/dream/${docKey}`" class="link-btn">详情</NuxtLink>
      <template v-if="isOwner">
        <button type="button" class="link-btn" @click="tagEditing = !tagEditing">
          {{ tagEditing ? '完成' : '编辑标签' }}
        </button>
        <button
          type="button"
          class="link-btn"
          :class="{ 'link-btn--fav': favorite }"
          :disabled="favBusy || studioUnavailable"
          :aria-pressed="favorite"
          @click="toggleFavorite"
        >
          {{ favorite ? '★ 已珍藏' : '☆ 珍藏' }}
        </button>
        <button type="button" class="link-btn" :disabled="deleting || studioUnavailable" @click="removeEntry">
          {{ deleting ? '删除中…' : '删除' }}
        </button>
        <span v-if="studioUnavailable" class="hint">服务暂不可用</span>
      </template>
    </div>

    <!-- 纯文本渲染：mustache 插值会转义 HTML，不使用 v-html -->
    <div v-if="rawOpen && rawText !== null" class="well raw">{{ rawText }}</div>
    <div v-if="rawError" role="alert" class="inline-err"><ErrorBlock variant="card" :title="rawError" /></div>

    <form v-if="isOwner && tagEditing" class="tag-form" @submit.prevent="addTag">
      <AppInput
        v-model="tagInput"
        class="tag-form__input"
        type="text"
        maxlength="40"
        placeholder="新增 Tag（1–20 个字符）"
        aria-label="新增 Tag"
        :disabled="tagBusy || studioUnavailable"
      />
      <AppButton type="submit" variant="secondary" size="sm" :disabled="tagBusy || studioUnavailable">添加</AppButton>
    </form>
    <div v-if="tagError" role="alert" class="inline-err"><ErrorBlock variant="card" :title="tagError" /></div>
    <div v-if="favError" role="alert" class="inline-err"><ErrorBlock variant="card" :title="favError" /></div>
    <div v-if="deleteError" role="alert" class="inline-err"><ErrorBlock variant="card" :title="deleteError" /></div>
  </article>
</template>

<style scoped>
.dream-surface {
  position: relative;
  padding: 20px 24px;
  background: var(--ink-850);
  border: 1px solid var(--ink-700);
  border-radius: 16px;
  overflow: hidden;
}
.dream-surface::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--bar, transparent);
}
.dream-surface:hover {
  background: var(--ink-800);
  border-color: var(--ink-600);
}
.meta {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 24px;
}
.meta__date {
  font-size: 13px;
  color: var(--text-3);
}
.inspire {
  margin-left: auto;
}
.title {
  margin-top: 12px;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-1);
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-top: 14px;
}
.link-btn {
  background: none;
  border: 0;
  padding: 0;
  color: var(--teal-400);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  text-decoration: none;
}
.link-btn--fav {
  color: var(--amber-300);
}
.link-btn:disabled {
  color: var(--text-3);
  cursor: not-allowed;
}
.hint {
  color: var(--text-3);
  font-size: 12px;
}
.raw {
  margin-top: 12px;
  padding: 14px 16px;
  font-size: 15px;
  line-height: 1.8;
  color: var(--text-1);
  white-space: pre-wrap;
}
.inline-err {
  margin-top: 10px;
}
.tag-form {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 12px;
}
.tag-form__input {
  flex: 1;
}
@media (max-width: 768px) {
  .dream-surface {
    padding: 16px;
    border-radius: 14px;
  }
}
</style>
