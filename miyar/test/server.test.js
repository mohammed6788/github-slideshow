import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { stableHash, replay, dayOf, GARMENTS } from '../shared/core.js';
import { measures, optionsOf } from './helpers.js';
import { BACKENDS, Client, OWNER_PW, pwFor, H, uid, op, rnd } from './harness.js';

for (const be of BACKENDS) describe(`الخادم على ${be.name}`, () => {
let app, cl, base;
const call = (...a) => cl.call(...a), login = (...a) => cl.login(...a), sync = (...a) => cl.sync(...a);
before(async () => { app = await be.make({}); cl = await new Client(app).listen(); base = cl.base; });
after(async () => { await app.close(); });
test('الخادم لا يبدأ بدون كلمة مرور للمالك عند أول تشغيل، ولا يقبل كلمة ضعيفة', async () => {
  await assert.rejects(be.make({ ownerPassword: '' }), /MIYAR_OWNER_PASSWORD/);
  await assert.rejects(be.make({ ownerPassword: '123456' }), /10 أحرف/);
});
test('كل واجهات API محمية: بدون دخول 401', async () => {
  for (const [m, p] of [['GET', '/api/me'], ['POST', '/api/sync'], ['GET', '/api/users'], ['GET', '/api/backup'], ['POST', '/api/restore']]) {
    const r = await call(m, p, m === 'POST' ? {} : undefined, 'nobody'); assert.equal(r.status, 401, p);
  }
});
test('تسجيل دخول خاطئ يُرفض برسالة موحدة، والصحيح يضع كوكي HttpOnly + SameSite=Strict', async () => {
  const bad = await login('owner', 'wrong-password-1'); assert.equal(bad.status, 401);
  const ghost = await login('nobody', 'wrong-password-1', 'g'); assert.equal(ghost.status, 401);
  assert.equal(bad.data.error, ghost.data.error); // لا يكشف وجود المستخدم
  const ok = await login('owner', OWNER_PW);
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie'); assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Strict/);
  assert.ok(!JSON.stringify(ok.data).includes('pass'));
  const me = await call('GET', '/api/me'); assert.equal(me.status, 200); assert.ok(!('tokenHash' in me.data.user));
});
test('حظر مؤقت بعد 5 محاولات فاشلة حتى مع كلمة المرور الصحيحة', async () => {
  const a = await be.make({ ownerPassword: OWNER_PW }); await new Promise((ok) => a.server.listen(0, '127.0.0.1', ok));
  const b = `http://127.0.0.1:${a.server.address().port}`;
  const L = (pw) => fetch(b + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'owner', password: pw }) });
  for (let i = 0; i < 5; i++) assert.equal((await L('خطأ-خطأ-خطأ-1')).status, 401);
  assert.equal((await L(OWNER_PW)).status, 429);
  await a.close();
});
test('حماية CSRF: POST بدون الترويسة المطلوبة أو من مصدر آخر يُرفض', async () => {
  const r1 = await fetch(base + '/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', cookie: cl.jar.owner }, body: '{}' });
  assert.equal(r1.status, 403);
  const r2 = await fetch(base + '/api/sync', { method: 'POST', headers: { ...H, cookie: cl.jar.owner, origin: 'https://evil.example' }, body: '{}' });
  assert.equal(r2.status, 403);
});
test('ترويسات الأمان وعدم تخزين ردود API', async () => {
  const r = await fetch(base + '/'); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const a = await fetch(base + '/api/health'); assert.equal(a.headers.get('cache-control'), 'no-store');
});
test('اجتياز المسارات (path traversal) ممنوع', async () => {
  for (const p of ['/../server/db.js', '/..%2fserver%2fdb.js', '/%2e%2e/package.json', '/shared/../server/index.js']) {
    const r = await fetch(base + p); assert.ok([403, 404].includes(r.status) || (await r.text()).includes('<!doctype') === false, p);
    const t = await (await fetch(base + p)).text(); assert.ok(!t.includes('DatabaseSync') && !t.includes('"name": "miyar"'), p);
  }
  assert.equal((await fetch(base + '/data/miyar.db')).status, 404);
});
test('إنشاء المستخدمين بالأدوار، وكلمة مرور ضعيفة ترفض', async () => {
  assert.equal((await call('POST', '/api/users', { username: 'weak', name: 'ض', role: 'qc', password: '123' })).status, 400);
  const mk = async (username, role, extra = []) => { const r = await call('POST', '/api/users', { username, name: username, role, password: pwFor(username), extraPerms: extra }); assert.equal(r.status, 201, JSON.stringify(r.data)); await login(username, pwFor(username)); };
  await mk('rec1', 'reception'); await mk('cut1', 'cutter'); await mk('tail1', 'tailor'); await mk('qc1', 'qc'); await mk('acc1', 'accountant');
  assert.equal((await call('POST', '/api/users', { username: 'rec1', name: 'x', role: 'qc', password: pwFor('zz') })).status, 409);
});
test('غير المالك لا يصل لإدارة المستخدمين ولا للنسخ الاحتياطي', async () => {
  for (const who of ['rec1', 'qc1', 'acc1']) {
    assert.equal((await call('GET', '/api/users', null, who)).status, 403);
    assert.equal((await call('GET', '/api/backup', null, who)).status, 403);
    assert.equal((await call('POST', '/api/restore', { backup: {} }, who)).status, 403);
  }
});
const cust = uid('c'), meas = uid('m'), ord = uid('o'), item = uid('i');
test('مسار كامل عبر المزامنة مع صلاحيات كل دور وبوابة الجودة', async () => {
  let r = await sync('rec1', [op('customer.create', { id: cust, name: 'عميل تجريبي', phone: '700000001' }), op('measure.add', { id: meas, customerId: cust, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') })]);
  assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
  r = await sync('rec1', [op('order.create', { id: ord, no: uid('N'), customerId: cust, dueDate: dayOf(Date.now() + 5 * 864e5), total: 30000, deposit: 10000, depositId: uid('p'), items: [{ id: item, garmentType: 'ثوب سعودي', fabric: 'قماش', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: meas }] })]);
  assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
  // الاستقبال لا يقصّ، والقصّاص يقصّ
  r = await sync('rec1', [op('item.stage', { orderId: ord, itemId: item, to: 'cutting' })]); assert.match(r.data.rejected[0].error, /صلاحية/);
  r = await sync('cut1', [op('item.stage', { orderId: ord, itemId: item, to: 'cutting' })]); assert.equal(r.data.accepted.length, 1);
  r = await sync('tail1', [op('item.stage', { orderId: ord, itemId: item, to: 'sewing', tailor: 'بشار' }), op('item.stage', { orderId: ord, itemId: item, to: 'ready_qc' })]); assert.equal(r.data.accepted.length, 2);
  // التسليم قبل الفحص مرفوض من الخادم
  r = await sync('rec1', [op('order.deliver', { orderId: ord, onCredit: true, creditReason: 'ز' })]); assert.match(r.data.rejected[0].error, /فحص الجودة/);
  // المفتش يعتمد بقياسات مطابقة
  const it = app.mem.st.orders[ord].items[0];
  const okQc = op('qc.inspect', { id: uid('q'), orderId: ord, itemId: item, result: 'pass', checks: { ...it.measures }, work: { 'الخياطة منتظمة': true, 'الأزرار والعراوي سليمة': true, 'الكي والنظافة': true, 'التفصيل يطابق الطلب': true }, defects: [] });
  r = await sync('owner', [okQc]); assert.match(r.data.rejected[0].error, /صلاحية/); // المالك لا يعتمد
  r = await sync('qc1', [okQc]); assert.equal(r.data.accepted.length, 1, JSON.stringify(r.data));
  r = await sync('rec1', [op('payment.add', { id: uid('p'), orderId: ord, kind: 'payment', amount: 20000, currency: 'YER', method: 'نقداً' }), op('order.deliver', { orderId: ord })]);
  assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data)); assert.equal(app.mem.st.orders[ord].status, 'delivered');
});
test('المزامنة متكررة الأمان: إعادة إرسال العملية نفسها لا تُكرّر شيئاً', async () => {
  const c2 = uid('c'); const o1 = op('customer.create', { id: c2, name: 'مكرر' });
  const before = await app.store.countEvents();
  const a = await sync('rec1', [o1, o1]); const b = await sync('rec1', [o1]);
  assert.deepEqual(a.data.accepted, [o1.id, o1.id]); assert.deepEqual(b.data.accepted, [o1.id]);
  assert.equal(await app.store.countEvents(), before + 1);
});
test('الخادم يتجاهل هوية/توقيت يزوّره العميل: المستخدم من الجلسة، والوقت لا يتجاوز الحاضر بأكثر من 5 دقائق', async () => {
  const e = { ...op('customer.create', { id: uid('c'), name: 'تزوير' }), user: { id: 'u_owner', name: 'مالك مزوَّر' }, ts: Date.now() + 10 * 864e5 };
  const r = await sync('rec1', [e]); const got = r.data.events.find((x) => x.id === e.id) || (await app.store.eventsSince(0)).find((x) => x.id === e.id);
  assert.notEqual(got.user.name, 'مالك مزوَّر'); assert.ok(got.ts <= Date.now() + 5 * 60e3 + 1000);
});
test('عملية سيئة في الدفعة لا تعطّل الصالحة بعدها', async () => {
  const good = op('customer.create', { id: uid('c'), name: 'سليم' });
  const r = await sync('rec1', [op('customer.create', { id: '', name: '' }), { id: 'bad' }, good]);
  assert.equal(r.data.rejected.length, 2); assert.deepEqual(r.data.accepted, [good.id]);
});
test('سجل الأحداث لا يُعدَّل ولا يُحذف حتى بـ SQL مباشر', async () => {
  await assert.rejects(be.sql(app, 'DELETE FROM events'), /لا يُحذف/);
  await assert.rejects(be.sql(app, "UPDATE events SET type='x'"), /لا يُعدَّل/);
  if (be.name === 'postgres') await assert.rejects(be.sql(app, 'TRUNCATE events'), /لا يُحذف/);
});
test('المستخدم المعطَّل تُقطع جلسته فوراً، وآخر مالك لا يمكن إزالته', async () => {
  const list = (await call('GET', '/api/users')).data.users; const t = list.find((u) => u.username === 'cut1');
  assert.equal((await call('GET', '/api/me', null, 'cut1')).status, 200);
  assert.equal((await call('PATCH', `/api/users/${t.id}`, { active: false })).status, 200);
  assert.equal((await call('GET', '/api/me', null, 'cut1')).status, 401);
  assert.equal((await login('cut1', pwFor('cut1'), 'cut1b')).status, 401);
  const ow = list.find((u) => u.username === 'owner');
  assert.equal((await call('PATCH', `/api/users/${ow.id}`, { active: false })).status, 400);
  assert.equal((await call('PATCH', `/api/users/${ow.id}`, { role: 'reception' })).status, 400);
});
test('تغيير كلمة المرور: يتطلب الحالية ويمنع الضعيفة ويُبقي الجلسة الحالية فقط', async () => {
  assert.equal((await call('POST', '/api/password', { old: 'خطأ-خطأ-خطأ-1', new: 'Brand-New-Key-77' }, 'acc1')).status, 400);
  assert.equal((await call('POST', '/api/password', { old: pwFor('acc1'), new: 'short' }, 'acc1')).status, 400);
  assert.equal((await call('POST', '/api/password', { old: pwFor('acc1'), new: 'Brand-New-Key-77' }, 'acc1')).status, 200);
  assert.equal((await login('acc1', pwFor('acc1'), 'acc1x')).status, 401);
  assert.equal((await login('acc1', 'Brand-New-Key-77', 'acc1y')).status, 200);
});
test('النسخ الاحتياطي والاستعادة: نسخة → قاعدة جديدة → نفس الحالة تماماً، ويعمل الدخول بعدها', async () => {
  const bk = await call('GET', '/api/backup'); assert.equal(bk.status, 200); assert.match(bk.headers.get('content-disposition'), /miyar-backup/);
  const want = stableHash(replay(await app.store.eventsSince(0)));
    const a2 = await be.make({ ownerPassword: 'Other-Key-998-Zz' });
  await new Promise((ok) => a2.server.listen(0, '127.0.0.1', ok)); const b2 = `http://127.0.0.1:${a2.server.address().port}`;
  const lg = await fetch(b2 + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'owner', password: 'Other-Key-998-Zz' }) });
  const ck = lg.headers.get('set-cookie').split(';')[0];
  let cur = ck;
  const post = (body) => fetch(b2 + '/api/restore', { method: 'POST', headers: { ...H, cookie: cur }, body: JSON.stringify(body) });
  assert.equal((await fetch(b2 + '/api/restore', { method: 'POST', headers: { ...H, cookie: ck }, body: JSON.stringify({ backup: { format: 'x' } }) })).status, 400);
  const res = await post({ backup: bk.data, replace: true, confirm: 'استعادة' }); assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await post({ backup: bk.data })).status, 401); // الاستعادة تقطع كل الجلسات
  const lg2 = await fetch(b2 + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'owner', password: OWNER_PW }) });
  assert.equal(lg2.status, 200); cur = lg2.headers.get('set-cookie').split(';')[0]; // مستخدمو النسخة
  assert.equal(stableHash(replay(await a2.store.eventsSince(0))), want);
  assert.equal(stableHash(a2.mem.st), want); // حالة الذاكرة أعيد بناؤها
  assert.equal((await post({ backup: bk.data })).status, 400); // فوق بيانات موجودة دون تأكيد
  assert.equal((await post({ backup: bk.data, replace: true })).status, 400); // بلا كلمة التأكيد
  await a2.close();
});
test('إعادة تشغيل الخادم من القاعدة تعيد نفس الحالة (لا فقد بيانات)', async () => {
  const id = rnd(); const a = await be.make({ id });
  await a.store.appendEvent({ id: 'ev-persist-1', ts: Date.now(), serverTs: Date.now(), user: { id: 'u', name: 'ن' }, type: 'customer.create', payload: { id: 'cc1', name: 'باقٍ' } });
  await a.close();
  const b = await be.make({ id }); assert.equal(b.mem.st.customers.cc1.name, 'باقٍ'); await b.close();
});

test('طباعة أوراق الطلب عبر الخادم: تُسجَّل بالاسم والوقت، وإعادة الطباعة لا تُنشئ طلباً ولا سنداً', async () => {
  const count = async () => { const evs = await app.store.eventsSince(0); const t = (x) => evs.filter((e) => e.type === x).length; return { orders: t('order.create'), pays: t('payment.add') }; };
  const mk2 = async (username, role) => { const r0 = await call('POST', '/api/users', { username, name: username, role, password: pwFor(username) }); assert.equal(r0.status, 201, JSON.stringify(r0.data)); await login(username, pwFor(username)); };
  await mk2('cutp', 'cutter'); // قصّاص خاص بهذا الاختبار: cut1 عُطِّل عمداً في اختبار سابق
  const before = await count();
  let r = await sync('rec1', [op('order.print', { id: uid('pr'), orderId: ord, kind: 'customer' }), op('order.print', { id: uid('pr'), orderId: ord, kind: 'customer' })]);
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.accepted.length, 2, JSON.stringify(r.data.rejected));
  r = await sync('cutp', [op('order.print', { id: uid('pr'), orderId: ord, kind: 'cutter' }), op('order.print', { id: uid('pr'), orderId: ord, kind: 'customer' })]);
  assert.equal(r.status, 200, 'cutp: ' + JSON.stringify(r.data)); assert.equal(r.data.accepted.length, 1); assert.match(r.data.rejected[0].error, /مقصورة/, 'القصّاص لا يطبع نسخة الأسعار');
  r = await sync('acc1', [op('order.print', { id: uid('pr'), orderId: ord, kind: 'tailor' })]); assert.match(r.data.rejected[0].error, /صلاحية/);
  const after = await count(); assert.deepEqual(after, before, 'لا طلب ولا سند جديد');
  const evs = (await app.store.eventsSince(0)).filter((e) => e.type === 'order.print');
  assert.equal(evs.length >= 3, true); assert.ok(evs.every((e) => e.user && e.user.name && e.ts), 'كل طباعة مسجّلة باسم وبوقت');
  const st = app.mem.st; const mine = Object.values(st.prints).filter((x) => x.orderId === ord && x.kind === 'customer'); assert.deepEqual(mine.map((x) => x.n).sort(), [1, 2]);
  // القصّاص يتلقى الحدث لكن لا يرى أي مبلغ
  const feed = await sync('cutp', [], 0); const seen = feed.data.events.find((e) => e.type === 'order.create'); assert.ok(!JSON.stringify(seen.payload).includes('30000'));
});

});
