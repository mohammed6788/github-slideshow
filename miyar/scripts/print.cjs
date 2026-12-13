// اختبار طباعة أوراق الطلب A6 (148×105 مم أفقي) بمتصفح حقيقي وملفات PDF فعلية.
// يثبت: حجم الورقة، لا قصّ للنص، تعدّد الثياب والملاحظات الطويلة، المتبقي، غير محدد، إعادة الطباعة، لقطة المقاسات، وعدم إنشاء طلب أو سند.
// حدود صريحة: هذا Chromium (محاكاة جوال/لابتوب)، وليس طابعة أو جهاز أندرويد/ويندوز حقيقياً.
const { chromium } = require('playwright'); const { spawn, execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, mkdirSync, writeFileSync } = require('node:fs'); const { tmpdir } = require('node:os'); const { join } = require('node:path'); const crypto = require('node:crypto');
const OUT = process.env.SHOTS || '/tmp/claude-0/s/226036550655/scratchpad/print'; mkdirSync(OUT, { recursive: true });
const PORT = 8793, BASE = `http://127.0.0.1:${PORT}`, OPW = 'Own-' + crypto.randomBytes(12).toString('hex'), SALT = crypto.randomBytes(8).toString('hex'); const pw = (u) => `Pw-${SALT}-${[...u].reverse().join("")}`;
const results = []; const ok = (n, c, x = '') => { results.push([n, !!c]); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + x)); };
let k = 0; const uid = (p) => `${p}_${(k++).toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const C = require('../shared/core.js'); const g = C.GARMENTS['ثوب سعودي']; const options = Object.fromEntries(g.groups.map((gr) => [gr.key, gr.options[0]]));
const mvals = (over = {}) => ({ ...Object.fromEntries(g.meas.map((m, i) => [m, 20 + i])), ...over });
const LONG_NAME = 'محمد بن عبدالله بن سعيد بن ناصر بن علي الحداد المرشدي الأنصاري END-NAME'; // 78 حرفاً
const LONG_NOTES = Array.from({ length: 60 }, (_, i) => `ملاحظة${i} خياطة دقيقة`).join(' ') + ' END-NOTES'; // ~1100 حرفاً
(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'miyar-print-')); const srv = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT, MIYAR_DB: join(dir, 'p.db'), MIYAR_OWNER_PASSWORD: OPW }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /يعمل/.test(String(d)) && r()));
  const api = async (ck, path, body) => { const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'miyar', cookie: ck }, body: JSON.stringify(body || {}) }); return { r, j: await r.json().catch(() => ({})) }; };
  const login = async (u, p) => (await api('', '/api/login', { username: u, password: p })).r.headers.get('set-cookie').split(';')[0];
  const oc = await login('owner', OPW);
  for (const [u, role, nm] of [['rec1', 'reception', 'سلمى'], ['cut1', 'cutter', 'القصّاص'], ['tail1', 'tailor', 'مشرف الخياطة']]) await api(oc, '/api/users', { username: u, name: nm, role, password: pw(u) });
  const [rc, cc, tc] = await Promise.all(['rec1', 'cut1', 'tail1'].map((u) => login(u, pw(u))));
  const sy = async (ck, ops) => { const x = await api(ck, '/api/sync', { cursor: 0, ops: ops.map((o) => ({ id: uid('e'), ...o })) }); if ((x.j.rejected || []).length) throw new Error('rejected ' + JSON.stringify(x.j.rejected)); return x.j; };
  const feed = async () => (await api(oc, '/api/sync', { cursor: 0, ops: [] })).j.events;
  // ---- بيانات الاختبار ----
  const cid = uid('c'), mid1 = uid('m'), oid = uid('o'), oid2 = uid('o'); const due = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const items = ['FAB1', 'FAB2', 'FAB3', 'FAB4'].map((f) => ({ id: uid('i'), garmentType: 'ثوب سعودي', fabric: f, color: 'أبيض', options, measureSetId: mid1 }));
  await sy(rc, [{ type: 'customer.create', payload: { id: cid, name: LONG_NAME, phone: '777123456' } }, { type: 'measure.add', payload: { id: mid1, customerId: cid, garmentType: 'ثوب سعودي', values: mvals({ 'الكتف': 8.5, 'الطول': 56.25 }) } }]);
  await sy(rc, [{ type: 'order.create', payload: { id: oid, no: 'P100', customerId: cid, dueDate: due, urgent: true, notes: LONG_NOTES, total: 30000, deposit: 10000, depositId: uid('p'), depositMethod: 'نقداً', items } }]);
  const c2 = uid('c'), m2 = uid('m');
  await sy(rc, [{ type: 'customer.create', payload: { id: c2, name: 'عميل بسيط', phone: '700111222' } }, { type: 'measure.add', payload: { id: m2, customerId: c2, garmentType: 'ثوب سعودي', values: mvals() } }]);
  await sy(rc, [{ type: 'order.create', payload: { id: oid2, no: 'P101', customerId: c2, dueDate: due, urgent: false, notes: '', total: 5000, deposit: 5000, depositId: uid('p'), depositMethod: 'نقداً', items: [{ id: uid('i'), garmentType: 'ثوب سعودي', fabric: 'SIMPLE', color: 'رمادي', options, measureSetId: m2 }] } }]);
  // ثوب واحد له خياط، والبقية بلا خياط
  await sy(cc, [{ type: 'item.stage', payload: { orderId: oid, itemId: items[0].id, to: 'cutting' } }]); await sy(tc, [{ type: 'item.stage', payload: { orderId: oid, itemId: items[0].id, to: 'sewing', tailor: 'بشار' } }]);
  // مقاسات جديدة للعميل بعد فتح الطلب: يجب ألا تغيّر ما يُطبع للطلب القديم
  await sy(rc, [{ type: 'measure.add', payload: { id: uid('m'), customerId: cid, garmentType: 'ثوب سعودي', values: mvals({ 'الكتف': 9.75, 'الطول': 58 }) } }]);
  const counts = async () => { const e = await feed(); const t = (x) => e.filter((v) => v.type === x).length; return { orders: t('order.create'), pays: t('payment.add'), prints: t('order.print') }; };
  const base0 = await counts();
  const browser = await chromium.launch(); const errs = [];
  const open = async (who, vp, mobile = false) => {
    const ctx = await browser.newContext({ viewport: vp, locale: 'ar', ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`${who} PE ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`${who} CE ${m.text()}`); });
    await p.addInitScript(() => { window.__prints = 0; window.print = () => { window.__prints++; }; }); // لا نافذة طباعة في الاختبار؛ نبقي الأوراق في #printroot لتصديرها PDF
    await p.goto(BASE); await p.fill('#lu', who); await p.fill('#lp', pw(who)); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 10000 }); return { ctx, p };
  };
  const orderIdsByNo = {};
  const openOrder = async (p, id) => { await p.goto(BASE + '/#/orders/' + id); await p.waitForSelector('button[data-print]', { timeout: 10000 }); await p.waitForTimeout(300); };
  let lastPreview = null; const printKind = async (p, kind) => { await p.click(`button[data-print=${kind}]`); await p.waitForSelector('[data-act=print]'); lastPreview = await p.evaluate(() => [...document.querySelectorAll('.a6-frame .sheet-a6')].map((e) => [e.offsetWidth, e.offsetHeight])); await p.click('[data-act=print]'); await p.waitForSelector('#printroot .sheet-a6', { state: 'attached' }); await p.waitForTimeout(200); };
  const sheetsInfo = (p) => p.evaluate(() => [...document.querySelectorAll('#printroot .sheet-a6')].map((s) => { const body = s.querySelector('.pr-body'), notes = s.querySelector('.pr-notes'); const sr = s.getBoundingClientRect(); let outside = 0; s.querySelectorAll('*').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && (r.right > sr.right + 0.5 || r.left < sr.left - 0.5)) outside++; }); return { text: s.innerText, bodyClip: body.scrollHeight - body.clientHeight, sheetClip: s.scrollHeight - s.clientHeight, notesClip: notes ? notes.scrollHeight - notes.clientHeight : 0, outside, w: sr.width, h: sr.height, kind: s.dataset.kind, foot: s.querySelector('.pr-foot').innerText }; }));
  const flat = (x) => x.replace(/[\u202a-\u202e\u200e\u200f\s]+/g, '');
  const pdf = async (p, name) => { await p.emulateMedia({ media: 'print' }); const f = join(OUT, name + '.pdf'); await p.pdf({ path: f, preferCSSPageSize: true, printBackground: true }); await p.emulateMedia({ media: 'screen' }); const info = execFileSync('pdfinfo', [f]).toString(); const txt = execFileSync('pdftotext', ['-layout', f, '-']).toString(); return { f, pages: +/Pages:\s+(\d+)/.exec(info)[1], size: /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info).slice(1, 3).map(Number), txt }; };
  const A6 = [148 / 25.4 * 72, 105 / 25.4 * 72]; const sizeOk = (s) => Math.abs(s[0] - A6[0]) < 1.5 && Math.abs(s[1] - A6[1]) < 1.5;
  const noClip = (arr, label) => ok(`${label}: لا نص مقصوص ولا خروج عن حدود الورقة`, arr.every((s) => s.bodyClip <= 1 && s.sheetClip <= 1 && s.notesClip <= 1 && s.outside === 0), JSON.stringify(arr.map((s) => [s.bodyClip, s.sheetClip, s.notesClip, s.outside])));
  // ================= لابتوب: الاستقبال =================
  const rec = await open('rec1', { width: 1366, height: 900 }); const p = rec.p;
  await openOrder(p, oid);
  ok('الاستقبال يرى أزرار الأوراق الثلاث', (await p.locator('button[data-print]').count()) === 3);
  // --- نسخة العميل ---
  await printKind(p, 'customer'); let sh = await sheetsInfo(p); const custText = sh.map((s) => s.text).join('\n');
  ok('نسخة العميل: ورقتان لأربعة ثياب (3 + 1)', sh.length === 2, String(sh.length)); noClip(sh, 'نسخة العميل');
  ok('أبعاد الورقة في المعاينة 148×104.5 مم (غير مصغّرة)', lastPreview.length === sh.length && lastPreview.every(([w, h2]) => Math.abs(w - 148 * 96 / 25.4) < 1 && Math.abs(h2 - 104.5 * 96 / 25.4) < 1), JSON.stringify(lastPreview));
  ok('اسم العميل الطويل ظاهر كاملاً داخل الورقة', /END-NAME/.test(custText) && /محمد بن عبدالله/.test(custText));
  ok('نسخة العميل: كل الثياب الأربعة ظاهرة', ['FAB1', 'FAB2', 'FAB3', 'FAB4'].every((f) => custText.includes(f)));
  ok('نسخة العميل: المتبقي بوضوح (20,000) والإجمالي والمدفوع', /المتبقي[\s\S]*20,000/.test(custText) && /30,000/.test(custText) && /10,000/.test(custText));
  ok('نسخة العميل: الهاتف وتاريخ التسليم و«مستعجل جداً»', /777123456/.test(custText) && custText.includes(due) && /مستعجل جداً/.test(custText));
  ok('نسخة العميل: التذييل يذكر من طبع ومتى، ولا «إعادة» في أول طباعة', /سلمى/.test(sh[0].foot) && !/إعادة طباعة/.test(sh[0].foot));
  ok('لا null/undefined/NaN في الأوراق', !/\bnull\b|undefined|NaN/.test(custText));
  let d = await pdf(p, 'customer-first'); ok('PDF العميل: مقاس الصفحة A6 أفقي (148×105 مم)', sizeOk(d.size), JSON.stringify(d.size)); ok('PDF العميل: عدد الصفحات = عدد الأوراق (لا صفحة فارغة زائدة)', d.pages === sh.length, `${d.pages} vs ${sh.length}`);
  ok('PDF العميل: النص الأساسي موجود (اسم الطلب والقماش والمبالغ)', /END-NAME/.test(flat(d.txt)) && /FAB4/.test(d.txt) && /20,000/.test(d.txt) && /P100/.test(d.txt));
  await p.screenshot({ path: OUT + '/preview-note.png' });
  // --- إعادة الطباعة: نفس البيانات، لا طلب ولا سند جديد، وسجل من أعاد ومتى ---
  await p.evaluate(() => document.getElementById('printroot')?.replaceChildren()); await p.waitForTimeout(300);
  await p.waitForFunction(() => /×1/.test(document.body.innerText)); await p.click('button[data-print=customer]'); await p.waitForSelector('[data-act=print]');
  ok('معاينة إعادة الطباعة تنبّه أنها لا تنشئ طلباً ولا سنداً', /إعادة طباعة رقم 1/.test(await p.innerText('.sheet')) && /لا يُنشأ بذلك طلب ولا سند/.test(await p.innerText('.sheet')));
  await p.click('[data-act=print]'); await p.waitForSelector('#printroot .sheet-a6', { state: 'attached' }); await p.waitForTimeout(200);
  const sh2 = await sheetsInfo(p); const strip = (t, f) => t.replace(f, '').trim();
  ok('إعادة الطباعة: نفس البيانات الأصلية (النص عدا التذييل)', sh2.map((s) => strip(s.text, s.foot)).join('|') === sh.map((s) => strip(s.text, s.foot)).join('|'));
  ok('إعادة الطباعة: عبارة «إعادة طباعة رقم 1» في التذييل', /إعادة طباعة رقم 1/.test(sh2[0].foot));
  await p.waitForTimeout(800); const afterReprint = await counts();
  ok('إعادة الطباعة لا تنشئ طلباً ولا سنداً جديداً', afterReprint.orders === base0.orders && afterReprint.pays === base0.pays, JSON.stringify([base0, afterReprint]));
  ok('تُسجَّل كل طباعة (مرتان) بالاسم', afterReprint.prints === base0.prints + 2, JSON.stringify(afterReprint));
  const evs = (await feed()).filter((e) => e.type === 'order.print'); ok('سجل الطباعة: من ومتى', evs.length >= 2 && evs.every((e) => e.user && e.user.name === 'سلمى' && e.ts > 0));
  await p.goto(BASE + '/#/orders/' + oid); await p.waitForSelector('button[data-print]'); await p.waitForTimeout(300);
  ok('سجل الطلب يذكر الطباعة وإعادتها', /طُبعت نسخة العميل \(إعادة طباعة رقم 1\)/.test(await p.innerText('body')));
  // --- نسخة الخياط ---
  await p.evaluate(() => document.getElementById('printroot')?.replaceChildren()); await printKind(p, 'tailor'); sh = await sheetsInfo(p); const tailText = sh.map((s) => s.text).join('\n');
  const mainSheets = sh.filter((s) => s.text.includes('ملاحظات') && !/تابع/.test(s.text));
  ok('نسخة الخياط: 4 أوراق للثياب + ورقتان لملاحظات الطلب (مرة واحدة لا مكررة)', sh.length === 6, String(sh.length)); noClip(sh, 'نسخة الخياط');
  ok('الملاحظات الطويلة لا تختفي (تظهر كاملة حتى END-NOTES)', /END-NOTES/.test(tailText) && /ملاحظة0 /.test(tailText) && /ملاحظة59/.test(tailText));
  ok('القياسات العشرية كاملة: 56.25 و8.5 (من لقطة الطلب)', /56\.25/.test(tailText) && /\b8\.5\b/.test(tailText));
  const cells = await p.evaluate(() => [...document.querySelectorAll('#printroot .pm')].map((e) => [e.querySelector('small').innerText, e.querySelector('b').innerText]));
  ok('لقطة المقاسات: القيم القديمة (الكتف 8.5، الطول 56.25) وليس الجديدة (9.75، 58) رغم تغيير مقاسات العميل لاحقاً', cells.length >= 40 && cells.every(([l, v]) => (l !== 'الكتف' || v === '8.5') && (l !== 'الطول' || v === '56.25')) && !cells.some(([, v]) => v === '9.75' || v === '58'), JSON.stringify(cells.slice(0, 4)));
  ok('ثوب بلا خياط يظهر «غير محدد» وثوب له خياط يظهر اسمه', /غير محدد/.test(tailText) && /بشار/.test(tailText));
  ok('نسخة الخياط لا تعرض أسعاراً ولا هاتفاً', !/30,000|10,000|20,000|777123456/.test(tailText));
  ok('نسخة الخياط: الثوب 1 من 4 … 4 من 4', /1 من 4/.test(tailText) && /4 من 4/.test(tailText));
  ok('نسخة الخياط: أرقام القياس كبيرة (≥ 14pt)', await p.evaluate(() => { const b = document.querySelector('#printroot .pm b'); return parseFloat(getComputedStyle(b).fontSize) >= 14 * 96 / 72 - 0.5; }));
  d = await pdf(p, 'tailor'); ok('PDF الخياط: A6 أفقي وعدد الصفحات = عدد الأوراق', sizeOk(d.size) && d.pages === sh.length, JSON.stringify([d.size, d.pages, sh.length])); ok('PDF الخياط: الملاحظات حتى آخرها والأرقام العشرية موجودة', /END-NOTES/.test(flat(d.txt)) && /56\.25/.test(d.txt) && /8\.5/.test(d.txt));
  await p.screenshot({ path: OUT + '/tailor-screen.png' });
  // --- نسخة القص ---
  await p.evaluate(() => document.getElementById('printroot')?.replaceChildren()); await printKind(p, 'cutter'); sh = await sheetsInfo(p); noClip(sh, 'نسخة القص');
  const cutText = sh.map((s) => s.text).join('\n'); ok('نسخة القص: القماش واللون والكمية والطول', /FAB1/.test(cutText) && /أبيض/.test(cutText) && /1 من 4/.test(cutText) && /56\.25/.test(cutText));
  d = await pdf(p, 'cutter'); ok('PDF القص: A6 أفقي', sizeOk(d.size) && d.pages === sh.length, JSON.stringify([d.size, d.pages, sh.length]));
  // --- طلب بسيط مسدد ---
  await p.evaluate(() => document.getElementById('printroot')?.replaceChildren()); await openOrder(p, oid2); await printKind(p, 'customer'); sh = await sheetsInfo(p);
  ok('طلب مسدد: ورقة واحدة وتظهر «مسدد بالكامل» بلا متبقٍ', sh.length === 1 && /مسدد بالكامل/.test(sh[0].text) && !/المتبقي/.test(sh[0].text)); noClip(sh, 'طلب بسيط');
  d = await pdf(p, 'simple'); ok('PDF الطلب البسيط صفحة واحدة بحجم A6', d.pages === 1 && sizeOk(d.size));
  // --- معاينة على شاشة صغيرة ---
  await rec.ctx.close();
  // ================= جوال (محاكاة أندرويد/آيفون: لمس وشاشة 390) =================
  const mob = await open('rec1', { width: 390, height: 844 }, true); const m = mob.p; await openOrder(m, oid);
  await m.click('button[data-print=tailor]'); await m.waitForSelector('.a6-frame'); await m.waitForTimeout(300);
  const fr = await m.evaluate(() => { const f = document.querySelector('.a6-frame').getBoundingClientRect(); return { right: f.right, left: f.left, w: innerWidth, sw: document.documentElement.scrollWidth }; });
  ok('الجوال: معاينة A6 تتسع للشاشة بلا تمرير أفقي', fr.left >= 0 && fr.right <= fr.w + 1 && fr.sw <= fr.w + 2, JSON.stringify(fr));
  const btn = await m.evaluate(() => [...document.querySelectorAll('.sheet [data-act]')].map((b) => b.getBoundingClientRect().height)); ok('الجوال: أزرار الطباعة كبيرة للمس (≥ 44px)', btn.length === 2 && btn.every((x) => x >= 44), JSON.stringify(btn));
  await m.screenshot({ path: OUT + '/preview-mobile.png' });
  await m.click('[data-act=pdf]'); await m.waitForSelector('#printroot .sheet-a6', { state: 'attached' }); sh = await sheetsInfo(m); noClip(sh, 'الجوال: نسخة الخياط');
  d = await pdf(m, 'tailor-mobile'); ok('الجوال: PDF بنفس مقاس A6 وعدد الأوراق', sizeOk(d.size) && d.pages === sh.length, JSON.stringify([d.size, d.pages, sh.length])); await mob.ctx.close();
  // ================= القصّاص: صلاحيات الأوراق =================
  const cut = await open('cut1', { width: 1280, height: 860 }); const cp = cut.p; await openOrder(cp, oid);
  ok('القصّاص لا يرى زر نسخة العميل (فيها الأسعار)', (await cp.locator('button[data-print=customer]').count()) === 0 && (await cp.locator('button[data-print=cutter]').count()) === 1);
  await printKind(cp, 'cutter'); const cs = await sheetsInfo(cp); ok('القصّاص: ورقته بلا أي مبلغ', !/30,000|20,000|10,000/.test(cs.map((s) => s.text).join('\n'))); await cut.ctx.close();
  await browser.close(); srv.kill(); rmSync(dir, { recursive: true, force: true });
  ok('لا أخطاء في وحدة التحكم', errs.length === 0, JSON.stringify(errs.slice(0, 4)));
  const bad = results.filter((r) => !r[1]).length; console.log(`\n${results.length - bad}/${results.length} نجح`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('PRINT CRASH', e); process.exit(2); });
