<script setup lang="ts">
defineProps<{ message: string }>();
</script>

<template>
  <div class="notice-bar" role="status">
    <AppIcon name="circle-alert" :size="16" class="notice-bar__icon" />
    <span class="notice-bar__text">{{ message }}</span>
  </div>
</template>

<style scoped>
.notice-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--ink-800);
  border-radius: 12px;
  border-left: 2px solid var(--clay-500);
  box-shadow: var(--shadow-toast);
  color: var(--text-1);
  font-size: 13px;
  line-height: 1.5;
}
.notice-bar__icon {
  flex: none;
  color: var(--clay-500);
}
</style>
