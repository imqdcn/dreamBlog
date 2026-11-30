<script setup lang="ts">
withDefaults(defineProps<{ menuExpanded?: boolean }>(), { menuExpanded: false });
const emit = defineEmits<{ (e: 'menu'): void }>();
</script>
<template>
  <header class="topbar">
    <span class="topbar__brand">梦境日记</span>
    <button
      type="button"
      class="topbar__menu"
      aria-label="打开菜单"
      :aria-expanded="menuExpanded ? 'true' : 'false'"
      @click="emit('menu')"
    >
      <AppIcon name="menu" :size="22" />
    </button>
  </header>
</template>
<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--topbar-h);
  padding: 0 calc(var(--gutter) - 14px) 0 var(--gutter);
  background: var(--ink-950);
  border-bottom: 1px solid var(--ink-700);
}
.topbar__brand {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-1);
}
.topbar__menu {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-1);
  cursor: pointer;
}
.topbar__menu:hover {
  background: var(--state-hover-overlay);
}
.topbar__menu:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}
</style>
