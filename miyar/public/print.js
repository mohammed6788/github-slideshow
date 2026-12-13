// أوراق الطلب بحجم A6 أفقي (148×105 مم): نسخة العميل، نسخة الخياط، نسخة القص.
// المبدأ: كل ورقة بحجم ثابت. إن كثرت الثياب أو طالت الملاحظات تُقسَّم على ورقات تالية بدل أن يُقصّ النص أو يختفي.
// البيانات كلها من لقطة الطلب نفسها (المقاسات مثبّتة وقت الطلب)، فتغيير مقاسات العميل لاحقاً لا يغيّر ما يُطبع للطلب القديم.
import { GARMENTS, PRINT_KINDS, balanceOf, paidOf, dayOf } from '../shared/core.js';
import { h } from './ui.js';

export const SHOP_NAME = 'قمة الشياكة للخياطة الرجالية';
// نص الضمان/السياسة: يحدده المالك. يُترك فارغاً عمداً حتى لا يُطبع على ورقة العميل شرط لم يقرّه المحل.
export const POLICY_TEXT = '';
export const ITEMS_PER_CUSTOMER_SHEET = 3;
export const NOTES_ON_FIRST_SHEET = 120; // أحرف الملاحظات التي تتسع في الورقة الرئيسية
export const NOTES_PER_EXTRA_SHEET = 700;
const CUTTER_MEAS = 5; // «الطول والقياسات الأساسية» في ورقة القص

// أرقام لاتينية موحدة، وكسر عشري كامل: 8.5 تبقى 8.5 و8 تبقى 8
export const num = (v) => (v == null || v === '' || Number.isNaN(+v) ? '—' : String(Math.round(+v * 100) / 100));
export const money = (v) => Math.round(+v || 0).toLocaleString('en-US');
const chunk = (text, n) => { const out = []; let t = String(text || '').trim(); while (t.length > n) { let cut = t.lastIndexOf(' ', n); if (cut < n * 0.6) cut = n; out.push(t.slice(0, cut).trim()); t = t.slice(cut).trim(); } if (t) out.push(t); return out; };
const stampDate = (ts) => { const d = new Date(ts); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const cell = (label, value, cls = '') => h('div', { class: 'pc ' + cls }, h('small', null, label), h('b', null, value));

export const printedCount = (S, orderId, kind) => Object.values(S.prints || {}).filter((x) => x.orderId === orderId && x.kind === kind).length;

// ملاحظات الثوب نفسه (ملاحظته وآخر إصلاح). ملاحظات الطلب تُعالَج على مستوى الطلب لا الثوب حتى لا تتكرر على كل ورقة.
function itemNotesOf(it) {
  const out = [];
  if (it.note) out.push('ملاحظة الثوب: ' + it.note);
  const last = it.reworks && it.reworks.length ? it.reworks[it.reworks.length - 1] : null;
  if (last) out.push('آخر إصلاح: ' + last.note);
  return out.join(' | ');
}
// يقسّم النص: مقتطف يتسع في الورقة الرئيسية ثم أجزاء للأوراق التالية، دون فقد أي حرف
const splitNotes = (text) => { const t = String(text || '').trim(); if (t.length <= NOTES_ON_FIRST_SHEET) return [t]; const head = chunk(t, NOTES_ON_FIRST_SHEET)[0]; const rest = t.slice(head.length).trim(); return [head, ...chunk(rest, NOTES_PER_EXTRA_SHEET)]; };

function sheet(kind, ctx, pageNo, pageTotal, body, extra = {}) {
  const re = ctx.priorPrints > 0;
  return h('section', { class: `sheet-a6 kind-${kind}`, dir: 'rtl', 'data-kind': kind, 'data-page': String(pageNo) },
    h('header', { class: 'pr-head' }, h('b', { class: 'shop' }, SHOP_NAME), h('span', { class: 'pr-kind' }, 'نسخة ' + PRINT_KINDS[kind]), h('span', { class: 'pr-no' }, '#' + ctx.order.no)),
    h('div', { class: 'pr-body' }, ...[].concat(body)),
    h('footer', { class: 'pr-foot' }, h('span', null, `طُبعت بواسطة ${ctx.user.name} · ${stampDate(ctx.now)}`), re ? h('b', { class: 'reprint' }, `إعادة طباعة رقم ${ctx.priorPrints}`) : null, h('span', null, `ص ${pageNo}/${pageTotal}`)));
}

function customerSheets(ctx) {
  const { S, order: o } = ctx, c = S.customers[o.customerId] || { name: '—', phone: '' };
  const paid = paidOf(S, o), bal = balanceOf(S, o), n = o.items.length;
  const groups = []; for (let i = 0; i < n; i += ITEMS_PER_CUSTOMER_SHEET) groups.push(o.items.slice(i, i + ITEMS_PER_CUSTOMER_SHEET).map((it, j) => ({ it, no: i + j + 1 })));
  const longName = (c.name || '').length > 28;
  return groups.map((g, gi) => {
    const last = gi === groups.length - 1;
    return sheet('customer', ctx, gi + 1, groups.length, [
      h('div', { class: 'pr-row' }, h('div', { class: 'pc grow' + (longName ? ' longname' : '') }, h('small', null, 'العميل'), h('b', { class: 'name' }, c.name)), cell('الهاتف', c.phone || '—', 'ltr')),
      h('div', { class: 'pr-row' }, cell('تاريخ الطلب', dayOf(o.createdAt)), cell('موعد التسليم', o.dueDate), cell('عدد الثياب', String(n)), o.urgent ? h('div', { class: 'pc urgent' }, h('b', null, 'مستعجل جداً')) : null),
      h('table', { class: 'pr-items' }, h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'الثوب'), h('th', null, 'القماش واللون'))),
        h('tbody', null, g.map(({ it, no }) => h('tr', null, h('td', null, String(no)), h('td', null, it.garmentType), h('td', null, it.fabric + (it.color ? ' · ' + it.color : '')))))),
      !last ? h('p', { class: 'pr-more' }, 'تابع في الورقة التالية…') : null,
      last ? h('div', { class: 'pr-totals' }, cell('الإجمالي', money(o.total) + ' ر.ي'), cell('المدفوع', money(paid) + ' ر.ي'), bal > 0 ? h('div', { class: 'pc due' }, h('small', null, 'المتبقي'), h('b', null, money(bal) + ' ر.ي')) : cell('الحالة', 'مسدد بالكامل', 'paidfull')) : null,
      last && POLICY_TEXT ? h('p', { class: 'pr-policy' }, POLICY_TEXT) : null,
    ]);
  });
}

function garmentSheets(kind, ctx) {
  const { order: o } = ctx; const n = o.items.length; const cust = ctx.S.customers[o.customerId]?.name || '—';
  const orderParts = splitNotes(o.notes); // [مقتطف, ...أوراق تابعة]
  const perItem = o.items.map((it) => splitNotes(itemNotesOf(it)));
  const garmentPages = perItem.reduce((acc, parts) => acc + parts.length, 0);
  const orderNotesPage = garmentPages + 1; // أوراق ملاحظات الطلب الكاملة تأتي مرة واحدة بعد أوراق الثياب
  const out = [];
  o.items.forEach((it, idx) => {
    const g = GARMENTS[it.garmentType]; const parts = perItem[idx];
    const first = kind === 'tailor'
      ? [
        h('div', { class: 'pr-row' }, cell('العميل', cust, 'grow name'), cell('الثوب', `${idx + 1} من ${n}`), cell('التسليم', o.dueDate), o.urgent ? h('div', { class: 'pc urgent' }, h('b', null, 'مستعجل جداً')) : null),
        h('div', { class: 'pr-row' }, cell('النوع', it.garmentType), cell('القماش', it.fabric + (it.color ? ' · ' + it.color : ''), 'grow'), cell('الخياط', it.tailor || 'غير محدد')),
        h('div', { class: 'pr-row opts' }, g.groups.map((gr) => cell(gr.label, it.options[gr.key] || '—', 'grow'))),
        h('div', { class: 'pr-meas' }, g.meas.map((k) => h('div', { class: 'pm' }, h('small', null, k), h('b', null, num(it.measures[k]))))),
      ]
      : [
        h('div', { class: 'pr-row' }, cell('الكمية', `ثوب ${idx + 1} من ${n}`), cell('النوع', it.garmentType), cell('التسليم', o.dueDate), o.urgent ? h('div', { class: 'pc urgent' }, h('b', null, 'مستعجل جداً')) : null),
        h('div', { class: 'pr-row' }, cell('القماش', it.fabric, 'grow big'), cell('اللون', it.color || '—', 'grow big')),
        h('div', { class: 'pr-meas cut' }, g.meas.slice(0, CUTTER_MEAS).map((k) => h('div', { class: 'pm' }, h('small', null, k), h('b', null, num(it.measures[k]))))),
        h('div', { class: 'pr-row opts' }, g.groups.slice(0, 3).map((gr) => cell(gr.label, it.options[gr.key] || '—', 'grow'))),
      ];
    const orderLine = o.notes ? 'ملاحظات الطلب: ' + orderParts[0] + (orderParts.length > 1 ? ` … (الباقي في الورقة ${orderNotesPage})` : '') : '';
    const noteBox = [orderLine, parts[0] ? (orderLine ? ' | ' : '') + parts[0] : ''].join('');
    out.push((pageNo, pageTotal) => sheet(kind, ctx, pageNo, pageTotal, [...first, h('p', { class: 'pr-notes' }, h('small', null, 'ملاحظات'), noteBox || '—')]));
    for (let k = 1; k < parts.length; k++) out.push((pageNo, pageTotal) => sheet(kind, ctx, pageNo, pageTotal, [h('div', { class: 'pr-row' }, cell('العميل', cust, 'grow name'), cell('الثوب', `${idx + 1} من ${n}`)), h('p', { class: 'pr-notes full' }, h('small', null, `ملاحظات الثوب (تابع ${k})`), parts[k])]));
  });
  for (let k = 1; k < orderParts.length; k++) out.push((pageNo, pageTotal) => sheet(kind, ctx, pageNo, pageTotal, [h('div', { class: 'pr-row' }, cell('العميل', cust, 'grow name'), cell('الطلب', '#' + o.no)), h('p', { class: 'pr-notes full' }, h('small', null, `ملاحظات الطلب كاملة (تابع ${k} من ${orderParts.length - 1})`), orderParts[k])]));
  return out.map((build, i) => build(i + 1, out.length));
}

// ctx: { S: الحالة، order، user: المستخدم الحالي، now: وقت الطباعة }
export function buildSheets(S, o, kind, user, now = Date.now()) {
  const ctx = { S, order: o, user, now, priorPrints: printedCount(S, o.id, kind) };
  return kind === 'customer' ? customerSheets(ctx) : garmentSheets(kind, ctx);
}
