<script setup lang="ts">
import { ref } from 'vue';
import { StudioError } from '../composables/useStudio';

const MSG_BAD_PASSPHRASE = '口令不正确';
const MSG_LOCKED = '尝试次数过多，请 15 分钟后再试';

const session = useOwnerSession();
const studio = useStudio();

const passphrase = ref('');
const submitting = ref(false);
const error = ref('');

async function submit() {
  if (submitting.value) return;
  if (!passphrase.value) {
    error.value = MSG_BAD_PASSPHRASE;
    return;
  }
  submitting.value = true;
  error.value = '';
  try {
    const res = await studio.request<{ token: string; expiresAt: number | string }>('/v1/auth/login', {
      method: 'POST',
      body: { passphrase: passphrase.value },
      anonymous: true,
    });
    const expiresAt = typeof res.expiresAt === 'number' ? res.expiresAt : Date.parse(res.expiresAt);
    session.login({ token: res.token, expiresAt });
    passphrase.value = '';
    await navigateTo('/');
  } catch (e) {
    if (e instanceof StudioError) {
      if (e.status === 401) error.value = MSG_BAD_PASSPHRASE;
      else if (e.status === 429) error.value = MSG_LOCKED;
      else if (e.status === 0) error.value = e.message;
      else error.value = `登录失败（${e.status}）`;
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
        <FormField label="口令" for="passphrase" :error="error || undefined">
          <AppInput
            id="passphrase"
            v-model="passphrase"
            type="password"
            size="lg"
            autocomplete="current-password"
            maxlength="128"
            :invalid="!!error"
            :disabled="submitting"
          />
        </FormField>
        <AppButton type="submit" variant="primary" size="lg" :disabled="submitting">
          {{ submitting ? '登录中…' : '登录' }}
        </AppButton>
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
</style>
