import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { createServer as createViteServer } from 'vite';
import { createTestDatabase } from '@huoyoupu/database/testing';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { createApp } from '../../../api/src/app.js';
import { initializeAdministrator } from '../../../api/src/modules/auth/service.js';

export interface E2eServerHandle {
  apiOrigin: string;
  webOrigin: string;
  pool: Awaited<ReturnType<typeof createTestDatabase>>['pool'];
  admin: { loginName: string; password: string };
  employee: { loginName: string; password: string };
  browser: Browser;
  apiCall: <T = unknown>(
    role: 'admin' | 'employee',
    method: string,
    path: string,
    body?: unknown,
    expectedStatus?: number | number[]
  ) => Promise<T>;
  openPage: (viewport?: { width: number; height: number }) => Promise<{ context: BrowserContext; page: Page }>;
  loginInBrowser: (page: Page, role: 'admin' | 'employee') => Promise<void>;
  close: () => Promise<void>;
}

function findBrowserExecutable(): string {
  const candidates = [
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
  ];
  const found = candidates.find(existsSync);
  if (!found) throw new Error('Microsoft Edge or Google Chrome executable is required for browser tests');
  return found;
}

function findPgBin(): string {
  const candidates = [
    process.env.PG_BIN,
    '/opt/homebrew/opt/postgresql@18/bin',
    '/usr/local/opt/postgresql@18/bin',
    '/usr/lib/postgresql/18/bin',
  ];
  const bin = candidates.find(p => p && existsSync(join(p, 'initdb')));
  if (!bin) throw new Error('PostgreSQL 18 binaries required');
  return bin;
}

export async function startIsolatedWebE2e(): Promise<E2eServerHandle> {
  const bin = findPgBin();
  const root = await mkdtemp('/tmp/huoyoupu-web-e2e-');
  await chmod(root, 0o700);
  const data = join(root, 'data');
  const socket = join(root, 'socket');
  let pgStarted = false;
  let database: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
  let app: ReturnType<typeof createApp> | undefined;
  let vite: Awaited<ReturnType<typeof createViteServer>> | undefined;
  let browser: Browser | undefined;

  const cleanup = async () => {
    try { if (browser) await browser.close(); } finally {
      try { if (vite) await vite.close(); } finally {
        try { if (app) await app.close(); } finally {
          try { if (database) await database.cleanup(); } finally {
            if (pgStarted) {
              try {
                execFileSync(join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
              } catch {
                // ignore stop error during cleanup
              }
            }
            await rm(root, { recursive: true, force: true });
          }
        }
      }
    }
  };

  try {
    await mkdir(socket, { mode: 0o700 });
    execFileSync(join(bin, 'initdb'), ['-D', data, '-A', 'trust', '--no-locale', '-E', 'UTF8'], { stdio: 'ignore' });
    execFileSync(
      join(bin, 'pg_ctl'),
      ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-F -h '' -p 5432 -k ${socket}`, '-w', 'start'],
      { stdio: 'ignore' }
    );
    pgStarted = true;

    const adminUrl = new URL('postgresql://localhost/postgres');
    adminUrl.username = userInfo().username;
    adminUrl.port = '5432';
    adminUrl.searchParams.set('host', socket);

    database = await createTestDatabase({ adminUrl: adminUrl.toString() });
    const pool = database.pool;
    const adminCreds = { loginName: 'admin', password: randomBytes(18).toString('base64url') };
    const employeeCreds = { loginName: 'employee', password: randomBytes(18).toString('base64url') };
    await initializeAdministrator(pool, adminCreds);

    // Start Vite first on dynamic port so we know exact webOrigin for Fastify CSRF origin check
    const webRoot = resolve(import.meta.dirname, '../..');
    vite = await createViteServer({
      root: webRoot,
      configFile: resolve(webRoot, 'vite.config.ts'),
      server: { host: '127.0.0.1', port: 0, strictPort: false, proxy: {} },
      optimizeDeps: { noDiscovery: false },
      logLevel: 'silent',
    });
    await vite.listen();
    const addr = vite.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind Vite server port');
    const webOrigin = `http://127.0.0.1:${addr.port}`;

    app = createApp({ database: pool, publicOrigin: webOrigin, logger: false });
    const apiOrigin = await app.listen({ host: '127.0.0.1', port: 0 });

    // Session cookie/CSRF helpers for direct fixture seeding via real HTTP API
    const sessions: Record<'admin' | 'employee', { cookie: string; csrf: string }> = {
      admin: { cookie: '', csrf: '' },
      employee: { cookie: '', csrf: '' },
    };

    async function ensureAuth(role: 'admin' | 'employee') {
      if (sessions[role].cookie && sessions[role].csrf) return;
      const creds = role === 'admin' ? adminCreds : employeeCreds;
      const chRes = await fetch(`${apiOrigin}/api/v1/auth/session`, { headers: { origin: webOrigin } });
      const chBody = parseSchema('Session', await chRes.json());
      const initCookie = chRes.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
      const lgRes = await fetch(`${apiOrigin}/api/v1/auth/login`, {
        method: 'POST',
        headers: {
          origin: webOrigin,
          'content-type': 'application/json',
          'x-csrf-token': chBody.csrfToken,
          cookie: initCookie,
        },
        body: JSON.stringify(creds),
      });
      assert.equal(lgRes.status, 200, `Login failed for ${role}`);
      const lgBody = parseSchema('Session', await lgRes.json());
      const setCookies = lgRes.headers.getSetCookie().map(c => c.split(';')[0]);
      sessions[role] = {
        cookie: setCookies.length ? setCookies.join('; ') : initCookie,
        csrf: lgBody.csrfToken,
      };
    }

    async function apiCall<T = unknown>(
      role: 'admin' | 'employee',
      method: string,
      path: string,
      body?: unknown,
      expectedStatus: number | number[] = method === 'POST' ? 201 : 200
    ): Promise<T> {
      await ensureAuth(role);
      const isWrite = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method.toUpperCase());
      const res = await fetch(`${apiOrigin}/api/v1${path}`, {
        method,
        headers: {
          origin: webOrigin,
          cookie: sessions[role].cookie,
          ...(isWrite ? { 'x-csrf-token': sessions[role].csrf, 'idempotency-key': randomUUID() } : {}),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const allowed = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
      if (!allowed.includes(res.status)) {
        const text = await res.text();
        throw new Error(`API ${method} ${path} expected ${allowed.join('/')} got ${res.status}: ${text}`);
      }
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    }

    // Create employee user for role-gating tests
    await apiCall<SchemaValue<'User'>>('admin', 'POST', '/users', {
      loginName: employeeCreds.loginName,
      password: employeeCreds.password,
      role: 'employee',
    });

    browser = await chromium.launch({ executablePath: findBrowserExecutable(), headless: true });

    async function openPage(viewport = { width: 1280, height: 820 }) {
      const context = await browser!.newContext({ viewport });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      await page.route('**/api/v1/**', async route => {
        const req = route.request();
        const url = new URL(req.url());
        const target = `${apiOrigin}${url.pathname}${url.search}`;
        const headers = { ...req.headers() };
        delete headers.host;
        const res = await route.fetch({ url: target, headers });
        await route.fulfill({ response: res });
      });
      return { context, page };
    }

    async function loginInBrowser(page: Page, role: 'admin' | 'employee') {
      const creds = role === 'admin' ? adminCreds : employeeCreds;
      await page.goto(webOrigin, { waitUntil: 'networkidle' });
      const userField = page.locator('input[type="text"]').first();
      await userField.waitFor({ state: 'visible' });
      await userField.fill(creds.loginName);
      await page.locator('input[type="password"]').first().fill(creds.password);
      await page.locator('button[type="submit"]').click();
      await page.getByText(role === 'admin' ? '管理员' : '员工').first().waitFor({ state: 'visible' });
    }

    return {
      apiOrigin,
      webOrigin,
      pool,
      admin: adminCreds,
      employee: employeeCreds,
      browser,
      apiCall,
      openPage,
      loginInBrowser,
      close: cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}
