<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

const config = useRuntimeConfig();
const session = useUserSession();
const studio = useStudio();
const device = useDeviceBinding();

const studioUrl = computed(() => config.public.studioUrl as string);

const secureContext = ref(true);
onMounted(() => {
  secureContext.value =
    location.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
});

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

const healthText = computed(() =>
  health.value === 'checking' ? '检测中…' : health.value === 'ok' ? '已连通' : '服务暂不可用',
);

const expiresText = computed(() => {
  const t = session.expiresAt.value;
  return t === null ? '—' : new Date(t).toLocaleString('zh-CN', { hour12: false });
});

const quotaText = computed(() =>
  device.quota.value ? `${device.quota.value.used} / ${device.quota.value.limit}` : '—',
);

/* ---------- 设备绑定 ---------- */
const editing = ref(false);
const endpoint = ref('');
const endpointError = ref('');
const showBindForm = computed(() => !device.binding.value.bound || editing.value);

const ENDPOINT_REASON: Record<string, string> = {
  non_wss: '接入点必须以 wss:// 开头',
  too_long: '接入点过长',
  unparsable: '接入点格式无法解析',
};

async function submitEndpoint() {
  endpointError.value = '';
  const value = endpoint.value.trim();
  if (!value) {
    endpointError.value = '请输入接入点地址';
    return;
  }
  const r = validateEndpointFormat(value);
  if (!r.valid) {
    endpointError.value = ENDPOINT_REASON[r.reason] ?? '接入点格式无效';
    return;
  }
  const ok = device.binding.value.bound ? await device.replace(value) : await device.bind(value);
  // 成功或失败后都清空输入框，不写入浏览器存储（需求 10.21）
  endpoint.value = '';
  if (ok) editing.value = false;
}

async function disableBinding() {
  await device.disable();
}

async function unbind() {
  if (!confirm('解除绑定后，小智语音记录将停止；已有记录会保留。确认解除？')) return;
  await device.unbind();
}

/* ---------- 修改口令 ---------- */
const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const pwdBusy = ref(false);
const pwdError = ref('');
const pwdDone = ref(false);

async function changePassword() {
  pwdError.value = '';
  pwdDone.value = false;
  if (newPassword.value.length < 12 || newPassword.value.length > 128) {
    pwdError.value = '新口令长度需在 12 到 128 个字符之间';
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    pwdError.value = '两次输入的新口令不一致';
    return;
  }
  pwdBusy.value = true;
  try {
    await $fetch(`${(config.public.strapiUrl as string).replace(/\/$/, '')}/api/auth/changePassword`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.token.value ?? ''}` },
      body: {
        currentPassword: currentPassword.value,
        password: newPassword.value,
        passwordConfirmation: confirmPassword.value,
      },
    });
    pwdDone.value = true;
    currentPassword.value = '';
    newPassword.value = '';
    confirmPassword.value = '';
    // 口令已变更，旧会话不再使用
    session.logout();
  } catch (e: any) {
    const status = e?.response?.status ?? e?.statusCode ?? e?.status;
    pwdError.value = status ? `修改失败（${status}）` : '修改失败，请稍后重试';
  } finally {
    pwdBusy.value = false;
  }
}

onMounted(() => {
  if (!session.isLoggedIn.value) return;
  void check();
  void device.load();
  void device.loadQuota();
});
</script>

<template>
  <section class="settings">
    <h1 class="page-title settings-title">小屋设置</h1>

    <div class="surface settings-section">
      <h2 class="settings-h2">小智设备</h2>

      <template v-if="!device.binding.value.bound">
        <p class="settings-muted">未绑定小智设备</p>
        <p class="settings-muted">不绑定也可以手动输入或使用语音输入记录。</p>
      </template>
      <dl v-else class="settings-list">
        <div class="settings-row">
          <dt>接入点（末 4 位）</dt>
          <dd>****{{ device.binding.value.endpointMask }}</dd>
        </div>
        <div class="settings-row">
          <dt>连接状态</dt>
          <dd>{{ device.binding.value.connectionState || '未知' }}</dd>
        </div>
        <div class="settings-row">
          <dt>失败原因</dt>
          <dd>{{ device.binding.value.failureCategory || '无' }}</dd>
        </div>
      </dl>

      <div v-if="showBindForm" class="settings-form">
        <FormField label="接入点地址" for="endpoint" :error="endpointError">
          <AppInput
            id="endpoint"
            v-model="endpoint"
            type="text"
            maxlength="2048"
            placeholder="wss://..."
            :disabled="device.busy.value || !secureContext"
          />
        </FormField>
        <p v-if="!secureContext" class="settings-muted">当前页面不是 HTTPS，接入点只能在本机或 HTTPS 页面填写。</p>
        <div class="settings-actions">
          <AppButton variant="primary" size="sm" :disabled="device.busy.value || !secureContext" @click="submitEndpoint">
            {{ device.binding.value.bound ? '保存更换' : '绑定接入点' }}
          </AppButton>
          <AppButton v-if="editing" variant="secondary" size="sm" @click="editing = false; endpoint = ''">取消</AppButton>
        </div>
      </div>

      <div v-if="device.binding.value.bound" class="settings-actions">
        <AppButton variant="secondary" size="sm" :disabled="device.busy.value" @click="editing = true">更换</AppButton>
        <AppButton variant="secondary" size="sm" :disabled="device.busy.value" @click="disableBinding">停用</AppButton>
        <AppButton variant="secondary" size="sm" :disabled="device.busy.value" @click="unbind">解除绑定</AppButton>
      </div>
      <ErrorBlock v-if="device.error.value" variant="card" :title="device.error.value" role="alert" />
    </div>

    <div class="surface settings-section">
      <h2 class="settings-h2">加工额度</h2>
      <dl class="settings-list">
        <div class="settings-row">
          <dt>今日已用 / 上限</dt>
          <dd>{{ quotaText }}</dd>
        </div>
      </dl>
    </div>

    <div class="surface settings-section">
      <h2 class="settings-h2">修改口令</h2>
      <div class="settings-form">
        <FormField label="当前口令" for="pwd-current">
          <AppInput id="pwd-current" v-model="currentPassword" type="password" autocomplete="current-password" maxlength="128" :disabled="pwdBusy" />
        </FormField>
        <FormField label="新口令" for="pwd-new">
          <AppInput id="pwd-new" v-model="newPassword" type="password" autocomplete="new-password" maxlength="128" :disabled="pwdBusy" />
        </FormField>
        <FormField label="确认新口令" for="pwd-confirm" :error="pwdError || undefined">
          <AppInput id="pwd-confirm" v-model="confirmPassword" type="password" autocomplete="new-password" maxlength="128" :disabled="pwdBusy" />
        </FormField>
        <p v-if="pwdDone" class="settings-muted">口令已修改，请重新登录。</p>
        <div class="settings-actions">
          <AppButton variant="primary" size="sm" :disabled="pwdBusy" @click="changePassword">
            {{ pwdBusy ? '提交中…' : '修改口令' }}
          </AppButton>
        </div>
      </div>
    </div>

    <div class="surface settings-section">
      <h2 class="settings-h2">状态</h2>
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
            <AppButton variant="secondary" size="sm" :disabled="health === 'checking'" @click="check">重新检测</AppButton>
          </dd>
        </div>
        <div class="settings-row">
          <dt>会话到期时间</dt>
          <dd>{{ expiresText }}</dd>
        </div>
      </dl>
      <div class="settings-actions">
        <AppButton variant="secondary" size="sm" @click="session.logout()">退出登录</AppButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings {
  max-width: 560px;
  margin: var(--sp-6) auto;
  padding: 0 var(--sp-4);
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.settings-title {
  margin: 0;
}
.settings-section {
  padding: var(--sp-2) var(--sp-6) var(--sp-4);
}
.settings-h2 {
  margin: var(--sp-4) 0 var(--sp-2);
  font-size: var(--fs-h3);
  color: var(--text-1);
}
.settings-muted {
  margin: var(--sp-2) 0;
  font-size: var(--fs-meta);
  color: var(--text-3);
}
.settings-form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin-top: var(--sp-3);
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
.settings-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
  margin-top: var(--sp-3);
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
