import { ref } from 'vue';
import { StudioError } from './useStudio';

export interface DeviceBindingView {
  bound: boolean;
  endpointMask?: string;
  connectionState?: string;
  failureCategory?: string | null;
}

export interface QuotaView {
  used: number;
  limit: number;
  date: string;
}

/** 小屋设置的设备区（需求 10.5、10.18、10.20、10.21、16.11、19.2–19.4） */
export function useDeviceBinding() {
  const studio = useStudio();
  const binding = ref<DeviceBindingView>({ bound: false });
  const quota = ref<QuotaView | null>(null);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref('');

  function describe(e: unknown): string {
    return e instanceof StudioError ? e.message : '操作失败，请稍后重试';
  }

  async function load() {
    loading.value = true;
    error.value = '';
    try {
      binding.value = await studio.request<DeviceBindingView>('/v1/device-binding');
    } catch (e) {
      error.value = describe(e);
    } finally {
      loading.value = false;
    }
  }

  async function loadQuota() {
    try {
      quota.value = await studio.request<QuotaView>('/v1/quota');
    } catch {
      quota.value = null;
    }
  }

  async function run(action: () => Promise<DeviceBindingView>): Promise<boolean> {
    if (busy.value) return false;
    busy.value = true;
    error.value = '';
    try {
      binding.value = await action();
      return true;
    } catch (e) {
      error.value = describe(e);
      return false;
    } finally {
      busy.value = false;
    }
  }

  const bind = (endpoint: string) =>
    run(() => studio.request<DeviceBindingView>('/v1/device-binding', { method: 'POST', body: { mcpEndpoint: endpoint } }));
  const replace = (endpoint: string) =>
    run(() => studio.request<DeviceBindingView>('/v1/device-binding', { method: 'PUT', body: { mcpEndpoint: endpoint } }));
  const disable = () => run(() => studio.request<DeviceBindingView>('/v1/device-binding/disable', { method: 'POST' }));
  const unbind = () => run(() => studio.request<DeviceBindingView>('/v1/device-binding', { method: 'DELETE' }));

  return { binding, quota, loading, busy, error, load, loadQuota, bind, replace, disable, unbind };
}
