<script setup lang="ts">
import type { IconName } from '~/utils/icons';

withDefaults(
  defineProps<{
    title: string;
    description?: string;
    actionLabel?: string;
    icon?: IconName;
  }>(),
  { description: undefined, actionLabel: undefined, icon: 'sparkles' },
);

const emit = defineEmits<{ (e: 'action'): void }>();
</script>

<template>
  <div class="empty-state">
    <AppIcon :name="icon" :size="32" class="empty-state__icon" />
    <h2 class="empty-state__title">{{ title }}</h2>
    <p v-if="description" class="empty-state__desc">{{ description }}</p>
    <AppButton v-if="actionLabel" variant="secondary" size="md" @click="emit('action')">
      {{ actionLabel }}
    </AppButton>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 48px 20px;
  text-align: center;
}
.empty-state__icon {
  color: var(--text-3);
}
.empty-state__title {
  margin: 0;
  font-size: 18px;
  font-weight: var(--fw-semibold);
  color: var(--text-1);
}
.empty-state__desc {
  margin: 0;
  max-width: 420px;
  font-size: var(--fs-ui);
  line-height: 1.7;
  color: var(--text-2);
}
</style>
