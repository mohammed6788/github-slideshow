// اختبار التجاوب: يفتح الشاشات الأساسية بخمسة عروض ويفحص: لا تمرير أفقي، لا null/undefined، الخطوط محمّلة فعلاً، عدم تغطية الأزرار.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync, mkdirSync } = require('node:fs'); const { tmpdir } = require('node:os'); const { join } = require('node:path');
const OUT = process.env.SHOTS || '/tmp/claude-0/s/226036550655/scratchpad/resp'; mkdirSync(OUT, { recursive: true });
const PORT = 8798, BASE = `http://127.0.0.1:${PORT}`, OWNER_PW = 'Own-' + require('node:crypto').randomBytes(12).toString('hex');
const SALT = require('node:crypto').randomBytes(8).toString('hex'); const pw = (u) => `Pw-${SALT}-${[...u].reverse().join('')}`;
const results = []; const ok = (n, c, x = '') => { results.push([n, !!c]); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + x)); };
const WIDTHS = [375, 390, 430, 1366, 1920]; const uid = (() => { let n = 0; return (p) => `${p}_${Date.now().toString(36)}${(n++).toString(36)}x`; })();
(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'miyar-resp-'));
  const srv = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT, MIYAR_DB: join(dir, 'r.db'), MIYAR_OWNER_PASSWORD: OWNER_PW }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /يعمل/.test(String(d)) && r()));
  const api = async (cookie, path, body) => { const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'miyar', cookie }, body: JSON.stringify(body || {}) }); return { r, j: await r.json().catch(() => ({})) }; };
  const login = async (u, p) => (await api('', '/api/login', { username: u, password: p })).r.headers.get('set-cookie').split(';')[0];
  const oc = await login('owner', OWNER_PW);
  for (const [u, role, nm] of [['rec1', 'reception', 'سلمى'], ['cut1', 'cutter', 'القصّاص'], ['tail1', 'tailor', 'مشرف الخياطة'], ['qc1', 'qc', 'مفتش الجودة']]) await api(oc, '/api/users', { username: u, name: nm, role, password: pw(u) });
  const [rc, cc, tc, qcc] = await Promise.all(['rec1', 'cut1', 'tail1', 'qc1'].map((u) => login(u, pw(u))));
  const cid = uid('c'), mid = uid('m'), oid = uid('o'), iid = uid('i');
  const sy = async (ck, ops) => { const x = await api(ck, '/api/sync', { cursor: 0, ops: ops.map((o) => ({ id: uid('e'), ...o })) }); if ((x.j.rejected || []).length) throw new Error('rejected ' + JSON.stringify(x.j.rejected)); };
  const meas = { 'الطول': 56, 'الكتف': 18.5, 'طول الكم': 24, 'العرض': 22, 'الرقبة': 16.5, 'الابط': 10, 'وسط الكم': 9, 'الكبك': 9.5, 'الخطوه': 26, 'رقم الزرار': 3 };
  await sy(rc, [{ type: 'customer.create', payload: { id: cid, name: 'عميل تجريبي', phone: '777000111' } }, { type: 'measure.add', payload: { id: mid, customerId: cid, garmentType: 'ثوب سعودي', values: meas } }]);
  const Cc = require('../shared/core.js'); const g = Cc.GARMENTS['ثوب سعودي']; const options = Object.fromEntries(g.groups.map((gr) => [gr.key, gr.options[0]]));
  await sy(rc, [{ type: 'order.create', payload: { id: oid, no: 'R1', customerId: cid, dueDate: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), urgent: false, notes: '', total: 30000, deposit: 10000, depositId: uid('p'), depositMethod: 'نقداً', items: [{ id: iid, garmentType: 'ثوب سعودي', fabric: 'قماش', color: 'أبيض', options, measureSetId: mid }] } }]);
  await sy(cc, [{ type: 'item.stage', payload: { orderId: oid, itemId: iid, to: 'cutting' } }]);
  await sy(tc, [{ type: 'item.stage', payload: { orderId: oid, itemId: iid, to: 'sewing', tailor: 'بشار' } }]);
  await sy(tc, [{ type: 'item.stage', payload: { orderId: oid, itemId: iid, to: 'ready_qc' } }]);
  const browser = await chromium.launch(); const errs = [];
  const open = async (who, w) => { const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 800 : 900 }, locale: 'ar', deviceScaleFactor: w < 600 ? 2 : 1 }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`${who}@${w} PE ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`${who}@${w} CE ${m.text()}`); });
    await p.goto(BASE); await p.fill('#lu', who); await p.fill('#lp', pw(who)); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 8000 }); return { ctx, p }; };
  const check = async (p, name, w) => {
    const t = await p.innerText('body'); ok(`${name} @${w}: لا null/undefined/NaN`, !/\bnull\b|undefined|NaN/.test(t));
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${name} @${w}: لا تمرير أفقي`, ov <= 2, 'overflow ' + ov);
  };
  for (const w of WIDTHS) {
    const rec = await open('rec1', w); const p = rec.p;
    await p.goto(BASE + '/#/orders/new'); await p.waitForSelector('.optile'); await p.waitForTimeout(400);
    if (w === 390) {
      const fam = await p.evaluate(async () => { await document.fonts.ready; return { ar: document.fonts.check('16px "IBM Plex Sans Arabic"', 'ثوب'), loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '') + f.weight) , body: getComputedStyle(document.body).fontFamily.split(',')[0] }; });
      ok('خط IBM Plex Sans Arabic محمَّل فعلاً', fam.ar && fam.loaded.some((x) => /IBM Plex Sans Arabic/.test(x)), JSON.stringify(fam)); ok('الخط الأساسي في الصفحة هو IBM Plex', /IBM Plex/.test(fam.body), fam.body);
    }
    const svgs = await p.locator('.optile svg').count(); const tiles = await p.locator('.optile').count(); if (w === 390) ok('رسوم التفصيل تظهر في بلاطات الخيارات', tiles >= 15 && svgs === tiles, `${svgs}/${tiles}`);
    await p.locator('.optile').nth(1).click(); ok(`@${w}: البلاطة المختارة عليها علامة ✓ وإطار ذهبي`, await p.locator('.optile.on .tick').first().isVisible());
    if (w >= 900) ok(`@${w}: ملخص الطلب ثابت جانبياً`, await p.locator('.wiz-2 .sticky').isVisible());
    await check(p, 'طلب جديد', w); await p.screenshot({ path: `${OUT}/new-${w}.png`, fullPage: true });
    await p.goto(BASE + '/#/orders'); await p.waitForSelector('main'); await p.waitForTimeout(300); await check(p, 'الطلبات', w);
    await p.goto(BASE + '/#/home'); await p.waitForSelector('.tiles'); await check(p, 'الرئيسية', w);
    await rec.ctx.close();
    const qc = await open('qc1', w); const q = qc.p; await q.goto(BASE + `/#/qc/${oid}/${iid}`); await q.waitForSelector('.mbig'); await q.waitForTimeout(300);
    const ins = q.locator('.mbig'); const n = await ins.count();
    for (let i = 0; i < n; i++) await ins.nth(i).fill(await q.locator('.mcell .mreq b').nth(i).innerText()); await ins.nth(1).fill('20.5'); await q.waitForTimeout(150);
    await check(q, 'فحص الجودة', w); await q.screenshot({ path: `${OUT}/qc-${w}.png`, fullPage: true });
    const lastBtn = await q.evaluate(() => { const bs = [...document.querySelectorAll('.qc-actions button')]; const r = bs[bs.length - 1].getBoundingClientRect(); const nav = document.querySelector('.bottom'); const navTop = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().top : innerHeight + 1e4; return { bottom: r.bottom + scrollY, docBottom: document.documentElement.scrollHeight, navH: nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().height : 0, w: r.width, h: r.height }; });
    ok(`فحص الجودة @${w}: أسفل الصفحة يترك مسافة للشريط السفلي`, lastBtn.docBottom - lastBtn.bottom >= lastBtn.navH, JSON.stringify(lastBtn)); ok(`فحص الجودة @${w}: أزرار الاعتماد/الرفض ≥ 44px`, lastBtn.h >= 44, JSON.stringify(lastBtn));
    await qc.ctx.close();
  }
  await browser.close(); srv.kill(); rmSync(dir, { recursive: true, force: true });
  ok('لا أخطاء في وحدة التحكم', errs.length === 0, JSON.stringify(errs.slice(0, 5)));
  const bad = results.filter((r) => !r[1]).length; console.log(`\n${results.length - bad}/${results.length} نجح`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('RESP CRASH', e); process.exit(2); });
