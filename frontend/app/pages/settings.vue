<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

const config = useRuntimeConfig();
const session = useOwnerSession();
const studio = useStudio();

const studioUrl = computed(() => config.public.studioUrl as string);

// 未登录或会话已过期时回到登录页
if (!session.isOwner.value) {
  await navigateTo('/login');
}

type Health = 'checking' | 'ok' | 'unavailable';
const health = ref<Health>('checking');

async function check() {
  health.value = 'checking';
  try {
    await studio.request('/health', { anonymous: true });
    health.value = 'ok';
  } catch {
    health.value = 'unavailable';
  }
}

onMounted(check);

const healthText = computed(() =>
  health.value === 'checking' ? '检测中…' : health.value === 'ok' ? '已连通' : '服务暂不可用',
);

const expiresText = computed(() => {
  const t = session.expiresAt.value;
  return t === null ? '—' : new Date(t).toLocaleString('zh-CN', { hour12: false });
});
</script>

<template>
  <section class="settings">
    <h1 class="page-title settings-title">小屋设置</h1>
    <div class="surface settings-section">
      <dl class="settings-list">
        <div class="settings-row">
          <dt>Studio 地址</dt>
          <dd>{{ studioUrl }}</dd>
        </div>
        <div class="settings-row">
          <dt>连通状态</dt>
          <dd class="health">
            <span class="health-status">
              <span :class="['dot', `dot--${health}`]" aria-hidden="true" />
              <span class="health-text">{{ healthText }}</span>
            </span>
            <AppButton variant="secondary" size="sm" :disabled="health === 'checking'" @click="check">
              重新检测
            </AppButton>
          </dd>
        </div>
        <div class="settings-row">
          <dt>会话到期时间</dt>
          <dd>{{ expiresText }}</dd>
        </div>
      </dl>
    </div>
  </section>
</template>

<style scoped>
.settings {
  max-width: 560px;
  margin: var(--sp-6) auto;
  padding: 0 var(--sp-4);
}
.settings-title {
  margin: 0 0 var(--sp-6);
}
.settings-section {
  padding: var(--sp-2) var(--sp-6);
}
.settings-list {
  margin: 0;
}
.settings-row {
  padding: var(--sp-4) 0;
  border-bottom: 1px solid var(--ink-700);
}
.settings-row:last-child {
  border-bottom: 0;
}
dt {
  font-size: var(--fs-meta);
  line-height: var(--lh-meta);
  color: var(--text-3);
}
dd {
  margin: var(--sp-1) 0 0;
  font-size: var(--fs-body);
  color: var(--text-1);
  overflow-wrap: anywhere;
}
.health {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--sp-3);
}
.health-status {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.dot--ok {
  background: var(--sage-400);
}
.dot--unavailable {
  background: var(--clay-500);
}
.dot--checking {
  background: var(--text-3);
}
</style>
