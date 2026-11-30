<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <section class="chart-card">
    <h3 class="chart-card__title">{{ title }}</h3>
    <div class="chart-card__body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.chart-card {
  width: 100%;
  max-width: 448px;
  box-sizing: border-box;
  padding: 20px;
  background: var(--ink-850);
  border: 1px solid var(--ink-700);
  border-radius: 16px;
}
.chart-card__title {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-1);
}
.chart-card__body {
  height: 220px;
}
.chart-card__body :deep(.chart) {
  width: 100%;
  height: 100%;
}
</style>
