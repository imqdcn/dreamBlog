<template>
  <div class="dcs" aria-hidden="true">
    <div class="dcs__meta">
      <AppSkeleton width="64px" height="24" pill />
      <AppSkeleton width="120px" height="14" />
    </div>
    <AppSkeleton width="55%" height="22" class="dcs__title" />
    <AppSkeleton width="100%" height="14" class="dcs__line" />
    <AppSkeleton width="80%" height="14" class="dcs__line" />
    <div class="dcs__foot">
      <AppSkeleton width="48px" height="20" pill />
      <AppSkeleton width="48px" height="20" pill />
    </div>
  </div>
</template>

<style scoped>
.dcs {
  box-sizing: border-box;
  min-height: 192px;
  padding: 20px 24px;
  background: var(--ink-850);
  border: 1px solid var(--ink-700);
  border-radius: var(--r-lg);
}
.dcs__meta {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dcs__title {
  margin-top: 16px;
}
.dcs__line {
  margin-top: 10px;
}
.dcs__foot {
  display: flex;
  gap: 8px;
  margin-top: 24px;
}
@media (max-width: 768px) {
  .dcs {
    min-height: 176px;
    padding: 16px;
    border-radius: 14px;
  }
}
</style>
