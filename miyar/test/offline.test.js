// العمل دون إنترنت ثم العودة، وتعارض تعديلين على الطلب نفسه، على المحرك الحقيقي (IndexedDB) وخادم حقيقي.
import 'fake-indexeddb/auto';
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../public/engine.js';
import { dayOf } from '../shared/core.js';
import { BACKENDS, Client, OWNER_PW, pwFor, uid, op } from './harness.js';
import { measures, optionsOf } from './helpers.js';

// ناقل شبكة قابل للقطع: offline = لا اتصال أصلاً، dropResponse = الخادم نفّذ لكن الرد ضاع في الطريق
class Net {
  constructor(cl, who) { Object.assign(this, { cl, who, offline: false, dropResponse: false, calls: 0 }); }
  async sync(b) {
    this.calls++;
    if (this.offline) throw Object.assign(new Error('دون اتصال'), { offline: true });
    const r = await this.cl.sync(this.who, b.ops, b.cursor);
    if (this.dropResponse) throw Object.assign(new Error('انقطع الرد'), { offline: true });
    if (r.status !== 200) throw Object.assign(new Error('خطأ'), { status: r.status });
    return r.data;
  }
}
const O = (type, payload) => op(type, payload);

for (const be of BACKENDS) describe(`المزامنة دون إنترنت على ${be.name}`, () => {
  let app, cl; const users = {};
  before(async () => {
    app = await be.make({}); cl = await new Client(app).listen(); await cl.login('owner', OWNER_PW);
    for (const [name, role] of [['rec01', 'reception'], ['cut01', 'cutter'], ['own02', 'owner']]) {
      await cl.call('POST', '/api/users', { username: name, name, role, password: pwFor(name) });
      users[name] = (await cl.login(name, pwFor(name))).data.user;
    }
  });
  after(async () => { await app.close(); });
  let k = 0; const engine = async (name, db) => { const net = new Net(cl, name); const e = await new Engine(net, users[name], { dbName: db || `t-${be.name}-${name}-${++k}-${Math.random().toString(36).slice(2, 6)}` }).init(); return { e, net }; };
  const mk = (suffix) => ({ c: uid('c'), m: uid('m'), o: uid('o'), i: uid('i'), no: uid('N') + suffix });
  const orderOps = ({ c, m, o, i, no }) => [O('customer.create', { id: c, name: 'عميل دون نت', phone: '700000777' }), O('measure.add', { id: m, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') }),
    O('order.create', { id: o, no, customerId: c, dueDate: dayOf(Date.now() + 5 * 864e5), total: 30000, deposit: 10000, depositId: uid('p'), items: [{ id: i, garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }] })];

  test('انقطاع الإنترنت: تُحفظ العمليات محلياً وتظهر فوراً ولا تضيع، ثم تصل كلها بعد العودة', async () => {
    const { e, net } = await engine('rec01'); const ids = mk('a'); net.offline = true;
    for (const x of orderOps(ids)) assert.ok((await e.submit([x])).ok);
    await e.sync();
    assert.equal(e.online, false); assert.equal(e.pending.length, 3);
    assert.equal(e.view.orders[ids.o].total, 30000, 'الواجهة ترى الطلب فوراً من المحلي');
    assert.equal(app.mem.st.orders[ids.o], undefined, 'الخادم لم يصله شيء بعد');
    net.offline = false; await e.sync();
    assert.equal(e.online, true); assert.equal(e.pending.length, 0); assert.equal(e.rejected.length, 0);
    assert.equal(app.mem.st.orders[ids.o].total, 30000); assert.equal(e.confirmed.orders[ids.o].rev, app.mem.st.orders[ids.o].rev);
  });
  test('ضياع الرد بعد أن نفّذ الخادم العملية: إعادة الإرسال لا تكرّر شيئاً', async () => {
    const { e, net } = await engine('rec01'); const ids = mk('b'); const before = await app.store.countEvents();
    net.dropResponse = true; await e.submit(orderOps(ids)); await e.sync();
    assert.equal(e.pending.length, 3, 'العميل لا يعرف أنها نُفّذت فيبقيها'); assert.equal(await app.store.countEvents(), before + 3, 'لكنها نُفّذت فعلاً على الخادم');
    net.dropResponse = false; await e.sync(); await e.sync();
    assert.equal(e.pending.length, 0); assert.equal(await app.store.countEvents(), before + 3, 'لا تكرار بعد إعادة الإرسال مرتين');
    assert.equal(Object.values(e.confirmed.orders).filter((o) => o.no === ids.no).length, 1);
  });
  test('إغلاق التطبيق وفتحه: الصندوق الصادر يبقى ويُرسل', async () => {
    const db = `t-${be.name}-persist-${Math.random().toString(36).slice(2, 6)}`; const a = await engine('rec01', db); const ids = mk('c');
    a.net.offline = true; await a.e.submit(orderOps(ids)); await a.e.sync(); a.e.db.close();
    const b = await engine('rec01', db); // جلسة جديدة بعد إغلاق/تعطل
    assert.equal(b.e.pending.length, 3); assert.equal(b.e.view.orders[ids.o].total, 30000);
    await b.e.sync(); assert.equal(b.e.pending.length, 0); assert.equal(app.mem.st.orders[ids.o].no, ids.no);
  });
  test('تعارض: شخصان يعدّلان الطلب نفسه دون إنترنت، الأول يُقبل والثاني يُرفض بسبب واضح ولا يضيع عمل أحد دون علمه', async () => {
    const R = await engine('rec01'); const W = await engine('own02'); const ids = mk('d');
    await R.e.submit(orderOps(ids)); await R.e.sync(); await W.e.sync();
    assert.equal(W.e.confirmed.orders[ids.o].rev, R.e.confirmed.orders[ids.o].rev, 'كلاهما رأى النسخة نفسها');
    R.net.offline = W.net.offline = true;
    const rev = R.e.view.orders[ids.o].rev; const base = optionsOf('ثوب سعودي');
    await R.e.submit([O('item.amend', { orderId: ids.o, itemId: ids.i, reason: 'العميل غيّر الجبزور', options: { ...base, jab: 'مربع سحاب' }, expectRev: rev })]);
    await W.e.submit([O('item.amend', { orderId: ids.o, itemId: ids.i, reason: 'تغيير الرقبة', options: { ...base, collar: 'رقبة صيني' }, expectRev: rev })]);
    R.net.offline = false; await R.e.sync(); assert.equal(R.e.pending.length, 0); assert.equal(R.e.rejected.length, 0);
    W.net.offline = false; await W.e.sync();
    assert.equal(W.e.pending.length, 0, 'لا يبقى عالقاً في الصندوق'); assert.equal(W.e.rejected.length, 1);
    assert.match(W.e.rejected[0].error, /تغيّر الطلب منذ أن فتحته/); assert.equal(W.e.rejected[0].type, 'item.amend');
    const it = app.mem.st.orders[ids.o].items[0];
    assert.equal(it.options.jab, 'مربع سحاب', 'بقي تعديل الأول'); assert.equal(it.options.collar, base.collar, 'تعديل الثاني لم يُكتب فوق عمل الأول');
    assert.equal(W.e.view.orders[ids.o].items[0].options.jab, 'مربع سحاب', 'واجهة الثاني رجعت لنسخة الخادم');
    // بعد التحديث يعيد الثاني تعديله ويُقبل
    const rev2 = W.e.view.orders[ids.o].rev;
    assert.ok((await W.e.submit([O('item.amend', { orderId: ids.o, itemId: ids.i, reason: 'أعدت بعد التحديث', options: { ...it.options, collar: 'رقبة صيني' }, expectRev: rev2 })])).ok); await W.e.sync();
    assert.equal(app.mem.st.orders[ids.o].items[0].options.collar, 'رقبة صيني');
  });
  test('تعارض الحالة: قصّان للثوب نفسه من جهازين، الثاني يُرفض', async () => {
    const R = await engine('rec01'); const A = await engine('cut01'); const B = await engine('own02'); const ids = mk('e');
    await R.e.submit(orderOps(ids)); await R.e.sync(); await A.e.sync(); await B.e.sync();
    A.net.offline = B.net.offline = true;
    await A.e.submit([O('item.stage', { orderId: ids.o, itemId: ids.i, to: 'cutting' })]); await B.e.submit([O('item.stage', { orderId: ids.o, itemId: ids.i, to: 'cutting' })]);
    A.net.offline = false; await A.e.sync(); B.net.offline = false; await B.e.sync();
    assert.equal(A.e.rejected.length, 0); assert.equal(B.e.rejected.length, 1); assert.match(B.e.rejected[0].error, /مستلم/);
    assert.equal(app.mem.st.orders[ids.o].items[0].stage, 'cutting');
  });
  test('عملية يرفضها الخادم نهائياً لا تُعاد المحاولة بها إلى الأبد', async () => {
    const R = await engine('rec01'); const W = await engine('own02'); const ids = mk('f'); await R.e.submit(orderOps(ids)); await R.e.sync(); await W.e.sync();
    W.net.offline = true; const sub = await W.e.submit([O('order.cancel', { orderId: ids.o, reason: 'سبب', expectRev: W.e.view.orders[ids.o].rev })]); assert.ok(sub.ok, sub.error);
    // الاستقبال يغيّر الطلب قبل أن يصل إلغاء المالك المبني على نسخة قديمة
    const ru = await cl.sync('rec01', [O('order.update', { orderId: ids.o, notes: 'ملاحظة من الاستقبال' })]); assert.equal(ru.data.rejected.length, 0, JSON.stringify(ru.data.rejected));
    W.net.offline = false; const calls0 = W.net.calls; await W.e.sync(); await W.e.sync();
    assert.equal(W.e.pending.length, 0); assert.equal(W.e.rejected.length, 1); assert.match(W.e.rejected[0].error, /تغيّر الطلب/); assert.ok(W.net.calls - calls0 <= 3);
    assert.equal(app.mem.st.orders[ids.o].status, 'open', 'لم يُلغَ الطلب بناءً على نسخة قديمة');
  });
});
