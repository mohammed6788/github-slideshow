// اختبارات تطابق: نفس السلوك بالضبط على SQLite وPostgreSQL، على طبقة التخزين مباشرة.
import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { SqliteStore } from '../server/db.js';
import { PgStore } from '../server/pg.js';
import { stableHash, replay } from '../shared/core.js';
import { rnd } from './harness.js';

const PG = process.env.MIYAR_TEST_PG;
const made = [];
const open = {
  sqlite: async () => { const s = new SqliteStore(':memory:'); made.push(s); return s; },
  ...(PG ? { postgres: async () => { const s = await PgStore.open(PG, { schema: 'p_' + rnd().toLowerCase().replace(/[^a-z0-9]/g, '') }); made.push(s); return s; } } : {}),
};
after(async () => { for (const s of made) { try { if (s.dropSchema) await s.dropSchema(); await s.close(); } catch { /* مغلق */ } } });

const ev = (i, over = {}) => ({ id: `e-${i}`, ts: 1_700_000_000_000 + i, serverTs: 1_700_000_000_000 + i, user: { id: 'u1', name: 'مستخدم' }, type: 'customer.create', payload: { id: `c${i}`, name: `عميل ${i}`, phone: '700000' + i }, ...over });
const user = (i) => ({ id: `u${i}`, username: `user${i}`, name: `م${i}`, role: 'reception', passHash: 'h'.repeat(10), extraPerms: ['x'] });

for (const [name, mk] of Object.entries(open)) describe(`طبقة التخزين: ${name}`, () => {
  test('الأحداث: ترتيب تصاعدي، قراءة من مؤشر، ومنع تكرار المعرّف', async () => {
    const s = await mk(); const seqs = [];
    for (let i = 1; i <= 5; i++) seqs.push(await s.appendEvent(ev(i)));
    assert.deepEqual(seqs, [1, 2, 3, 4, 5]);
    assert.equal(await s.countEvents(), 5);
    assert.deepEqual((await s.eventsSince(2)).map((e) => e.seq), [3, 4, 5]);
    assert.deepEqual((await s.eventsSince(0, 2)).map((e) => e.seq), [1, 2]);
    const back = (await s.eventsSince(0))[0];
    assert.deepEqual(back, { seq: 1, ...ev(1) }); // رجوع كامل بلا تغيير (ومنه العربية والأرقام)
    assert.equal(await s.hasEvent('e-3'), true); assert.equal(await s.hasEvent('nope'), false);
    await assert.rejects(s.appendEvent(ev(3)), /UNIQUE|unique|duplicate/i);
    assert.equal(await s.countEvents(), 5);
  });
  test('المعاملة: الخطأ في منتصفها يتراجع بالكامل (لا نصف عملية)', async () => {
    const s = await mk(); await s.appendEvent(ev(1));
    await assert.rejects(s.tx(async (t) => { await t.appendEvent(ev(2)); await t.appendEvent(ev(3)); throw new Error('فشل'); }), /فشل/);
    assert.equal(await s.countEvents(), 1);
    await assert.rejects(s.tx(async (t) => { await t.appendEvent(ev(4)); await t.appendEvent(ev(4)); }), /UNIQUE|unique|duplicate/i); // تكرار داخل المعاملة
    assert.equal(await s.countEvents(), 1);
    await s.tx(async (t) => { await t.appendEvent(ev(5)); await t.appendEvent(ev(6)); });
    assert.equal(await s.countEvents(), 3);
  });
  test('المعاملات المتزامنة تُسلسَل: لا تتخلل عمليات معاملة أخرى', async () => {
    const s = await mk(); const order = [];
    const base = { a: 100, b: 200, c: 300 };
    const job = (tag) => s.tx(async (t) => { for (let i = 0; i < 4; i++) { const q = await t.appendEvent(ev(base[tag] + i, { id: `${tag}${i}` })); order.push(`${tag}${q}`); await new Promise((r) => setTimeout(r, 3)); } });
    await Promise.all([job('a'), job('b'), job('c')]);
    const tags = order.map((x) => x[0]).join('');
    assert.equal(tags.replace(/(.)\1+/g, '$1').length, 3, tags); // كل معاملة كتلة متصلة واحدة، بأي ترتيب (كان التعبير السابق يحوي خطأ طباعياً في أحد الترتيبات الستة)
    assert.equal(await s.countEvents(), 12);
  });
  test('سجل الأحداث لا يُعدَّل ولا يُحذف ولا يُفرَّغ', async () => {
    const s = await mk(); await s.appendEvent(ev(1));
    const raw = s.kind === 'sqlite' ? (q) => s.db.exec(q) : (q) => s.pool.query(q);
    await assert.rejects(async () => raw("UPDATE events SET type='x'"), /لا يُعدَّل/);
    await assert.rejects(async () => raw('DELETE FROM events'), /لا يُحذف/);
    assert.equal(await s.countEvents(), 1);
  });
  test('المستخدمون والجلسات: إضافة وتعديل وانتهاء وإبطال', async () => {
    const s = await mk(); await s.insertUser(user(1)); await s.insertUser(user(2));
    await assert.rejects(s.insertUser({ ...user(3), username: 'user1' }), /UNIQUE|unique|duplicate/i);
    assert.equal(await s.userCount(), 2);
    const u = await s.getUserByName('user1'); assert.equal(u.id, 'u1'); assert.equal(u.active, 1); assert.deepEqual(JSON.parse(u.extra_perms), ['x']);
    await s.updateUser('u1', { name: 'جديد', role: 'qc', active: 0, extraPerms: [] });
    const u2 = await s.getUserById('u1'); assert.deepEqual([u2.name, u2.role, u2.active, u2.extra_perms], ['جديد', 'qc', 0, '[]']);
    assert.deepEqual((await s.listUsers()).map((x) => x.id), ['u1', 'u2']);
    assert.ok(!('pass_hash' in (await s.listUsers())[0]));
    await s.putSession('h1', 'u1', 60_000); await s.putSession('h2', 'u1', 60_000); await s.putSession('h3', 'u2', -1);
    assert.ok(await s.getSession('h1')); assert.equal(await s.getSession('h3'), undefined); // منتهية
    await s.delOtherSessions('u1', 'h1'); assert.equal(await s.getSession('h2'), undefined); assert.ok(await s.getSession('h1'));
    await s.delSession('h1'); assert.equal(await s.getSession('h1'), undefined);
    await s.putSession('h4', 'u1', 60_000); await s.delUserSessions('u1'); assert.equal(await s.countSessions(), 1); // جلسة h3 المنتهية باقية في الجدول
    await s.delAllSessions(); assert.equal(await s.countSessions(), 0);
  });
  test('سجل الدخول: عدّ الفشل داخل النافذة فقط، والأحدث أولاً', async () => {
    const s = await mk();
    await s.logAuth('a', '1.1.1.1', false, 'x'); await s.logAuth('a', '1.1.1.1', true, ''); await s.logAuth('b', '2.2.2.2', false, 'y');
    assert.equal(await s.recentFails('a', '9.9.9.9', Date.now() - 1000), 1);
    assert.equal(await s.recentFails('zz', '2.2.2.2', Date.now() - 1000), 1);
    assert.equal(await s.recentFails('a', '1.1.1.1', Date.now() + 1000), 0);
    assert.deepEqual((await s.authLog(10)).map((r) => [r.username, r.ok]), [['b', 0], ['a', 1], ['a', 0]]);
  });
  test('نسخ احتياطي واستعادة: نفس الأحداث والمستخدمين، والتسلسل يكمل، والحماية باقية', async () => {
    const a = await mk(); await a.insertUser(user(1));
    for (let i = 1; i <= 6; i++) await a.appendEvent(ev(i));
    await a.logAuth('user1', 'ip', true, 'دخول');
    const bk = await a.exportAll(); assert.equal(bk.version, 2); assert.equal(bk.events.length, 6); assert.equal(bk.authLog.length, 1);
    const b = await mk(); await b.insertUser(user(9)); await b.appendEvent(ev(77));
    await assert.rejects(b.restoreAll(bk), /ليست فارغة/);
    await b.restoreAll(bk, { replace: true });
    assert.deepEqual(await b.eventsSince(0), await a.eventsSince(0));
    assert.deepEqual((await b.listUsers()).map((x) => x.id), ['u1']);
    assert.equal(await b.countSessions(), 0);
    assert.equal(await b.appendEvent(ev(100)), 7); // التسلسل يكمل بعد آخر رقم
    const raw = b.kind === 'sqlite' ? (q) => b.db.exec(q) : (q) => b.pool.query(q);
    await assert.rejects(async () => raw('DELETE FROM events'), /لا يُحذف/); // الحماية أُعيدت بعد الاستعادة
    await assert.rejects(async () => raw("UPDATE events SET type='x'"), /لا يُعدَّل/);
  });
  test('استعادة فاشلة (نسخة تالفة) لا تمسّ البيانات ولا تترك الحماية معطّلة', async () => {
    const s = await mk(); await s.insertUser(user(1)); for (let i = 1; i <= 3; i++) await s.appendEvent(ev(i));
    const good = await s.exportAll(); const before = await s.eventsSince(0);
    const bad = { ...good, events: [good.events[2], good.events[0]] }; // ترتيب معكوس
    await assert.rejects(s.restoreAll(bad, { replace: true }), /ترتيب/);
    assert.deepEqual(await s.eventsSince(0), before); assert.equal(await s.userCount(), 1);
    const raw = s.kind === 'sqlite' ? (q) => s.db.exec(q) : (q) => s.pool.query(q);
    await assert.rejects(async () => raw('DELETE FROM events'), /لا يُحذف/);
    await assert.rejects(s.restoreAll({ format: 'x' }, { replace: true }), /غير صالح/);
  });
  test('سجل الدخول يبقى بعد الاستعادة على قاعدة قائمة (لا يُفقد التدقيق)', async () => {
    const s = await mk(); await s.insertUser(user(1)); await s.appendEvent(ev(1));
    await s.logAuth('قديم', 'ip', true, 'قبل الاستعادة');
    const bk = await s.exportAll(); bk.authLog = [{ ts: 1, username: 'من-النسخة', ip: 'x', ok: 1, note: 'n' }];
    await s.restoreAll(bk, { replace: true });
    assert.ok((await s.authLog(50)).some((r) => r.username === 'قديم'), 'سجل ما قبل الاستعادة محفوظ');
  });
});

if (Object.keys(open).length > 1) test('تطابق كامل: نفس السيناريو على الاثنين يعطي نفس الأحداث والحالة', async () => {
  const run = async (s) => {
    await s.insertUser(user(1));
    await s.tx(async (t) => { for (let i = 1; i <= 4; i++) await t.appendEvent(ev(i)); });
    await assert.rejects(s.tx(async (t) => { await t.appendEvent(ev(9)); throw new Error('x'); }));
    await s.appendEvent(ev(5, { type: 'customer.update', payload: { id: 'c1', name: 'اسم جديد' } }));
    return s.exportAll();
  };
  const [x, y] = await Promise.all([open.sqlite().then(run), open.postgres().then(run)]);
  assert.deepEqual(x.events, y.events);
  assert.equal(stableHash(replay(x.events)), stableHash(replay(y.events)));
});
