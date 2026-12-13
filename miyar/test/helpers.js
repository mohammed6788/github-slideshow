import { emptyState, validate, apply, GARMENTS, dayOf } from '../shared/core.js';
export const U = {
  owner: { id: 'u_owner', name: 'المالك', role: 'owner' },
  rec: { id: 'u_rec', name: 'استقبال', role: 'reception' },
  cutter: { id: 'u_cut', name: 'قصّاص', role: 'cutter' },
  tailor: { id: 'u_tai', name: 'مشرف', role: 'tailor' },
  qc: { id: 'u_qc', name: 'مفتش', role: 'qc' },
  acc: { id: 'u_acc', name: 'محاسب', role: 'accountant' },
};
let n = 0;
export const id = (p = 'x') => `${p}${++n}${Math.random().toString(36).slice(2, 6)}`;
export const NOW = Date.UTC(2026, 11, 13, 9, 0, 0);
export class World {
  constructor() { this.st = emptyState(); this.seq = 0; }
  do(user, type, payload, ts = NOW + ++this.seq * 1000) {
    const ev = { id: id('e'), type, ts, payload, user: { id: user.id, name: user.name } };
    const err = validate(this.st, ev, user);
    if (err) return { error: err };
    ev.seq = ++this.seq; apply(this.st, ev); return { ok: true, ev };
  }
}
export const measures = (t, d = 0) => Object.fromEntries(GARMENTS[t].meas.map((m, i) => [m, 40 + i + d]));
export const optionsOf = (t) => Object.fromEntries(GARMENTS[t].groups.map((g) => [g.key, g.options[0]]));
export function setup(w, { total = 30000, deposit = 10000 } = {}) {
  const c = id('c'); w.do(U.rec, 'customer.create', { id: c, name: 'عميل تجريبي', phone: '700000000' });
  const m = id('m'); w.do(U.rec, 'measure.add', { id: m, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') });
  const o = id('o'), it = id('i');
  const r = w.do(U.rec, 'order.create', { id: o, no: id('N'), customerId: c, dueDate: dayOf(NOW + 5 * 864e5), urgent: false, total, deposit, depositId: id('p'), items: [{ id: it, garmentType: 'ثوب سعودي', fabric: 'قماش ياباني', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }] });
  return { c, m, o, it, r };
}
export const toReady = (w, o, it) => {
  w.do(U.cutter, 'item.stage', { orderId: o, itemId: it, to: 'cutting' });
  w.do(U.tailor, 'item.stage', { orderId: o, itemId: it, to: 'sewing', tailor: 'بشار' });
  return w.do(U.tailor, 'item.stage', { orderId: o, itemId: it, to: 'ready_qc' });
};
export const goodQc = (w, o, it, over = {}) => {
  const item = w.st.orders[o].items.find((i) => i.id === it);
  return w.do(over.user || U.qc, 'qc.inspect', { id: id('q'), orderId: o, itemId: it, result: 'pass', checks: { ...item.measures }, work: { 'الخياطة منتظمة': true, 'الأزرار والعراوي سليمة': true, 'الكي والنظافة': true, 'التفصيل يطابق الطلب': true }, defects: [], ...over.p });
};
