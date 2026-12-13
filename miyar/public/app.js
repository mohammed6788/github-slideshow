import * as C from '../shared/core.js';
import { h, put, fill, fmt, fdate, ftime, toast, sheet, field, chip } from './ui.js';
import { optIcon } from './icons.js';
import { buildSheets, printedCount } from './print.js';
import { Engine, HttpTransport } from './engine.js';

const { GARMENTS, STAGES, DEFECT_TYPES, SEVERITY, WORK_CHECKS, DEFAULT_TOL, EXPENSE_CATS, METHODS, CURRENCIES, FABRIC_FROM_CUSTOMER, can, dayOf, balanceOf, paidOf } = C;
// localStorage قد لا يتوفر (مثلاً داخل إطار معزول): لا نعتمد عليه
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
const T = window.__MIYAR_TRANSPORT__ || new HttpTransport();
const root = document.getElementById('app');
let E = null, me = null, route = location.hash || '#/home', serverMeta = { roles: {}, permLabels: C.PERMS };
const st = () => E.view;
const perm = (p) => can(me, p);
const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const today = () => dayOf(Date.now());
const EVT = { 'customer.create': 'إضافة عميل', 'customer.update': 'تعديل عميل', 'measure.add': 'تسجيل مقاسات', 'order.create': 'فتح طلب', 'order.update': 'تعديل طلب', 'item.amend': 'تعديل ثوب', 'item.stage': 'نقل مرحلة', 'qc.inspect': 'فحص جودة', 'order.deliver': 'تسليم', 'order.cancel': 'إلغاء طلب', 'payment.add': 'سند', 'payment.void': 'إلغاء سند', 'expense.add': 'مصروف', 'order.print': 'طباعة ورقة طلب' };
const STAGE_KIND = { received: '', cutting: 'info', sewing: 'info', ready_qc: 'warn', qc_failed: 'bad', qc_passed: 'ok', delivered: 'ok' };

/* ============ الإقلاع والجلسة ============ */
async function boot() {
  window.addEventListener('hashchange', () => { route = location.hash || '#/home'; render(); E && E.sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && E) E.sync(); });
  window.addEventListener('online', () => E && E.sync());
  setInterval(() => E && E.sync(), 20000);
  try { const r = await T.me(); await start(r.user, r); }
  catch (e) {
    if (e.offline) { const last = JSON.parse(LS.get('miyar.last') || 'null'); if (last) { await start(last, { perms: [] }, true); return; } }
    loginScreen();
  }
}
async function start(user, meta, offline = false) {
  me = user; if (meta.roles) serverMeta = { roles: meta.roles, permLabels: meta.permLabels };
  LS.set('miyar.last', JSON.stringify(user));
  E = new Engine(T, user, { onChange: schedule, onAuthLost: () => { toast('انتهت الجلسة. سجّل الدخول من جديد', 'bad'); E = null; me = null; loginScreen(); } });
  await E.init(); if (offline) E.online = false;
  if (!location.hash) location.hash = '#/home';
  render(); E.sync();
}
function loginScreen(msg = '') {
  fill(root, );
  const err = h('div', { class: 'err', role: 'alert' }, msg);
  const u = h('input', { id: 'lu', autocomplete: 'username', autocapitalize: 'none', required: true }), p = h('input', { id: 'lp', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn pri lg', type: 'submit' }, 'دخول');
  const form = h('form', { class: 'login', onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; err.textContent = '';
    try { const r = await T.login(u.value, p.value); const m = await T.me(); await start(m.user, m); }
    catch (x) { err.textContent = x.offline ? 'لا يوجد اتصال بالخادم' : x.message; btn.disabled = false; p.value = ''; p.focus(); }
  } },
  h('div', { class: 'logo' }, 'Meyar'), h('p', { class: 'sub' }, 'قمة الشياكة للخياطة الرجالية'),
  field('اسم المستخدم', u), field('كلمة المرور', p), err, btn,
  window.__MIYAR_DEMO__ ? h('div', { class: 'note demo' }, h('b', null, 'نسخة تجريبية ببيانات مصطنعة. كلمة المرور لكل المستخدمين: demo'), h('div', { class: 'demo-users' }, [['reception', 'الاستقبال'], ['cutter', 'القصّاص'], ['tailor', 'الخياطة'], ['qc', 'مفتش الجودة'], ['accountant', 'المحاسب'], ['owner', 'المالك']].map(([u, l]) => h('button', { type: 'button', class: 'btn sm', onclick: () => { document.getElementById('lu').value = u; document.getElementById('lp').value = 'demo'; } }, l))), h('small', null, 'هذا العرض لا يحمي شيئاً ولا يحفظ بعد تحديث الصفحة. الأمان الحقيقي في الخادم فقط.')) : h('p', { class: 'note' }, 'الدخول مسموح للمستخدمين المسجَّلين فقط.'));
  root.append(h('main', { class: 'login-wrap' }, form)); u.focus();
}
async function logout() {
  if (E.pending.length && !confirm(`يوجد ${E.pending.length} عملية لم تُرسل بعد. إن خرجت الآن ستضيع. هل تخرج؟`)) return;
  await T.logout(); await E.wipe(); LS.del('miyar.last'); E = null; me = null; loginScreen();
}

/* ============ الهيكل والتوجيه ============ */
let rt;
// تحديث الشاشة بعد المزامنة: لا يُعاد رسم صفحات الإدخال (طلب جديد، فحص جودة) ولا أثناء الكتابة،
// حتى لا يضيع ما أدخله المستخدم. شارة المزامنة فقط تتحدث.
const isForm = () => /^#\/(qc\/|orders\/new)/.test(route);
function schedule() {
  clearTimeout(rt);
  rt = setTimeout(() => {
    renderChrome();
    if (isForm()) return;
    const a = document.activeElement;
    if (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && a.closest('main')) { a.addEventListener('blur', () => schedule(), { once: true }); return; }
    render();
  }, 120);
}
const NAV = [
  ['#/home', 'الرئيسية', null, '⌂'], ['#/orders', 'الطلبات', null, '▤'], ['#/qc', 'الجودة', null, '✓'], ['#/customers', 'العملاء', 'customer.write|measure.write|order.create', '☺'],
  ['#/finance', 'المالية', 'payment.add|expense.add|report.view', '﷼'], ['#/reports', 'التقارير', 'report.view', '◔'], ['#/admin', 'الإدارة', 'admin.users|admin.backup', '⚙'],
];
const navAllowed = (n) => !n[2] || n[2].split('|').some(perm);
function renderChrome() {
  if (!E) return;
  const pending = E.pending.length, bad = E.rejected.length;
  const sync = document.getElementById('syncchip'); if (!sync) return;
  sync.className = 'syncchip ' + (!E.online ? 'off' : pending ? 'wait' : 'ok');
  sync.textContent = !E.online ? `دون اتصال${pending ? ' · ' + pending + ' معلّقة' : ''}` : E.syncing ? 'مزامنة…' : pending ? `${pending} للإرسال` : 'متزامن';
  if (bad) sync.textContent += ` · ⚠ ${bad}`;
}
function render() {
  if (!E) return;
  const main = h('main', { id: 'main', tabindex: '-1' });
  const nav = NAV.filter(navAllowed);
  const cur = '#/' + (route.split('/')[1] || 'home');
  const link = (n, cls) => h('a', { href: n[0], class: cls + (cur === n[0] ? ' on' : ''), 'aria-current': cur === n[0] ? 'page' : null }, h('span', { class: 'ic', 'aria-hidden': 'true' }, n[3]), h('span', null, n[1]));
  fill(root, 
    h('header', { class: 'top' }, h('div', { class: 'brand' }, 'Meyar', h('small', null, 'مِعيار · قمة الشياكة')),
      h('button', { id: 'syncchip', class: 'syncchip', onclick: syncSheet }, ''),
      h('button', { class: 'btn ghost sm', onclick: accountSheet }, me.name)),
    h('div', { class: 'layout' }, h('nav', { class: 'side', 'aria-label': 'التنقل' }, nav.map((n) => link(n, 'nl'))), main),
    h('nav', { class: 'bottom', 'aria-label': 'التنقل السفلي' }, nav.slice(0, 5).map((n) => link(n, 'bl'))),
  );
  renderChrome();
  const [, page = 'home', a, b] = route.split('/');
  try { const fn = { home: pHome, orders: pOrders, qc: pQc, customers: pCustomers, finance: pFinance, reports: pReports, admin: pAdmin }[page]; if (fn) fn(main, a, b); else put(main, h('p', null, 'الصفحة غير موجودة')); }
  catch (e) { console.error(e); put(main, h('p', { class: 'err' }, 'تعذّر عرض الصفحة: ' + e.message)); }
}
const go = (r) => { location.hash = r; };
const title = (t, ...actions) => h('div', { class: 'ptitle' }, h('h1', null, t), h('div', { class: 'acts' }, actions));
const empty = (t) => h('p', { class: 'empty' }, t);
const custName = (id) => st().customers[id]?.name || '—';
const itemLabel = (it) => `${it.garmentType} · ${it.fabric}${it.color ? ' ' + it.color : ''}`;
const isLate = (o) => o.status === 'open' && o.dueDate < today();
const orders = () => Object.values(st().orders).sort((a, b) => b.createdAt - a.createdAt);
async function submit(ops, okMsg) {
  const r = await E.submit(ops);
  if (r.error) { toast(r.error, 'bad'); return false; }
  if (okMsg) toast(okMsg + (E.online ? '' : ' (محفوظ محلياً وسيُرسل عند عودة الاتصال)')); return true;
}

/* ============ الرئيسية ============ */
function pHome(m) {
  const S = st(), os = orders().filter((o) => o.status === 'open');
  const items = os.flatMap((o) => o.items.map((i) => ({ o, i })));
  const cnt = (s) => items.filter((x) => x.i.stage === s).length;
  const tile = (n, l, to, kind = '') => h('a', { class: 'tile ' + kind, href: to }, h('b', null, fmt(n)), h('span', null, l));
  const late = os.filter(isLate), urgent = os.filter((o) => o.urgent);
  put(m, title('الرئيسية'),
    h('div', { class: 'tiles' }, tile(os.length, 'طلبات مفتوحة', '#/orders'), tile(cnt('ready_qc'), 'بانتظار فحص الجودة', '#/qc', cnt('ready_qc') ? 'warn' : ''), tile(cnt('qc_failed'), 'رُفضت وتحتاج إصلاحاً', '#/qc', cnt('qc_failed') ? 'bad' : ''), tile(late.length, 'متأخرة عن موعدها', '#/orders', late.length ? 'bad' : ''), tile(cnt('qc_passed'), 'جاهزة للتسليم', '#/orders', 'ok')),
    h('section', { class: 'card' }, h('h2', null, 'تحتاج متابعة'),
      !late.length && !urgent.length && !cnt('qc_failed') ? empty('لا شيء عاجل الآن') : h('ul', { class: 'list' },
        [...urgent.map((o) => [o, 'مستعجل جداً', 'bad']), ...late.map((o) => [o, `متأخر (موعده ${o.dueDate})`, 'bad'])].slice(0, 12).map(([o, t, k]) => h('li', null, h('a', { href: '#/orders/' + o.id }, `#${o.no} · ${custName(o.customerId)}`), chip(t, k))))),
    perm('report.view') || perm('payment.add') ? finTiles(S) : null);
}
function finTiles(S) {
  const f = C.financeSummary(S);
  return h('section', { class: 'card' }, h('h2', null, 'المال (بالريال اليمني)'), h('div', { class: 'tiles sm' },
    h('div', { class: 'tile' }, h('b', null, fmt(f.cash)), h('span', null, 'رصيد الصندوق (مقبوض − مصروف)')), h('div', { class: 'tile warn' }, h('b', null, fmt(f.receivables)), h('span', null, 'مستحق على العملاء')),
    h('div', { class: 'tile' }, h('b', null, fmt(f.expenses)), h('span', null, 'مصروفات مسجّلة'))),
    f.expenses === 0 ? h('p', { class: 'note warn' }, 'لا مصروفات مسجّلة. الرصيد أعلاه لا يعكس الواقع حتى تُدخل المصروفات.') : null);
}

/* ============ الطلبات ============ */
function pOrders(m, a) {
  if (a === 'new') return orderWizard(m);
  if (a) return orderDetail(m, a);
  let q = '', f = 'open';
  const out = h('div', { class: 'cards' });
  const draw = () => {
    const rows = orders().filter((o) => (f === 'all' || (f === 'late' ? isLate(o) : f === 'qc' ? o.status === 'open' && o.items.some((i) => ['ready_qc', 'qc_failed'].includes(i.stage)) : o.status === f)) && (!q || (o.no + ' ' + custName(o.customerId)).includes(q)));
    fill(out, ...(rows.length ? rows.slice(0, 80).map(orderCard) : [empty('لا طلبات مطابقة')]));
  };
  const search = h('input', { type: 'search', placeholder: 'بحث برقم الطلب أو اسم العميل', 'aria-label': 'بحث', oninput: (e) => { q = e.target.value.trim(); draw(); } });
  const sel = h('select', { 'aria-label': 'تصفية', onchange: (e) => { f = e.target.value; draw(); } }, [['open', 'المفتوحة'], ['late', 'المتأخرة'], ['qc', 'عند الجودة'], ['delivered', 'المسلَّمة'], ['cancelled', 'الملغاة'], ['all', 'الكل']].map(([v, l]) => h('option', { value: v }, l)));
  put(m, title('الطلبات', perm('order.create') && h('a', { class: 'btn pri', href: '#/orders/new' }, '+ طلب جديد')), h('div', { class: 'bar' }, search, sel), out); draw();
}
function orderCard(o) {
  const bal = balanceOf(st(), o);
  return h('a', { class: 'ocard', href: '#/orders/' + o.id },
    h('div', { class: 'r1' }, h('b', null, `#${o.no}`), h('span', null, custName(o.customerId)), o.urgent && o.status === 'open' ? chip('مستعجل جداً', 'bad') : null, isLate(o) ? chip('متأخر', 'bad') : null, o.status !== 'open' ? chip(o.status === 'delivered' ? 'سُلِّم' : 'ملغى', o.status === 'delivered' ? 'ok' : '') : null),
    h('div', { class: 'r2' }, o.items.map((i) => chip(`${i.garmentType.replace('ثوب ', '')}: ${STAGES[i.stage]}`, STAGE_KIND[i.stage]))),
    h('div', { class: 'r3' }, h('span', null, 'التسليم ' + o.dueDate), bal > 0 && o.status === 'open' ? h('span', { class: 'due' }, 'المتبقي ' + fmt(bal)) : null));
}

function orderDetail(m, id) {
  const S = st(), o = S.orders[id]; if (!o) return put(m, title('الطلب غير موجود'), h('a', { href: '#/orders' }, 'رجوع'));
  const bal = balanceOf(S, o), paid = paidOf(S, o), open = o.status === 'open';
  const allPassed = o.items.every((i) => i.stage === 'qc_passed');
  put(m, h('a', { class: 'back-link', href: '#/orders' }, '→ الطلبات'),
    title(`طلب #${o.no}`, perm('order.deliver') && open && allPassed && h('button', { class: 'btn pri', onclick: () => deliverSheet(o) }, 'تسليم'), perm('order.cancel') && open && h('button', { class: 'btn danger', onclick: () => cancelSheet(o) }, 'إلغاء الطلب')),
    h('section', { class: 'card' }, h('div', { class: 'kv' },
      h('div', null, h('span', null, 'العميل'), h('a', { href: '#/customers/' + o.customerId }, custName(o.customerId))), h('div', null, h('span', null, 'التسليم'), o.dueDate), h('div', null, h('span', null, 'الإجمالي'), fmt(o.total)),
      h('div', null, h('span', null, 'المدفوع'), fmt(paid)), h('div', null, h('span', null, 'المتبقي'), h('b', { class: bal > 0 ? 'due' : '' }, fmt(bal))), h('div', null, h('span', null, 'الحالة'), o.status === 'open' ? (isLate(o) ? 'مفتوح (متأخر)' : 'مفتوح') : o.status === 'delivered' ? 'سُلِّم ' + fdate(o.deliveredAt) : 'ملغى')),
      o.urgent ? chip('مستعجل جداً', 'bad') : null, o.credit ? h('p', { class: 'note warn' }, `سُلِّم بالدين (${fmt(o.credit.amount)}): ${o.credit.reason}`) : null, o.cancel ? h('p', { class: 'note warn' }, `سبب الإلغاء: ${o.cancel.reason}`) : null, o.notes ? h('p', null, o.notes) : null),
    printSection(o),
    ...o.items.map((it) => itemCard(o, it)),
    h('section', { class: 'card' }, h('div', { class: 'row-between' }, h('h2', null, 'المدفوعات'), perm('payment.add') && o.status !== 'cancelled' && h('button', { class: 'btn sm', onclick: () => paymentSheet(o) }, '+ سند')),
      paymentsOf(S, o).length ? h('ul', { class: 'list' }, paymentsOf(S, o).map((p) => h('li', { class: p.voided ? 'void' : '' }, h('span', null, `${p.kind === 'refund' ? 'استرداد' : p.kind === 'deposit' ? 'عربون' : 'دفعة'} · ${p.method} · ${fdate(p.at)} · ${p.by}`), h('b', null, `${p.kind === 'refund' ? '−' : ''}${fmt(p.amount)} ${CURRENCIES[p.currency]}${p.currency !== 'YER' ? ' (≈' + fmt(p.amountBase) + ' ر.ي)' : ''}`), p.voided ? chip('ملغى: ' + p.voided.reason, 'bad') : perm('payment.void') ? h('button', { class: 'btn ghost sm', onclick: () => voidSheet(p) }, 'إلغاء') : null))) : empty('لا مدفوعات')),
    h('section', { class: 'card' }, h('h2', null, 'سجل الطلب'), h('ol', { class: 'timeline' }, [...o.history].reverse().map((x) => h('li', null, h('span', null, ftime(x.at) + ' · ' + x.by), x.text)))));
}

/* ============ طباعة أوراق الطلب (A6 أفقي) ============ */
const PRINT_LABEL = { customer: 'نسخة العميل', tailor: 'نسخة الخياط', cutter: 'نسخة القص' };
function printSection(o) {
  if (!perm('order.print')) return null;
  const S = st(), kinds = ['customer', 'tailor', 'cutter'].filter((k) => k !== 'customer' || perm('order.create') || perm('payment.add'));
  const done = kinds.map((k) => [k, printedCount(S, o.id, k)]).filter(([, c]) => c > 0).map(([k, c]) => `${PRINT_LABEL[k].replace('نسخة ', '')} ×${c}`).join('، ');
  return h('section', { class: 'card' }, h('div', { class: 'row-between' }, h('h2', null, 'طباعة أوراق الطلب (A6 أفقي)'), done ? h('span', { class: 'note' }, 'طُبعت: ' + done) : null),
    h('div', { class: 'acts' }, kinds.map((k) => h('button', { class: 'btn sm', 'data-print': k, onclick: () => printPreview(o, k) }, PRINT_LABEL[k] + (printedCount(S, o.id, k) ? ' (إعادة)' : '')))));
}
function printPreview(o, kind) {
  sheet('معاينة A6: ' + PRINT_LABEL[kind], (b, close) => {
    const S = st(), prior = printedCount(S, o.id, kind), sheets = buildSheets(S, o, kind, me);
    const px = 148 * 96 / 25.4, scale = Math.min(1, (Math.min(innerWidth, 640) - 48) / px);
    const wrap = h('div', { class: 'a6-preview' }, sheets.map((sh) => { sh.style.transform = `scale(${scale})`; return h('div', { class: 'a6-frame', style: `width:${px * scale}px;height:${104.5 * 96 / 25.4 * scale}px` }, sh); }));
    put(b, prior ? h('p', { class: 'note warn' }, `هذه إعادة طباعة رقم ${prior}: ستظهر عليها عبارة «إعادة طباعة» ويُسجَّل من أعاد الطباعة ومتى. لا يُنشأ بذلك طلب ولا سند جديد.`) : null, wrap,
      h('p', { class: 'note' }, `${sheets.length} ورقة. الحجم 148×105 مم أفقي، أبيض وأسود. في نافذة الطباعة اختر المقياس 100% ودون «ملاءمة الصفحة».`),
      h('div', { class: 'acts' }, h('button', { class: 'btn pri lg', 'data-act': 'print', onclick: () => doPrint(o, kind, close) }, '🖨 طباعة'), h('button', { class: 'btn lg', 'data-act': 'pdf', onclick: () => doPrint(o, kind, close) }, 'حفظ PDF (A6)')));
  });
}
async function doPrint(o, kind, close) {
  const sheets = buildSheets(st(), o, kind, me); // تُبنى قبل التسجيل ليبقى عدّاد «إعادة الطباعة» صحيحاً
  const ok = await submit([{ id: uid('e'), type: 'order.print', payload: { id: uid('pr'), orderId: o.id, kind } }], 'سُجّلت الطباعة'); if (!ok) return;
  let root = document.getElementById('printroot'); if (!root) { root = h('div', { id: 'printroot' }); document.body.append(root); }
  fill(root, ...sheets); close && close();
  const clean = () => { root.replaceChildren(); window.removeEventListener('afterprint', clean); };
  window.addEventListener('afterprint', clean); window.print();
}

const paymentsOf = (S, o) => Object.values(S.payments).filter((p) => p.orderId === o.id).sort((a, b) => a.at - b.at);

function itemCard(o, it) {
  const S = st(), open = o.status === 'open';
  const g = GARMENTS[it.garmentType];
  const qcs = Object.values(S.qc).filter((q) => q.itemId === it.id).sort((a, b) => a.at - b.at);
  const act = [];
  if (open) {
    if (it.stage === 'received' && perm('stage.cut')) act.push(h('button', { class: 'btn sm pri', onclick: () => submit([{ id: uid('e'), type: 'item.stage', payload: { orderId: o.id, itemId: it.id, to: 'cutting' } }], 'سُجّل القص') }, 'تم القص'));
    if (['cutting', 'qc_failed'].includes(it.stage) && perm('stage.sew')) act.push(h('button', { class: 'btn sm pri', onclick: () => tailorSheet(o, it) }, it.stage === 'qc_failed' ? 'إعادة للإصلاح' : 'بدء الخياطة'));
    if (it.stage === 'sewing' && perm('stage.sew')) act.push(h('button', { class: 'btn sm pri', onclick: () => submit([{ id: uid('e'), type: 'item.stage', payload: { orderId: o.id, itemId: it.id, to: 'ready_qc' } }], 'أُرسل للفحص') }, 'إرسال للفحص'));
    if (it.stage === 'ready_qc' && perm('qc.approve')) act.push(h('a', { class: 'btn sm pri', href: `#/qc/${o.id}/${it.id}` }, 'فحص الجودة'));
    if (it.stage === 'received' && perm('order.edit')) act.push(h('button', { class: 'btn sm', onclick: () => amendSheet(o, it) }, 'تعديل'));
  }
  return h('section', { class: 'card item' },
    h('div', { class: 'row-between' }, h('h2', null, itemLabel(it)), chip(STAGES[it.stage], STAGE_KIND[it.stage])),
    h('div', { class: 'opts' }, g.groups.map((gr) => h('div', { class: 'opt' }, optIcon(it.options[gr.key], gr.key), h('small', null, gr.label), h('b', null, it.options[gr.key])))),
    h('details', null, h('summary', null, `المقاسات (إنش) · النسخة ${it.measureVersion} المثبّتة وقت الطلب`), h('div', { class: 'meas' }, g.meas.map((k) => h('div', null, h('span', null, k), h('b', null, it.measures[k]))))),
    it.reworks && it.reworks.length ? h('details', null, h('summary', null, `سجل الإصلاحات (${it.reworks.length})`), h('ul', { class: 'list' }, it.reworks.map((r) => h('li', null, h('span', null, `${ftime(r.at)} · ${r.by} · الخياط ${r.tailor}`), h('b', null, r.note))))) : null,
    it.tailor ? h('p', { class: 'sm' }, `الخياط: ${it.tailor}${it.reworkCount ? ' · إصلاحات: ' + it.reworkCount : ''}`) : null,
    it.amendments.length ? h('p', { class: 'sm warn' }, `عُدِّل ${it.amendments.length} مرة قبل القص: ${it.amendments.map((a) => a.reason).join('، ')}`) : null,
    qcs.length ? h('details', null, h('summary', null, `سجل الفحص (${qcs.length})`), h('ul', { class: 'list' }, qcs.map((q) => h('li', null, h('span', null, `${ftime(q.at)} · ${q.by}`), chip(q.result === 'pass' ? 'اجتاز' : 'رُفض', q.result === 'pass' ? 'ok' : 'bad'), q.defects.map((d) => chip(`${d.type} (${SEVERITY[d.severity]})${d.note ? ': ' + d.note : ''}`, d.severity === 'minor' ? '' : 'bad')))))) : null,
    act.length ? h('div', { class: 'acts' }, act) : null);
}

function tailorSheet(o, it) {
  const known = [...new Set(Object.values(st().orders).flatMap((x) => x.items.map((i) => i.tailor)).filter(Boolean))];
  const redo = it.stage === 'qc_failed', last = redo ? Object.values(st().qc).filter((q) => q.itemId === it.id).sort((a, b) => b.at - a.at)[0] : null;
  sheet(redo ? 'إعادة الثوب للإصلاح' : 'من يخيط هذا الثوب؟', (b, close) => {
    const inp = h('input', { list: 'tl', value: it.tailor || '', required: true }), dl = h('datalist', { id: 'tl' }, known.map((k) => h('option', { value: k })));
    const fix = h('textarea', { rows: 3, placeholder: 'ما الذي أُصلح؟ مثال: قُصّر الكم نصف إنش وأُعيد الكي', 'aria-label': 'ما تم إصلاحه' });
    put(b, last ? h('div', { class: 'qc-prev' }, h('b', null, 'سبب الرفض في الفحص السابق'), h('p', null, last.note || '—'), h('div', null, last.defects.map((d) => chip(`${d.type} (${SEVERITY[d.severity]})`, 'bad')))) : null,
      field('اسم الخياط', inp), dl, redo ? field('ما تم إصلاحه (مطلوب)', fix) : null,
      h('button', { class: 'btn pri lg', onclick: async () => { if (redo && fix.value.trim().length < 3) { toast('اكتب ما تم إصلاحه', 'bad'); return; } if (await submit([{ id: uid('e'), type: 'item.stage', payload: { orderId: o.id, itemId: it.id, to: 'sewing', tailor: inp.value, fixNote: redo ? fix.value.trim() : undefined } }], redo ? 'أُعيد للخياطة' : 'بدأت الخياطة')) close(); } }, 'حفظ'));
  });
}
function amendSheet(o, it) {
  const g = GARMENTS[it.garmentType]; const opts = { ...it.options };
  sheet('تعديل الثوب قبل القص', (b, close) => {
    const reason = h('input', { placeholder: 'سبب التعديل (مطلوب)' });
    put(b, ...optionGroups(g, opts), field('السبب', reason), h('button', { class: 'btn pri lg', onclick: async () => { if (await submit([{ id: uid('e'), type: 'item.amend', payload: { expectRev: o.rev, orderId: o.id, itemId: it.id, options: opts, reason: reason.value } }], 'عُدِّل الثوب')) close(); } }, 'حفظ التعديل'));
  });
}
function deliverSheet(o) {
  const bal = balanceOf(st(), o);
  sheet('تسليم الطلب', (b, close) => {
    const reason = h('input', { placeholder: 'سبب التسليم بالدين' }); const ck = h('input', { type: 'checkbox' });
    put(b, h('p', null, `جميع الأثواب اجتازت فحص الجودة. المتبقي على العميل: ${fmt(bal)} ر.ي.`),
      bal > 0 ? h('div', null, h('label', { class: 'ck' }, ck, 'تسليم بالدين (يبقى المتبقي ذمّة على العميل)'), field('السبب', reason)) : null,
      h('button', { class: 'btn pri lg', onclick: async () => { const p = { orderId: o.id, expectRev: o.rev }; if (bal > 0) { if (!ck.checked) { toast('أكّد التسليم بالدين أو سدّد المتبقي أولاً', 'bad'); return; } p.onCredit = true; p.creditReason = reason.value; } if (await submit([{ id: uid('e'), type: 'order.deliver', payload: p }], 'سُلِّم الطلب')) close(); } }, 'تأكيد التسليم'));
  });
}
function cancelSheet(o) {
  const paid = paidOf(st(), o);
  sheet('إلغاء الطلب', (b, close) => {
    const reason = h('input', { placeholder: 'سبب الإلغاء (مطلوب)' }); const ref = h('input', { type: 'number', min: 0, max: paid, value: 0, inputmode: 'decimal' });
    put(b, h('p', { class: 'warn' }, 'الإلغاء لا يحذف شيئاً: يبقى الطلب وسجلّه، ويُسجَّل السبب.'), field('السبب', reason), paid > 0 ? field(`مبلغ يُسترد للعميل (المدفوع ${fmt(paid)})`, ref) : null,
      h('button', { class: 'btn danger lg', onclick: async () => { const r = +ref.value || 0; if (await submit([{ id: uid('e'), type: 'order.cancel', payload: { expectRev: o.rev, orderId: o.id, reason: reason.value, refund: r, refundId: r > 0 ? uid('p') : undefined } }], 'أُلغي الطلب')) close(); } }, 'تأكيد الإلغاء'));
  });
}
function paymentSheet(o) {
  const bal = balanceOf(st(), o);
  sheet('سند جديد', (b, close) => {
    const amt = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: bal > 0 ? bal : '' }), cur = h('select', null, Object.entries(CURRENCIES).map(([k, v]) => h('option', { value: k }, v))), fx = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', placeholder: 'سعر الصرف' });
    const kind = h('select', null, [['payment', 'دفعة'], ['refund', 'استرداد']].map(([k, v]) => h('option', { value: k }, v))), meth = h('select', null, METHODS.map((x) => h('option', null, x)));
    const fxf = field('سعر الصرف إلى الريال اليمني', fx); fxf.hidden = true; cur.onchange = () => (fxf.hidden = cur.value === 'YER');
    const pid = uid('p'); // المعرّف ثابت لهذا الحوار: الضغط مرتين لا يسجّل سنداً ثانياً
    put(b, h('p', null, `المتبقي على الطلب: ${fmt(bal)} ر.ي`), field('النوع', kind), field('المبلغ', amt), field('العملة', cur), fxf, field('طريقة الدفع', meth),
      h('button', { class: 'btn pri lg', onclick: async (e) => { e.target.disabled = true; const p = { id: pid, orderId: o.id, kind: kind.value, amount: +amt.value, currency: cur.value, method: meth.value }; if (cur.value !== 'YER') p.fx = +fx.value; if (await submit([{ id: uid('e'), type: 'payment.add', payload: p }], 'سُجّل السند')) close(); else e.target.disabled = false; } }, 'تسجيل'));
  });
}
function voidSheet(p) {
  sheet('إلغاء سند بقيد عكسي', (b, close) => { const r = h('input', { placeholder: 'السبب (مطلوب)' }); put(b, h('p', null, 'لا يُحذف السند: يُعلَّم ملغى مع سببك واسمك.'), field('السبب', r), h('button', { class: 'btn danger lg', onclick: async () => { if (await submit([{ id: uid('e'), type: 'payment.void', payload: { paymentId: p.id, reason: r.value } }], 'أُلغي السند')) close(); } }, 'إلغاء السند')); });
}

/* ============ خيارات التفصيل والمقاسات ============ */
function optionGroups(g, opts, onPick) {
  return g.groups.map((gr) => h('fieldset', { class: 'grp' }, h('legend', null, gr.label), h('div', { class: 'tiles-opt' }, gr.options.map((name) => {
    const id = uid('r');
    return h('label', { class: 'optile' + (opts[gr.key] === name ? ' on' : '') }, h('input', { type: 'radio', name: gr.key + id.slice(0, 4), checked: opts[gr.key] === name, onchange: (e) => { opts[gr.key] = name; e.target.closest('.tiles-opt').querySelectorAll('.optile').forEach((l) => l.classList.remove('on')); e.target.closest('.optile').classList.add('on'); onPick && onPick(); } }), optIcon(name, gr.key), h('span', { class: 'nm' }, name), h('i', { class: 'tick', 'aria-hidden': 'true' }, '✓'));
  }))));
}
let lastFocus = null;
function measureInputs(g, vals, prev) {
  const box = h('div', { class: 'meas-in' });
  for (const k of g.meas) {
    const inp = h('input', { type: 'number', step: '0.25', min: '0', max: String(C.MAX_MEAS), inputmode: 'decimal', value: vals[k] ?? '', 'aria-label': k });
    const note = h('small', { class: 'warn' }), was = prev && prev[k] != null ? h('small', { class: 'was' }, `المحفوظ ${prev[k]}`) : null;
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); vals[k] = Number.isFinite(v) ? v : undefined; const p = prev && prev[k]; const dd = p != null && v ? Math.round((v - p) * 100) / 100 : null; note.textContent = p && v && Math.abs(v - p) / p > 0.12 ? `كان ${p}. تأكد من القياس` : (dd ? `الفرق عن المحفوظ ${dd > 0 ? '+' : ''}${dd}` : ''); note.className = p && v && Math.abs(v - p) / p > 0.12 ? 'warn' : 'note'; });
    inp.addEventListener('focus', () => (lastFocus = inp));
    box.append(h('label', { class: 'mi' }, h('span', null, k), inp, was, note));
  }
  const frac = h('div', { class: 'frac', 'aria-label': 'كسور الإنش' }, [['¼', 0.25], ['½', 0.5], ['¾', 0.75], ['0', 0]].map(([t, f]) => h('button', { type: 'button', class: 'btn sm', onclick: () => { if (!lastFocus || !box.contains(lastFocus)) return; const v = parseFloat(lastFocus.value) || 0; lastFocus.value = Math.floor(v) + f; lastFocus.dispatchEvent(new Event('input')); } }, t)));
  return h('div', null, frac, box);
}
const latestMeasure = (S, cid, gt) => Object.values(S.measures).filter((x) => x.customerId === cid && x.garmentType === gt).sort((a, b) => b.version - a.version)[0];

/* ============ طلب جديد ============ */
const arDate = (iso) => { try { const [y, mo, dd] = String(iso).split('-').map(Number); if (!y) return '—'; return new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, dd))); } catch { return String(iso); } };
function orderWizard(m) {
  const S = st();
  const d = { customerId: '', newCustomer: { name: '', phone: '' }, items: [], total: '', deposit: '', depMethod: 'نقداً', due: dayOf(Date.now() + 5 * 864e5), urgent: false, notes: '' };
  const itemsBox = h('div'), cs = h('div');
  const blank = () => ({ garmentType: 'ثوب سعودي', fabric: '', color: '', fromCust: false, options: {}, mode: 'saved', vals: {} });
  const customerPart = () => {
    const sel = h('select', { onchange: (e) => { d.customerId = e.target.value; drawItems(); drawCust(); } }, h('option', { value: '' }, '— اختر عميلاً —'), h('option', { value: '__new' }, '+ عميل جديد'), Object.values(S.customers).sort((a, b) => a.name.localeCompare(b.name, 'ar')).map((c) => h('option', { value: c.id }, `${c.name}${c.phone ? ' · ' + c.phone : ''}`)));
    sel.value = d.customerId; return sel;
  };
  const drawCust = () => { fill(cs, field('العميل', customerPart()), d.customerId === '__new' ? h('div', { class: 'two' }, field('الاسم', h('input', { value: d.newCustomer.name, oninput: (e) => (d.newCustomer.name = e.target.value) })), field('الهاتف', h('input', { type: 'tel', inputmode: 'tel', value: d.newCustomer.phone, oninput: (e) => (d.newCustomer.phone = e.target.value) }))) : null); };
  const drawItems = () => fill(itemsBox, ...d.items.map(itemForm), h('button', { type: 'button', class: 'btn', onclick: () => { d.items.push(blank()); drawItems(); } }, '+ ثوب آخر في نفس الطلب'));
  function itemForm(it, idx) {
    const g = GARMENTS[it.garmentType]; g.groups.forEach((gr) => { if (!gr.options.includes(it.options[gr.key])) it.options[gr.key] = undefined; });
    const prev = d.customerId && d.customerId !== '__new' ? latestMeasure(S, d.customerId, it.garmentType) : null;
    const typeSel = h('select', { onchange: (e) => { it.garmentType = e.target.value; it.options = {}; it.vals = {}; drawItems(); } }, Object.keys(GARMENTS).map((k) => h('option', { selected: k === it.garmentType }, k)));
    const fabrics = [...new Set(Object.values(S.orders).flatMap((o) => o.items.map((i) => i.fabric)).filter((f) => f !== FABRIC_FROM_CUSTOMER))];
    const mode = h('select', { onchange: (e) => { it.mode = e.target.value; drawItems(); } }, prev ? h('option', { value: 'saved', selected: it.mode === 'saved' }, `المقاسات المحفوظة (نسخة ${prev.version} · ${fdate(prev.at)})`) : null, h('option', { value: 'new', selected: it.mode === 'new' || !prev }, 'مقاسات جديدة'));
    if (!prev) it.mode = 'new';
    return h('section', { class: 'card item' }, h('div', { class: 'row-between' }, h('h2', null, `الثوب ${idx + 1}`), d.items.length > 1 ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { d.items.splice(idx, 1); drawItems(); } }, 'حذف') : null),
      field('النوع', typeSel),
      h('div', { class: 'two' }, field('القماش', h('input', { list: 'fabs', value: it.fabric, disabled: it.fromCust, oninput: (e) => (it.fabric = e.target.value) })), field('اللون', h('input', { value: it.color, disabled: it.fromCust, oninput: (e) => (it.color = e.target.value) }))),
      h('datalist', { id: 'fabs' }, fabrics.map((f) => h('option', { value: f }))),
      h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: it.fromCust, onchange: (e) => { it.fromCust = e.target.checked; if (it.fromCust) { it.fabric = FABRIC_FROM_CUSTOMER; it.color = ''; } else it.fabric = ''; drawItems(); } }), 'القماش من العميل'),
      ...optionGroups(g, it.options), field('المقاسات', mode), it.mode === 'new' ? measureInputs(g, it.vals, prev?.values) : h('div', { class: 'meas' }, g.meas.map((k) => h('div', null, h('span', null, k), h('b', null, prev.values[k])))));
  }
  d.items.push(blank()); drawCust(); drawItems();
  const num = (k, extra) => h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: d[k], oninput: (e) => (d[k] = e.target.value), ...extra });
  const orderId = uid('o'), depId = uid('p'); const dueTxt = h('small', { class: 'note' }, arDate(d.due));
  const saveBtn = h('button', { class: 'btn pri lg', onclick: async () => {
    saveBtn.disabled = true; const ops = [];
    let cid = d.customerId; if (!cid) { toast('اختر العميل', 'bad'); saveBtn.disabled = false; return; }
    if (cid === '__new') { cid = uid('c'); ops.push({ id: uid('e'), type: 'customer.create', payload: { id: cid, name: d.newCustomer.name, phone: d.newCustomer.phone || undefined } }); }
    const items = [];
    for (const it of d.items) {
      let msid;
      if (it.mode === 'saved') msid = latestMeasure(S, cid, it.garmentType)?.id;
      else { msid = uid('m'); ops.push({ id: uid('e'), type: 'measure.add', payload: { id: msid, customerId: cid, garmentType: it.garmentType, values: { ...it.vals } } }); }
      const missing = GARMENTS[it.garmentType].groups.find((gr) => !it.options[gr.key]); if (missing) { toast(`اختر «${missing.label}»`, 'bad'); saveBtn.disabled = false; return; }
      items.push({ id: uid('i'), garmentType: it.garmentType, fabric: it.fabric, color: it.color, options: { ...it.options }, measureSetId: msid });
    }
    const dep = +d.deposit || 0;
    ops.push({ id: uid('e'), type: 'order.create', payload: { id: orderId, customerId: cid, dueDate: d.due, urgent: d.urgent, notes: d.notes, total: +d.total, deposit: dep || undefined, depositId: dep ? depId : undefined, depositMethod: d.depMethod, items } });
    if (await submit(ops, 'حُفظ الطلب')) go('#/orders/' + orderId); else saveBtn.disabled = false;
  } }, 'حفظ الطلب');
  const summ = h('section', { class: 'card sticky', 'aria-live': 'polite' });
  const drawSum = () => { const tt = +d.total || 0, dp = +d.deposit || 0, c = d.customerId && d.customerId !== '__new' ? S.customers[d.customerId] : null;
    fill(summ, h('h2', null, 'ملخص الطلب'), h('div', { class: 'kv' }, h('div', null, h('span', null, 'العميل'), h('b', null, c ? c.name : d.customerId === '__new' ? d.newCustomer.name || 'جديد' : '—')), h('div', null, h('span', null, 'الأثواب'), h('b', null, String(d.items.length))),
      h('div', null, h('span', null, 'الإجمالي'), h('b', null, fmt(tt))), h('div', null, h('span', null, 'العربون'), h('b', null, fmt(dp))), h('div', null, h('span', null, 'المتبقي'), h('b', { class: dp > tt ? 'warn' : '' }, fmt(Math.max(0, tt - dp)))),
      h('div', null, h('span', null, 'التسليم'), h('b', null, arDate(d.due)))), dp > tt && tt > 0 ? h('p', { class: 'warn' }, 'العربون أكبر من الإجمالي') : null); };
  m.addEventListener('input', drawSum); m.addEventListener('change', drawSum); drawSum();
  put(m, h('a', { class: 'back-link', href: '#/orders' }, '→ الطلبات'), title('طلب جديد'), h('div', { class: 'wiz-2' }, h('div', null, h('section', { class: 'card' }, cs), itemsBox,
    h('section', { class: 'card' }, h('h2', null, 'السعر والتسليم'), h('div', { class: 'two' }, field('الإجمالي (ر.ي)', num('total')), field('العربون (ر.ي)', num('deposit'))),
      h('div', { class: 'two' }, field('طريقة دفع العربون', h('select', { onchange: (e) => (d.depMethod = e.target.value) }, METHODS.map((x) => h('option', null, x)))), field('موعد التسليم', h('div', null, h('input', { type: 'date', min: today(), value: d.due, onchange: (e) => { d.due = e.target.value; dueTxt.textContent = arDate(d.due); } }), dueTxt))),
      h('label', { class: 'ck' }, h('input', { type: 'checkbox', onchange: (e) => (d.urgent = e.target.checked) }), 'مستعجل جداً'), field('ملاحظات', h('input', { oninput: (e) => (d.notes = e.target.value) }))), saveBtn), summ));
}

/* ============ فحص الجودة ============ */
function pQc(m, oid, iid) {
  if (oid && iid) return qcForm(m, oid, iid);
  const S = st(), rows = orders().filter((o) => o.status === 'open').flatMap((o) => o.items.filter((i) => ['ready_qc', 'qc_failed'].includes(i.stage)).map((i) => ({ o, i })));
  const mk = ({ o, i }) => h('li', null, h('a', { href: perm('qc.approve') && i.stage === 'ready_qc' ? `#/qc/${o.id}/${i.id}` : '#/orders/' + o.id }, `#${o.no} · ${custName(o.customerId)} · ${itemLabel(i)}`), chip(STAGES[i.stage], STAGE_KIND[i.stage]), i.tailor ? h('small', null, i.tailor) : null);
  const waiting = rows.filter((x) => x.i.stage === 'ready_qc'), failed = rows.filter((x) => x.i.stage === 'qc_failed');
  put(m, title('الجودة'), !perm('qc.approve') ? h('p', { class: 'note' }, 'اعتماد الجودة مقصور على مفتشي الجودة. يمكنك رؤية الطابور فقط.') : null,
    h('section', { class: 'card' }, h('h2', null, `بانتظار الفحص (${waiting.length})`), waiting.length ? h('ul', { class: 'list' }, waiting.map(mk)) : empty('لا أثواب بانتظار الفحص')),
    h('section', { class: 'card' }, h('h2', null, `رُفضت وتحتاج إصلاحاً (${failed.length})`), failed.length ? h('ul', { class: 'list' }, failed.map(mk)) : empty('لا شيء')));
}
function qcForm(m, oid, iid) {
  const S = st(), o = S.orders[oid], it = o?.items.find((i) => i.id === iid);
  if (!it) return put(m, title('الثوب غير موجود'));
  const g = GARMENTS[it.garmentType]; const actual = {}, work = {}, defects = []; let tol = DEFAULT_TOL;
  if (!perm('qc.approve')) return put(m, title('فحص الجودة'), h('p', { class: 'err' }, 'لا تملك صلاحية اعتماد الجودة'));
  const self = it.readyBy === me.id;
  const prevQcs = Object.values(S.qc).filter((q) => q.itemId === it.id).sort((a, b) => a.at - b.at), lastFail = [...prevQcs].reverse().find((q) => q.result === 'fail');
  const sum = h('div', { class: 'qc-sum', role: 'status', 'aria-live': 'polite' }), grid = h('div', { class: 'mgrid' }), blockers = h('div', { class: 'blockers' }), defBox = h('div'), actions = h('div', { class: 'qc-actions' });
  const reason = h('textarea', { rows: 3, placeholder: 'اكتب سبب الرفض بوضوح ليعرف الخياط ما يُصلحه', 'aria-label': 'سبب الرفض' });
  const noteIn = h('input', { placeholder: 'ملاحظة عامة (اختياري)' });
  const cells = {};
  const diffOf = (k) => (actual[k] == null ? null : Math.round((actual[k] - it.measures[k]) * 100) / 100);
  const state = (k) => { const d = diffOf(k); return d == null ? 'none' : Math.abs(d) <= tol + 1e-9 ? 'ok' : 'bad'; };
  const sgn = (d) => (d > 0 ? '+' : '') + d;
  const paint = (k) => {
    const c = cells[k], d = diffOf(k), st8 = state(k);
    c.box.className = 'mcell ' + st8;
    fill(c.status, st8 === 'none' ? h('span', { class: 'pill' }, 'لم يُفحص بعد')
      : st8 === 'ok' ? h('span', { class: 'pill ok' }, '✓ ضمن التحمل', h('b', null, ` الفرق ${sgn(d)}`))
        : h('span', { class: 'pill bad' }, '✗ خارج التحمل', h('b', null, ` ${d > 0 ? 'أكبر' : 'أصغر'} من المطلوب بمقدار ${Math.abs(d)} إنش (المسموح ±${tol})`)));
    c.diff.textContent = d == null ? '—' : sgn(d); c.diff.className = 'dv ' + st8;
  };
  const redraw = () => {
    g.meas.forEach(paint);
    const done = g.meas.filter((k) => actual[k] > 0), bad = g.meas.filter((k) => state(k) === 'bad'), miss = g.meas.filter((k) => !(actual[k] > 0));
    const allWork = WORK_CHECKS.every((w) => work[w] === true), severe = defects.some((d) => d.severity !== 'minor');
    const canPass = !self && !bad.length && !miss.length && allWork && !severe;
    const canFail = !self && !miss.length && (defects.length > 0 || bad.length > 0) && reason.value.trim().length >= 3;
    fill(sum, h('div', { class: 'qs' }, h('b', null, `${done.length} من ${g.meas.length}`), h('span', null, 'قياساً فُحص')), h('div', { class: 'qs ' + (bad.length ? 'bad' : '') }, h('b', null, String(bad.length)), h('span', null, 'خارج التحمل')),
      h('div', { class: 'qs' }, h('b', null, `±${tol}`), h('span', null, 'حد التحمل (إنش)')));
    const why = [];
    if (self) why.push('أنت من أرسل هذا الثوب للفحص، ولا يجوز أن تفحصه بنفسك');
    if (miss.length) why.push(`لم تُسجَّل قياسات: ${miss.join('، ')}`);
    if (bad.length) why.push(`قياسات خارج التحمل: ${bad.map((k) => `${k} (${sgn(diffOf(k))})`).join('، ')}`);
    const nw = WORK_CHECKS.filter((w) => work[w] !== true); if (nw.length) why.push(`بنود لم تُفحص: ${nw.join('، ')}`);
    if (severe) why.push('يوجد عيب كبير أو حرج مسجّل');
    fill(blockers, why.length ? h('div', { class: 'bl-box bad' }, h('b', null, 'لا يمكن الاعتماد الآن، السبب:'), h('ul', null, why.map((x) => h('li', null, x)))) : h('div', { class: 'bl-box ok' }, h('b', null, '✓ كل الشروط متحققة. يمكنك الاعتماد.')));
    fill(actions, h('button', { class: 'btn ok lg', disabled: !canPass, onclick: () => send('pass') }, '✓ اعتماد: اجتاز الفحص'),
      h('button', { class: 'btn danger lg', disabled: !canFail, onclick: () => send('fail') }, '✗ رفض: يحتاج إصلاحاً'),
      !canFail && !self && !miss.length && (defects.length || bad.length) ? h('p', { class: 'note' }, 'لرفض الثوب اكتب سبب الرفض أدناه') : null);
  };
  for (const k of g.meas) {
    const inp = h('input', { type: 'number', step: '0.25', min: '0', inputmode: 'decimal', 'aria-label': 'الفعلي ' + k, class: 'mbig' });
    inp.addEventListener('focus', () => (lastFocus = inp));
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); actual[k] = Number.isFinite(v) ? v : undefined; redraw(); });
    const status = h('div', { class: 'mstat' }), diff = h('span', { class: 'dv' });
    const box = h('div', { class: 'mcell none' }, h('div', { class: 'mname' }, k), h('div', { class: 'mrow' }, h('div', { class: 'mreq' }, h('small', null, 'المطلوب'), h('b', null, String(it.measures[k]))), h('label', { class: 'mact' }, h('small', null, 'الفعلي'), inp), h('div', { class: 'mdiff' }, h('small', null, 'الفرق'), diff)), status);
    cells[k] = { box, status, diff }; grid.append(box);
  }
  const frac = h('div', { class: 'frac' }, [['¼', 0.25], ['½', 0.5], ['¾', 0.75], ['0', 0]].map(([t, f]) => h('button', { type: 'button', class: 'btn sm', onclick: () => { if (!lastFocus || !grid.contains(lastFocus)) return; const v = parseFloat(lastFocus.value) || 0; lastFocus.value = Math.floor(v) + f; lastFocus.dispatchEvent(new Event('input')); } }, t)), h('span', { class: 'note' }, 'اضغط الحقل ثم الكسر'));
  const drawDef = () => {
    const type = h('select', null, DEFECT_TYPES.map((x) => h('option', null, x))), sev = h('select', null, Object.entries(SEVERITY).map(([k, v]) => h('option', { value: k }, v))), note = h('input', { placeholder: 'ملاحظة' });
    fill(defBox, h('ul', { class: 'list' }, defects.map((d, i) => h('li', null, chip(`${d.type} (${SEVERITY[d.severity]})`, d.severity === 'minor' ? '' : 'bad'), d.note || '', h('button', { class: 'btn ghost sm', onclick: () => { defects.splice(i, 1); drawDef(); redraw(); } }, 'حذف')))), h('div', { class: 'three' }, type, sev, note), h('button', { class: 'btn sm', onclick: () => { defects.push({ type: type.value, severity: sev.value, note: note.value || undefined }); drawDef(); redraw(); } }, '+ تسجيل عيب'));
  };
  reason.addEventListener('input', redraw);
  async function send(result) {
    const bad = g.meas.filter((k) => state(k) === 'bad'); const ds = defects.map((d) => ({ ...d }));
    if (result === 'fail' && bad.length && !ds.some((d) => d.type === 'مقاس خارج التحمل')) ds.push({ type: 'مقاس خارج التحمل', severity: 'major', note: bad.map((k) => `${k}: مطلوب ${it.measures[k]} فعلي ${actual[k]}`).join('، ') });
    const note = result === 'fail' ? reason.value.trim() + (noteIn.value ? ' | ' + noteIn.value : '') : noteIn.value || undefined;
    const ok = await submit([{ id: uid('e'), type: 'qc.inspect', payload: { id: uid('q'), orderId: oid, itemId: iid, result, tol, checks: actual, work, defects: ds, note } }], result === 'pass' ? 'اعتُمد الثوب' : 'رُفض الثوب وأُعيد للإصلاح');
    if (ok) go('#/qc');
  }
  put(m, h('a', { class: 'back-link', href: '#/qc' }, '→ الجودة'), title('فحص الجودة', it.reworkCount ? chip(`إعادة فحص بعد الإصلاح رقم ${it.reworkCount}`, 'warn') : null),
    h('section', { class: 'card' }, h('h2', null, `#${o.no} · ${custName(o.customerId)}`), h('p', null, itemLabel(it) + (it.tailor ? ' · الخياط: ' + it.tailor : '')),
      h('div', { class: 'opts' }, g.groups.map((gr) => h('div', { class: 'opt' }, optIcon(it.options[gr.key], gr.key), h('small', null, gr.label), h('b', null, it.options[gr.key]))))),
    lastFail ? h('section', { class: 'card qc-prev' }, h('h2', null, 'ما رُفض في الفحص السابق وما أُصلح'), h('p', null, h('b', null, 'سبب الرفض: '), `${lastFail.note || '—'} (${lastFail.by}، ${ftime(lastFail.at)})`),
      h('div', null, lastFail.defects.map((d) => chip(`${d.type} (${SEVERITY[d.severity]})`, 'bad'))),
      it.reworks && it.reworks.length ? h('p', null, h('b', null, 'ما أُصلح: '), it.reworks[it.reworks.length - 1].note, h('small', { class: 'note' }, ` (${it.reworks[it.reworks.length - 1].by}، الخياط ${it.reworks[it.reworks.length - 1].tailor})`)) : null,
      h('p', { class: 'note' }, 'تحقق من أن الإصلاح تم فعلاً ثم قِس كل شيء من جديد.')) : null,
    h('section', { class: 'card' }, h('div', { class: 'row-between' }, h('h2', null, 'المقاسات: المطلوب والفعلي والفرق (إنش)'), field('حد التحمل', h('select', { onchange: (e) => { tol = +e.target.value; redraw(); } }, [[0.25, '±¼ إنش'], [0.5, '±½ إنش']].map(([v, l]) => h('option', { value: v, selected: v === tol }, l))))), sum, frac, grid),
    h('section', { class: 'card' }, h('h2', null, 'بنود الجودة'), WORK_CHECKS.map((w) => h('label', { class: 'ck big' }, h('input', { type: 'checkbox', onchange: (e) => { work[w] = e.target.checked; redraw(); } }), w))),
    h('section', { class: 'card' }, h('h2', null, 'العيوب'), defBox, field('سبب الرفض (مطلوب عند الرفض)', reason), field('ملاحظة عامة', noteIn)), blockers, actions); drawDef(); redraw();
}

function pCustomers(m, id) {
  if (id) return customerDetail(m, id);
  let q = ''; const out = h('ul', { class: 'list big' });
  const draw = () => { const S = st(); const rows = Object.values(S.customers).filter((c) => !q || (c.name + c.phone).includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'ar')); fill(out, ...(rows.length ? rows.slice(0, 100).map((c) => h('li', null, h('a', { href: '#/customers/' + c.id }, c.name), h('small', null, c.phone))) : [empty('لا عملاء')])); };
  put(m, title('العملاء', perm('customer.write') && h('button', { class: 'btn pri', onclick: addCustomerSheet }, '+ عميل')), h('div', { class: 'bar' }, h('input', { type: 'search', placeholder: 'بحث بالاسم أو الهاتف', oninput: (e) => { q = e.target.value.trim(); draw(); } })), out); draw();
}
function addCustomerSheet() {
  sheet('عميل جديد', (b, close) => { const n = h('input'), p = h('input', { type: 'tel', inputmode: 'tel' }); put(b, field('الاسم', n), field('الهاتف', p), h('button', { class: 'btn pri lg', onclick: async () => { if (await submit([{ id: uid('e'), type: 'customer.create', payload: { id: uid('c'), name: n.value, phone: p.value || undefined } }], 'أُضيف العميل')) close(); } }, 'حفظ')); });
}
function customerDetail(m, id) {
  const S = st(), c = S.customers[id]; if (!c) return put(m, title('العميل غير موجود'));
  const ms = Object.values(S.measures).filter((x) => x.customerId === id).sort((a, b) => b.at - a.at);
  const os = orders().filter((o) => o.customerId === id);
  put(m, h('a', { class: 'back-link', href: '#/customers' }, '→ العملاء'), title(c.name, perm('customer.write') && h('button', { class: 'btn sm', onclick: () => editCustomerSheet(c) }, 'تعديل'), perm('measure.write') && h('button', { class: 'btn sm pri', onclick: () => measureSheet(c) }, '+ مقاسات جديدة')),
    h('p', null, c.phone || 'بلا هاتف'),
    h('section', { class: 'card' }, h('h2', null, 'نسخ المقاسات (لا تُعدَّل: كل تغيير نسخة جديدة)'), ms.length ? ms.map((x) => h('details', null, h('summary', null, `${x.garmentType} · نسخة ${x.version} · ${fdate(x.at)} · ${x.by}`), h('div', { class: 'meas' }, GARMENTS[x.garmentType].meas.map((k) => h('div', null, h('span', null, k), h('b', null, x.values[k])))))) : empty('لا مقاسات')),
    h('section', { class: 'card' }, h('h2', null, 'الطلبات'), os.length ? h('div', { class: 'cards' }, os.map(orderCard)) : empty('لا طلبات')));
}
function editCustomerSheet(c) { sheet('تعديل العميل', (b, close) => { const n = h('input', { value: c.name }), p = h('input', { type: 'tel', value: c.phone }); put(b, field('الاسم', n), field('الهاتف', p), h('button', { class: 'btn pri lg', onclick: async () => { if (await submit([{ id: uid('e'), type: 'customer.update', payload: { id: c.id, name: n.value, phone: p.value } }], 'عُدِّل العميل')) close(); } }, 'حفظ')); }); }
function measureSheet(c) {
  sheet('مقاسات جديدة (نسخة جديدة)', (b, close) => {
    let gt = 'ثوب سعودي'; const vals = {}; const box = h('div');
    const draw = () => { const prev = latestMeasure(st(), c.id, gt); Object.keys(vals).forEach((k) => delete vals[k]); if (prev) Object.assign(vals, prev.values); fill(box, measureInputs(GARMENTS[gt], vals, prev?.values)); box.querySelectorAll('input').forEach((i, x) => (i.value = vals[GARMENTS[gt].meas[x]] ?? '')); };
    put(b, field('النوع', h('select', { onchange: (e) => { gt = e.target.value; draw(); } }, Object.keys(GARMENTS).map((k) => h('option', null, k)))), box, h('button', { class: 'btn pri lg', onclick: async () => { if (await submit([{ id: uid('e'), type: 'measure.add', payload: { id: uid('m'), customerId: c.id, garmentType: gt, values: { ...vals } } }], 'حُفظت نسخة المقاسات')) close(); } }, 'حفظ نسخة جديدة')); draw();
  });
}

/* ============ المالية ============ */
function pFinance(m) {
  const S = st(), f = C.financeSummary(S);
  const debts = orders().filter((o) => o.status !== 'cancelled' && balanceOf(S, o) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const exps = Object.values(S.expenses).sort((a, b) => b.at - a.at);
  put(m, title('المالية', perm('expense.add') && h('button', { class: 'btn pri', onclick: expenseSheet }, '+ مصروف')),
    h('div', { class: 'tiles sm' }, [['مقبوض', f.received], ['مسترد', f.refunds], ['مصروفات', f.expenses], ['رصيد الصندوق', f.cash], ['مستحق على العملاء', f.receivables]].map(([l, v]) => h('div', { class: 'tile' }, h('b', null, fmt(v)), h('span', null, l)))),
    f.expenses === 0 ? h('p', { class: 'note warn' }, 'لم تُسجَّل مصروفات. أدخل الإيجار والرواتب وغيرها حتى يصح رصيد الصندوق.') : null,
    h('section', { class: 'card' }, h('h2', null, `المستحق على العملاء (${debts.length})`), debts.length ? h('ul', { class: 'list' }, debts.slice(0, 60).map((o) => h('li', null, h('a', { href: '#/orders/' + o.id }, `#${o.no} · ${custName(o.customerId)}`), o.status === 'delivered' ? chip('سُلِّم بالدين', 'warn') : null, h('b', { class: 'due' }, fmt(balanceOf(S, o)))))) : empty('لا ذمم')),
    h('section', { class: 'card' }, h('h2', null, 'المصروفات'), exps.length ? h('ul', { class: 'list' }, exps.slice(0, 60).map((e) => h('li', null, h('span', null, `${e.date} · ${e.category}${e.note ? ' · ' + e.note : ''}`), h('b', null, fmt(e.amount))))) : empty('لا مصروفات')),
    h('p', { class: 'note' }, 'ملاحظة: العملة الأساسية ريال يمني. السندات بالريال السعودي تُحوَّل بسعر الصرف المسجَّل وقت السند ولا يُعاد حسابها لاحقاً. القيود المحاسبية الكاملة (ميزان المراجعة والميزانية) مؤجلة لما بعد استقرار الأساسيات.'));
}
function expenseSheet() {
  sheet('مصروف جديد', (b, close) => {
    const cat = h('select', null, EXPENSE_CATS.map((x) => h('option', null, x))), amt = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal' }), date = h('input', { type: 'date', value: today(), max: today() }), note = h('input'); const id = uid('x');
    put(b, field('البند', cat), field('المبلغ (ر.ي)', amt), field('التاريخ', date), field('ملاحظة', note), h('button', { class: 'btn pri lg', onclick: async (e) => { e.target.disabled = true; if (await submit([{ id: uid('e'), type: 'expense.add', payload: { id, category: cat.value, amount: +amt.value, date: date.value, note: note.value || undefined } }], 'سُجّل المصروف')) close(); else e.target.disabled = false; } }, 'حفظ'));
  });
}

/* ============ التقارير ============ */
function pReports(m) {
  const r = C.qualityReport(st());
  const bars = (obj) => { const mx = Math.max(1, ...Object.values(obj)); return Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => h('div', { class: 'hbar' }, h('span', null, k), h('div', null, h('i', { style: { width: (v / mx) * 100 + '%' } })), h('b', null, v))); };
  put(m, title('تقارير الجودة'),
    h('div', { class: 'tiles sm' }, h('div', { class: 'tile' }, h('b', null, r.items), h('span', null, 'أثواب فُحصت')), h('div', { class: 'tile ' + (r.firstPassRate != null && r.firstPassRate < 80 ? 'warn' : 'ok') }, h('b', null, r.firstPassRate == null ? '—' : r.firstPassRate + '%'), h('span', null, 'اجتازت من أول فحص')), h('div', { class: 'tile' }, h('b', null, r.rework), h('span', null, 'مرات إعادة للإصلاح'))),
    h('section', { class: 'card' }, h('h2', null, 'العيوب حسب النوع'), Object.keys(r.byDefect).length ? bars(r.byDefect) : empty('لا عيوب مسجّلة')),
    h('section', { class: 'card' }, h('h2', null, 'حسب الخياط'), Object.keys(r.byTailor).length ? h('div', { class: 'wrapx' }, h('table', null, h('thead', null, h('tr', null, ['الخياط', 'فُحص', 'اجتاز', 'اجتاز من أول مرة', 'عيوب'].map((x) => h('th', null, x)))), h('tbody', null, Object.entries(r.byTailor).map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v.inspected), h('td', null, v.passed), h('td', null, v.firstTry ? Math.round((v.firstTryPass / v.firstTry) * 100) + '%' : '—'), h('td', null, v.defects)))))) : empty('لا فحوص بعد')));
}

/* ============ الإدارة ============ */
function pAdmin(m) {
  const body = h('div'); put(m, title('الإدارة'), body);
  const tabs = [['users', 'المستخدمون', 'admin.users'], ['audit', 'سجل التدقيق', 'audit.view'], ['backup', 'النسخ الاحتياطي', 'admin.backup']].filter((t) => perm(t[2]));
  let cur = tabs[0]?.[0]; const bar = h('div', { class: 'seg' });
  const show = () => { fill(bar, ...tabs.map(([k, l]) => h('button', { 'aria-pressed': k === cur, onclick: () => { cur = k; show(); } }, l))); fill(body, ); ({ users: adminUsers, audit: adminAudit, backup: adminBackup })[cur]?.(body); };
  m.insertBefore(bar, body); show();
}
async function adminUsers(b) {
  let list; try { list = (await T.users()).users; } catch (e) { return put(b, h('p', { class: 'err' }, e.offline ? 'يتطلب اتصالاً بالخادم' : e.message)); }
  const redo = () => { fill(b, ); adminUsers(b); };
  put(b, h('div', { class: 'row-between' }, h('h2', null, 'المستخدمون'), h('button', { class: 'btn pri sm', onclick: () => userSheet(null, redo) }, '+ مستخدم')),
    h('div', { class: 'wrapx' }, h('table', null, h('thead', null, h('tr', null, ['المستخدم', 'الدور', 'صلاحيات إضافية', 'الحالة', ''].map((x) => h('th', null, x)))), h('tbody', null, list.map((u) => h('tr', null, h('td', null, `${u.name} (${u.username})`), h('td', null, serverMeta.roles[u.role] || u.role), h('td', null, u.extraPerms.map((p) => serverMeta.permLabels[p]).join('، ') || '—'), h('td', null, u.active ? 'نشط' : 'معطَّل'), h('td', null, h('button', { class: 'btn sm', onclick: () => userSheet(u, redo) }, 'تعديل'))))))),
    h('p', { class: 'note' }, 'اعتماد الجودة لا يملكه المالك افتراضياً. يُمنح لمفتّش الجودة فقط، أو صراحةً لشخص محدد من هنا.'));
}
function userSheet(u, done) {
  sheet(u ? 'تعديل مستخدم' : 'مستخدم جديد', (b, close) => {
    const un = h('input', { value: u?.username || '', disabled: !!u, autocapitalize: 'none' }), nm = h('input', { value: u?.name || '' }), role = h('select', null, Object.entries(serverMeta.roles).map(([k, v]) => h('option', { value: k, selected: k === u?.role }, v))), pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: u ? 'اتركها فارغة لعدم التغيير' : '10 أحرف على الأقل' });
    const extra = new Set(u?.extraPerms || []); const act = h('input', { type: 'checkbox', checked: u ? u.active : true });
    const permBoxes = h('div', null, ['qc.approve', 'order.deliver', 'payment.void'].map((p) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: extra.has(p), onchange: (e) => (e.target.checked ? extra.add(p) : extra.delete(p)) }), serverMeta.permLabels[p])));
    const err = h('p', { class: 'err' });
    put(b, field('اسم المستخدم (لاتيني)', un), field('الاسم', nm), field('الدور', role), h('fieldset', { class: 'grp' }, h('legend', null, 'صلاحيات إضافية'), permBoxes), field('كلمة المرور', pw), u ? h('label', { class: 'ck' }, act, 'نشط') : null, err,
      h('button', { class: 'btn pri lg', onclick: async () => { try { if (u) { const body = { name: nm.value, role: role.value, extraPerms: [...extra], active: act.checked }; if (pw.value) body.password = pw.value; await T.patchUser(u.id, body); } else await T.addUser({ username: un.value, name: nm.value, role: role.value, extraPerms: [...extra], password: pw.value }); close(); toast('تم الحفظ'); done(); } catch (e) { err.textContent = e.message; } } }, 'حفظ'));
  });
}
const table = (heads, rows) => h('div', { class: 'wrapx' }, h('table', null, h('thead', null, h('tr', null, heads.map((x) => h('th', null, x)))), h('tbody', null, rows)));
async function adminAudit(b) {
  await E.sync(); // أحدث ما على الخادم قبل العرض
  const evs = await E.allEvents(); const log = await T.authLog().then((r) => r.log).catch(() => []);
  const evRows = evs.slice(-200).reverse().map((e) => h('tr', null, h('td', null, e.seq), h('td', null, ftime(e.ts)), h('td', null, e.user.name),
    h('td', null, (EVT[e.type] || e.type) + (e.type === 'item.stage' ? ': ' + STAGES[e.payload.to] : e.type === 'qc.inspect' ? ': ' + (e.payload.result === 'pass' ? 'اجتاز' : 'رُفض') : ''))));
  const logRows = log.slice(0, 100).map((l) => h('tr', null, h('td', null, ftime(l.ts)), h('td', null, l.username), h('td', null, l.ok ? 'نجح' : 'فشل'), h('td', null, l.note || '')));
  put(b, h('section', { class: 'card' }, h('h2', null, `سجل العمليات (آخر ${Math.min(200, evs.length)} من ${evs.length}). لا يُعدَّل ولا يُحذف`), table(['#', 'الوقت', 'المستخدم', 'العملية'], evRows)),
    h('section', { class: 'card' }, h('h2', null, 'سجل الدخول والإدارة'), table(['الوقت', 'المستخدم', 'النتيجة', 'ملاحظة'], logRows)));
}
function adminBackup(b) {
  const file = h('input', { type: 'file', accept: 'application/json' }), conf = h('input', { placeholder: 'اكتب: استعادة' }), msg = h('p', { class: 'note' });
  put(b, h('section', { class: 'card' }, h('h2', null, 'نسخة احتياطية'), h('p', null, 'تحتوي كل البيانات والمستخدمين (بكلمات مرور مشفّرة). احفظها في مكان آمن ولا ترسلها لأحد.'),
    h('button', { class: 'btn pri', onclick: async () => { try { const d = await T.backup(); const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' })), download: `miyar-backup-${today()}.json` }); document.body.append(a); a.click(); a.remove(); msg.textContent = `نُزِّلت نسخة (${d.events.length} عملية). جرّب استعادتها دورياً في بيئة منفصلة.`; } catch (e) { msg.textContent = e.message; } } }, 'تنزيل نسخة')),
    h('section', { class: 'card' }, h('h2', null, 'استعادة'), h('p', { class: 'warn' }, 'الاستعادة تستبدل كل البيانات الحالية بمحتوى النسخة وتقطع كل الجلسات (يُحفظ ملف القاعدة الحالي قبل الاستبدال).'), field('ملف النسخة', file), field('تأكيد', conf),
      h('button', { class: 'btn danger', onclick: async () => { try { const bk = JSON.parse(await file.files[0].text()); const r = await T.restore({ backup: bk, replace: true, confirm: conf.value }); msg.textContent = `تمت الاستعادة (${r.events} عملية). سجّل الدخول من جديد.`; setTimeout(() => location.reload(), 1500); } catch (e) { msg.textContent = e.message; } } }, 'استعادة')), msg);
}

/* ============ المزامنة والحساب ============ */
function syncSheet() {
  sheet('المزامنة', (b) => {
    put(b, h('p', null, E.online ? 'متصل بالخادم' : 'دون اتصال: كل ما تفعله محفوظ على جهازك وسيُرسل تلقائياً عند عودة الاتصال.'), h('p', null, `عمليات بانتظار الإرسال: ${E.pending.length}`), h('button', { class: 'btn pri', onclick: () => E.sync().then(() => toast(E.online ? 'تمت المزامنة' : 'تعذّر الاتصال', E.online ? '' : 'bad')) }, 'مزامنة الآن'),
      E.rejected.length ? h('div', null, h('h2', null, 'عمليات رفضها الخادم'), h('p', { class: 'note' }, 'لم تُطبَّق هذه العمليات. راجع السبب وكرّر العملية إن لزم.'), h('ul', { class: 'list' }, E.rejected.map((r) => h('li', null, h('span', null, `${EVT[r.type] || r.type}: ${r.error}`), h('button', { class: 'btn ghost sm', onclick: async (e) => { await E.dismissRejected(r.id); e.target.closest('li').remove(); } }, 'إخفاء'))))) : null);
  });
}
function accountSheet() {
  sheet(me.name, (b, close) => {
    const o = h('input', { type: 'password', autocomplete: 'current-password' }), n = h('input', { type: 'password', autocomplete: 'new-password' }), err = h('p', { class: 'err' });
    put(b, h('p', null, `${serverMeta.roles[me.role] || me.role} · ${me.username}`), h('h2', null, 'تغيير كلمة المرور'), field('الحالية', o), field('الجديدة (10 أحرف فأكثر)', n), err,
      h('button', { class: 'btn', onclick: async () => { try { await T.changePassword(o.value, n.value); toast('تم تغيير كلمة المرور'); close(); } catch (e) { err.textContent = e.offline ? 'يتطلب اتصالاً' : e.message; } } }, 'تغيير'), h('hr'), h('button', { class: 'btn danger', onclick: () => { close(); logout(); } }, 'تسجيل الخروج'));
  });
}
boot();
