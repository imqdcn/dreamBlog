#!/usr/bin/env node
/**
 * V6 spike: is `config/cron-tasks.ts` auto-loaded by Strapi, or must `config/server.ts`
 * wire it up (cron: { enabled, tasks })?
 *
 * Three scenarios, each boots Strapi in its own child process and waits for the cron
 * minute boundary (minimal task '* * * * *' that logs one line per minute):
 *   A  cron-tasks.js exists in config/, server config NOT touched        (expect: not run)
 *   B  server config has cron: { enabled: true, tasks: require('./cron-tasks') } (expect: runs)
 *   C  same as B but enabled: false                                       (expect: not run)
 *
 * Isolation (safe to run in parallel with other spikes):
 *  - temp app dir built from backend/dist, node_modules symlinked;
 *  - backend/.tmp/data.db is copied to the temp dir, the original is never opened;
 *  - nothing under backend/src or backend/config is edited (all edits are in the temp copy);
 *  - listens on port 1446.
 *
 * Usage (from backend/):  node scripts/spikes/v6-cron.js     (takes ~3.5 minutes)
 * Prereq: backend/dist exists (npm run build) and backend/.env holds the secrets.
 * Exit code 0 = PASS (A not run, B runs: explicit wiring in server config is required and works),
 *           1 = unexpected result, 2 = spike error.
 * A machine-readable summary is printed after the line "=== SUMMARY JSON ===".
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const BACKEND = path.resolve(__dirname, '..', '..');
const PORT = 1446;
const WAIT_MS = 75 * 1000; // > one cron minute boundary
const MARK = 'V6_CRON_TICK';

function loadDotenv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

const CRON_TASKS = `'use strict';
module.exports = {
  '* * * * *': async () => { console.log('${MARK} ' + new Date().toISOString()); },
};
`;

function buildApp(scenario) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `v6-spike-${scenario}-`));
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app);
  fs.cpSync(path.join(BACKEND, 'dist', 'config'), path.join(app, 'config'), { recursive: true });
  fs.cpSync(path.join(BACKEND, 'dist', 'src'), path.join(app, 'src'), { recursive: true });
  fs.copyFileSync(path.join(BACKEND, 'package.json'), path.join(app, 'package.json'));
  fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(app, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(app, 'public', 'uploads'), { recursive: true });
  fs.copyFileSync(path.join(BACKEND, '.tmp', 'data.db'), path.join(tmp, 'data.db'));
  fs.writeFileSync(path.join(app, 'config', 'cron-tasks.js'), CRON_TASKS);
  const serverFile = path.join(app, 'config', 'server.js');
  if (scenario !== 'A') {
    const enabled = scenario === 'B' ? 'true' : 'false';
    fs.writeFileSync(
      serverFile,
      `'use strict';
const base = require('./server.base.js');
module.exports = (ctx) => ({
  ...(base.default || base)(ctx),
  cron: { enabled: ${enabled}, tasks: require('./cron-tasks.js') },
});
`
    );
    // keep the compiled original reachable as server.base.js
    const orig = fs.readFileSync(path.join(BACKEND, 'dist', 'config', 'server.js'), 'utf8');
    fs.writeFileSync(path.join(app, 'config', 'server.base.js'), orig);
  }
  return { tmp, app };
}

// ---- child mode: boot Strapi in app dir, stay alive until killed ----
async function child(app) {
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
  // load() runs register/bootstrap (incl. the cron provider); no HTTP listen is needed.
  // PORT is still set in the env so nothing else can bind to a shared port.
  console.log('V6_CHILD_READY cronConfig=' + JSON.stringify({
    enabled: strapi.config.get('server.cron.enabled', 'default(true)'),
    taskKeys: Object.keys(strapi.config.get('server.cron.tasks', {})),
  }));
  setInterval(() => {}, 1 << 30);
}

function runScenario(scenario) {
  return new Promise((resolve, reject) => {
    const { tmp, app } = buildApp(scenario);
    const p = spawn(process.execPath, [__filename, '--child', app], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const onData = (d) => { out += d.toString(); };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('error', reject);
    setTimeout(() => {
      p.kill('SIGTERM');
      setTimeout(() => {
        try { p.kill('SIGKILL'); } catch (e) { /* already gone */ }
        const ticks = out.split('\n').filter((l) => l.includes(MARK));
        const ready = /V6_CHILD_READY (.*)/.exec(out);
        fs.rmSync(tmp, { recursive: true, force: true });
        resolve({ scenario, booted: !!ready, cronConfig: ready ? ready[1] : null, ticks: ticks.length, sample: ticks.slice(0, 2), tail: ready ? undefined : out.slice(-1500) });
      }, 1500);
    }, WAIT_MS);
  });
}

async function main() {
  const results = [];
  for (const s of ['A', 'B', 'C']) {
    console.log(`--- scenario ${s} (waiting ${WAIT_MS / 1000}s) ---`);
    const r = await runScenario(s);
    console.log(JSON.stringify(r));
    results.push(r);
  }
  const [A, B, C] = results;
  const pass = A.booted && B.booted && C.booted && A.ticks === 0 && B.ticks >= 1 && C.ticks === 0;
  const summary = {
    conclusion: pass
      ? 'cron-tasks file is NOT auto-loaded; server config must set cron: { enabled: true, tasks } (core default enabled=false)'
      : 'unexpected',
    results,
  };
  console.log('=== SUMMARY JSON ===');
  console.log(JSON.stringify(summary, null, 2));
  process.exit(pass ? 0 : 1);
}

if (process.argv[2] === '--child') {
  child(process.argv[3]).catch((e) => { console.error('V6_CHILD_ERROR', e); process.exit(2); });
} else {
  main().catch((e) => { console.error(e); process.exit(2); });
}
