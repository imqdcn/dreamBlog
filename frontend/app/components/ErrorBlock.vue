<script setup lang="ts">
withDefaults(
  defineProps<{
    variant: 'block' | 'card';
    title: string;
    description?: string;
    retryable?: boolean;
    retryLabel?: string;
  }>(),
  { description: undefined, retryable: false, retryLabel: '重试' },
);

const emit = defineEmits<{ (e: 'retry'): void }>();
</script>

<template>
  <div v-if="variant === 'block'" class="error-block error-block--block">
    <AppIcon name="circle-alert" :size="32" class="error-block__icon" />
    <p class="error-block__title">{{ title }}</p>
    <p v-if="description" class="error-block__desc">{{ description }}</p>
    <AppButton v-if="retryable" variant="secondary" size="sm" @click="emit('retry')">
      {{ retryLabel }}
    </AppButton>
  </div>
  <div v-else class="error-block error-block--card">
    <AppIcon name="circle-alert" :size="16" class="error-block__icon error-block__icon--card" />
    <div class="error-block__body">
      <p class="error-block__title">{{ title }}</p>
      <p v-if="description" class="error-block__desc">{{ description }}</p>
    </div>
    <AppButton v-if="retryable" variant="secondary" size="sm" @click="emit('retry')">
      {{ retryLabel }}
    </AppButton>
  </div>
</template>

<style scoped>
.error-block {
  color: var(--text-1);
}
.error-block__icon {
  color: var(--clay-500);
  flex: none;
}
.error-block__title,
.error-block__desc {
  overflow-wrap: anywhere;
  min-width: 0;
  margin: 0;
}
.error-block--block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 48px 20px;
  text-align: center;
}
.error-block--block .error-block__title {
  font-size: 16px;
  font-weight: var(--fw-semibold);
}
.error-block--block .error-block__desc {
  font-size: var(--fs-ui);
  color: var(--text-2);
}
.error-block--card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  background: rgba(201, 113, 92, 0.1);
  border-radius: var(--r-md);
  border-left: 2px solid var(--clay-500);
}
.error-block__icon--card {
  margin-top: 2px;
}
.error-block__body {
  flex: 1;
  min-width: 0;
}
.error-block--card .error-block__title {
  font-size: var(--fs-ui);
  font-weight: var(--fw-medium);
}
.error-block--card .error-block__desc {
  margin-top: 2px;
  font-size: var(--fs-micro);
  color: var(--text-2);
}
</style>
