// بيانات تجريبية مصطنعة بالكامل (لا عملاء حقيقيين). تُستخدم للعرض التجريبي ولتجهيز بيئة اختبار.
import { emptyState, validate, apply, GARMENTS, dayOf, ROLES } from './core.js';

export const DEMO_USERS = [
  { id: 'u_owner', username: 'owner', name: 'المالك', role: 'owner' },
  { id: 'u_rec', username: 'reception', name: 'الاستقبال', role: 'reception' },
  { id: 'u_cut', username: 'cutter', name: 'القصّاص', role: 'cutter' },
  { id: 'u_tai', username: 'tailor', name: 'مشرف الخياطة', role: 'tailor' },
  { id: 'u_qc', username: 'qc', name: 'مفتش الجودة', role: 'qc' },
  { id: 'u_acc', username: 'accountant', name: 'المحاسب', role: 'accountant' },
];
const TAILORS = ['خياط أ', 'خياط ب', 'خياط ج'], FABRICS = [['قماش ياباني', 'أبيض'], ['قماش ياباني', 'سكري'], ['قماش كوري', 'رمادي'], ['قماش كوري', 'كحلي'], ['قماش شتوي', 'بني']];
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function buildDemo(now = Date.now()) {
  const R = rng(7), pick = (a) => a[Math.floor(R() * a.length)], st = emptyState(), events = []; let seq = 0, k = 0;
  const U = Object.fromEntries(DEMO_USERS.map((u) => [u.role, u]));
  const day = 864e5;
  const emit = (u, type, payload, ts) => {
    const ev = { id: `ev_${++k}`, type, ts, payload, user: { id: u.id, name: u.name } };
    const err = validate(st, ev, { ...u, extraPerms: [] });
    if (err) throw new Error(`بيانات العرض: ${type}: ${err}`);
    ev.seq = ++seq; ev.serverTs = ts; apply(st, ev); st.lastSeq = seq; events.push(ev); return ev;
  };
  const optsOf = (t) => Object.fromEntries(GARMENTS[t].groups.map((g) => [g.key, pick(g.options)]));
  const types = Object.keys(GARMENTS);
  const custs = [];
  for (let i = 1; i <= 14; i++) { const id = `cus_${i}`; emit(U.reception, 'customer.create', { id, name: `عميل تجريبي ${i}`, phone: `7000000${String(10 + i)}` }, now - (40 - i) * day); custs.push(id); }
  let n = 0;
  const plan = ['received', 'received', 'cutting', 'sewing', 'sewing', 'ready_qc', 'ready_qc', 'qc_failed', 'qc_passed', 'qc_passed', 'delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'credit', 'late'];
  for (const target of plan) {
    n++; const cid = pick(custs), nItems = R() < 0.3 ? 2 : 1, created = now - Math.floor(3 + R() * 20) * day;
    const items = [];
    for (let j = 0; j < nItems; j++) {
      const t = pick(types), vals = Object.fromEntries(GARMENTS[t].meas.map((m, x) => [m, 38 + x * 1.5 + Math.floor(R() * 3) * 0.5]));
      const mid = `m${n}_${j}`; emit(U.reception, 'measure.add', { id: mid, customerId: cid, garmentType: t, values: vals }, created);
      const [fab, col] = pick(FABRICS); items.push({ id: `i${n}_${j}`, garmentType: t, fabric: fab, color: col, options: optsOf(t), measureSetId: mid });
    }
    const total = (20 + Math.floor(R() * 20)) * 1000 * nItems, dep = Math.min(total, Math.floor(total / 3 / 1000) * 1000);
    const due = target === 'late' ? now - 3 * day : now + Math.floor(1 + R() * 8) * day;
    const oid = `ord_${n}`;
    // مواعيد التسليم المتأخرة تُنشأ بوقت طلب قديم حتى لا يُرفض تاريخ ماضٍ
    const ts0 = target === 'late' ? now - 12 * day : created;
    emit(U.reception, 'order.create', { id: oid, no: `D${String(100 + n)}`, customerId: cid, dueDate: dayOf(due), urgent: R() < 0.2, total, deposit: dep, depositId: `pay_${n}`, depositMethod: pick(['نقداً', 'تحويل']), items }, ts0);
    const stage = (it, to, ts, extra = {}) => emit(U[to === 'cutting' ? 'cutter' : 'tailor'], 'item.stage', { orderId: oid, itemId: it.id, to, ...extra }, ts);
    const advance = (lvl) => items.forEach((it, x) => {
      const t0 = ts0 + (x + 1) * 3600e3;
      if (lvl >= 1) stage(it, 'cutting', t0);
      if (lvl >= 2) stage(it, 'sewing', t0 + 36e5, { tailor: pick(TAILORS) });
      if (lvl >= 3) stage(it, 'ready_qc', t0 + 5 * 36e5);
    });
    const qc = (it, result, ts, defects = []) => {
      const cur = st.orders[oid].items.find((i) => i.id === it.id), checks = { ...cur.measures };
      if (result === 'fail') { const m = GARMENTS[cur.garmentType].meas[0]; checks[m] += 1; }
      emit(U.qc, 'qc.inspect', { id: `q${n}_${it.id}_${k}`, orderId: oid, itemId: it.id, result, tol: 0.5, note: result === 'fail' ? 'مقاس خارج حد التحمل، يلزم التصحيح' : undefined, checks, work: result === 'pass' ? Object.fromEntries(['الخياطة منتظمة', 'الأزرار والعراوي سليمة', 'الكي والنظافة', 'التفصيل يطابق الطلب'].map((w) => [w, true])) : { 'الخياطة منتظمة': true }, defects }, ts);
    };
    if (target === 'cutting') advance(1);
    else if (target === 'sewing' || target === 'late') advance(target === 'late' ? 2 : 2);
    else if (target === 'ready_qc') advance(3);
    else if (target === 'qc_failed') { advance(3); items.forEach((it) => qc(it, 'fail', ts0 + 8 * 36e5, [{ type: 'مقاس خارج التحمل', severity: 'major', note: 'الطول' }])); }
    else if (['qc_passed', 'delivered', 'credit'].includes(target)) {
      advance(3);
      items.forEach((it, x) => {
        if (R() < 0.35) { qc(it, 'fail', ts0 + 8 * 36e5, [{ type: 'كي ونظافة', severity: 'minor' }]); stage(it, 'sewing', ts0 + 9 * 36e5, { tailor: 'خياط أ', fixNote: 'أُعيد الكي وصُحّحت النظافة' }); stage(it, 'ready_qc', ts0 + 10 * 36e5); }
        qc(it, 'pass', ts0 + 12 * 36e5 + x * 6e5);
      });
      if (target === 'delivered') { const bal = total - dep; if (bal > 0) emit(U.reception, 'payment.add', { id: `pay2_${n}`, orderId: oid, kind: 'payment', amount: bal, currency: 'YER', method: 'نقداً' }, ts0 + 14 * 36e5); emit(U.reception, 'order.deliver', { orderId: oid }, ts0 + 15 * 36e5); }
      if (target === 'credit') emit(U.reception, 'order.deliver', { orderId: oid, onCredit: true, creditReason: 'عميل دائم، يسدد نهاية الأسبوع' }, ts0 + 15 * 36e5);
    }
  }
  emit(U.accountant, 'expense.add', { id: 'exp_1', category: 'إيجار', amount: 150000, date: dayOf(now - 20 * day) }, now - 20 * day);
  emit(U.accountant, 'expense.add', { id: 'exp_2', category: 'كهرباء وماء', amount: 35000, date: dayOf(now - 9 * day) }, now - 9 * day);
  return { users: DEMO_USERS, events, state: st };
}
export { ROLES };
