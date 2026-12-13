// مِعيار: النواة المشتركة بين الخادم والمتصفح.
// الحالة كلها = تطبيق سجل أحداث (events) لا يُحذف منه ولا يُعدَّل. التحقق من القواعد هنا هو نفسه
// في الخادم (المرجع النهائي) وفي المتصفح (للسرعة والعمل دون إنترنت).

/* ============ القوالب: من برنامج المحل الفعلي ومن صورة الخيارات ============ */
const MEAS_FULL = ['الطول', 'الكتف', 'طول الكم', 'العرض', 'الرقبة', 'الابط', 'وسط الكم', 'الكبك', 'الخطوه', 'رقم الزرار'];
const GROUPS_FULL = [
  { key: 'collar', label: 'الرقبة', options: ['رقبة عادي', 'رقبة صيني', 'قلاب رسمي 2', 'قلاب فرنسي', 'قلاب رسمي'] },
  { key: 'jab', label: 'الجبزور', options: ['مثلث سحاب', 'مربع سحاب', 'مثلث مخفي', 'مربع مخفي', 'مثلث باين', 'مربع باين'] },
  { key: 'pocket', label: 'جيب الصدر', options: ['مخفي', 'دائري', 'مشطوف', 'مربع'] },
  { key: 'cuff', label: 'نوع اليد', options: ['كبك فرنسي (يدجبزور)', 'كبك رسمي', 'سادة مفتوح', 'سادة'] },
];
export const GARMENTS = {
  'ثوب سعودي': { groups: GROUPS_FULL, meas: MEAS_FULL },
  'ثوب قطري': { groups: GROUPS_FULL, meas: MEAS_FULL },
  'ثوب نص كم': {
    groups: [
      { key: 'side', label: 'جيب الجنب', options: ['باين + جيب جوال', 'مخفي', 'قمريه'] },
      { key: 'sleeve', label: 'نوع الكم', options: ['ساده رسمي', 'سبعه'] },
      { key: 'collar2', label: 'الرقبة', options: ['بدون رقبة', 'ساده', 'صيني'] },
      { key: 'jab2', label: 'الجبزور', options: ['سحاب مخفي', 'ازار باين'] },
    ],
    meas: ['الطول', 'الكتف', 'طول اليد', 'العرض', 'الرقبة', 'الابط', 'وسط الكم', 'الخطوه'],
  },
};
export const FABRIC_FROM_CUSTOMER = 'قماش العميل';

/* ============ الصلاحيات ============ */
export const PERMS = {
  'customer.write': 'إضافة وتعديل العملاء',
  'measure.write': 'تسجيل المقاسات',
  'order.create': 'فتح طلب',
  'order.edit': 'تعديل طلب قبل القص',
  'order.cancel': 'إلغاء طلب',
  'order.print': 'طباعة أوراق الطلب (عميل/خياط/قص)',
  'order.deliver': 'تسليم طلب',
  'stage.cut': 'القص',
  'stage.sew': 'الخياطة وإرسال للفحص',
  'qc.approve': 'اعتماد الجودة النهائي',
  'payment.add': 'تسجيل مقبوضات',
  'payment.void': 'إلغاء سند بقيد عكسي',
  'expense.add': 'تسجيل مصروف',
  'report.view': 'عرض التقارير',
  'audit.view': 'عرض سجل التدقيق',
  'admin.users': 'إدارة المستخدمين',
  'admin.backup': 'النسخ الاحتياطي والاستعادة',
};
const ALL = Object.keys(PERMS);
// قاعدة: اعتماد الجودة (qc.approve) لا يملكه المالك افتراضياً ولا غيره. يُمنح فقط لدور «مفتش الجودة»
// أو بمنح صريح لمستخدم محدد (extraPerms) حتى لا يعتمد الشخص عمل نفسه.
export const ROLES = {
  owner: { label: 'المالك', perms: ALL.filter((p) => p !== 'qc.approve') },
  reception: { label: 'الاستقبال', perms: ['customer.write', 'measure.write', 'order.create', 'order.edit', 'order.deliver', 'order.print', 'payment.add'] },
  cutter: { label: 'القصّاص', perms: ['stage.cut', 'order.print'] },
  tailor: { label: 'مشرف الخياطة', perms: ['stage.sew', 'order.print'] },
  qc: { label: 'مفتش الجودة', perms: ['qc.approve', 'order.print', 'report.view'] },
  accountant: { label: 'المحاسب', perms: ['payment.add', 'payment.void', 'expense.add', 'report.view'] },
};
export const permsOf = (u) => new Set([...(ROLES[u?.role]?.perms || []), ...(u?.extraPerms || [])]);
export const can = (u, p) => permsOf(u).has(p);

/* ============ ثوابت الجودة ============ */
export const STAGES = { received: 'مستلم', cutting: 'تم القص', sewing: 'قيد الخياطة', ready_qc: 'بانتظار الفحص', qc_failed: 'رُفض: يحتاج إصلاحاً', qc_passed: 'اجتاز الفحص', delivered: 'سُلِّم' };
export const DEFECT_TYPES = ['مقاس خارج التحمل', 'خياطة غير منتظمة', 'أزرار أو عراوي', 'كي ونظافة', 'قماش أو لون', 'تفصيل لا يطابق الطلب', 'أخرى'];
export const SEVERITY = { minor: 'بسيط', major: 'كبير', critical: 'حرج' };
export const WORK_CHECKS = ['الخياطة منتظمة', 'الأزرار والعراوي سليمة', 'الكي والنظافة', 'التفصيل يطابق الطلب'];
export const DEFAULT_TOL = 0.5; // إنش
export const MAX_MEAS = 200;
export const EXPENSE_CATS = ['إيجار', 'كهرباء وماء', 'رواتب', 'نقل', 'ضيافة', 'صيانة', 'قماش وخيوط', 'أخرى'];
export const METHODS = ['نقداً', 'تحويل', 'شبكة'];
export const CURRENCIES = { YER: 'ر.ي', SAR: 'ر.س' };

/* ============ أدوات ============ */
const r2 = (n) => Math.round(n * 100) / 100;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(v);
export const dayOf = (ts) => new Date(ts).toISOString().slice(0, 10);
export const PRINT_KINDS = { customer: 'العميل', tailor: 'الخياط', cutter: 'القص' };
export const emptyState = () => ({ customers: {}, measures: {}, orders: {}, qc: {}, payments: {}, expenses: {}, orderNos: {}, orderSeq: 0, prints: {}, lastSeq: 0 });
export const itemsOf = (o) => o.items;

/* ============ التحقق: يعيد نص الخطأ أو null ============ */
export function validate(st, ev, actor) {
  const p = ev.payload;
  if (!ev || !isId(ev.id)) return 'معرّف العملية غير صالح';
  if (!isNum(ev.ts)) return 'وقت العملية غير صالح';
  // تعارض التعديل المتزامن: كل طلب له رقم نسخة (rev) يزيد مع كل حدث عليه. العملية التي تحمل expectRev تُرفض
  // إن كان الطلب قد تغيّر بعد أن رآه صاحبها، فلا يكتب أحدٌ فوق عمل غيره دون علمه.
  if (CONFLICT_CHECKED.has(ev.type) && ev.payload && ev.payload.expectRev != null) {
    const o = st.orders[ev.payload.orderId];
    if (o && (o.rev || 0) !== ev.payload.expectRev) return 'تغيّر الطلب منذ أن فتحته (عدّله شخص آخر). حدّث الصفحة وراجع ثم أعد المحاولة';
  }
  if (!p || typeof p !== 'object') return 'بيانات العملية ناقصة';
  const need = (perm) => (can(actor, perm) ? null : `لا تملك صلاحية: ${PERMS[perm]}`);
  let e;
  switch (ev.type) {
    case 'customer.create': {
      if ((e = need('customer.write'))) return e;
      if (!isId(p.id) || st.customers[p.id]) return 'العميل موجود أو معرّفه غير صالح';
      if (!isStr(p.name, 80)) return 'اسم العميل مطلوب';
      if (p.phone != null && !/^[0-9+\s-]{5,20}$/.test(p.phone)) return 'رقم الهاتف غير صالح';
      return null;
    }
    case 'customer.update': {
      if ((e = need('customer.write'))) return e;
      if (!st.customers[p.id]) return 'العميل غير موجود';
      if (p.name != null && !isStr(p.name, 80)) return 'اسم العميل غير صالح';
      if (p.phone != null && !/^[0-9+\s-]{5,20}$/.test(p.phone)) return 'رقم الهاتف غير صالح';
      return null;
    }
    case 'measure.add': {
      if ((e = need('measure.write'))) return e;
      if (!isId(p.id) || st.measures[p.id]) return 'معرّف المقاس مكرر';
      if (!st.customers[p.customerId]) return 'العميل غير موجود';
      const g = GARMENTS[p.garmentType];
      if (!g) return 'نوع الثوب غير معروف';
      return checkMeasures(g, p.values);
    }
    case 'order.create': return vOrderCreate(st, ev, actor, need);
    case 'order.print': { // تسجيل طباعة ورقة طلب: لا يغيّر الطلب ولا المدفوعات، يسجّل من طبع ومتى فقط
      if ((e = need('order.print'))) return e;
      if (!isId(p.id) || (st.prints || {})[p.id]) return 'معرّف الطباعة مكرر';
      if (!st.orders[p.orderId]) return 'الطلب غير موجود';
      if (!['customer', 'tailor', 'cutter'].includes(p.kind)) return 'نوع النسخة غير معروف';
      if (p.kind === 'customer' && !(can(actor, 'order.create') || can(actor, 'payment.add'))) return 'نسخة العميل فيها الأسعار وهي مقصورة على الاستقبال والمالك';
      return null;
    }
    case 'order.update': {
      if ((e = need('order.edit'))) return e;
      const o = st.orders[p.orderId];
      if (!o) return 'الطلب غير موجود';
      if (o.status !== 'open') return 'لا يُعدَّل طلب مسلَّم أو ملغى';
      if (p.dueDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(p.dueDate)) return 'تاريخ التسليم غير صالح';
      if (p.dueDate != null && p.dueDate < dayOf(ev.ts)) return 'لا يمكن تحديد تسليم قبل اليوم';
      return null;
    }
    case 'item.amend': {
      if ((e = need('order.edit'))) return e;
      const { o, it, err } = locate(st, p);
      if (err) return err;
      if (o.status !== 'open') return 'الطلب مغلق';
      if (it.stage !== 'received') return 'التعديل ممنوع بعد بدء القص. ألغِ الثوب أو الطلب وافتح جديداً';
      if (!isStr(p.reason, 200)) return 'سبب التعديل مطلوب';
      if (p.options) { const m = checkOptions(GARMENTS[it.garmentType], p.options); if (m) return m; }
      if (p.measureSetId) {
        const ms = st.measures[p.measureSetId];
        if (!ms || ms.customerId !== o.customerId || ms.garmentType !== it.garmentType) return 'نسخة المقاسات لا تخص هذا العميل أو هذا الثوب';
      }
      return null;
    }
    case 'item.stage': {
      const { o, it, err } = locate(st, p);
      if (err) return err;
      if (o.status !== 'open') return 'الطلب مغلق';
      const to = p.to;
      if (to === 'cutting') { if ((e = need('stage.cut'))) return e; if (it.stage !== 'received') return 'يُقصّ الثوب فقط وهو في حالة «مستلم»'; return null; }
      if (to === 'sewing') {
        if ((e = need('stage.sew'))) return e;
        if (it.stage !== 'cutting' && it.stage !== 'qc_failed') return 'تبدأ الخياطة بعد القص، أو لإصلاح ثوب رُفض في الفحص';
        if (!isStr(p.tailor, 60)) return 'اسم الخياط مطلوب';
        if (it.stage === 'qc_failed' && !isStr(p.fixNote, 300)) return 'اكتب ما تم إصلاحه قبل إعادة الثوب للخياطة';
        return null;
      }
      if (to === 'ready_qc') {
        if ((e = need('stage.sew'))) return e;
        if (it.stage !== 'sewing') return 'لا يُرسل للفحص إلا ثوب قيد الخياطة';
        return null;
      }
      return 'انتقال غير مسموح. اعتماد الجودة والتسليم لهما عمليتان مستقلتان';
    }
    case 'qc.inspect': return vQc(st, ev, actor, need);
    case 'order.deliver': {
      if ((e = need('order.deliver'))) return e;
      const o = st.orders[p.orderId];
      if (!o) return 'الطلب غير موجود';
      if (o.status !== 'open') return 'الطلب مسلَّم أو ملغى';
      const bad = o.items.filter((i) => i.stage !== 'qc_passed');
      if (bad.length) return `لا تسليم قبل اجتياز فحص الجودة (${bad.length} ثوب لم يجتز الفحص)`;
      const bal = balanceOf(st, o);
      if (bal > 0.005 && !(p.onCredit === true && isStr(p.creditReason, 200))) return `المتبقي ${bal} ر.ي. التسليم بالدين يحتاج تأكيداً وسبباً`;
      return null;
    }
    case 'order.cancel': {
      if ((e = need('order.cancel'))) return e;
      const o = st.orders[p.orderId];
      if (!o) return 'الطلب غير موجود';
      if (o.status !== 'open') return 'لا يُلغى طلب مسلَّم أو ملغى';
      if (!isStr(p.reason, 200)) return 'سبب الإلغاء مطلوب';
      const paid = paidOf(st, o);
      const refund = p.refund == null ? 0 : p.refund;
      if (!isNum(refund) || refund < 0 || refund > paid + 0.005) return `الاسترداد لا يزيد على المدفوع (${paid})`;
      if (paid > 0.005 && !isId(p.refundId) && refund > 0) return 'معرّف سند الاسترداد مطلوب';
      return null;
    }
    case 'payment.add': return vPayment(st, ev, need);
    case 'payment.void': {
      if ((e = need('payment.void'))) return e;
      const pay = st.payments[p.paymentId];
      if (!pay) return 'السند غير موجود';
      if (pay.voided) return 'السند ملغى سابقاً';
      if (!isStr(p.reason, 200)) return 'سبب الإلغاء مطلوب';
      return null;
    }
    case 'expense.add': {
      if ((e = need('expense.add'))) return e;
      if (!isId(p.id) || st.expenses[p.id]) return 'معرّف المصروف مكرر';
      if (!EXPENSE_CATS.includes(p.category)) return 'بند المصروف غير معروف';
      if (!isNum(p.amount) || p.amount <= 0 || p.amount > 1e9) return 'مبلغ المصروف غير صالح';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) return 'تاريخ المصروف غير صالح';
      return null;
    }
    default: return 'نوع العملية غير معروف';
  }
}

function checkMeasures(g, values) {
  if (!values || typeof values !== 'object') return 'المقاسات ناقصة';
  for (const m of g.meas) {
    const v = values[m];
    if (!isNum(v) || v <= 0 || v > MAX_MEAS) return `المقاس «${m}» مطلوب ويجب أن يكون رقماً موجباً`;
  }
  for (const k of Object.keys(values)) if (!g.meas.includes(k)) return `مقاس غير معروف: ${k}`;
  return null;
}
function checkOptions(g, options) {
  if (!options || typeof options !== 'object') return 'خيارات التفصيل ناقصة';
  for (const grp of g.groups) if (!grp.options.includes(options[grp.key])) return `اختر «${grp.label}»`;
  return null;
}
function locate(st, p) {
  const o = st.orders[p.orderId];
  if (!o) return { err: 'الطلب غير موجود' };
  const it = o.items.find((i) => i.id === p.itemId);
  if (!it) return { err: 'الثوب غير موجود في الطلب' };
  return { o, it };
}
// فهرس المدفوع لكل طلب: يُبنى مرة واحدة لكل حالة ويُبطَل عند أي حدث جديد (apply). كان كل استدعاء يمرّ على كل السندات: بطيء جداً مع مئات الطلبات.
const payIdx = new WeakMap();
const paidMap = (st) => {
  let m = payIdx.get(st);
  if (!m) { m = new Map(); for (const x of Object.values(st.payments)) { if (x.voided) continue; m.set(x.orderId, (m.get(x.orderId) || 0) + (x.kind === 'refund' ? -x.amountBase : x.amountBase)); } payIdx.set(st, m); }
  return m;
};
export const paidOf = (st, o) => r2(paidMap(st).get(o.id) || 0);
export const balanceOf = (st, o) => (o.status === 'cancelled' ? 0 : r2(o.total - paidOf(st, o)));

export const ORDER_PREFIX = 'QS-';
// رقم العرض التالي: تسلسلي بترتيب السجل المؤكَّد، ويتخطى أي رقم محجوز. الطلب المعلّق محلياً يأخذ رقماً مؤقتاً قد يتغيّر عند المزامنة.
function nextOrderNo(st) {
  let n = st.orderSeq || 0, cand;
  do { n += 1; cand = ORDER_PREFIX + String(n).padStart(4, '0'); } while (st.orderNos[cand]);
  st.orderSeq = n; return cand;
}

function vOrderCreate(st, ev, actor, need) {
  const p = ev.payload; let e;
  if ((e = need('order.create'))) return e;
  if (!isId(p.id) || st.orders[p.id]) return 'معرّف الطلب مكرر';
  // رقم العرض QS-0001 يصدره النظام نفسه بترتيب السجل فلا يتكرر أبداً. المعرّف المخفي هو p.id (فريد ومرفوض إن تكرر).
  // رقم يدوي (للاستيراد القديم فقط) مسموح بشرط ألا يبدأ بـ QS- حتى لا يحجز أحدٌ رقماً سيصدره النظام لاحقاً.
  if (p.no !== undefined && (!isStr(p.no, 24) || /^QS-/i.test(p.no) || st.orderNos[p.no])) return 'رقم الطلب مكرر أو غير مسموح';
  if (!st.customers[p.customerId]) return 'العميل غير موجود';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.dueDate || '')) return 'تاريخ التسليم مطلوب';
  if (p.dueDate < dayOf(ev.ts)) return 'لا يمكن تحديد تسليم قبل اليوم';
  if (!isNum(p.total) || p.total < 0 || p.total > 1e9) return 'الإجمالي غير صالح';
  const dep = p.deposit == null ? 0 : p.deposit;
  if (!isNum(dep) || dep < 0 || dep > p.total + 0.005) return 'العربون لا يزيد على الإجمالي';
  if (dep > 0 && !isId(p.depositId)) return 'معرّف سند العربون مطلوب';
  if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 30) return 'الطلب يحتاج ثوباً واحداً على الأقل (حتى 30)';
  const seen = new Set();
  for (const it of p.items) {
    if (!isId(it.id) || seen.has(it.id)) return 'معرّف ثوب مكرر';
    seen.add(it.id);
    const g = GARMENTS[it.garmentType];
    if (!g) return 'نوع الثوب غير معروف';
    if (!isStr(it.fabric, 60)) return 'نوع القماش مطلوب';
    if (it.fabric !== FABRIC_FROM_CUSTOMER && !isStr(it.color, 40)) return 'لون القماش مطلوب';
    if ((e = checkOptions(g, it.options))) return e;
    const ms = st.measures[it.measureSetId];
    if (!ms) return 'اختر نسخة مقاسات محفوظة لكل ثوب';
    if (ms.customerId !== p.customerId || ms.garmentType !== it.garmentType) return 'نسخة المقاسات لا تخص هذا العميل أو هذا الثوب';
  }
  return null;
}

function vQc(st, ev, actor, need) {
  const p = ev.payload; let e;
  if ((e = need('qc.approve'))) return e;
  if (!isId(p.id) || st.qc[p.id]) return 'معرّف الفحص مكرر';
  const { o, it, err } = locate(st, p);
  if (err) return err;
  if (o.status !== 'open') return 'الطلب مغلق';
  if (it.stage !== 'ready_qc') return 'الفحص فقط للثوب «بانتظار الفحص»';
  if (it.readyBy && it.readyBy === actor.id) return 'لا يفحص المفتش ثوباً أرسله هو للفحص';
  if (p.result !== 'pass' && p.result !== 'fail') return 'نتيجة الفحص: اجتاز أو رُفض';
  const tol = p.tol == null ? DEFAULT_TOL : p.tol;
  if (!isNum(tol) || tol < 0 || tol > 2) return 'حد التحمل غير صالح';
  const checks = p.checks || {}; const work = p.work || {};
  const out = [];
  for (const m of GARMENTS[it.garmentType].meas) {
    const a = checks[m];
    if (!isNum(a) || a <= 0 || a > MAX_MEAS) return `سجّل القياس الفعلي لـ «${m}»`;
    if (Math.abs(a - it.measures[m]) > tol + 1e-9) out.push(m);
  }
  const defects = Array.isArray(p.defects) ? p.defects : [];
  for (const d of defects) {
    if (!DEFECT_TYPES.includes(d.type) || !SEVERITY[d.severity]) return 'عيب غير صالح';
    if (d.note != null && String(d.note).length > 200) return 'ملاحظة العيب طويلة';
  }
  if (p.result === 'pass') {
    if (out.length) return `لا اعتماد: مقاسات خارج التحمل (${out.join('، ')})`;
    for (const w of WORK_CHECKS) if (work[w] !== true) return `لا اعتماد: لم يتحقق بند «${w}»`;
    if (defects.some((d) => d.severity !== 'minor')) return 'لا اعتماد مع عيب كبير أو حرج';
  } else {
    if (!defects.length) return 'رفض الثوب يتطلب تسجيل عيب واحد على الأقل';
    if (!isStr(p.note, 300)) return 'اكتب سبب الرفض';
  }
  return null;
}

function vPayment(st, ev, need) {
  const p = ev.payload; let e;
  if ((e = need('payment.add'))) return e;
  if (!isId(p.id) || st.payments[p.id]) return 'معرّف السند مكرر (لن يُسجَّل مرتين)';
  const o = st.orders[p.orderId];
  if (!o) return 'الطلب غير موجود';
  if (o.status === 'cancelled') return 'الطلب ملغى';
  if (!['deposit', 'payment', 'refund'].includes(p.kind)) return 'نوع السند غير صالح';
  if (!METHODS.includes(p.method)) return 'طريقة الدفع غير صالحة';
  if (!CURRENCIES[p.currency]) return 'العملة غير صالحة';
  if (!isNum(p.amount) || p.amount <= 0 || p.amount > 1e9) return 'المبلغ غير صالح';
  if (p.currency !== 'YER' && (!isNum(p.fx) || p.fx <= 0 || p.fx > 100000)) return 'سعر الصرف مطلوب للعملة غير الريال اليمني';
  const base = baseAmount(p);
  if (p.kind === 'refund') { if (base > paidOf(st, o) + 0.005) return 'الاسترداد أكبر من المدفوع'; }
  else if (base > balanceOf(st, o) + 0.005) return `المبلغ أكبر من المتبقي (${balanceOf(st, o)} ر.ي)`;
  return null;
}
export const baseAmount = (p) => r2(p.currency === 'YER' ? p.amount : p.amount * p.fx);

/* ============ التطبيق (يفترض أن العملية صحيحة) ============ */
const CONFLICT_CHECKED = new Set(['order.update', 'item.amend', 'order.cancel', 'order.deliver']);
export function apply(st, ev) {
  payIdx.delete(st);
  const p = ev.payload, by = ev.user, at = ev.ts;
  switch (ev.type) {
    case 'customer.create': st.customers[p.id] = { id: p.id, name: p.name.trim(), phone: p.phone || '', createdAt: at, by: by.name }; break;
    case 'customer.update': { const c = st.customers[p.id]; if (p.name != null) c.name = p.name.trim(); if (p.phone != null) c.phone = p.phone; break; }
    case 'measure.add': {
      const version = Object.values(st.measures).filter((m) => m.customerId === p.customerId && m.garmentType === p.garmentType).length + 1;
      st.measures[p.id] = { id: p.id, customerId: p.customerId, garmentType: p.garmentType, version, values: { ...p.values }, note: p.note || '', at, by: by.name };
      break;
    }
    case 'order.create': {
      const items = p.items.map((i) => {
        const ms = st.measures[i.measureSetId];
        return { id: i.id, garmentType: i.garmentType, fabric: i.fabric, color: i.color || '', options: { ...i.options }, measureSetId: ms.id, measureVersion: ms.version, measures: { ...ms.values }, stage: 'received', tailor: '', readyBy: '', reworkCount: 0, reworks: [], amendments: [], note: i.note || '' };
      });
      const no = p.no !== undefined ? p.no : nextOrderNo(st);
      st.orders[p.id] = { id: p.id, no, customerId: p.customerId, createdAt: at, by: by.name, dueDate: p.dueDate, urgent: !!p.urgent, notes: p.notes || '', total: p.total, status: 'open', items, history: [{ at, by: by.name, text: 'فُتح الطلب' }] };
      st.orderNos[no] = p.id;
      if ((p.deposit || 0) > 0) {
        const cur = p.depositCurrency || 'YER';
        st.payments[p.depositId] = { id: p.depositId, orderId: p.id, kind: 'deposit', amount: p.deposit, currency: cur, fx: p.depositFx || 1, amountBase: baseAmount({ amount: p.deposit, currency: cur, fx: p.depositFx || 1 }), method: p.depositMethod || 'نقداً', at, by: by.name, voided: null, note: 'عربون' };
      }
      break;
    }
    case 'order.update': { const o = st.orders[p.orderId]; if (p.dueDate != null) o.dueDate = p.dueDate; if (p.urgent != null) o.urgent = !!p.urgent; if (p.notes != null) o.notes = p.notes; o.history.push({ at, by: by.name, text: 'تعديل بيانات الطلب' }); break; }
    case 'item.amend': {
      const { o, it } = locate(st, p);
      const before = { options: { ...it.options }, measureVersion: it.measureVersion };
      if (p.options) it.options = { ...p.options };
      if (p.measureSetId) { const ms = st.measures[p.measureSetId]; it.measureSetId = ms.id; it.measureVersion = ms.version; it.measures = { ...ms.values }; }
      it.amendments.push({ at, by: by.name, reason: p.reason, before });
      o.history.push({ at, by: by.name, text: `تعديل ثوب قبل القص: ${p.reason}` });
      break;
    }
    case 'item.stage': {
      const { o, it } = locate(st, p);
      if (p.to === 'sewing') { if (it.stage === 'qc_failed') { it.reworkCount++; it.reworks.push({ at, by: by.name, tailor: p.tailor.trim(), note: p.fixNote.trim() }); } it.tailor = p.tailor.trim(); }
      if (p.to === 'ready_qc') it.readyBy = by.id;
      it.stage = p.to;
      o.history.push({ at, by: by.name, text: `${GARMENTS[it.garmentType] ? it.garmentType : 'ثوب'}: ${STAGES[p.to]}${p.to === 'sewing' ? ' (' + it.tailor + ')' : ''}${p.fixNote ? ' · الإصلاح: ' + p.fixNote.trim() : ''}` });
      break;
    }
    case 'qc.inspect': {
      const { o, it } = locate(st, p);
      st.qc[p.id] = { attempt: Object.values(st.qc).filter((x) => x.itemId === it.id).length + 1, id: p.id, orderId: o.id, itemId: it.id, result: p.result, checks: { ...p.checks }, work: { ...(p.work || {}) }, defects: (p.defects || []).map((d) => ({ ...d })), tol: p.tol == null ? DEFAULT_TOL : p.tol, note: p.note || '', by: by.name, byId: by.id, at, tailor: it.tailor, garmentType: it.garmentType };
      it.stage = p.result === 'pass' ? 'qc_passed' : 'qc_failed';
      o.history.push({ at, by: by.name, text: `فحص الجودة: ${p.result === 'pass' ? 'اجتاز' : 'رُفض'}` });
      break;
    }
    case 'order.deliver': {
      const o = st.orders[p.orderId];
      o.items.forEach((i) => (i.stage = 'delivered'));
      o.status = 'delivered'; o.deliveredAt = at; o.deliveredBy = by.name;
      o.credit = p.onCredit ? { reason: p.creditReason, amount: balanceOf(st, o) } : null;
      o.history.push({ at, by: by.name, text: p.onCredit ? `سُلِّم بالدين: ${p.creditReason}` : 'سُلِّم' });
      break;
    }
    case 'order.cancel': {
      const o = st.orders[p.orderId];
      if (p.refund > 0) st.payments[p.refundId] = { id: p.refundId, orderId: o.id, kind: 'refund', amount: p.refund, currency: 'YER', fx: 1, amountBase: p.refund, method: 'نقداً', at, by: by.name, voided: null, note: 'استرداد عند الإلغاء' };
      o.status = 'cancelled'; o.cancel = { at, by: by.name, reason: p.reason, refund: p.refund || 0 };
      o.history.push({ at, by: by.name, text: `أُلغي الطلب: ${p.reason}` });
      break;
    }
    case 'order.print': {
      st.prints = st.prints || {}; const n = Object.values(st.prints).filter((x) => x.orderId === p.orderId && x.kind === p.kind).length + 1;
      st.prints[p.id] = { id: p.id, orderId: p.orderId, kind: p.kind, n, at, by: by.name };
      st.orders[p.orderId].history.push({ at, by: by.name, text: `طُبعت نسخة ${PRINT_KINDS[p.kind]}${n > 1 ? ` (إعادة طباعة رقم ${n - 1})` : ''}` }); break;
    }
    case 'payment.add': st.payments[p.id] = { id: p.id, orderId: p.orderId, kind: p.kind, amount: p.amount, currency: p.currency, fx: p.fx || 1, amountBase: baseAmount(p), method: p.method, at, by: by.name, voided: null, note: p.note || '' }; break;
    case 'payment.void': { const pay = st.payments[p.paymentId]; pay.voided = { at, by: by.name, reason: p.reason }; st.orders[pay.orderId].history.push({ at, by: by.name, text: `إلغاء سند بقيد عكسي: ${p.reason}` }); break; }
    case 'expense.add': st.expenses[p.id] = { id: p.id, category: p.category, amount: p.amount, date: p.date, note: p.note || '', at, by: by.name }; break;
  }
  const oid = ev.type === 'order.create' ? p.id : ev.type === 'payment.void' ? st.payments[p.paymentId]?.orderId : p.orderId;
  if (ev.type !== 'order.print' && oid && st.orders[oid]) st.orders[oid].rev = (st.orders[oid].rev || 0) + 1; // الطباعة لا تُعدّ تعديلاً: لا تُبطل تعديلات الآخرين
  return st;
}

/* ============ إعادة البناء والتحقق الجماعي ============ */
export function replay(events) {
  const st = emptyState();
  for (const ev of events) { apply(st, ev); st.lastSeq = ev.seq ?? st.lastSeq; }
  return st;
}
// تطبيق عمليات معلّقة (دون إنترنت) فوق الحالة المؤكدة. تُعيد حالة جديدة ونتيجة لكل عملية.
export function applyPending(confirmed, pending, actor) {
  if (!pending.length) return { state: confirmed, results: [] }; // لا عمليات معلّقة: لا حاجة لنسخ كل الحالة (مكلف مع آلاف الأحداث)
  const st = structuredClone(confirmed);
  const results = [];
  for (const op of pending) {
    const ev = { ...op, user: { id: actor.id, name: actor.name } };
    const err = validate(st, ev, actor);
    if (err) results.push({ id: op.id, error: err });
    else { apply(st, ev); results.push({ id: op.id, ok: true }); }
  }
  return { state: st, results };
}
export function stableHash(st) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  const s = JSON.stringify(sort({ ...st, lastSeq: undefined }));
  let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16) + ':' + s.length;
}

/* ============ تقارير الجودة والإنتاج ============ */
export function qualityReport(st, from = '0000-00-00', to = '9999-99-99') {
  const qcs = Object.values(st.qc).filter((q) => dayOf(q.at) >= from && dayOf(q.at) <= to);
  const first = {};
  for (const q of qcs.sort((a, b) => a.at - b.at)) if (!first[q.itemId]) first[q.itemId] = q;
  const firstArr = Object.values(first);
  const firstPass = firstArr.filter((q) => q.result === 'pass').length;
  const byDefect = {}, byTailor = {};
  for (const q of qcs) {
    const t = (byTailor[q.tailor || 'غير محدد'] ||= { inspected: 0, passed: 0, defects: 0, firstTry: 0, firstTryPass: 0 });
    t.inspected++; if (q.result === 'pass') t.passed++;
    for (const d of q.defects) { byDefect[d.type] = (byDefect[d.type] || 0) + 1; t.defects++; }
    if (first[q.itemId] === q) { t.firstTry++; if (q.result === 'pass') t.firstTryPass++; }
  }
  const rework = Object.values(st.orders).flatMap((o) => o.items).reduce((a, i) => a + i.reworkCount, 0);
  return { inspections: qcs.length, items: firstArr.length, firstPassRate: firstArr.length ? Math.round((firstPass / firstArr.length) * 100) : null, rework, byDefect, byTailor };
}
export function financeSummary(st) {
  const live = Object.values(st.payments).filter((p) => !p.voided);
  const inn = r2(live.filter((p) => p.kind !== 'refund').reduce((a, p) => a + p.amountBase, 0));
  const refunds = r2(live.filter((p) => p.kind === 'refund').reduce((a, p) => a + p.amountBase, 0));
  const exp = r2(Object.values(st.expenses).reduce((a, e) => a + e.amount, 0));
  const open = Object.values(st.orders).filter((o) => o.status !== 'cancelled');
  const recv = r2(open.reduce((a, o) => a + Math.max(0, balanceOf(st, o)), 0));
  const cash = r2(inn - refunds - exp);
  return { received: inn, refunds, expenses: exp, cash, receivables: recv };
}
