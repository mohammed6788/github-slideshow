// ترقيم الطلبات QS-0001: تسلسلي وفريد وثابت. المعرّف المخفي للطلب (id) منفصل عن رقم العرض (no).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, validate, apply, applyPending, replay, stableHash, dayOf } from '../shared/core.js';
import { BACKENDS, Client, OWNER_PW, pwFor, uid, op } from './harness.js';
import { U, World, id, NOW, setup, measures, optionsOf } from './helpers.js';

const orderPayload = (w, over = {}) => {
  const c = id('c'), m = id('m'); w.do(U.rec, 'customer.create', { id: c, name: 'عميل', phone: '700000000' });
  w.do(U.rec, 'measure.add', { id: m, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') });
  return { id: id('o'), customerId: c, dueDate: dayOf(NOW + 5 * 864e5), total: 1000, items: [{ id: id('i'), garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }], ...over };
};
const mk = (w, over) => w.do(U.rec, 'order.create', orderPayload(w, over));
const noOf = (w, r) => w.st.orders[r.ev.payload.id].no;

describe('ترقيم QS على مستوى القواعد', () => {
  test('أرقام تسلسلية QS-0001، QS-0002… والمعرّف المخفي منفصل وفريد', () => {
    const w = new World(); const a = mk(w), b = mk(w), c = mk(w);
    assert.deepEqual([a, b, c].map((r) => noOf(w, r)), ['QS-0001', 'QS-0002', 'QS-0003']);
    assert.equal(new Set([a, b, c].map((r) => r.ev.payload.id)).size, 3);
    assert.ok([a, b, c].every((r) => !/QS/.test(r.ev.payload.id)), 'المعرّف المخفي لا يشبه رقم العرض');
  });
  test('إعادة إرسال نفس الطلب (نفس المعرّف) ترفض ولا تستهلك رقماً', () => {
    const w = new World(); const p = orderPayload(w); assert.ok(w.do(U.rec, 'order.create', p).ok);
    assert.match(w.do(U.rec, 'order.create', p).error, /مكرر/);
    assert.equal(noOf(w, mk(w)), 'QS-0002');
  });
  test('الطلب المرفوض لا يستهلك رقماً (لا فجوات)', () => {
    const w = new World(); mk(w);
    assert.ok(mk(w, { dueDate: '2020-01-01' }).error); assert.ok(mk(w, { total: -5 }).error);
    assert.equal(noOf(w, mk(w)), 'QS-0002');
  });
  test('الإلغاء لا يعيد الرقم ولا يحرره: الطلب الملغى يحتفظ برقمه والتالي يتجاوزه', () => {
    const w = new World(); const a = mk(w), b = mk(w);
    assert.ok(w.do(U.owner, 'order.cancel', { orderId: a.ev.payload.id, reason: 'تراجع' }).ok);
    assert.equal(w.st.orders[a.ev.payload.id].no, 'QS-0001');
    assert.equal(noOf(w, mk(w)), 'QS-0003'); assert.equal(noOf(w, b), 'QS-0002');
  });
  test('الأرقام القديمة لا تتغيّر، والجديدة تكمل بعدها دون تصادم', () => {
    const w = new World(); const legacy = ['D100', 'M1213-AB12', 'N77x'];
    const old = legacy.map((no) => mk(w, { no }));
    assert.deepEqual(old.map((r) => noOf(w, r)), legacy, 'الرقم اليدوي القديم يبقى كما هو حرفياً');
    assert.equal(noOf(w, mk(w)), 'QS-0001');
    // إعادة بناء الحالة من السجل تعطي الأرقام نفسها (أي إعادة تشغيل)
    const evs = []; const w2 = new World(); const orig = w2.do.bind(w2);
    w2.do = (...a) => { const r = orig(...a); if (r.ev) evs.push(r.ev); return r; };
    for (const no of legacy) mk(w2, { no }); mk(w2); mk(w2);
    const rebuilt = replay(evs); assert.equal(stableHash(rebuilt), stableHash(w2.st));
    assert.deepEqual(Object.values(rebuilt.orders).map((o) => o.no), [...legacy, 'QS-0001', 'QS-0002']);
  });
  test('لا يجوز لعميل حجز رقم QS يدوياً (حتى لا يصطدم برقم سيصدره النظام)', () => {
    const w = new World();
    for (const no of ['QS-0001', 'qs-0009', 'QS-ABC']) assert.match(mk(w, { no }).error, /مكرر|غير مسموح/, no);
    assert.equal(noOf(w, mk(w)), 'QS-0001');
  });
  test('رقم يدوي مكرر يرفض', () => {
    const w = new World(); assert.ok(mk(w, { no: 'X-1' }).ok); assert.match(mk(w, { no: 'X-1' }).error, /مكرر/);
  });
  test('يتخطى رقماً محجوزاً في الحالة القديمة بدل أن يكرره', () => {
    const st = emptyState(); st.orderNos['QS-0001'] = 'legacy-id'; // حالة قديمة فيها رقم بهذه الصيغة
    const w = new World(); w.st = st; assert.equal(noOf(w, mk(w)), 'QS-0002');
  });
  test('العمل دون إنترنت: رقم مؤقت يتغير عند المزامنة لكنه يبقى فريداً دائماً', () => {
    const confirmed = emptyState(); const wc = new World(); wc.st = confirmed;
    const cust = id('c'), m = id('m'); wc.do(U.rec, 'customer.create', { id: cust, name: 'ع', phone: '700000000' }); wc.do(U.rec, 'measure.add', { id: m, customerId: cust, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') });
    // جهازان بلا اتصال، كلٌّ يرى «QS-0001» مؤقتاً
    const mkOp = () => ({ id: id('e'), type: 'order.create', ts: NOW + 9e5, payload: { id: id('o'), customerId: cust, dueDate: dayOf(NOW + 5 * 864e5), total: 1, items: [{ id: id('i'), garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }] } });
    const A = mkOp(), B = mkOp();
    const viewA = applyPending(confirmed, [A], U.rec).state, viewB = applyPending(confirmed, [B], U.rec).state;
    assert.equal(viewA.orders[A.payload.id].no, 'QS-0001'); assert.equal(viewB.orders[B.payload.id].no, 'QS-0001');
    // الخادم يستلم A ثم B: التسلسل الرسمي بترتيب الاستلام
    const srv = new World(); srv.st = replay([]); srv.do(U.rec, 'customer.create', { id: cust, name: 'ع', phone: '700000000' }); srv.do(U.rec, 'measure.add', { id: m, customerId: cust, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') });
    assert.ok(srv.do(U.rec, A.type, A.payload).ok); assert.ok(srv.do(U.rec, B.type, B.payload).ok);
    assert.equal(srv.st.orders[A.payload.id].no, 'QS-0001'); assert.equal(srv.st.orders[B.payload.id].no, 'QS-0002');
    // جهاز B بعد أن أصبح A مؤكداً: طلبه المعلّق يعرض QS-0002 (لا تكرار)
    const after = applyPending(srv.st, [], U.rec).state; assert.equal(new Set(Object.values(after.orders).map((o) => o.no)).size, 2);
  });
});

for (const be of BACKENDS) describe(`ترقيم QS على الخادم (${be.name})`, () => {
  const setupApp = async (idn) => {
    const app = await be.make({ id: idn }); const cl = await new Client(app).listen(); await cl.login('owner', OWNER_PW);
    for (const u of ['rec01', 'rec02']) { await cl.call('POST', '/api/users', { username: u, name: u, role: 'reception', password: pwFor(u) }); await cl.login(u, pwFor(u)); }
    return { app, cl };
  };
  const seedCustomer = async (cl, who = 'rec01') => {
    const c = uid('c'), m = uid('m'); const r = await cl.sync(who, [op('customer.create', { id: c, name: 'عميل', phone: '700111222' }), op('measure.add', { id: m, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') })]);
    assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected)); return { c, m };
  };
  const newOrder = (c, m) => op('order.create', { id: uid('o'), customerId: c, dueDate: dayOf(Date.now() + 5 * 864e5), total: 1000, items: [{ id: uid('i'), garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }] });
  const numbers = (app) => Object.values(app.mem.st.orders).map((o) => o.no);

  test('طلبان متزامنان من جهازين لا يأخذان الرقم نفسه', async () => {
    const { app, cl } = await setupApp(); try {
      const { c, m } = await seedCustomer(cl);
      const rounds = 8; // سباق متكرر لكشف أي ثغرة توقيت
      for (let i = 0; i < rounds; i++) {
        const [a, b] = await Promise.all([cl.sync('rec01', [newOrder(c, m), newOrder(c, m)]), cl.sync('rec02', [newOrder(c, m), newOrder(c, m)])]);
        assert.equal(a.data.rejected.length + b.data.rejected.length, 0, JSON.stringify([a.data.rejected, b.data.rejected]));
      }
      const nos = numbers(app); assert.equal(nos.length, rounds * 4);
      assert.equal(new Set(nos).size, nos.length, 'لا رقم مكرر');
      assert.deepEqual([...nos].sort(), Array.from({ length: nos.length }, (_, k) => 'QS-' + String(k + 1).padStart(4, '0')), 'تسلسل كامل بلا فجوات ولا تكرار');
      assert.equal(new Set(Object.keys(app.mem.st.orders)).size, nos.length, 'معرّفات مخفية فريدة');
    } finally { await app.close(); }
  });

  test('إعادة تشغيل النظام لا تعيد العدّاد للبداية ولا تغيّر الأرقام القديمة', async () => {
    const idn = 'rs' + Math.random().toString(36).slice(2, 7);
    let { app, cl } = await setupApp(idn);
    const { c, m } = await seedCustomer(cl); const before = []; 
    for (let i = 0; i < 3; i++) { const o = newOrder(c, m); await cl.sync('rec01', [o]); before.push([o.payload.id, 'QS-000' + (i + 1)]); }
    await cl.sync('owner', [op('order.cancel', { orderId: before[1][0], reason: 'تراجع' })]);
    await app.close();
    app = await be.make({ id: idn }); cl = await new Client(app).listen(); await cl.login('rec01', pwFor('rec01'));
    try {
      for (const [oid, no] of before) assert.equal(app.mem.st.orders[oid].no, no, 'رقم قديم تغيّر بعد إعادة التشغيل');
      const o = newOrder(c, m); const r = await cl.sync('rec01', [o]); assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
      assert.equal(app.mem.st.orders[o.payload.id].no, 'QS-0004', 'يكمل بعد آخر رقم ولو كان أحدها ملغى');
    } finally { await app.close(); }
  });

  test('الاستعادة من نسخة احتياطية تحفظ الأرقام ويكمل الترقيم بعدها', async () => {
    const { app: src, cl: scl } = await setupApp(); const { app: dst, cl: dcl } = await setupApp();
    try {
      const { c, m } = await seedCustomer(scl); const ids = [];
      for (let i = 0; i < 3; i++) { const o = newOrder(c, m); await scl.sync('rec01', [o]); ids.push(o.payload.id); }
      const enc = await scl.call('POST', '/api/backup/encrypted', { passphrase: 'عبارة-اختبار-سرية-طويلة-12' }); assert.equal(enc.status, 200);
      const r = await dcl.call('POST', '/api/restore', { encrypted: enc.data, passphrase: 'عبارة-اختبار-سرية-طويلة-12', replace: true, confirm: 'استعادة' }); assert.equal(r.status, 200, JSON.stringify(r.data));
      ids.forEach((oid, i) => assert.equal(dst.app?.mem?.st.orders[oid]?.no ?? dst.mem.st.orders[oid].no, 'QS-000' + (i + 1)));
      await dcl.login('rec01', pwFor('rec01')); const o = newOrder(c, m); const s = await dcl.sync('rec01', [o]); assert.equal(s.data.rejected.length, 0, JSON.stringify(s.data.rejected));
      assert.equal(dst.mem.st.orders[o.payload.id].no, 'QS-0004');
    } finally { await src.close(); await dst.close(); }
  });

  test('عميل يحاول حجز QS-0001 يدوياً عبر الخادم يُرفض', async () => {
    const { app, cl } = await setupApp(); try {
      const { c, m } = await seedCustomer(cl); const o = newOrder(c, m); o.payload.no = 'QS-0001';
      const r = await cl.sync('rec01', [o]); assert.equal(r.data.accepted.length, 0); assert.match(r.data.rejected[0].error, /غير مسموح|مكرر/);
    } finally { await app.close(); }
  });
});
