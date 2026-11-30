/**
 * Backend 测试夹具：在系统临时目录组装一个隔离的 Strapi 应用并启动。
 *
 * 隔离方式（参考 docs/spikes/V2.md、V5.md）：
 *  - 应用目录建在 os.tmpdir() 下，`config/` 与 `src/` 由当前源码（backend/config、backend/src）
 *    即时转译为 CommonJS 写入，因此不依赖可能过期的 backend/dist，也不需要先 build；
 *  - `node_modules` 以符号链接引用 backend/node_modules；
 *  - 数据库是临时目录下的全新 sqlite 文件，绝不打开 backend/.tmp/data.db；
 *  - 密钥使用夹具自带的随机值，不读取 backend/.env；
 *  - 监听端口 0（系统分配），多个测试文件并行不会冲突；
 *  - 结束时 `stop()` 销毁 Strapi 并删除整个临时目录。
 *
 * 注意：Strapi 依赖 `process.chdir` 与 `process.env`，同一进程内同一时刻只应有一个夹具实例。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const BACKEND = path.resolve(__dirname, '..', '..');
const requireFromBackend = createRequire(path.join(BACKEND, 'package.json'));

const DREAM_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::dream.dream.${a}`);
const STORY_ACTIONS = ['find', 'findOne', 'create', 'update', 'delete'].map((a) => `api::story.story.${a}`);

/** Authenticated 角色默认授予的内容 API 权限（测试夹具专用，不影响真实库）。 */
export const DEFAULT_AUTHENTICATED_ACTIONS = [...DREAM_ACTIONS, ...STORY_ACTIONS];

export interface HarnessUser {
  id: number;
  documentId: string;
  username: string;
  email: string;
  password: string;
  jwt: string;
}

export interface HttpResult<T = any> {
  status: number;
  json: T | null;
}

export interface HttpOptions {
  token?: string;
  body?: unknown;
}

export type ApiTokenSpec =
  | { type: 'full-access'; name?: string }
  | { type: 'read-only'; name?: string }
  | { type: 'custom'; permissions: string[]; name?: string };

export interface StrapiHarness {
  /** 运行中的 Strapi 实例。 */
  strapi: any;
  /** 形如 http://127.0.0.1:<port>。 */
  baseUrl: string;
  /** 临时应用目录（含临时 sqlite 文件）。 */
  tmpDir: string;
  userA: HarnessUser;
  userB: HarnessUser;
  /** 创建更多用户（Authenticated 角色），并签发 JWT。 */
  createUser(username: string): Promise<HarnessUser>;
  /** 为用户签发 JWT（走 users-permissions 的 jwt 服务，使用 config/plugins 的有效期）。 */
  issueJwt(userId: number): string;
  /** 创建 API Token，返回明文 accessKey。 */
  createApiToken(spec?: ApiTokenSpec): Promise<string>;
  /** 给 Authenticated 角色追加权限（已存在则跳过）。 */
  grantAuthenticated(actions: string[]): Promise<void>;
  /** 发起真实 HTTP 请求。 */
  http<T = any>(method: string, url: string, opts?: HttpOptions): Promise<HttpResult<T>>;
  /** 销毁 Strapi 并删除临时目录。 */
  stop(): Promise<void>;
}

export interface StartOptions {
  /** 覆盖默认授予 Authenticated 角色的权限；传空数组表示不授予。 */
  authenticatedActions?: string[];
  /** 额外环境变量（如 NODE_ENV 之外的覆盖）。 */
  env?: Record<string, string>;
}

function transpileTree(srcDir: string, destDir: string, ts: any): void {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const from = path.join(srcDir, entry.name);
    const to = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      // 管理端前端代码与插件目录不属于服务端
      if (entry.name === 'admin' && path.basename(srcDir) === 'src') continue;
      if (entry.name === '__fixtures__') continue;
      transpileTree(from, to, ts);
    } else if (entry.name.endsWith('.test.ts') || entry.name.endsWith('.d.ts')) {
      continue;
    } else if (entry.name.endsWith('.ts')) {
      const out = ts.transpileModule(fs.readFileSync(from, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
        fileName: from,
      });
      fs.writeFileSync(to.replace(/\.ts$/, '.js'), out.outputText);
    } else {
      fs.copyFileSync(from, to);
    }
  }
}

export async function startStrapiHarness(options: StartOptions = {}): Promise<StrapiHarness> {
  const ts = requireFromBackend('typescript');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strapi-harness-'));
  const app = path.join(tmpDir, 'app');
  fs.mkdirSync(app);
  transpileTree(path.join(BACKEND, 'config'), path.join(app, 'config'), ts);
  transpileTree(path.join(BACKEND, 'src'), path.join(app, 'src'), ts);
  fs.copyFileSync(path.join(BACKEND, 'package.json'), path.join(app, 'package.json'));
  fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(app, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(app, 'public', 'uploads'), { recursive: true });

  const rand = () => crypto.randomBytes(16).toString('base64');
  const savedEnv = { ...process.env };
  const savedCwd = process.cwd();
  // database.js 以 <config>/../../<DATABASE_FILENAME> 解析，即 <tmpDir>/test.db（全新文件）
  Object.assign(process.env, {
    HOST: '127.0.0.1',
    PORT: '0',
    APP_KEYS: `${rand()},${rand()}`,
    API_TOKEN_SALT: rand(),
    ADMIN_JWT_SECRET: rand(),
    TRANSFER_TOKEN_SALT: rand(),
    ENCRYPTION_KEY: rand(),
    JWT_SECRET: rand(),
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: 'test.db',
    NODE_ENV: 'development',
    STRAPI_TELEMETRY_DISABLED: 'true',
    STRAPI_DISABLE_UPDATE_NOTIFICATION: 'true',
    ...options.env,
  });
  delete process.env.DATABASE_URL;
  process.chdir(app);

  // strapi.destroy() 会调用 process.removeAllListeners()，会顺带移除测试运行器（vitest worker）
  // 自己挂在 process 上的 IPC 等监听器，导致 worker 异常退出。这里先快照，销毁后补回。
  const savedListeners = process.eventNames().map((name) => [name, process.rawListeners(name as any)] as const);

  let strapi: any;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try {
      if (strapi) await strapi.destroy();
    } catch {
      /* ignore */
    }
    for (const [name, listeners] of savedListeners) {
      const current = process.rawListeners(name as any);
      for (const l of listeners) if (!current.includes(l)) process.on(name as any, l as any);
    }
    process.chdir(savedCwd);
    for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
    Object.assign(process.env, savedEnv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };

  try {
    const { createStrapi } = requireFromBackend('@strapi/strapi');
    strapi = await createStrapi({ appDir: app, distDir: app, serveAdminPanel: false }).load();
    await strapi.start();

    const addr = strapi.server.httpServer.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    if (!role) throw new Error('Authenticated 角色不存在');

    const grantAuthenticated = async (actions: string[]) => {
      for (const action of actions) {
        const exists = await strapi.db
          .query('plugin::users-permissions.permission')
          .findOne({ where: { action, role: role.id } });
        if (!exists) {
          await strapi.db.query('plugin::users-permissions.permission').create({ data: { action, role: role.id } });
        }
      }
    };
    await grantAuthenticated(options.authenticatedActions ?? DEFAULT_AUTHENTICATED_ACTIONS);

    const issueJwt = (userId: number): string =>
      strapi.plugin('users-permissions').service('jwt').issue({ id: userId });

    const password = 'Harness-Passw0rd-12345';
    const createUser = async (username: string): Promise<HarnessUser> => {
      const email = `${username}@example.invalid`;
      const user = await strapi.plugin('users-permissions').service('user').add({
        username,
        email,
        password,
        provider: 'local',
        confirmed: true,
        blocked: false,
        role: role.id,
      });
      return { id: user.id, documentId: user.documentId, username, email, password, jwt: issueJwt(user.id) };
    };

    const createApiToken = async (spec: ApiTokenSpec = { type: 'full-access' }): Promise<string> => {
      const created = await strapi.service('admin::api-token').create({
        name: spec.name ?? `harness-${crypto.randomUUID()}`,
        description: 'strapi-harness',
        type: spec.type,
        lifespan: null,
        ...(spec.type === 'custom' ? { permissions: spec.permissions } : {}),
      });
      return created.accessKey;
    };

    const http = async <T = any>(method: string, url: string, opts: HttpOptions = {}): Promise<HttpResult<T>> => {
      const res = await fetch(baseUrl + url, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
      let json: T | null = null;
      try {
        json = (await res.json()) as T;
      } catch {
        /* 无响应体 */
      }
      return { status: res.status, json };
    };

    const userA = await createUser(`harness-a-${Date.now()}`);
    const userB = await createUser(`harness-b-${Date.now()}`);

    return {
      strapi,
      baseUrl,
      tmpDir,
      userA,
      userB,
      createUser,
      issueJwt,
      createApiToken,
      grantAuthenticated,
      http,
      stop: cleanup,
    };
  } catch (e) {
    await cleanup();
    throw e;
  }
}
