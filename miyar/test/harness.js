// أدوات اختبار مشتركة: تشغّل نفس الاختبارات على SQLite وعلى PostgreSQL (إن وُجد MIYAR_TEST_PG).
// رابط PostgreSQL للاختبار يأتي من المتغير فقط، ولا يُكتب في الكود. كل تشغيل يستخدم مخططاً (schema) مؤقتاً ويُحذف بعده.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import pg from 'pg';
import { createApp } from '../server/index.js';

import { randomBytes } from 'node:crypto';
const RUN = randomBytes(8).toString('hex'); // عشوائي لكل تشغيل: لا كلمات مرور ثابتة في الكود
export const OWNER_PW = 'Own-' + randomBytes(12).toString('hex');
export const pwFor = (u) => `Pw-${RUN}-${[...u].reverse().join('')}`;
export const H = { 'content-type': 'application/json', 'x-requested-with': 'miyar' };
const PG = process.env.MIYAR_TEST_PG;
const tmp = mkdtempSync(join(tmpdir(), 'miyar-t-'));
const schemas = new Set();
let counter = 0; const rid = () => `${Date.now().toString(36)}${++counter}${Math.random().toString(36).slice(2, 6)}`;

export const BACKENDS = [
  { name: 'sqlite', async make(o = {}) { return createApp({ dbFile: join(tmp, (o.id || rid()) + '.db'), ownerPassword: o.ownerPassword ?? OWNER_PW, ...o.extra }); },
    sql: async (app, q) => app.store.db.exec(q), file: (o) => join(tmp, o + '.db') },
  ...(PG ? [{ name: 'postgres', async make(o = {}) { const schema = 't_' + (o.id || rid()).toLowerCase().replace(/[^a-z0-9]/g, ''); schemas.add(schema);
      return createApp({ databaseUrl: PG, pgSchema: schema, ownerPassword: o.ownerPassword ?? OWNER_PW, ...o.extra }); },
    sql: async (app, q) => app.store.pool.query(q) }] : []),
];
after(async () => {
  if (PG && schemas.size) { const c = new pg.Client({ connectionString: PG }); await c.connect(); for (const s of schemas) await c.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`); await c.end(); }
  rmSync(tmp, { recursive: true, force: true });
});
export const rnd = rid;

// عميل HTTP صغير بجرة كوكي لكل مستخدم
export class Client {
  constructor(app) { this.app = app; this.jar = {}; this.base = null; }
  async listen() { await new Promise((ok) => this.app.server.listen(0, '127.0.0.1', ok)); this.base = `http://127.0.0.1:${this.app.server.address().port}`; return this; }
  async call(method, path, body, who = 'owner', extra = {}) {
    const r = await fetch(this.base + path, { method, headers: { ...H, ...(this.jar[who] ? { cookie: this.jar[who] } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc && /miyar_sid=[^;]/.test(sc)) this.jar[who] = sc.split(';')[0];
    const ct = r.headers.get('content-type') || ''; const data = ct.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data, headers: r.headers };
  }
  login(u, pw, who = u) { return this.call('POST', '/api/login', { username: u, password: pw }, who); }
  sync(who, ops, cursor = 0) { return this.call('POST', '/api/sync', { cursor, ops }, who); }
}
let n = 0; export const uid = (p) => `${p}${++n}${Math.random().toString(36).slice(2, 5)}`;
export const op = (type, payload) => ({ id: uid('e'), type, ts: Date.now(), payload });
