<script setup lang="ts">
// 占位页：不发起任何请求（需求 4.12）
</script>

<template>
  <main class="archive-placeholder" aria-labelledby="archive-title">
    <section class="surface archive-card">
      <AppIcon name="swords" :size="32" class="archive-icon" />
      <h1 id="archive-title" class="archive-title">存档冒险</h1>
      <AppTag variant="warning" size="md">即将推出</AppTag>
      <p class="hint">这里将成为把梦境延伸为可存档冒险的地方，敬请期待。</p>
      <NuxtLink to="/" class="back-link">返回首页</NuxtLink>
    </section>
  </main>
</template>

<style scoped>
.archive-placeholder {
  display: flex;
  justify-content: center;
  padding: var(--sp-16) var(--sp-4);
}
.archive-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  box-sizing: border-box;
  width: 100%;
  max-width: 480px;
  padding: var(--sp-10) var(--sp-6);
  text-align: center;
}
.archive-icon {
  color: var(--text-3);
}
.archive-title {
  margin: 0;
  font-size: var(--fs-h2);
  font-weight: var(--fw-semibold);
  line-height: var(--lh-h2);
  color: var(--text-1);
}
.hint {
  margin: 0;
  font-size: var(--fs-body);
  line-height: var(--lh-body);
  color: var(--text-2);
}
.back-link {
  font-size: var(--fs-ui);
  color: var(--teal-400);
  text-decoration: none;
}
.back-link:hover {
  color: var(--teal-300);
  text-decoration: underline;
}
.back-link:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
  border-radius: var(--r-xs);
}
</style>
