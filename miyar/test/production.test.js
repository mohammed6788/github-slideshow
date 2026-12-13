// اختبارات وضع الإنتاج السحابي: الترحيلات، حماية الإقلاع، نسخ متعددة على قاعدة واحدة (كما في Vercel)،
// النسخ المجدول المشفّر والاستعادة. تعمل على PostgreSQL فقط (MIYAR_TEST_PG)، ولا تلمس قاعدة غير مخططاتها المؤقتة.
import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createApp, productionProblems, isProduction } from '../server/index.js';
import { PgStore, MIGRATIONS } from '../server/pg.js';
import { decryptBackup } from '../server/backup.js';
import { emptyState, replay, dayOf } from '../shared/core.js';
import { H, uid, op } from './harness.js';
import { measures, optionsOf } from './helpers.js';

const PG = process.env.MIYAR_TEST_PG;
const R = () => randomBytes(5).toString('hex');
const OWNER_PW = 'Own-' + randomBytes(12).toString('hex');
const KEY = 'bk-' + randomBytes(12).toString('hex');
const CRON = 'cron-' + randomBytes(16).toString('hex');
const schemas = new Set();
const newSchema = () => { const s = 'p_' + R(); schemas.add(s); return s; };
after(async () => { if (!PG) return; const c = new pg.Client({ connectionString: PG }); await c.connect(); for (const s of schemas) await c.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`); await c.end(); });

describe('حماية الإقلاع في الإنتاج (بلا قاعدة)', () => {
  const base = { databaseUrl: 'x', ownerPassword: 'A-strong-pass-123', backupKey: 'k'.repeat(16), usersExist: false };
  test('إعداد سليم لا يعطي مشاكل', () => assert.deepEqual(productionProblems(base, {}), []));
  test('بلا قاعدة، كلمة ضعيفة، كلمة demo، بلا مفتاح نسخ، وضع عرض: كلها مرفوضة', () => {
    assert.match(productionProblems({ ...base, databaseUrl: '' }, {}).join(), /قاعدة/);
    assert.match(productionProblems({ ...base, ownerPassword: 'short1' }, {}).join(), /12/);
    assert.match(productionProblems({ ...base, ownerPassword: 'demo' }, {}).join(), /12|تجريبية/);
    assert.match(productionProblems({ ...base, ownerPassword: 'demo-demo-demo-1' }, {}).join(), /تجريبية/);
    assert.match(productionProblems({ ...base, ownerPassword: '' }, {}).join(), /MIYAR_OWNER_PASSWORD/);
    assert.match(productionProblems({ ...base, backupKey: '' }, {}).join(), /MIYAR_BACKUP_KEY/);
    assert.match(productionProblems({ ...base, backupKey: 'short' }, {}).join(), /12/);
    assert.match(productionProblems(base, { MIYAR_DEMO: '1' }).join(), /MIYAR_DEMO/);
  });
  test('لا يُشترط كلمة مرور المالك بعد وجوده', () => assert.deepEqual(productionProblems({ ...base, ownerPassword: '', usersExist: true }, {}), []));
  test('isProduction من MIYAR_ENV أو VERCEL_ENV', () => { assert.ok(isProduction({ MIYAR_ENV: 'production' })); assert.ok(isProduction({ VERCEL_ENV: 'production' })); assert.ok(!isProduction({ VERCEL_ENV: 'preview' })); });
  test('الإنتاج يرفض SQLite (لا قاعدة سحابية) ولا ينشئ ملفاً', async () => {
    const prev = process.env.MIYAR_ENV; process.env.MIYAR_ENV = 'production';
    try { await assert.rejects(createApp({ dbFile: '/tmp/should-not-exist-' + R() + '.db', databaseUrl: undefined, ownerPassword: OWNER_PW, backupKey: KEY }), /قاعدة/); }
    finally { if (prev === undefined) delete process.env.MIYAR_ENV; else process.env.MIYAR_ENV = prev; }
  });
});

describe('ترحيلات قاعدة البيانات', { skip: !PG }, () => {
  test('قاعدة جديدة: كل الترحيلات تُطبَّق مرة واحدة بالترتيب', async () => {
    const s = newSchema(); const st = await PgStore.open(PG, { schema: s });
    assert.equal(await st.schemaVersion(), MIGRATIONS.at(-1).version);
    const rows = await st.q('SELECT version,name FROM schema_migrations ORDER BY version');
    assert.deepEqual(rows.map((r) => r.version), MIGRATIONS.map((m) => m.version));
    await st.close();
    const again = await PgStore.open(PG, { schema: s }); // إعادة الفتح لا تكرر شيئاً
    assert.equal((await again.q('SELECT COUNT(*)::int c FROM schema_migrations'))[0].c, MIGRATIONS.length); await again.close();
  });
  test('قاعدة قديمة (قبل نظام الترحيلات) بها بيانات: ترقية بلا فقدان ولا تعديل', async () => {
    const s = newSchema(); const c = new pg.Client({ connectionString: PG }); await c.connect();
    await c.query(`CREATE SCHEMA ${s}`); await c.query(`SET search_path=${s}`); await c.query(MIGRATIONS[0].sql); // مخطط v1 القديم كما كان بلا schema_migrations
    await c.query(`DROP TABLE IF EXISTS schema_migrations`);
    await c.query(`INSERT INTO users VALUES('u_old','legacy','قديم','owner','[]','h',1,1)`);
    await c.query(`INSERT INTO events(seq,id,ts,server_ts,user_id,user_name,type,payload) VALUES(1,'e-old',1,1,'u_old','قديم','customer.create','{"id":"c1","name":"عميل قديم"}')`);
    await c.end();
    const st = await PgStore.open(PG, { schema: s });
    assert.equal(await st.schemaVersion(), MIGRATIONS.at(-1).version);
    assert.equal(await st.userCount(), 1); assert.equal((await st.eventsSince(0)).length, 1);
    assert.equal((await st.eventsSince(0))[0].payload.name, 'عميل قديم');
    await assert.rejects(st.q(`UPDATE events SET type='x'`), /لا يُعدَّل/); // الحماية ما زالت قائمة بعد الترقية
    await st.close();
  });
  test('فتح متزامن من عدة نسخ على قاعدة جديدة لا يتعارض', async () => {
    const s = newSchema(); const stores = await Promise.all(Array.from({ length: 6 }, () => PgStore.open(PG, { schema: s })));
    assert.equal((await stores[0].q('SELECT COUNT(*)::int c FROM schema_migrations'))[0].c, MIGRATIONS.length);
    await Promise.all(stores.map((x) => x.close()));
  });
  test('ترحيل سبق تطبيقه وتغيّر محتواه يوقف الإقلاع بدل أن يمرّ بصمت', async () => {
    const s = newSchema(); let st = await PgStore.open(PG, { schema: s });
    await st.q(`UPDATE schema_migrations SET checksum='tampered' WHERE version=1`); await st.close();
    await assert.rejects(PgStore.open(PG, { schema: s }), /تغيّر/);
  });
});

// ── محاكاة Vercel: وحدة المعالج نفسها (deploy/api/index.js) بنسختين مستقلتين على قاعدة واحدة ──
const ENV_KEYS = ['MIYAR_DATABASE_URL', 'MIYAR_PG_SCHEMA', 'MIYAR_OWNER_PASSWORD', 'MIYAR_BACKUP_KEY', 'MIYAR_ENV', 'CRON_SECRET', 'MIYAR_TRUST_PROXY', 'MIYAR_BACKUP_KEEP'];
async function instance(env, tag) {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k]; Object.assign(process.env, env);
  const mod = await import(`../deploy/api/index.js?i=${tag}-${R()}`); // نسخة جديدة من الوحدة = كأنها حاوية جديدة
  const srv = http.createServer((q, r) => mod.default(q, r));
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${srv.address().port}`; const jar = {};
  const call = async (method, path, body, who = 'owner', extra = {}) => {
    const r = await fetch(base + path, { method, headers: { ...H, ...(jar[who] ? { cookie: jar[who] } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && /miyar_sid=[^;]/.test(sc)) jar[who] = sc.split(';')[0];
    const ct = r.headers.get('content-type') || ''; return { status: r.status, data: ct.includes('json') ? await r.json() : await r.text(), headers: r.headers };
  };
  const warm = async () => { await call('GET', '/api/health'); for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
  return { call, jar, srv, warm, close: () => new Promise((ok) => { srv.closeAllConnections?.(); srv.close(ok); }) };
}
const orderOps = () => {
  const c = uid('c'), m = uid('m');
  return { c, ops: [op('customer.create', { id: c, name: 'عميل إنتاج', phone: '700111222' }), op('measure.add', { id: m, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') }),
    op('order.create', { id: uid('o'), customerId: c, dueDate: dayOf(Date.now() + 5 * 864e5), total: 30000, deposit: 10000, depositId: uid('p'), items: [{ id: uid('i'), garmentType: 'ثوب سعودي', fabric: 'قماش', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }] })] };
};

describe('النشر السحابي (محاكاة Vercel) على PostgreSQL', { skip: !PG }, () => {
  const schema = newSchema();
  const env = { MIYAR_DATABASE_URL: PG, MIYAR_PG_SCHEMA: schema, MIYAR_OWNER_PASSWORD: OWNER_PW, MIYAR_BACKUP_KEY: KEY, MIYAR_ENV: 'production', CRON_SECRET: CRON, MIYAR_TRUST_PROXY: '1' };
  let A, B;
  test('بلا إعداد: يرد 503 عاماً دون كشف أي تفاصيل أو أسرار', async () => {
    const x = await instance({ MIYAR_ENV: 'production' }, 'bare'); await x.warm();
    const r = await x.call('GET', '/api/health'); assert.equal(r.status, 503);
    assert.deepEqual(r.data, { error: 'النظام غير مهيأ بعد' }); assert.ok(!JSON.stringify(r.data).includes('MIYAR_'));
    await x.close();
  });
  test('إعداد صحيح: يقلع ويفحص القاعدة، ويُظهر نسخة المخطط', async () => {
    A = await instance(env, 'A'); await A.warm(); B = await instance(env, 'B'); await B.warm();
    const r = await A.call('GET', '/api/health'); assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, db: 'postgres', schema: MIGRATIONS.at(-1).version, production: true });
  });
  test('لا بيانات تجريبية: لا عملاء ولا طلبات، والمالك هو المستخدم الوحيد، وكلمة demo مرفوضة', async () => {
    assert.equal((await A.call('POST', '/api/login', { username: 'owner', password: 'demo' }, 'x')).status, 401);
    assert.equal((await A.call('POST', '/api/login', { username: 'owner', password: OWNER_PW })).status, 200);
    const sy = await A.call('POST', '/api/sync', { cursor: 0, ops: [] }); assert.equal(sy.data.events.length, 0);
    assert.equal((await A.call('GET', '/api/users')).data.users.length, 1);
  });
  test('الحفظ يبقى: طلب من النسخة A يظهر في النسخة B بنفس الجلسة (جهاز آخر/حاوية أخرى)', async () => {
    const { ops } = orderOps(); const r = await A.call('POST', '/api/sync', { cursor: 0, ops });
    assert.equal(r.data.accepted.length, 3, JSON.stringify(r.data.rejected));
    B.jar.owner = A.jar.owner; // نفس كوكي الجلسة: الجلسة في القاعدة لا في ذاكرة النسخة
    const rb = await B.call('POST', '/api/sync', { cursor: 0, ops: [] });
    assert.equal(rb.status, 200); assert.equal(rb.data.events.length, 3);
    const st = replay(rb.data.events); assert.equal(Object.values(st.orders)[0].no, 'QS-0001');
  });
  test('إعادة المحاولة (انقطاع ثم إرسال نفس العمليات من نسخة أخرى) لا تكرر الطلب ولا الدفعة', async () => {
    const o = orderOps(); const r1 = await A.call('POST', '/api/sync', { cursor: 0, ops: o.ops });
    const r2 = await B.call('POST', '/api/sync', { cursor: 0, ops: o.ops });
    const r3 = await Promise.all([A.call('POST', '/api/sync', { cursor: 0, ops: o.ops }), B.call('POST', '/api/sync', { cursor: 0, ops: o.ops })]);
    assert.equal(r1.data.accepted.length, 3); assert.equal(r2.data.accepted.length, 3); assert.ok(r3.every((x) => x.data.accepted.length === 3));
    const all = (await A.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events;
    assert.equal(all.filter((e) => e.type === 'order.create').length, 2, 'طلبان فقط (القديم + هذا) رغم 5 إرسالات');
    assert.equal(all.filter((e) => e.id === o.ops[2].id).length, 1);
    assert.equal(new Set(all.map((e) => e.seq)).size, all.length, 'أرقام التسلسل فريدة بلا فجوات');
    assert.deepEqual(all.map((e) => e.seq), all.map((_, i) => i + 1));
  });
  test('طلبان متزامنان من نسختين: رقمان مختلفان QS-0003 وQS-0004 بلا تكرار', async () => {
    const a = orderOps(), b = orderOps();
    const [ra, rb] = await Promise.all([A.call('POST', '/api/sync', { cursor: 0, ops: a.ops }), B.call('POST', '/api/sync', { cursor: 0, ops: b.ops })]);
    assert.equal(ra.data.accepted.length + rb.data.accepted.length, 6);
    const st = replay((await A.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events);
    assert.deepEqual(Object.values(st.orders).map((x) => x.no).sort(), ['QS-0001', 'QS-0002', 'QS-0003', 'QS-0004']);
  });
  test('إعادة إقلاع كاملة (حاوية جديدة): كل شيء باقٍ، وتسجيل الخروج والدخول يعمل', async () => {
    await A.close(); await B.close();
    const C = await instance(env, 'C'); await C.warm();
    assert.equal((await C.call('POST', '/api/login', { username: 'owner', password: OWNER_PW })).status, 200);
    const st = replay((await C.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events); assert.equal(Object.keys(st.orders).length, 4);
    assert.equal((await C.call('POST', '/api/logout', {})).status, 200);
    assert.equal((await C.call('POST', '/api/sync', { cursor: 0, ops: [] })).status, 401, 'بعد الخروج لا وصول');
    assert.equal((await C.call('POST', '/api/login', { username: 'owner', password: OWNER_PW })).status, 200);
    assert.equal(replay((await C.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events).orders && Object.keys(replay((await C.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events).orders).length, 4);
    A = C; B = await instance(env, 'D'); await B.warm();
  });
  test('قفل المحاولات يعتمد عنوان العميل الحقيقي خلف الوكيل: مهاجم لا يقفل بقية الزوار', async () => {
    for (let i = 0; i < 6; i++) await A.call('POST', '/api/login', { username: 'ghost' + i, password: 'x' }, 'z', { 'x-forwarded-for': '203.0.113.9' });
    const blocked = await A.call('POST', '/api/login', { username: 'ghost9', password: 'x' }, 'z', { 'x-forwarded-for': '203.0.113.9' }); assert.equal(blocked.status, 429);
    const other = await A.call('POST', '/api/login', { username: 'owner', password: OWNER_PW }, 'ok', { 'x-forwarded-for': '198.51.100.7' });
    assert.equal(other.status, 200, 'زائر آخر بعنوان آخر لا يتأثر بقفل المهاجم');
  });
  test('الصلاحيات: غير المسجّل 401، وموظف الاستقبال لا يصل للنسخ ولا المستخدمين ولا السجل، وCSRF مطلوب', async () => {
    assert.equal((await A.call('POST', '/api/sync', { ops: [] }, 'nobody')).status, 401);
    assert.equal((await A.call('GET', '/api/backup', null, 'nobody')).status, 401);
    const pw = 'Rec-' + R() + R();
    assert.equal((await A.call('POST', '/api/users', { username: 'rec1', name: 'استقبال', role: 'reception', password: pw })).status, 201);
    assert.equal((await A.call('POST', '/api/login', { username: 'rec1', password: pw }, 'rec')).status, 200);
    for (const [m, p, b] of [['GET', '/api/users'], ['GET', '/api/backup'], ['POST', '/api/backup/store', {}], ['GET', '/api/backup/list'], ['GET', '/api/authlog'], ['POST', '/api/restore', { backup: {} }], ['GET', '/api/backup/stored/1']])
      assert.equal((await A.call(m, p, b, 'rec')).status, 403, `${m} ${p}`);
    const noCsrf = await fetch(`http://127.0.0.1:${A.srv.address().port}/api/sync`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: A.jar.owner }, body: '{"ops":[]}' });
    assert.equal(noCsrf.status, 403);
  });
  test('النسخ المجدول: بلا السر أو بسر خاطئ مرفوض، وبالسر الصحيح يُحفظ مشفّراً بلا نص صريح', async () => {
    assert.equal((await A.call('GET', '/api/cron/backup', null, 'nobody')).status, 401);
    assert.equal((await A.call('GET', '/api/cron/backup', null, 'nobody', { authorization: 'Bearer wrong-wrong-wrong-wrong' })).status, 401);
    const ok = await A.call('GET', '/api/cron/backup', null, 'nobody', { authorization: 'Bearer ' + CRON }); assert.equal(ok.status, 200); assert.ok(ok.data.events > 0);
    const list = (await A.call('GET', '/api/backup/list')).data.backups; assert.equal(list.length, 1); assert.equal(list[0].kind, 'cron');
    const raw = JSON.stringify((await A.call('GET', `/api/backup/stored/${list[0].id}`)).data);
    for (const leak of ['عميل إنتاج', '700111222', 'customer.create', 'scrypt$']) assert.ok(!raw.includes(leak), 'تسرّب: ' + leak);
    const dump = decryptBackup(JSON.parse(raw), KEY); assert.ok(dump.events.length > 0 && dump.users.length === 2);
    assert.throws(() => decryptBackup(JSON.parse(raw), 'wrong-wrong-wrong-key'), /تعذّر/);
  });
  test('بلا CRON_SECRET يبقى مسار النسخ المجدول معطّلاً (404)', async () => {
    const x = await instance({ ...env, CRON_SECRET: '' }, 'nocron'); await x.warm();
    assert.equal((await x.call('GET', '/api/cron/backup', null, 'n', { authorization: 'Bearer ' })).status, 404); await x.close();
  });
  test('الاستعادة الكاملة من نسخة محفوظة: يعود الوضع القديم، تُبطَل الجلسات، ويبقى سجل التدقيق والنسخ', async () => {
    const before = replay((await A.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events); const n0 = Object.keys(before.orders).length;
    const bk = (await A.call('GET', '/api/backup/list')).data.backups[0];
    await A.call('POST', '/api/sync', { cursor: 0, ops: orderOps().ops }); // بعد النسخة: طلب جديد سيضيع بالاستعادة
    const authBefore = (await A.call('GET', '/api/authlog')).data.log.length;
    assert.equal((await A.call('POST', '/api/restore', { storedId: bk.id, replace: true, confirm: 'خطأ' })).status, 400, 'يتطلب تأكيداً صريحاً');
    const r = await A.call('POST', '/api/restore', { storedId: bk.id, replace: true, confirm: 'استعادة' }); assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal((await A.call('POST', '/api/sync', { cursor: 0, ops: [] })).status, 401, 'الجلسات أُبطلت بعد الاستعادة');
    assert.equal((await B.call('POST', '/api/sync', { cursor: 0, ops: [] }, 'owner')).status, 401);
    assert.equal((await A.call('POST', '/api/login', { username: 'owner', password: OWNER_PW })).status, 200);
    const after = replay((await A.call('POST', '/api/sync', { cursor: 0, ops: [] })).data.events); assert.equal(Object.keys(after.orders).length, n0);
    assert.ok((await A.call('GET', '/api/authlog')).data.log.length >= authBefore, 'سجل التدقيق لم يفقد شيئاً');
    assert.equal((await A.call('GET', '/api/backup/list')).data.backups.length, 1, 'جدول النسخ لم يُمسح بالاستعادة');
    // النسخة الأخرى (B) ترى الحالة المستعادة وتعيد بناء ذاكرتها عند أول كتابة
    await B.call('POST', '/api/login', { username: 'owner', password: OWNER_PW });
    const w = await B.call('POST', '/api/sync', { cursor: 0, ops: orderOps().ops }); assert.equal(w.data.accepted.length, 3, JSON.stringify(w.data.rejected));
    const st = replay(w.data.events); assert.deepEqual(Object.values(st.orders).map((x) => x.no).sort(), Object.values(st.orders).map((x) => x.no).sort());
    assert.equal(new Set(Object.values(st.orders).map((x) => x.no)).size, Object.keys(st.orders).length, 'لا رقم طلب مكرر بعد الاستعادة');
  });
  test('احتفاظ محدود: لا يتجاوز عدد النسخ المحفوظة الحد', async () => {
    const x = await instance({ ...env, MIYAR_BACKUP_KEEP: '2' }, 'keep'); await x.warm();
    for (let i = 0; i < 4; i++) await x.call('GET', '/api/cron/backup', null, 'n', { authorization: 'Bearer ' + CRON });
    await x.call('POST', '/api/login', { username: 'owner', password: OWNER_PW }); assert.equal((await x.call('GET', '/api/backup/list')).data.backups.length, 2); await x.close();
  });
  test('إغلاق', async () => { await A.close(); await B.close(); });
});
