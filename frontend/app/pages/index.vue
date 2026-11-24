<script setup lang="ts">
import { computed } from 'vue';
import { formatJournalMeta } from '../utils/dream-format';

const { data: dreams, pending, error } = useDreams();

const meta = computed(() => (dreams.value ? formatJournalMeta(dreams.value) : ''));
const count = computed(() => dreams.value?.length ?? 0);
</script>

<template>
  <div>
    <h1 class="page-title">日记流</h1>
    <p v-if="meta" class="page-meta">
      <span class="meta-full">{{ meta }}</span>
      <span class="meta-short">共 {{ count }} 场梦</span>
    </p>

    <div v-if="pending" class="dream-list" role="status">
      <span class="sr-only">正在加载梦境…</span>
      <DreamCardSkeleton v-for="n in 3" :key="n" />
    </div>

    <ErrorBlock
      v-else-if="error"
      variant="block"
      title="加载失败，请确认后端已启动且可访问。"
      :description="error.message"
    />

    <EmptyState
      v-else-if="!dreams || dreams.length === 0"
      title="还没有任何梦境记录。"
      description="对小智说「帮我记录一个梦……」来创建第一条吧"
    />

    <div v-else class="dream-list">
      <DreamCard v-for="d in dreams" :key="d.id" :dream="d" />
    </div>
  </div>
</template>

<style scoped>
.dream-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 24px;
}
.meta-short {
  display: none;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 768px) {
  .meta-full {
    display: none;
  }
  .meta-short {
    display: inline;
  }
}
</style>
