<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { validateEndpointFormat } from '../utils/endpoint-format';

const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;
const REASON_LABEL: Record<string, string> = {
  non_wss: '接入点必须以 wss:// 开头',
  too_long: '接入点过长',
  unparsable: '接入点格式无法解析',
};

const config = useRuntimeConfig();
const session = useUserSession();

const username = ref('');
const password = ref('');
const confirm = ref('');
const inviteCode = ref('');
const endpoint = ref('');
const submitting = ref(false);
const error = ref('');
const endpointError = ref('');
const fieldErrors = ref<Record<string, string>>({});

/** 非 HTTPS 且非本机地址时禁止输入接入点（需求 10.20） */
const secureContext = ref(true);
onMounted(() => {
  secureContext.value =
    location.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
});

const passwordError = computed(() => {
  const n = password.value.length;
  if (password.value && (n < PASSWORD_MIN || n > PASSWORD_MAX)) {
    return `口令长度需在 ${PASSWORD_MIN} 到 ${PASSWORD_MAX} 个字符之间`;
  }
  return '';
});

const confirmError = computed(() =>
  confirm.value && confirm.value !== password.value ? '两次输入的口令不一致' : '',
);

function validateEndpoint(): string {
  const value = endpoint.value.trim();
  if (!value) return '';
  const r = validateEndpointFormat(value);
  return r.valid ? '' : REASON_LABEL[r.reason] ?? '接入点格式无效';
}

function decodeExp(jwt: string): number {
  try {
    const payload = jwt.split('.')[1];
    if (!payload) return Date.now() + 12 * 3600_000;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.exp === 'number' ? json.exp * 1000 : Date.now() + 12 * 3600_000;
  } catch {
    return Date.now() + 12 * 3600_000;
  }
}

async function submit() {
  if (submitting.value) return;
  error.value = '';
  endpointError.value = '';
  fieldErrors.value = {};

  if (!username.value.trim()) {
    error.value = '请输入用户名';
    return;
  }
  if (passwordError.value) {
    error.value = passwordError.value;
    return;
  }
  const confirmMsg = confirm.value !== password.value ? '两次输入的口令不一致' : '';
  if (confirmMsg) {
    error.value = confirmMsg;
    return;
  }
  if (!inviteCode.value.trim()) {
    error.value = '请输入邀请码';
    return;
  }
  const endpointMsg = validateEndpoint();
  if (endpointMsg) {
    endpointError.value = endpointMsg;
    return;
  }

  submitting.value = true;
  try {
    const body: Record<string, string> = {
      username: username.value.trim(),
      password: password.value,
      inviteCode: inviteCode.value.trim(),
    };
    if (endpoint.value.trim()) body.mcpEndpoint = endpoint.value.trim();

    const res = (await $fetch(`${(config.public.strapiUrl as string).replace(/\/$/, '')}/api/invite-register`, {
      method: 'POST',
      body,
    })) as { jwt: string };

    session.login({ token: res.jwt, expiresAt: decodeExp(res.jwt) });
    await navigateTo('/');
  } catch (e: any) {
    const status = e?.response?.status ?? e?.statusCode ?? e?.status;
    const detail = e?.response?._data ?? e?.data ?? {};
    const fields: string[] = Array.isArray(detail?.error?.fields)
      ? detail.error.fields
      : Array.isArray(detail?.fields)
        ? detail.fields
        : [];
    const message = detail?.error?.message ?? detail?.message ?? '注册失败';
    const next: Record<string, string> = {};
    if (fields.includes('mcpEndpoint')) next.mcpEndpoint = message;
    if (fields.includes('inviteCode')) next.inviteCode = message;
    if (fields.includes('username')) next.username = message;
    if (fields.includes('password')) next.password = message;
    fieldErrors.value = next;
    if (next.mcpEndpoint) endpointError.value = message;
    if (status && !next.mcpEndpoint) error.value = `${message}（${status}）`;
    else if (!Object.keys(next).length) error.value = '注册失败，请稍后重试';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="register">
    <div class="surface register-card">
      <h1 class="register-title">用邀请码注册</h1>
      <form class="register-form" @submit.prevent="submit">
        <FormField label="用户名" for="reg-username" :error="fieldErrors.username">
          <AppInput id="reg-username" v-model="username" type="text" size="lg" autocomplete="username" maxlength="100" :disabled="submitting" />
        </FormField>
        <FormField label="口令" for="reg-password" :error="fieldErrors.password || passwordError">
          <AppInput id="reg-password" v-model="password" type="password" size="lg" autocomplete="new-password" maxlength="128" :disabled="submitting" />
        </FormField>
        <FormField label="确认口令" for="reg-confirm" :error="confirmError">
          <AppInput id="reg-confirm" v-model="confirm" type="password" size="lg" autocomplete="new-password" maxlength="128" :disabled="submitting" />
        </FormField>
        <FormField label="邀请码" for="reg-invite" :error="fieldErrors.inviteCode">
          <AppInput id="reg-invite" v-model="inviteCode" type="text" size="lg" autocomplete="off" maxlength="200" :disabled="submitting" />
        </FormField>
        <FormField label="小智接入点（选填）" for="reg-endpoint" :error="endpointError">
          <AppInput
            id="reg-endpoint"
            v-model="endpoint"
            type="text"
            size="lg"
            autocomplete="off"
            maxlength="2048"
            placeholder="wss://..."
            :disabled="submitting || !secureContext"
          />
        </FormField>
        <p class="register-note">
          {{ secureContext ? '可留空，稍后在小屋设置中绑定。' : '当前页面不是 HTTPS，接入点只能在本机或 HTTPS 页面填写。' }}
        </p>
        <p v-if="error" class="register-error" role="alert">{{ error }}</p>
        <AppButton type="submit" variant="primary" size="lg" :disabled="submitting">
          {{ submitting ? '注册中…' : '注册并进入' }}
        </AppButton>
        <p class="register-alt">
          已有账号？
          <NuxtLink to="/login" class="register-link">返回登录</NuxtLink>
        </p>
      </form>
    </div>
  </section>
</template>

<style scoped>
.register {
  display: flex;
  justify-content: center;
  padding: var(--sp-8) var(--sp-4);
}
.register-card {
  box-sizing: border-box;
  width: 100%;
  max-width: 440px;
  padding: var(--sp-8) var(--sp-6);
}
.register-title {
  margin: 0 0 var(--sp-6);
  font-size: var(--fs-h2);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
}
.register-form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.register-note {
  margin: 0;
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.register-error {
  margin: 0;
  font-size: var(--fs-meta);
  color: var(--clay-500);
}
.register-alt {
  margin: 0;
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.register-link {
  color: var(--teal-400);
  text-decoration: none;
}
</style>
