#!/usr/bin/env node
/**
 * V2 spike: does config/plugins.ts (users-permissions `jwt.expiresIn: '12h'`)
 * produce a login JWT with exp - iat === 43200?
 *
 * Isolation (safe to run in parallel with other spikes):
 *  - builds a temp app dir from backend/dist (compiled config + src) and symlinks node_modules;
 *  - copies backend/.tmp/data.db into the temp dir (the original is never opened);
 *  - writes the plugins config ONLY into the temp dir (no shared source edited);
 *  - listens on port 1442.
 *
 * Usage (from backend/):  node scripts/spikes/v2-jwt-expiry.js
 * Prereq: backend/dist exists (npm run build) and backend/.env holds the secrets.
 * Exit code 0 = PASS, 1 = FAIL (use fallback), 2 = spike error.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const BACKEND = path.resolve(__dirname, '..', '..');
const PORT = 1442;
const EXPECTED = 12 * 60 * 60;

function loadDotenv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

function decode(jwt) {
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-spike-'));
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app);
  fs.cpSync(path.join(BACKEND, 'dist', 'config'), path.join(app, 'config'), { recursive: true });
  fs.cpSync(path.join(BACKEND, 'dist', 'src'), path.join(app, 'src'), { recursive: true });
  fs.copyFileSync(path.join(BACKEND, 'package.json'), path.join(app, 'package.json'));
  fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(app, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(app, 'public', 'uploads'), { recursive: true });
  // database.js resolves the file as <config>/../../<DATABASE_FILENAME> => <tmp>/data.db
  fs.copyFileSync(path.join(BACKEND, '.tmp', 'data.db'), path.join(tmp, 'data.db'));

  // The candidate config under test (what task 3.3 will add as backend/config/plugins.ts)
  fs.writeFileSync(
    path.join(app, 'config', 'plugins.js'),
    `module.exports = ({ env }) => ({
  'users-permissions': { config: { jwt: { expiresIn: '12h' } } },
});\n`
  );

  const dotenv = loadDotenv(path.join(BACKEND, '.env'));
  Object.assign(process.env, dotenv, {
    HOST: '127.0.0.1',
    PORT: String(PORT),
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: 'data.db',
    NODE_ENV: 'development',
    STRAPI_TELEMETRY_DISABLED: 'true',
    STRAPI_DISABLE_UPDATE_NOTIFICATION: 'true',
  });
  process.chdir(app);

  const { createStrapi } = require(path.join(BACKEND, 'node_modules', '@strapi', 'strapi'));
  const strapi = await createStrapi({ appDir: app, distDir: app, serveAdminPanel: false }).load();
  let code = 2;
  try {
    console.log('effective plugin config jwt =', JSON.stringify(strapi.config.get('plugin::users-permissions.jwt')));
    console.log('jwtManagement =', strapi.config.get('plugin::users-permissions.jwtManagement', 'legacy-support'));
    await strapi.start();

    const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    const username = `v2spike${Date.now()}`;
    const password = 'Spike-Passw0rd-12345';
    await strapi.plugin('users-permissions').service('user').add({
      username,
      email: `${username}@example.invalid`,
      password,
      provider: 'local',
      confirmed: true,
      blocked: false,
      role: role.id,
    });

    const res = await fetch(`http://127.0.0.1:${PORT}/api/auth/local`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password }),
    });
    const body = await res.json();
    if (!res.ok || !body.jwt) throw new Error(`login failed: ${res.status} ${JSON.stringify(body)}`);
    const payload = decode(body.jwt);
    const delta = payload.exp - payload.iat;
    console.log('payload =', JSON.stringify(payload));
    console.log(`exp - iat = ${delta} (expected ${EXPECTED})`);
    if (delta === EXPECTED) {
      console.log('RESULT: PASS - config/plugins.ts jwt.expiresIn=12h gives exp-iat=43200');
      code = 0;
    } else {
      console.log('RESULT: FAIL - use fallback: compare iat against 12h in a post-auth check');
      code = 1;
    }
  } catch (e) {
    console.error('spike error:', e);
    code = 2;
  } finally {
    try { await strapi.destroy(); } catch (_) {}
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(code);
}

main().catch((e) => { console.error(e); process.exit(2); });
