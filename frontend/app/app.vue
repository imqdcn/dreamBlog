<script setup lang="ts">
import { useUserSession } from '~/composables/useUserSession';
import { useStudio } from '~/composables/useStudio';
const session = useUserSession();
const studio = useStudio();
const route = useRoute();
// isOwner 驱动 Owner 区条目；服务端渲染时无 localStorage，恒为只读视图
const isOwner = computed(() => session.isLoggedIn.value);
const notice = computed(() => studio.notice.value);
// 主内容宽度由 route.meta.width 决定，默认 list
const width = computed(() => route.meta.width ?? 'list');
const topOpen = ref(false);
const bottomOpen = ref(false);
// 未登录时只呈现登录/注册页，不渲染导航外壳（需求 16.5）
const isAuthPage = computed(() => ['/login', '/register'].includes(route.path));
const showChrome = computed(() => !isAuthPage.value && isOwner.value);
function exitHut() {
  topOpen.value = false;
  bottomOpen.value = false;
  session.logout();
}
</script>
<template>
  <div class="layout">
    <AtmosphereLayer />
    <div v-if="showChrome" class="layout__sidebar"><AppSidebar :is-owner="isOwner" @logout="exitHut" /></div>
    <div v-if="showChrome" class="layout__topbar"><MobileTopBar :menu-expanded="topOpen" @menu="topOpen = true" /></div>
    <main class="layout__main">
      <div :class="['page', `page--${width}`]">
        <NoticeBar v-if="notice" class="layout__notice" :message="notice" />
        <NuxtPage />
      </div>
    </main>
    <div v-if="showChrome" class="layout__tabbar"><BottomTab :is-owner="isOwner" @more="bottomOpen = true" /></div>
    <MobileNavSheet v-if="showChrome" placement="top" :open="topOpen" :is-owner="isOwner" @close="topOpen = false" @logout="exitHut" />
    <MobileNavSheet v-if="showChrome" placement="bottom" :open="bottomOpen" :is-owner="isOwner" @close="bottomOpen = false" @logout="exitHut" />
  </div>
</template>
<style scoped>
.layout {
  position: relative;
  display: flex;
  align-items: flex-start;
  min-height: 100vh;
}
.layout__topbar,
.layout__tabbar {
  display: none;
}
.layout__sidebar {
  flex: none;
  align-self: stretch;
}
.layout__main {
  position: relative;
  flex: 1;
  min-width: 0;
  padding-block: 24px 48px;
}
.layout__notice {
  margin-bottom: 12px;
}
@media (max-width: 767px) {
  .layout {
    flex-direction: column;
    align-items: stretch;
  }
  .layout__sidebar {
    display: none;
  }
  .layout__topbar {
    display: block;
    position: sticky;
    top: 0;
    z-index: var(--z-sticky);
  }
  .layout__tabbar {
    display: block;
  }
  .layout__main {
    padding-top: 16px;
    padding-bottom: calc(var(--tabbar-h) + 34px + 16px);
  }
}
</style>
