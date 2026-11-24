<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useFocusTrap } from '~/composables/useFocusTrap';
import { isNavActive, navModel, RECORD_LINK } from '~/utils/nav';
const props = defineProps<{ placement: 'top' | 'bottom'; isOwner: boolean }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'logout'): void }>();
const route = useRoute();
const model = computed(() => navModel(props.isOwner));
const root = ref<HTMLElement | null>(null);
useFocusTrap(root, { onEscape: () => emit('close') });
function logout() {
  emit('logout');
  emit('close');
}
</script>
<template>
  <div class="sheet" :class="`sheet--${placement}`">
    <div class="sheet__overlay" aria-hidden="true" @click="emit('close')" />
    <div
      ref="root"
      class="sheet__panel"
      role="dialog"
      aria-modal="true"
      aria-label="导航菜单"
    >
      <div class="sheet__brand">
        <BrandMark />
        <span>梦境日记</span>
      </div>
      <NuxtLink v-if="model.showRecord" :to="RECORD_LINK" class="entry entry--record" @click="emit('close')">
        <AppIcon name="plus" :size="18" />
        <span>记录一场梦</span>
      </NuxtLink>
      <section v-for="g in model.groups" :key="g.group" class="group">
        <h2 class="group__title">{{ g.title }}</h2>
        <NuxtLink
          v-for="i in g.items"
          :key="i.to"
          :to="i.to"
          class="entry"
          :class="{ 'entry--active': isNavActive(i.to, route.path) }"
          :aria-current="isNavActive(i.to, route.path) ? 'page' : undefined"
          @click="emit('close')"
        >
          <AppIcon :name="i.icon" :size="18" />
          <span>{{ i.label }}</span>
        </NuxtLink>
      </section>
      <div class="sheet__footer">
        <button v-if="model.footer === 'logout'" type="button" class="entry" @click="logout">
          <AppIcon name="log-out" :size="18" />
          <span>退出小屋</span>
        </button>
        <NuxtLink v-else to="/login" class="entry" @click="emit('close')">
          <AppIcon name="log-out" :size="18" />
          <span>登录</span>
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
<style scoped>
.sheet {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
}
.sheet__overlay {
  position: absolute;
  inset: 0;
  background: var(--overlay);
}
.sheet__panel {
  position: absolute;
  left: 0;
  right: 0;
  box-sizing: border-box;
  max-height: calc(100dvh - var(--topbar-h) - var(--tabbar-h));
  overflow-y: auto;
  padding: 8px var(--gutter) 12px;
  background: var(--ink-850);
  box-shadow: var(--shadow-2);
}
.sheet--top .sheet__panel {
  top: var(--topbar-h);
  border-bottom: 1px solid var(--ink-600);
}
.sheet--bottom .sheet__panel {
  bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom, 34px));
  border-radius: var(--r-2xl) var(--r-2xl) 0 0;
}
.sheet__brand {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-1);
}
.group__title {
  margin: 8px 0 0;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: var(--tracking-caps);
  color: var(--text-3);
}
.entry {
  display: flex;
  align-items: center;
  gap: 12px;
  box-sizing: border-box;
  width: 100%;
  height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 15px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.entry:hover {
  background: var(--state-hover-overlay);
}
.entry:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: calc(-1 * var(--focus-ring-width));
}
.entry--active {
  color: var(--teal-300);
}
.entry--record {
  margin-top: 4px;
  background: var(--paper-100);
  color: var(--ink-950);
  font-weight: 500;
}
.sheet__footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--ink-600);
}
.sheet-enter-active,
.sheet-leave-active {
  transition: opacity var(--dur-3) var(--ease-out);
}
.sheet-enter-active .sheet__panel,
.sheet-leave-active .sheet__panel {
  transition:
    transform var(--dur-3) var(--ease-out),
    opacity var(--dur-3) var(--ease-out);
}
.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}
.sheet--top.sheet-enter-from .sheet__panel,
.sheet--top.sheet-leave-to .sheet__panel {
  transform: translateY(-12px);
}
.sheet--bottom.sheet-enter-from .sheet__panel,
.sheet--bottom.sheet-leave-to .sheet__panel {
  transform: translateY(12px);
}
@media (prefers-reduced-motion: reduce) {
  .sheet-enter-active,
  .sheet-leave-active,
  .sheet-enter-active .sheet__panel,
  .sheet-leave-active .sheet__panel {
    transition: none;
  }
}
</style>
