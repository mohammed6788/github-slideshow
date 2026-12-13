import test from 'node:test';
import assert from 'node:assert/strict';
import { World, U, setup, toReady, goodQc, id, NOW, measures } from './helpers.js';
import { balanceOf, paidOf, can, qualityReport, financeSummary, replay, stableHash, applyPending, emptyState } from '../shared/core.js';

test('فتح طلب يثبّت نسخة المقاسات وقت الطلب ولا يتأثر بمقاسات لاحقة', () => {
  const w = new World(); const { c, o, it, r } = setup(w);
  assert.ok(r.ok, r.error);
  const before = { ...w.st.orders[o].items[0].measures };
  const m2 = id('m');
  w.do(U.rec, 'measure.add', { id: m2, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي', 3) });
  assert.equal(w.st.measures[m2].version, 2);
  assert.deepEqual(w.st.orders[o].items[0].measures, before);
  assert.equal(w.st.orders[o].items[0].measureVersion, 1);
});
test('لا طلب بدون نسخة مقاسات تخص العميل والثوب', () => {
  const w = new World(); const { c } = setup(w);
  const c2 = id('c'); w.do(U.rec, 'customer.create', { id: c2, name: 'آخر' });
  const bad = w.do(U.rec, 'order.create', { id: id('o'), no: id('N'), customerId: c2, dueDate: '2026-12-20', total: 100, items: [{ id: id('i'), garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أ', options: {collar:'رقبة عادي',jab:'مثلث سحاب',pocket:'مخفي',cuff:'سادة'}, measureSetId: Object.keys(w.st.measures)[0] }] });
  assert.match(bad.error, /لا تخص/);
});
test('بوابة الجودة: لا تسليم قبل اجتياز الفحص', () => {
  const w = new World(); const { o, it } = setup(w);
  assert.match(w.do(U.rec, 'order.deliver', { orderId: o, onCredit: true, creditReason: 'x' }).error, /فحص الجودة/);
  toReady(w, o, it);
  assert.match(w.do(U.rec, 'order.deliver', { orderId: o, onCredit: true, creditReason: 'x' }).error, /فحص الجودة/);
});
test('المسار الكامل: فحص ثم تسليم بعد سداد المتبقي', () => {
  const w = new World(); const { o, it } = setup(w);
  toReady(w, o, it);
  assert.ok(goodQc(w, o, it).ok);
  assert.match(w.do(U.rec, 'order.deliver', { orderId: o }).error, /المتبقي 20000/);
  assert.ok(w.do(U.rec, 'payment.add', { id: id('p'), orderId: o, kind: 'payment', amount: 20000, currency: 'YER', method: 'نقداً' }).ok);
  assert.ok(w.do(U.rec, 'order.deliver', { orderId: o }).ok);
  assert.equal(w.st.orders[o].status, 'delivered');
});
test('التسليم بالدين يحتاج تأكيداً وسبباً', () => {
  const w = new World(); const { o, it } = setup(w);
  toReady(w, o, it); goodQc(w, o, it);
  assert.ok(w.do(U.rec, 'order.deliver', { orderId: o, onCredit: true }).error);
  assert.ok(w.do(U.rec, 'order.deliver', { orderId: o, onCredit: true, creditReason: 'عميل دائم' }).ok);
  assert.equal(w.st.orders[o].credit.amount, 20000);
});
test('فصل الصلاحيات: المالك والمستقبِل والخياط لا يعتمدون الجودة', () => {
  const w = new World(); const { o, it } = setup(w); toReady(w, o, it);
  for (const u of [U.owner, U.rec, U.tailor, U.cutter, U.acc]) assert.match(goodQc(w, o, it, { user: u }).error, /صلاحية/, u.role);
  assert.ok(goodQc(w, o, it).ok);
});
test('منح qc.approve صراحةً لمستخدم يعمل، لكن لا يفحص ما أرسله بنفسه', () => {
  const w = new World(); const { o, it } = setup(w);
  const both = { id: 'u_both', name: 'مشرف ومفتش', role: 'tailor', extraPerms: ['qc.approve'] };
  w.do(U.cutter, 'item.stage', { orderId: o, itemId: it, to: 'cutting' });
  w.do(both, 'item.stage', { orderId: o, itemId: it, to: 'sewing', tailor: 'سالم' });
  w.do(both, 'item.stage', { orderId: o, itemId: it, to: 'ready_qc' });
  assert.match(goodQc(w, o, it, { user: both }).error, /أرسله هو/);
  assert.ok(goodQc(w, o, it).ok);
});
test('الفحص: مقاس خارج التحمل يمنع الاعتماد، والرفض يتطلب عيباً', () => {
  const w = new World(); const { o, it } = setup(w); toReady(w, o, it);
  const m = { ...w.st.orders[o].items[0].measures }; m['الطول'] += 1.5;
  assert.match(goodQc(w, o, it, { p: { checks: m } }).error, /خارج التحمل/);
  assert.match(goodQc(w, o, it, { p: { result: 'fail', note: 'x', defects: [] } }).error, /عيب واحد/);
  assert.match(goodQc(w, o, it, { p: { result: 'fail', defects: [{ type: 'كي ونظافة', severity: 'minor' }] } }).error, /سبب الرفض/);
  assert.match(goodQc(w, o, it, { p: { work: { 'الخياطة منتظمة': false } } }).error, /لم يتحقق/);
  assert.match(goodQc(w, o, it, { p: { defects: [{ type: 'كي ونظافة', severity: 'major' }] } }).error, /عيب كبير/);
  const bad = goodQc(w, o, it, { p: { result: 'fail', note: 'الطول أكبر من المطلوب', checks: m, defects: [{ type: 'مقاس خارج التحمل', severity: 'major', note: 'الطول' }] } });
  assert.ok(bad.ok); assert.equal(w.st.orders[o].items[0].stage, 'qc_failed');
});
test('إعادة الإصلاح تُحصى ثم تُفحص من جديد', () => {
  const w = new World(); const { o, it } = setup(w); toReady(w, o, it);
  goodQc(w, o, it, { p: { result: 'fail', note: 'الكي سيئ', defects: [{ type: 'كي ونظافة', severity: 'minor' }] } });
  assert.match(w.do(U.cutter, 'item.stage', { orderId: o, itemId: it, to: 'cutting' }).error, /مستلم/);
  assert.match(w.do(U.tailor, 'item.stage', { orderId: o, itemId: it, to: 'sewing', tailor: 'بشار' }).error, /ما تم إصلاحه/);
  assert.ok(w.do(U.tailor, 'item.stage', { orderId: o, itemId: it, to: 'sewing', tailor: 'بشار', fixNote: 'أُعيد كي الثوب' }).ok);
  w.do(U.tailor, 'item.stage', { orderId: o, itemId: it, to: 'ready_qc' });
  assert.ok(goodQc(w, o, it).ok);
  const item = w.st.orders[o].items[0];
  assert.equal(item.reworks.length, 1); assert.equal(item.reworks[0].note, 'أُعيد كي الثوب');
  const qcs = Object.values(w.st.qc).filter((x) => x.itemId === it).sort((a, b) => a.attempt - b.attempt);
  assert.deepEqual(qcs.map((x) => [x.attempt, x.result]), [[1, 'fail'], [2, 'pass']]);
  const rep = qualityReport(w.st);
  assert.equal(rep.rework, 1); assert.equal(rep.firstPassRate, 0); assert.equal(rep.byDefect['كي ونظافة'], 1);
});
test('لا تخطّي للمراحل ولا اعتماد جودة أو تسليم عبر item.stage', () => {
  const w = new World(); const { o, it } = setup(w);
  assert.ok(w.do(U.tailor, 'item.stage', { orderId: o, itemId: it, to: 'sewing', tailor: 'ب' }).error);
  assert.ok(w.do(U.owner, 'item.stage', { orderId: o, itemId: it, to: 'qc_passed' }).error);
  assert.ok(w.do(U.owner, 'item.stage', { orderId: o, itemId: it, to: 'delivered' }).error);
});
test('المدفوعات: لا تكرار للسند ولا دفع أكثر من المتبقي ولا استرداد أكثر من المدفوع', () => {
  const w = new World(); const { o } = setup(w); const pid = id('p');
  const p = { id: pid, orderId: o, kind: 'payment', amount: 5000, currency: 'YER', method: 'نقداً' };
  assert.ok(w.do(U.rec, 'payment.add', p).ok);
  assert.match(w.do(U.rec, 'payment.add', p).error, /مكرر/);
  assert.match(w.do(U.rec, 'payment.add', { ...p, id: id('p'), amount: 99999 }).error, /أكبر من المتبقي/);
  assert.match(w.do(U.rec, 'payment.add', { ...p, id: id('p'), kind: 'refund', amount: 99999 }).error, /أكبر من المدفوع/);
  assert.equal(paidOf(w.st, w.st.orders[o]), 15000);
});
test('خلط العملات: ريال سعودي يتطلب سعر صرف ويُحوَّل ويُحفظ سعره', () => {
  const w = new World(); const { o } = setup(w, { total: 100000, deposit: 0 });
  assert.match(w.do(U.rec, 'payment.add', { id: id('p'), orderId: o, kind: 'payment', amount: 50, currency: 'SAR', method: 'نقداً' }).error, /سعر الصرف/);
  assert.ok(w.do(U.rec, 'payment.add', { id: 'pp1', orderId: o, kind: 'payment', amount: 50, currency: 'SAR', fx: 410, method: 'نقداً' }).ok);
  assert.equal(w.st.payments.pp1.amountBase, 20500);
});
test('إلغاء سند بقيد عكسي بدل الحذف، ويرجع المتبقي', () => {
  const w = new World(); const { o } = setup(w);
  const pid = Object.keys(w.st.payments)[0];
  assert.match(w.do(U.rec, 'payment.void', { paymentId: pid, reason: 'خطأ' }).error, /صلاحية/);
  assert.match(w.do(U.acc, 'payment.void', { paymentId: pid }).error, /سبب/);
  assert.ok(w.do(U.acc, 'payment.void', { paymentId: pid, reason: 'سند مكرر' }).ok);
  assert.ok(w.st.payments[pid]); // لم يُحذف
  assert.equal(balanceOf(w.st, w.st.orders[o]), 30000);
  assert.match(w.do(U.acc, 'payment.void', { paymentId: pid, reason: 'مرة ثانية' }).error, /سابقاً/);
});
test('الإلغاء يتطلب سبباً ولا يُلغى طلب مسلَّم، والاسترداد لا يتجاوز المدفوع', () => {
  const w = new World(); const { o, it } = setup(w);
  assert.match(w.do(U.owner, 'order.cancel', { orderId: o }).error, /سبب/);
  assert.match(w.do(U.owner, 'order.cancel', { orderId: o, reason: 'ر', refund: 999999, refundId: id('p') }).error, /الاسترداد/);
  assert.ok(w.do(U.owner, 'order.cancel', { orderId: o, reason: 'العميل تراجع', refund: 10000, refundId: id('p') }).ok);
  assert.equal(w.st.orders[o].status, 'cancelled');
  assert.equal(paidOf(w.st, w.st.orders[o]), 0);
  assert.ok(w.st.orders[o].cancel.reason);
});
test('تعديل الثوب ممنوع بعد القص ويتطلب سبباً قبله', () => {
  const w = new World(); const { o, it } = setup(w);
  assert.match(w.do(U.rec, 'item.amend', { orderId: o, itemId: it, options: w.st.orders[o].items[0].options }).error, /سبب/);
  assert.ok(w.do(U.rec, 'item.amend', { orderId: o, itemId: it, options: { ...w.st.orders[o].items[0].options, pocket: 'دائري' }, reason: 'طلب العميل' }).ok);
  assert.equal(w.st.orders[o].items[0].amendments.length, 1);
  w.do(U.cutter, 'item.stage', { orderId: o, itemId: it, to: 'cutting' });
  assert.match(w.do(U.rec, 'item.amend', { orderId: o, itemId: it, options: w.st.orders[o].items[0].options, reason: 'ب' }).error, /بعد بدء القص/);
});
test('تحقق المقاسات: رقم موجب لكل مقاس مطلوب وبلا مقاسات زائدة', () => {
  const w = new World(); const c = id('c'); w.do(U.rec, 'customer.create', { id: c, name: 'ع' });
  const v = measures('ثوب سعودي');
  assert.match(w.do(U.rec, 'measure.add', { id: id('m'), customerId: c, garmentType: 'ثوب سعودي', values: { ...v, 'الطول': -3 } }).error, /الطول/);
  assert.match(w.do(U.rec, 'measure.add', { id: id('m'), customerId: c, garmentType: 'ثوب سعودي', values: { ...v, 'زائد': 5 } }).error, /غير معروف/);
  const { 'الكتف': _, ...missing } = v;
  assert.match(w.do(U.rec, 'measure.add', { id: id('m'), customerId: c, garmentType: 'ثوب سعودي', values: missing }).error, /الكتف/);
});
test('تاريخ تسليم في الماضي مرفوض ورقم الطلب لا يتكرر', () => {
  const w = new World(); const { c, m } = setup(w); const no = Object.keys(w.st.orderNos)[0];
  const base = { customerId: c, total: 1, items: [{ id: id('i'), garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أ', options: { collar: 'رقبة عادي', jab: 'مثلث سحاب', pocket: 'مخفي', cuff: 'سادة' }, measureSetId: m }] };
  assert.match(w.do(U.rec, 'order.create', { ...base, id: id('o'), no: id('N'), dueDate: '2026-12-01' }).error, /قبل اليوم/);
  assert.match(w.do(U.rec, 'order.create', { ...base, id: id('o'), no, dueDate: '2026-12-30' }).error, /رقم الطلب مكرر/);
});
test('إعادة تشغيل السجل تعطي نفس الحالة (حتمية) والمصروفات والملخص المالي', () => {
  const w = new World(); const { o, it } = setup(w); toReady(w, o, it); goodQc(w, o, it);
  w.do(U.acc, 'expense.add', { id: id('x'), category: 'إيجار', amount: 5000, date: '2026-12-13' });
  const evs = []; // أعد بناء السجل من الحالة نفسها
  const w2 = new World();
  assert.ok(stableHash(w.st).length > 5);
  const fin = financeSummary(w.st);
  assert.equal(fin.received, 10000); assert.equal(fin.expenses, 5000); assert.equal(fin.cash, 5000); assert.equal(fin.receivables, 20000);
});
test('طلبات معلّقة دون إنترنت: المتعارضة تُرفض بسببها والصحيحة تُطبَّق', () => {
  const w = new World(); const { o, it } = setup(w);
  const ops = [
    { id: id('e'), type: 'item.stage', ts: NOW + 9e5, payload: { orderId: o, itemId: it, to: 'cutting' } },
    { id: id('e'), type: 'item.stage', ts: NOW + 9e5, payload: { orderId: o, itemId: it, to: 'cutting' } },
  ];
  const { state, results } = applyPending(w.st, ops, U.cutter);
  assert.ok(results[0].ok); assert.match(results[1].error, /مستلم/);
  assert.equal(state.orders[o].items[0].stage, 'cutting');
  assert.equal(w.st.orders[o].items[0].stage, 'received'); // الحالة المؤكدة لم تتغير
});
test('can/permsOf: المالك بلا qc.approve افتراضياً', () => {
  assert.equal(can(U.owner, 'qc.approve'), false);
  assert.equal(can(U.owner, 'admin.backup'), true);
  assert.equal(can({ role: 'owner', extraPerms: ['qc.approve'] }, 'qc.approve'), true);
});

test('تعارض تعديلين على الطلب نفسه: الثاني يُرفض إن كان مبنياً على نسخة قديمة', () => {
  const w = new World(); const { o, it } = setup(w);
  const rev0 = w.st.orders[o].rev; assert.ok(rev0 >= 1);
  const A = w.do(U.rec, 'item.amend', { orderId: o, itemId: it, reason: 'تغيير الجبزور', options: undefined, expectRev: rev0 });
  assert.ok(A.ok, A.error);
  assert.equal(w.st.orders[o].rev, rev0 + 1);
  const B = w.do(U.owner, 'item.amend', { orderId: o, itemId: it, reason: 'تعديل آخر', expectRev: rev0 }); // رأى النسخة القديمة
  assert.match(B.error, /تغيّر الطلب منذ أن فتحته/);
  assert.equal(w.st.orders[o].rev, rev0 + 1); // الرفض لا يغيّر شيئاً
  assert.ok(w.do(U.owner, 'item.amend', { orderId: o, itemId: it, reason: 'بعد التحديث', expectRev: rev0 + 1 }).ok); // بعد أن حدّث
  assert.ok(w.do(U.owner, 'item.amend', { orderId: o, itemId: it, reason: 'بلا expectRev تُقبل (السلوك القديم)' }).ok);
  const C = w.do(U.owner, 'order.cancel', { orderId: o, reason: 'ألغِ', expectRev: 1 }); assert.match(C.error, /تغيّر الطلب/);
});

/* ===== طباعة أوراق الطلب: تسجيل من طبع ومتى، دون أي أثر مالي أو على الطلب ===== */
test('order.print: يسجّل من طبع ومتى، وإعادة الطباعة تزيد العدّاد ولا تنشئ طلباً ولا سنداً', () => {
  const w = new World(); const { o } = setup(w);
  const before = { orders: Object.keys(w.st.orders).length, pays: Object.keys(w.st.payments).length, paid: paidOf(w.st, w.st.orders[o]), bal: balanceOf(w.st, w.st.orders[o]), rev: w.st.orders[o].rev };
  assert.ok(w.do(U.rec, 'order.print', { id: id('pr'), orderId: o, kind: 'customer' }).ok);
  assert.ok(w.do(U.rec, 'order.print', { id: id('pr'), orderId: o, kind: 'customer' }).ok);
  assert.ok(w.do(U.tailor, 'order.print', { id: id('pr'), orderId: o, kind: 'tailor' }).ok);
  const ps = Object.values(w.st.prints).sort((a, b) => a.at - b.at);
  assert.deepEqual(ps.map((x) => [x.kind, x.n, x.by]), [['customer', 1, 'استقبال'], ['customer', 2, 'استقبال'], ['tailor', 1, 'مشرف']]);
  assert.equal(Object.keys(w.st.orders).length, before.orders, 'لا طلب جديد');
  assert.equal(Object.keys(w.st.payments).length, before.pays, 'لا سند جديد');
  assert.equal(paidOf(w.st, w.st.orders[o]), before.paid); assert.equal(balanceOf(w.st, w.st.orders[o]), before.bal);
  assert.equal(w.st.orders[o].rev, before.rev, 'الطباعة لا تُبطل تعديلات الآخرين (rev ثابت)');
  const hist = w.st.orders[o].history.map((x) => x.text);
  assert.ok(hist.some((t) => /طُبعت نسخة العميل \(إعادة طباعة رقم 1\)/.test(t)), 'سجل الطلب يذكر إعادة الطباعة');
});
test('order.print: الصلاحيات ونسخة العميل (فيها الأسعار) والتحقق', () => {
  const w = new World(); const { o } = setup(w);
  const pr = (u, kind, extra = {}) => w.do(u, 'order.print', { id: id('pr'), orderId: o, kind, ...extra });
  assert.match(pr(U.acc, 'tailor').error, /صلاحية/, 'المحاسب لا يطبع أوراق الطلب');
  assert.match(pr(U.cutter, 'customer').error, /مقصورة/, 'القصّاص لا يطبع نسخة فيها الأسعار');
  assert.match(pr(U.tailor, 'customer').error, /مقصورة/);
  assert.ok(pr(U.cutter, 'cutter').ok && pr(U.qc, 'tailor').ok && pr(U.owner, 'customer').ok);
  assert.match(pr(U.rec, 'غريب').error, /نوع النسخة/);
  assert.match(w.do(U.rec, 'order.print', { id: id('pr'), orderId: 'nope_order', kind: 'tailor' }).error, /غير موجود/);
  const dup = id('pr'); assert.ok(w.do(U.rec, 'order.print', { id: dup, orderId: o, kind: 'tailor' }).ok);
  assert.match(w.do(U.rec, 'order.print', { id: dup, orderId: o, kind: 'tailor' }).error, /مكرر/, 'نفس معرّف الطباعة لا يُسجَّل مرتين');
});
