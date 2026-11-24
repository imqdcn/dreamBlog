<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from '#imports';
import { RECORD_LINK, isNavActive, navModel } from '~/utils/nav';

const props = defineProps<{ isOwner: boolean }>();
const emit = defineEmits<{ (e: 'logout'): void }>();

const route = useRoute();
const model = computed(() => navModel(props.isOwner));
const isActive = (to: string) => isNavActive(to, route.path);
</script>

<template>
  <aside class="app-sidebar">
    <nav class="app-sidebar__nav" aria-label="主导航">
      <NuxtLink to="/" class="app-sidebar__brand">
        <BrandMark />
        <span class="app-sidebar__brand-text">梦境日记</span>
      </NuxtLink>

      <NuxtLink v-if="model.showRecord" :to="RECORD_LINK" class="app-sidebar__record">
        <AppIcon name="plus" :size="18" />
        <span>记录一场梦</span>
      </NuxtLink>

      <section v-for="g in model.groups" :key="g.group" class="app-sidebar__group">
        <h2 class="app-sidebar__group-title">{{ g.title }}</h2>
        <ul class="app-sidebar__list">
          <li v-for="item in g.items" :key="item.to">
            <NuxtLink
              :to="item.to"
              class="app-sidebar__item"
              :class="{ 'is-active': isActive(item.to) }"
              :aria-current="isActive(item.to) ? 'page' : undefined"
            >
              <AppIcon :name="item.icon" :size="18" />
              <span>{{ item.label }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <div class="app-sidebar__footer">
        <button
          v-if="model.footer === 'logout'"
          type="button"
          class="app-sidebar__item"
          @click="emit('logout')"
        >
          <AppIcon name="log-out" :size="18" />
          <span>退出小屋</span>
        </button>
        <NuxtLink v-else to="/login" class="app-sidebar__item">
          <AppIcon name="log-in" :size="18" />
          <span>登录</span>
        </NuxtLink>
      </div>
    </nav>
  </aside>
</template>

<style scoped>
.app-sidebar {
  width: 232px;
  flex: none;
  height: 100vh;
  position: sticky;
  top: 0;
  background: var(--ink-950);
  border-right: 1px solid var(--ink-600);
  overflow-y: auto;
}
.app-sidebar__nav {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  padding: 20px 20px 16px;
  box-sizing: border-box;
}
.app-sidebar__brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  color: var(--text-1);
  text-decoration: none;
}
.app-sidebar__brand-text {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.45;
}
.app-sidebar__record {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 192px;
  height: 40px;
  margin-top: 16px;
  border-radius: 10px;
  background: var(--paper-100);
  color: var(--text-inverse);
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
}
.app-sidebar__record:hover {
  background: var(--paper-050);
}
.app-sidebar__record:active {
  background: var(--paper-200);
}
.app-sidebar__group {
  margin-top: 20px;
}
.app-sidebar__group-title {
  margin: 0 0 6px;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--text-3);
}
.app-sidebar__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.app-sidebar__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 192px;
  height: 40px;
  padding: 0 12px;
  box-sizing: border-box;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 14px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.app-sidebar__item:hover {
  background: var(--ink-800);
  color: var(--text-1);
}
.app-sidebar__item.is-active,
.app-sidebar__item.is-active:hover {
  background: var(--teal-tint);
  color: var(--teal-300);
}
.app-sidebar__item.is-active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  width: 2px;
  height: 20px;
  border-radius: 1px;
  background: var(--teal-300);
}
.app-sidebar__footer {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--ink-600);
}
.app-sidebar__group:last-of-type {
  margin-bottom: 20px;
}
</style>
