<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  initialSelection,
  select,
  deselect,
  clear,
  isCheckboxDisabled,
  type SelectionState,
} from '../utils/story-selection';
import { excerpt } from '../utils/excerpt';

interface NewStory {
  documentId?: string;
  title: string;
  content: string;
  tags?: string[];
}

const route = useRoute();
const router = useRouter();
const { data: dreams, pending, error, refresh } = useDreams();
const { data: pendingDreams, refresh: refreshPending } = usePendingDreams();
const session = useUserSession();
const studio = useStudio();

const isOwner = computed(() => session.isLoggedIn.value);
const studioUnavailable = computed(() => studio.unavailable.value);

const selection = ref<SelectionState>(initialSelection);
const createdStories = ref<NewStory[]>([]);
const showRecord = ref(false);

const keyOf = (d: { documentId?: string; id: number }) => d.documentId ?? String(d.id);

const titles = computed<Record<string, string>>(() => {
  const m: Record<string, string> = {};
  for (const d of dreams.value ?? []) m[keyOf(d)] = d.title || '未命名的梦';
  return m;
});

function toggle(id: string, checked: boolean) {
  selection.value = checked ? select(selection.value, id) : deselect(selection.value, id);
}

function onCreated(story: NewStory) {
  // 成功：清空选择，并把新 Story 置顶展示
  selection.value = clear(selection.value);
  createdStories.value = [story, ...createdStories.value];
}

function openRecord() {
  showRecord.value = true;
}

async function onPendingChanged() {
  await Promise.all([refresh(), refreshPending()]);
}

function closeRecord() {
  showRecord.value = false;
  if (route.query.record) {
    const { record: _record, ...rest } = route.query;
    void router.replace({ query: rest });
  }
}

// /journal?record=1 打开弹窗（仅 Owner）
watch(
  () => [route.query.record, isOwner.value] as const,
  ([rec, owner]) => {
    if (rec === '1' && owner) showRecord.value = true;
  },
  { immediate: true }
);

// 探测 Studio 可用性：不可用时写入入口显示“服务暂不可用”，不影响页面加载
onMounted(() => {
  if (isOwner.value) {
    studio.request('/health', { anonymous: true }).catch(() => {
      /* unavailable 状态已由客户端设置 */
    });
  }
});
</script>

<template>
  <div>
    <div class="head">
      <h2 class="page-title">梦境手记</h2>
      <template v-if="isOwner">
        <AppButton variant="primary" :disabled="studioUnavailable" @click="openRecord">记录</AppButton>
        <span v-if="studioUnavailable" class="hint">服务暂不可用</span>
      </template>
    </div>

    <PendingEntriesPanel v-if="(pendingDreams?.length ?? 0) > 0" :dreams="pendingDreams ?? []" @changed="onPendingChanged" />

    <StoryComposer
      v-if="isOwner"
      :selection="selection"
      :studio-unavailable="studioUnavailable"
      :titles="titles"
      @clear="selection = clear(selection)"
      @created="onCreated"
    />

    <section v-if="createdStories.length" class="new-stories" aria-label="新生成的故事">
      <div v-for="(s, i) in createdStories" :key="s.documentId ?? i" class="surface story-new">
        <div class="story-new__title">{{ s.title }}</div>
        <div class="story-new__summary">{{ excerpt(s.content, 120) }}</div>
        <div v-if="s.tags && s.tags.length" class="story-new__tags">
          <AppTag v-for="t in s.tags" :key="t" variant="neutral" size="sm">{{ t }}</AppTag>
        </div>
      </div>
      <NuxtLink to="/stories" class="more">在「梦的另一种可能」查看全部 →</NuxtLink>
    </section>

    <div v-if="pending" class="state-loading" role="status">
      <p class="page-meta">正在加载梦境…</p>
      <AppSkeleton height="120px" />
    </div>

    <ErrorBlock
      v-else-if="error"
      variant="block"
      title="加载失败，请确认后端已启动且可访问。"
      :description="error.message"
    />

    <EmptyState v-else-if="!dreams || dreams.length === 0" title="还没有任何梦境记录。" />

    <div v-else class="list">
      <JournalDreamCard
        v-for="d in dreams"
        :key="keyOf(d)"
        :dream="d"
        :is-owner="isOwner"
        :checked="selection.selected.includes(keyOf(d))"
        :checkbox-disabled="isCheckboxDisabled(selection, keyOf(d))"
        :studio-unavailable="studioUnavailable"
        @toggle-inspiration="(c: boolean) => toggle(keyOf(d), c)"
        @deleted="refresh()"
      />
    </div>

    <RecordEntryDialog
      v-if="showRecord && isOwner"
      :studio-unavailable="studioUnavailable"
      @close="closeRecord"
      @saved="refresh()"
    />
  </div>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}
.head .page-title {
  margin: 0 auto 0 0;
}
.hint {
  color: var(--text-3);
  font-size: 12px;
}
.new-stories {
  margin-bottom: 20px;
}
.story-new {
  padding: 16px 20px;
  margin-bottom: 10px;
}
.story-new__title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-1);
}
.story-new__summary {
  margin-top: 6px;
  font-size: 14px;
  color: var(--text-2);
}
.story-new__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.more {
  color: var(--teal-400);
  font-size: 13px;
}
.state-loading {
  display: grid;
  gap: 12px;
}
.list {
  display: grid;
  gap: 16px;
}
</style>
