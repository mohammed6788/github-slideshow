// أدوات واجهة صغيرة. لا innerHTML ببيانات المستخدم أبداً (كل النصوص عبر textContent).
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c.nodeType ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return el;
}
// إلحاق آمن: يتجاهل null/false ويقبل المصفوفات (append الأصلي يكتب النص "null")
export function put(el, ...kids) { const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c.nodeType ? c : document.createTextNode(String(c))); }; kids.forEach(add); return el; }
export function fill(el, ...kids) { el.replaceChildren(); return put(el, ...kids); }
export const svgEl = (markup) => { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstChild; };
export const fmt = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n ?? 0);
export const fdate = (ts) => new Date(ts).toLocaleDateString('en-GB');
export const ftime = (ts) => new Date(ts).toLocaleString('en-GB', { hour12: false }).replace(',', '');
let toastTimer;
export function toast(msg, kind = '') {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(t); }
  t.className = 'toast show ' + kind; t.textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = 'toast'), kind === 'bad' ? 6000 : 3000);
}
// ورقة منبثقة (حوار). تُغلق بـ Esc أو الزر.
export function sheet(title, build, { wide = false } = {}) {
  const prev = document.activeElement;
  const close = () => { back.remove(); prev && prev.focus && prev.focus(); };
  const body = h('div', { class: 'sheet-body' });
  const box = h('div', { class: 'sheet' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'btn ghost sm', onclick: close, 'aria-label': 'إغلاق' }, '✕')), body);
  const back = h('div', { class: 'back', onmousedown: (e) => e.target === back && close() }, box);
  back.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  document.body.append(back); build(body, close);
  const f = box.querySelector('input,select,textarea,button.pri'); f && f.focus();
  return { close, body };
}
export const field = (label, input, hint) => h('label', { class: 'f' }, h('span', null, label), input, hint && h('small', null, hint));
export const chip = (text, kind = '') => h('span', { class: 'chip ' + kind }, text);
