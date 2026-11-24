<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { isNavActive, tabModel } from '~/utils/nav';
const props = defineProps<{ isOwner: boolean }>();
const emit = defineEmits<{ (e: 'more'): void }>();
const route = useRoute();
const tabs = computed(() => tabModel(props.isOwner));
function active(to?: string): boolean {
  // 「记录」与「更多」从不高亮
  return !!to && !to.includes('?') && isNavActive(to, route.path);
}
</script>
<template>
  <nav class="tabbar" :class="isOwner ? 'tabbar--owner' : 'tabbar--visitor'" aria-label="底部导航">
    <template v-for="t in tabs" :key="t.key">
      <NuxtLink
        v-if="t.key === 'record' && t.to"
        :to="t.to"
        class="tab tab--record"
        aria-label="记录一场梦"
      >
        <span class="tab__fab"><AppIcon :name="t.icon" :size="22" /></span>
        <span class="tab__label">{{ t.label }}</span>
      </NuxtLink>
      <button v-else-if="t.key === 'more'" type="button" class="tab" @click="emit('more')">
        <AppIcon :name="t.icon" :size="22" />
        <span class="tab__label">{{ t.label }}</span>
      </button>
      <NuxtLink
        v-else
        :to="t.to ?? '/'"
        class="tab"
        :class="{ 'tab--active': active(t.to) }"
        :aria-current="active(t.to) ? 'page' : undefined"
      >
        <AppIcon :name="t.icon" :size="22" />
        <span class="tab__label">{{ t.label }}</span>
      </NuxtLink>
    </template>
    <span class="tabbar__home" aria-hidden="true" />
  </nav>
</template>
<style scoped>
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-sticky);
  display: flex;
  justify-content: center;
  box-sizing: border-box;
  height: calc(var(--tabbar-h) + 34px);
  padding-bottom: env(safe-area-inset-bottom, 34px);
  background: var(--ink-900);
  border-top: 1px solid var(--ink-600);
}
.tab {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  box-sizing: border-box;
  height: var(--tabbar-h);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}
.tabbar--owner .tab {
  flex: 0 0 78px;
  width: 78px;
}
.tabbar--visitor .tab {
  flex: 1 1 0;
  min-width: 0;
}
.tab__label {
  font-size: 10px;
  line-height: 14px;
}
.tab:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: calc(-1 * var(--focus-ring-width));
}
.tab--active {
  color: var(--teal-300);
}
.tab--active::before {
  content: '';
  position: absolute;
  top: 0;
  left: 50%;
  width: 16px;
  height: 2px;
  transform: translateX(-50%);
  border-radius: 1px;
  background: var(--teal-300);
}
.tab--record {
  justify-content: flex-start;
  color: var(--text-2);
}
.tab__fab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--fab-size);
  height: var(--fab-size);
  border-radius: 50%;
  background: var(--paper-100);
  color: var(--ink-950);
  transform: translateY(calc(-1 * var(--fab-lift)));
  margin-bottom: -20px; /* 标签仍落在底栏内 */
}
.tabbar__home {
  position: absolute;
  left: 50%;
  bottom: 8px;
  width: 98px;
  height: 4px;
  transform: translateX(-50%);
  border-radius: 2px;
  background: var(--text-1);
  opacity: 0.6;
  pointer-events: none;
}
</style>
