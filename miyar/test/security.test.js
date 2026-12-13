// أمان: صلاحيات كل دور مستقلة، الجلسات وكلمات المرور، خصوصية بيانات العملاء، ومنع اعتماد المفتش عملَ نفسه.
// جدول الصلاحيات المتوقعة مكتوب هنا يدوياً ومستقل عن كود الخادم، فلا يختبر الكود نفسه بنفسه.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validate, emptyState, apply, dayOf, ROLES } from '../shared/core.js';
import { BACKENDS, Client, OWNER_PW, pwFor, uid, op } from './harness.js';
import { World, U, setup, toReady, measures, optionsOf } from './helpers.js';

const ROLE_NAMES = ['owner', 'reception', 'cutter', 'tailor', 'qc', 'accountant'];
// المرجع المكتوب يدوياً: من يملك ماذا
const EXPECT = {
  owner: ['customer.write', 'measure.write', 'order.create', 'order.edit', 'order.cancel', 'order.print', 'order.deliver', 'stage.cut', 'stage.sew', 'payment.add', 'payment.void', 'expense.add', 'report.view', 'audit.view', 'admin.users', 'admin.backup'],
  reception: ['customer.write', 'measure.write', 'order.create', 'order.edit', 'order.deliver', 'order.print', 'payment.add'],
  cutter: ['stage.cut', 'order.print'],
  tailor: ['stage.sew', 'order.print'],
  qc: ['qc.approve', 'order.print', 'report.view'],
  accountant: ['payment.add', 'payment.void', 'expense.add', 'report.view'],
};
const NEEDS = { 'customer.create': 'customer.write', 'customer.update': 'customer.write', 'measure.add': 'measure.write', 'order.create': 'order.create', 'order.update': 'order.edit', 'item.amend': 'order.edit', 'order.cancel': 'order.cancel', 'order.print': 'order.print', 'order.deliver': 'order.deliver', 'payment.add': 'payment.add', 'payment.void': 'payment.void', 'expense.add': 'expense.add', 'qc.inspect': 'qc.approve' };

describe('الصلاحيات: كل دور على حدة (مصفوفة مستقلة عن الكود)', () => {
  test('تعريف الأدوار في النظام يطابق المرجع المكتوب هنا حرفياً', () => {
    for (const r of ROLE_NAMES) assert.deepEqual([...ROLES[r].perms].sort(), [...EXPECT[r]].sort(), r);
    assert.ok(!ROLES.owner.perms.includes('qc.approve'), 'المالك لا يعتمد الجودة افتراضياً');
  });
  for (const role of ROLE_NAMES) test(`الدور ${role}: يُرفض كل حدث لا يملك صلاحيته ولا يُرفض لسبب الصلاحية ما يملكه`, () => {
    const w = new World(); const { o, it } = setup(w); const user = { id: 'u_x_' + role, name: role, role };
    for (const [type, perm] of Object.entries(NEEDS)) {
      const ev = { id: 'ev_' + type.replace('.', '_'), type, ts: Date.now(), payload: { id: 'zz9', orderId: o, itemId: it, paymentId: 'none', reason: 'سبب', result: 'pass' }, user };
      const err = validate(w.st, ev, user);
      const has = EXPECT[role].includes(perm);
      if (has) assert.ok(!/صلاحية/.test(err || ''), `${role} يملك ${perm} لـ ${type} لكنه رُفض بسبب الصلاحية: ${err}`);
      else assert.match(err || '', /صلاحية/, `${role} لا يملك ${perm} لكن ${type} لم يُرفض بسبب الصلاحية (${err})`);
    }
    for (const [to, perm] of [['cutting', 'stage.cut'], ['sewing', 'stage.sew'], ['ready_qc', 'stage.sew']]) {
      const err = validate(w.st, { id: 'ev_st_' + to, type: 'item.stage', ts: Date.now(), payload: { orderId: o, itemId: it, to, tailor: 'ب' }, user }, user);
      assert.equal(/صلاحية/.test(err || ''), !EXPECT[role].includes(perm), `${role} → ${to}: ${err}`);
    }
  });
  test('مستخدم غير موجود الدور أو بدور مجهول لا يملك أي صلاحية', () => {
    const w = new World(); const { o } = setup(w); const user = { id: 'u_g', name: 'غريب', role: 'hacker' };
    const err = validate(w.st, { id: 'ev_g1', type: 'payment.add', ts: Date.now(), payload: { id: 'p1', orderId: o, kind: 'payment', amount: 1, currency: 'YER', method: 'نقداً' }, user }, user);
    assert.match(err, /صلاحية/);
  });
});

for (const be of BACKENDS) describe(`أمان الخادم على ${be.name}`, () => {
  let app, cl;
  const UN = (r) => (r === 'owner' ? 'owner' : r + '01'); // أسماء الدخول 3 أحرف فأكثر (دور qc قصير)
  const cust = uid('c'), meas = uid('m'), ord = uid('o'), item = uid('i'), exp = uid('x');
  before(async () => {
    app = await be.make({}); cl = await new Client(app).listen();
    assert.equal((await cl.login('owner', OWNER_PW)).status, 200);
    for (const r of ['reception', 'cutter', 'tailor', 'qc', 'accountant']) {
      const r1 = await cl.call('POST', '/api/users', { username: UN(r), name: r, role: r, password: pwFor(UN(r)) }); assert.equal(r1.status, 201, JSON.stringify(r1.data));
      assert.equal((await cl.login(UN(r), pwFor(UN(r)), r)).status, 200);
    }
    // بيانات تجريبية صنعها أصحابها الحقيقيون: عميل برقم هاتف، طلب بعربون، مصروف
    let r = await cl.sync('reception', [op('customer.create', { id: cust, name: 'عميل تجريبي', phone: '700123456' }), op('measure.add', { id: meas, customerId: cust, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') })]);
    assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
    r = await cl.sync('reception', [op('order.create', { id: ord, no: uid('N'), customerId: cust, dueDate: dayOf(Date.now() + 5 * 864e5), total: 45000, deposit: 15000, depositId: uid('p'), depositMethod: 'نقداً', items: [{ id: item, garmentType: 'ثوب سعودي', fabric: 'قماش', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: meas }] })]);
    assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
    r = await cl.sync('accountant', [op('expense.add', { id: exp, category: 'إيجار', amount: 90000, date: dayOf(Date.now()) })]);
    assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
  });
  after(async () => { await app.close(); });

  test('واجهات الإدارة: كل دور يحصل على 200 أو 403 حسب صلاحيته فقط', async () => {
    const eps = [['GET', '/api/users', 'admin.users'], ['GET', '/api/backup', 'admin.backup'], ['GET', '/api/authlog', 'audit.view'], ['POST', '/api/backup/encrypted', 'admin.backup', { passphrase: 'عبارة-اختبار-طويلة-12' }]];
    for (const role of ROLE_NAMES) for (const [m, path, perm, body] of eps) {
      const r = await cl.call(m, path, body, role);
      assert.equal(r.status, EXPECT[role].includes(perm) ? 200 : 403, `${role} ${path}`);
    }
    for (const role of ROLE_NAMES.filter((r) => r !== 'owner')) {
      assert.equal((await cl.call('POST', '/api/restore', { backup: {} }, role)).status, 403, role + ' restore');
      const list = (await cl.call('GET', '/api/users')).data.users; const someone = list.find((u) => u.username === UN('accountant'));
      assert.equal((await cl.call('PATCH', `/api/users/${someone.id}`, { role: 'owner' }, role)).status, 403, role + ' يرفع صلاحية');
      assert.equal((await cl.call('POST', '/api/users', { username: 'x' + role, name: 'x', role: 'owner', password: pwFor('xx' + role) }, role)).status, 403);
    }
  });

  test('خصوصية العملاء حسب الدور: لا مال ولا هواتف لمن لا يحتاجها', async () => {
    const seen = async (who) => (await cl.sync(who, [], 0)).data.events;
    const phones = (evs) => evs.filter((e) => e.payload && e.payload.phone);
    const kinds = (evs) => new Set(evs.map((e) => e.type));
    const ev = {}; for (const r of ROLE_NAMES) ev[r] = await seen(r);
    // المالك والاستقبال: كل شيء ما عدا المصروفات للاستقبال
    assert.ok(phones(ev.owner).length >= 1 && kinds(ev.owner).has('expense.add') && kinds(ev.owner).has('order.create'));
    assert.ok(phones(ev.reception).length >= 1 && !kinds(ev.reception).has('expense.add'), 'الاستقبال لا يرى المصروفات');
    // المحاسب: مال نعم، هواتف لا
    assert.ok(kinds(ev.accountant).has('expense.add')); assert.equal(phones(ev.accountant).length, 0);
    // القصّاص والخياط والمفتش: لا هواتف ولا مدفوعات ولا مصروفات ولا مبالغ
    for (const r of ['cutter', 'tailor', 'qc']) {
      assert.equal(phones(ev[r]).length, 0, r + ' يرى هاتفاً');
      for (const t of kinds(ev[r])) assert.ok(!t.startsWith('payment.') && !t.startsWith('expense.'), `${r} يرى ${t}`);
      const oc = ev[r].find((e) => e.type === 'order.create'); assert.equal(oc.payload.total, 0); assert.equal(oc.payload.deposit, undefined);
      const raw = JSON.stringify(ev[r]); assert.ok(!raw.includes('700123456') && !raw.includes('45000') && !raw.includes('15000') && !raw.includes('90000'), r + ' يرى رقماً مالياً أو هاتفاً في الرد الخام');
      const oc2 = ev[r].find((e) => e.type === 'order.create'); assert.ok(oc2.payload.items[0].measureSetId, 'لكنه يرى ما يلزم عمله (القياسات)');
    }
    // الجسم الخام لقصّاص: لا يعثر على اسم الطريقة ولا الخصم
    assert.ok(!JSON.stringify(ev.cutter).includes('depositMethod'));
  });

  test('بدون جلسة أو بجلسة مزوَّرة: لا وصول لأي بيانات', async () => {
    for (const [m, p] of [['POST', '/api/sync'], ['GET', '/api/me'], ['GET', '/api/users'], ['GET', '/api/authlog'], ['GET', '/api/backup']]) {
      assert.equal((await cl.call(m, p, m === 'POST' ? { cursor: 0, ops: [] } : undefined, 'نكرة')).status, 401, p);
      for (const bad of ['miyar_sid=', 'miyar_sid=garbage', 'miyar_sid=' + 'a'.repeat(64), 'miyar_sid=../../etc', 'other=1']) {
        const r = await fetch(cl.base + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'miyar', cookie: bad }, body: m === 'POST' ? '{"cursor":0,"ops":[]}' : undefined });
        assert.equal(r.status, 401, `${p} مع ${bad}`);
      }
    }
  });

  test('الجلسة: الرمز لا يُخزَّن نصاً صريحاً، وكوكي محمي، وتسجيل الخروج يبطلها فعلاً', async () => {
    const who = 'اختبار-جلسة';
    const lg = await cl.login(UN('accountant'), pwFor(UN('accountant')), who); assert.equal(lg.status, 200);
    const sc = lg.headers.get('set-cookie'); assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Strict/); assert.match(sc, /Path=\//); assert.match(sc, /Max-Age=604800/);
    const token = cl.jar[who].split('=')[1]; assert.ok(token.length >= 32);
    // في القاعدة يوجد التجزئة فقط
    const hash = createHash('sha256').update(token).digest('hex');
    assert.ok(await app.store.getSession(hash), 'الجلسة محفوظة بتجزئة الرمز');
    assert.equal(await app.store.getSession(token), undefined, 'الرمز الصريح غير موجود في القاعدة');
    assert.equal((await cl.call('POST', '/api/logout', {}, who)).status, 200);
    assert.equal(await app.store.getSession(hash), undefined);
    const again = await fetch(cl.base + '/api/me', { headers: { cookie: 'miyar_sid=' + token } }); assert.equal(again.status, 401, 'الرمز بعد الخروج لا يعمل');
  });
  test('الجلسة المنتهية لا تعمل', async () => {
    await cl.login(UN('cutter'), pwFor(UN('cutter')), 'منتهية'); const token = cl.jar['منتهية'].split('=')[1];
    const hash = createHash('sha256').update(token).digest('hex'); const s = await app.store.getSession(hash);
    await app.store.delSession(hash); await app.store.putSession(hash, s.user_id, -1000); // مدتها في الماضي
    assert.equal((await cl.call('GET', '/api/me', null, 'منتهية')).status, 401);
  });
  test('كلمات المرور: مجزّأة ومملّحة (لا نصوص صريحة) ولا تظهر في أي رد', async () => {
    const users = await Promise.all(['owner', UN('reception'), UN('cutter')].map((u) => app.store.getUserByName(u)));
    for (const u of users) { assert.match(u.pass_hash, /^scrypt\$/); assert.ok(!u.pass_hash.includes(pwFor(u.username)) && !u.pass_hash.includes(OWNER_PW)); }
    assert.notEqual(users[1].pass_hash, users[2].pass_hash);
    for (const p of ['/api/users', '/api/me', '/api/authlog']) { const t = JSON.stringify((await cl.call('GET', p)).data); assert.ok(!/pass_hash|passHash|scrypt\$/.test(t), p); }
    const log = JSON.stringify((await cl.call('GET', '/api/authlog')).data); assert.ok(!log.includes(OWNER_PW) && !log.includes(pwFor(UN('reception'))), 'سجل الدخول لا يحوي كلمات مرور');
  });
  test('اعتماد الجودة: المفتش لا يعتمد ثوباً أرسله هو، ويعتمده غيره', async () => {
    // مفتش يملك أيضاً صلاحية الخياطة (مثال لخلط الأدوار)
    assert.equal((await cl.call('POST', '/api/users', { username: 'qcsew', name: 'مفتش وخياط', role: 'qc', password: pwFor('qcsew'), extraPerms: ['stage.sew'] })).status, 201);
    await cl.login('qcsew', pwFor('qcsew'));
    const c2 = uid('c'), m2 = uid('m'), o2 = uid('o'), i2 = uid('i');
    let r = await cl.sync('reception', [op('customer.create', { id: c2, name: 'ع' }), op('measure.add', { id: m2, customerId: c2, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') }), op('order.create', { id: o2, no: uid('N'), customerId: c2, dueDate: dayOf(Date.now() + 5 * 864e5), total: 1000, items: [{ id: i2, garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m2 }] })]);
    assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
    await cl.sync('cutter', [op('item.stage', { orderId: o2, itemId: i2, to: 'cutting' })]);
    r = await cl.sync('qcsew', [op('item.stage', { orderId: o2, itemId: i2, to: 'sewing', tailor: 'بشار' }), op('item.stage', { orderId: o2, itemId: i2, to: 'ready_qc' })]);
    assert.equal(r.data.accepted.length, 2, JSON.stringify(r.data));
    const it = app.mem.st.orders[o2].items[0];
    const qc = () => op('qc.inspect', { id: uid('q'), orderId: o2, itemId: i2, result: 'pass', checks: { ...it.measures }, work: { 'الخياطة منتظمة': true, 'الأزرار والعراوي سليمة': true, 'الكي والنظافة': true, 'التفصيل يطابق الطلب': true }, defects: [] });
    r = await cl.sync('qcsew', [qc()]); assert.match(r.data.rejected[0].error, /لا يفحص المفتش ثوباً أرسله هو/);
    assert.equal(app.mem.st.orders[o2].items[0].stage, 'ready_qc');
    r = await cl.sync('qc', [qc()]); assert.equal(r.data.accepted.length, 1, JSON.stringify(r.data));
  });
  test('بعد استعادة نسخة احتياطية تُبطَل كل الجلسات القائمة', async () => {
    const a2 = await be.make({ ownerPassword: 'Other-Key-998-Zz' }); const c2 = await new Client(a2).listen();
    try {
      await c2.login('owner', 'Other-Key-998-Zz'); await c2.call('POST', '/api/users', { username: 'rec9', name: 'ر', role: 'reception', password: pwFor('rec9') }); await c2.login('rec9', pwFor('rec9'));
      assert.equal((await c2.call('GET', '/api/me', null, 'rec9')).status, 200);
      const bk = (await cl.call('GET', '/api/backup')).data;
      const res = await c2.call('POST', '/api/restore', { backup: bk, replace: true, confirm: 'استعادة' }); assert.equal(res.status, 200, JSON.stringify(res.data));
      for (const who of ['owner', 'rec9']) assert.equal((await c2.call('GET', '/api/me', null, who)).status, 401, who + ' بقيت جلسته بعد الاستعادة');
      assert.equal(await a2.store.countSessions(), 0);
    } finally { await a2.close(); }
  });
});
