<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { StudioError } from '../composables/useStudio';

const MSG_BAD_CREDENTIALS = '用户名或口令不正确';
const LOCK_DEFAULT_MS = 15 * 60 * 1000;

const session = useUserSession();
const studio = useStudio();

const username = ref('');
const password = ref('');
const submitting = ref(false);
const error = ref('');
const lockUntil = ref(0);
const nowTick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;

const lockedSeconds = computed(() => Math.max(0, Math.ceil((lockUntil.value - nowTick.value) / 1000)));
const locked = computed(() => lockedSeconds.value > 0);

function startLock(ms: number) {
  lockUntil.value = Date.now() + ms;
  nowTick.value = Date.now();
  if (!timer) {
    timer = setInterval(() => {
      nowTick.value = Date.now();
      if (!locked.value && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    }, 1000);
  }
}

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});

async function submit() {
  if (submitting.value || locked.value) return;
  if (!username.value.trim() || !password.value) {
    error.value = MSG_BAD_CREDENTIALS;
    return;
  }
  submitting.value = true;
  error.value = '';
  try {
    const res = await studio.request<{ token: string; expiresAt: number | string }>('/v1/auth/login', {
      method: 'POST',
      body: { username: username.value.trim(), password: password.value },
      anonymous: true,
    });
    const expiresAt = typeof res.expiresAt === 'number' ? res.expiresAt : Date.parse(res.expiresAt);
    session.login({ token: res.token, expiresAt });
    password.value = '';
    await navigateTo('/');
  } catch (e) {
    if (e instanceof StudioError) {
      if (e.status === 400 || e.status === 401) error.value = MSG_BAD_CREDENTIALS;
      else if (e.status === 429) {
        startLock(e.retryAfterMs ?? LOCK_DEFAULT_MS);
        error.value = `尝试次数过多，请在 ${lockedSeconds.value} 秒后再试`;
      } else if (e.status === 0) error.value = e.message;
      else error.value = `登录失败（${e.status}）：${e.message}`;
    } else {
      error.value = '登录失败';
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="login">
    <div class="surface login-card">
      <h1 class="login-title">登录小屋</h1>
      <form class="login-form" @submit.prevent="submit">
        <FormField label="用户名" for="username">
          <AppInput
            id="username"
            v-model="username"
            type="text"
            size="lg"
            autocomplete="username"
            maxlength="100"
            :disabled="submitting"
          />
        </FormField>
        <FormField label="口令" for="password" :error="error || undefined">
          <AppInput
            id="password"
            v-model="password"
            type="password"
            size="lg"
            autocomplete="current-password"
            maxlength="128"
            :invalid="!!error"
            :disabled="submitting"
          />
        </FormField>
        <AppButton type="submit" variant="primary" size="lg" :disabled="submitting || locked">
          <template v-if="locked">请等待 {{ lockedSeconds }} 秒</template>
          <template v-else>{{ submitting ? '登录中…' : '登录' }}</template>
        </AppButton>
        <p class="login-alt">
          还没有账号？
          <NuxtLink to="/register" class="login-link">用邀请码注册</NuxtLink>
        </p>
      </form>
    </div>
  </section>
</template>

<style scoped>
.login {
  display: flex;
  justify-content: center;
  padding: var(--sp-12) var(--sp-4);
}
.login-card {
  box-sizing: border-box;
  width: 100%;
  max-width: 400px;
  padding: var(--sp-8) var(--sp-6);
}
.login-title {
  margin: 0 0 var(--sp-6);
  font-size: var(--fs-h2);
  font-weight: var(--fw-semibold);
  line-height: var(--lh-h2);
  color: var(--text-1);
}
.login-form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-5);
}
.login-alt {
  margin: 0;
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.login-link {
  color: var(--teal-400);
  text-decoration: none;
}
</style>
