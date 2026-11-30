import { customRef, ref, type Ref } from 'vue';

export const USER_SESSION_KEY = 'dream-user-session';
/** 旧版本使用的存储键；读取到后迁移到 USER_SESSION_KEY 并删除 */
export const LEGACY_USER_SESSION_KEY = 'dream-owner-session';

export interface UserSessionData {
  token: string;
  /** 过期时间，毫秒时间戳 */
  expiresAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface UserSessionDeps {
  storage?: StorageLike | null;
  now?: () => number;
  /** logout() 之后导航到登录页（Nuxt 包装里注入） */
  onLogout?: () => void;
  /** 令牌失效（401）时的导航（Nuxt 包装里注入） */
  onSessionExpired?: () => void;
}

function parseSession(raw: string | null): UserSessionData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v.token === 'string' && v.token && typeof v.expiresAt === 'number' && Number.isFinite(v.expiresAt)) {
      return { token: v.token, expiresAt: v.expiresAt };
    }
  } catch {
    /* 损坏的数据按无会话处理 */
  }
  return null;
}

/** 可注入存储与时钟的会话管理（需求 3.8、3.9、5.4、5.5、16.5、16.6） */
export function createUserSession(deps: UserSessionDeps = {}) {
  const storage = deps.storage ?? null;
  const now = deps.now ?? (() => Date.now());

  // 迁移旧键：只保留 token 与过期时间
  let initial = parseSession(storage?.getItem(USER_SESSION_KEY) ?? null);
  if (!initial) {
    const legacy = parseSession(storage?.getItem(LEGACY_USER_SESSION_KEY) ?? null);
    if (legacy) {
      initial = legacy;
      try {
        storage?.setItem(USER_SESSION_KEY, JSON.stringify(legacy));
        storage?.removeItem(LEGACY_USER_SESSION_KEY);
      } catch {
        /* 存储不可用时仅保留内存会话 */
      }
    }
  }

  const state = ref<UserSessionData | null>(initial);

  function clear() {
    state.value = null;
    try {
      storage?.removeItem(USER_SESSION_KEY);
    } catch {
      /* 存储不可用时仅清内存 */
    }
  }

  /** 有效则返回会话；已过期则清除并返回 null */
  function current(): UserSessionData | null {
    const s = state.value;
    if (!s) return null;
    if (s.expiresAt <= now()) {
      clear();
      return null;
    }
    return s;
  }

  function login(data: UserSessionData) {
    state.value = { token: data.token, expiresAt: data.expiresAt };
    try {
      storage?.setItem(USER_SESSION_KEY, JSON.stringify(state.value));
    } catch {
      /* 忽略存储失败，会话仍在内存中有效 */
    }
  }

  function logout() {
    clear();
    deps.onLogout?.();
  }

  /** 任一接口 401：清除会话并跳登录（需求 3.9） */
  function sessionExpired() {
    clear();
    deps.onSessionExpired?.();
  }

  // 时钟不是响应式依赖，普通 computed 会缓存过期前的结果；
  // 这里用只读 customRef，每次读取都重新判断过期（同时仍追踪 state 变化）。
  const live = <T>(read: () => T): Readonly<Ref<T>> =>
    customRef<T>((track) => ({
      get() {
        track();
        void state.value; // 追踪会话变化
        return read();
      },
      set() {
        /* 只读 */
      },
    }));

  const isLoggedIn = live(() => current() !== null);
  const token = live(() => current()?.token ?? null);
  const expiresAt = live(() => current()?.expiresAt ?? null);

  return { isLoggedIn, token, expiresAt, login, logout, clear, current, sessionExpired };
}

export type UserSession = ReturnType<typeof createUserSession>;

let singleton: UserSession | null = null;

/** Nuxt composable：全局共享的 User 会话（仅客户端有 localStorage） */
export function useUserSession(): UserSession {
  if (!singleton) {
    singleton = createUserSession({
      storage: typeof localStorage !== 'undefined' ? localStorage : null,
      onLogout: () => {
        void navigateTo('/login');
      },
      onSessionExpired: () => {
        void navigateTo('/login');
      },
    });
  }
  return singleton;
}
