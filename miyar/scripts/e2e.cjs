// اختبار شامل بمتصفح حقيقي: يشغّل الخادم على قاعدة مؤقتة ويجرّب الواجهة بأدوار مختلفة وبدون إنترنت.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs'); const { tmpdir } = require('node:os'); const { join } = require('node:path');
const OUT = process.env.SHOTS || '/tmp/claude-0/s/226036550655/scratchpad/e2e';
const PORT = 8799, BASE = `http://127.0.0.1:${PORT}`, OWNER_PW = 'Own-' + require('node:crypto').randomBytes(12).toString('hex');
const SALT = require('node:crypto').randomBytes(8).toString('hex'); const pw = (u) => `Pw-${SALT}-${[...u].reverse().join('')}`;
const results = []; const ok = (n, c, extra = '') => { results.push([n, !!c]); console.log((c ? 'PASS' : 'FAIL') + ' ' + n + (c ? '' : ' ' + extra)); };
(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'miyar-e2e-'));
  const srv = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT, MIYAR_DB: join(dir, 'e.db'), MIYAR_OWNER_PASSWORD: OWNER_PW }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /يعمل/.test(String(d)) && r()));
  const browser = await chromium.launch(); const errs = [];
  const api = async (cookie, method, path, body) => { const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'miyar', cookie }, body: body && JSON.stringify(body) }); return { r, j: await r.json().catch(() => ({})) }; };
  const l = await api('', 'POST', '/api/login', { username: 'owner', password: OWNER_PW }); const oc = l.r.headers.get('set-cookie').split(';')[0];
  for (const [u, role] of [['rec1', 'reception'], ['cut1', 'cutter'], ['tail1', 'tailor'], ['qc1', 'qc']]) await api(oc, 'POST', '/api/users', { username: u, name: { rec1: 'سلمى الاستقبال', cut1: 'القصّاص', tail1: 'مشرف الخياطة', qc1: 'مفتش الجودة' }[u], role, password: pw(u) });
  const newCtx = async (who, vp = { width: 1280, height: 860 }) => {
    const ctx = await browser.newContext({ viewport: vp, locale: 'ar' }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(who + ' PE ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(who + ' CE ' + m.text()); });
    await p.goto(BASE); await p.fill('#lu', who); await p.fill('#lp', who === 'owner' ? OWNER_PW : pw(who)); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 8000 });
    return { ctx, p };
  };
  const txt = (p) => p.innerText('body');
const junk = async (p, name) => { const t = await p.innerText('body'); ok('لا نصوص null/undefined/NaN في ' + name, !/\bnull\b|undefined|NaN/.test(t), (t.match(/.{0,25}(null|undefined|NaN).{0,25}/) || [''])[0]); };
  // ----- الدخول: خاطئ ثم صحيح -----
  { const ctx = await browser.newContext({ locale: 'ar' }); const p = await ctx.newPage(); await p.goto(BASE); await p.fill('#lu', 'rec1'); await p.fill('#lp', 'wrong-pass-123'); await p.click('button[type=submit]'); await p.waitForSelector('.err:not(:empty)');
    ok('دخول خاطئ يعرض رسالة ولا يدخل', (await p.locator('.top').count()) === 0); await p.screenshot({ path: OUT + '/login.png' }); await ctx.close(); }
  // ----- الاستقبال: فتح طلب بعميل جديد ومقاسات -----
  const rec = await newCtx('rec1'); const p = rec.p;
  ok('الاستقبال لا يرى الإدارة ولا الجودة للاعتماد', !(await p.locator('.side a', { hasText: 'الإدارة' }).count()));
  await p.goto(BASE + '/#/orders/new'); await p.waitForSelector('select');
  await junk(p, 'طلب جديد'); await p.selectOption('select >> nth=0', '__new');
  await p.fill('.two input >> nth=0', 'عميل تجريبي أول'); await p.fill('.two input >> nth=1', '700123456');
  await p.fill('input[list=fabs]', 'قماش تجريبي'); await p.fill('.two:has(input[list=fabs]) input >> nth=1', 'أبيض');
  for (const [lg, g] of [['الرقبة', 'رقبة عادي'], ['الجبزور', 'مثلث سحاب'], ['جيب الصدر', 'مخفي'], ['نوع اليد', 'سادة']]) await p.click(`fieldset:has(legend:text-is("${lg}")) .optile:has(span:text-is("${g}"))`);
  const mi = p.locator('.mi input'); const n = await mi.count(); ok('10 مقاسات لثوب سعودي', n === 10, n);
  for (let i = 0; i < n; i++) await mi.nth(i).fill(String(40 + i));
  await mi.nth(0).fill('54'); await p.click('.frac button:has-text("½")'); // يُطبَّق على الحقل ذي التركيز
  ok('زر ½ يضبط الكسر', (await mi.nth(0).inputValue()) === '54.5', await mi.nth(0).inputValue());
  const nums = p.locator('section.card:has-text("السعر والتسليم") input[type=number]'); await nums.nth(0).fill('30000'); await nums.nth(1).fill('10000');
  await p.screenshot({ path: OUT + '/new-order-desktop.png', fullPage: true });
  await p.click('button:has-text("حفظ الطلب")'); await p.waitForTimeout(900); const tmsg = await p.locator('#toast').innerText().catch(() => ''); if (tmsg) console.log('TOAST:', tmsg); await p.waitForURL(/#\/orders\/o/); await p.waitForSelector('h1:has-text("طلب #")');
  ok('فُتح الطلب وظهر العربون والمتبقي', /المتبقي\s*20,000/.test((await txt(p)).replace(/\n/g, ' ')) || /20,000/.test(await txt(p)));
  const orderUrl = p.url(); const orderId = orderUrl.split('/').pop();
  ok('الاستقبال لا يرى زر القص ولا الفحص', !(await p.locator('button:has-text("تم القص"), a:has-text("فحص الجودة")').count()));
  await p.screenshot({ path: OUT + '/order-detail-desktop.png', fullPage: true });
  // ----- بدون إنترنت: عملية تُحفظ محلياً ثم تُرسل -----
  await rec.ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  await p.goto(BASE + '/#/customers'); await p.waitForSelector('h1:has-text("العملاء")'); await p.click('button:has-text("+ عميل")');
  await p.fill('.sheet input >> nth=0', 'عميل دون إنترنت'); await p.click('.sheet button:has-text("حفظ")'); await p.waitForTimeout(800);
  const chipOff = await p.innerText('#syncchip'); ok('دون إنترنت: الشارة تعرض عملية معلّقة', /دون اتصال|للإرسال/.test(chipOff) && /1/.test(chipOff), chipOff);
  ok('العميل ظهر محلياً فوراً', /عميل دون إنترنت/.test(await txt(p)));
  await p.reload().catch(() => {}); // إعادة تحميل دون إنترنت: يبقى المحلي
  await rec.ctx.setOffline(false); await p.waitForTimeout(500); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForFunction(() => /متزامن/.test(document.querySelector('#syncchip')?.textContent || ''), null, { timeout: 12000 }).catch(() => {});
  ok('بعد عودة الاتصال: متزامن ولا عمليات معلّقة', /متزامن/.test(await p.innerText('#syncchip').catch(() => '')), await p.innerText('#syncchip').catch(() => 'x'));
  // ----- القصّاص ثم الخياط -----
  const cut = await newCtx('cut1'); await cut.p.goto(BASE + '/#/orders/' + orderId); await cut.p.waitForSelector('button:has-text("تم القص")'); await cut.p.click('button:has-text("تم القص")'); await cut.p.waitForSelector('.chip:has-text("تم القص")');
  ok('القصّاص نقل الثوب للقص', true); ok('القصّاص لا يرى فحص الجودة', !(await cut.p.locator('a:has-text("فحص الجودة")').count())); await cut.ctx.close();
  const tai = await newCtx('tail1'); await tai.p.goto(BASE + '/#/orders/' + orderId); await tai.p.click('button:has-text("بدء الخياطة")'); await tai.p.fill('.sheet input >> nth=0', 'الخياط بشار'); await tai.p.click('.sheet button:has-text("حفظ")'); await tai.p.waitForSelector('button:has-text("إرسال للفحص")'); await tai.p.click('button:has-text("إرسال للفحص")'); await tai.p.waitForSelector('.chip:has-text("بانتظار الفحص")');
  ok('الخياط أرسل الثوب للفحص', true); await tai.ctx.close();
  // ----- المفتش: لا اعتماد مع قياس خارج التحمل، رفض بسبب، إصلاح، إعادة فحص، ثم اعتماد -----
  const qc = await newCtx('qc1', { width: 390, height: 844 }); const q = qc.p;
  const APPROVE = 'button:has-text("اعتماد: اجتاز")', REJECT = 'button:has-text("رفض: يحتاج إصلاحاً")';
  await q.goto(BASE + '/#/qc'); await q.waitForSelector('.list a'); await q.click('.list a');
  await q.waitForSelector('.mbig');
  const ins = q.locator('.mbig'); const qn = await ins.count();
  ok('كل مقاس له خانة فعلي كبيرة (≥44px)', qn >= 8 && (await ins.first().boundingBox()).height >= 44, String(qn));
  ok('زر الاعتماد معطَّل قبل إدخال القياسات', await q.locator(APPROVE).isDisabled());
  ok('لوحة «ما يمنع الاعتماد» تعرض السبب', /لم تُسجَّل قياسات/.test(await q.innerText('.blockers')));
  ok('كل قياس يعرض المطلوب والفرق', await q.locator('.mcell .mreq b').count() === qn && await q.locator('.mcell .mdiff .dv').count() === qn);
  for (let i = 0; i < qn; i++) await ins.nth(i).fill(await q.locator('.mcell .mreq b').nth(i).innerText());
  await ins.nth(1).fill('48'); // الكتف: بعيد عن المطلوب
  await q.waitForTimeout(150);
  ok('قياس خارج التحمل يعطّل الاعتماد ويعرض السبب والفرق', (await q.locator(APPROVE).isDisabled()) && /خارج التحمل/.test(await q.innerText('.mcell.bad')) && /بمقدار/.test(await q.innerText('.mcell.bad')));
  ok('الرفض معطَّل دون كتابة سبب الرفض', await q.locator(REJECT).isDisabled());
  await junk(q, 'فحص الجودة'); await q.screenshot({ path: OUT + '/qc-mobile-bad.png', fullPage: true });
  await q.fill('textarea[aria-label="سبب الرفض"]', 'الكتف أوسع من المطلوب بسبع إنشات');
  await q.waitForTimeout(100); ok('بعد كتابة السبب يُفعَّل الرفض', await q.locator(REJECT).isEnabled());
  ok('الأزرار لا يغطيها شريط التنقل السفلي', await q.evaluate(() => { const b = [...document.querySelectorAll('.qc-actions button')].pop().getBoundingClientRect(); const nav = document.querySelector('.bottom'); return !nav || getComputedStyle(nav).display === 'none' || b.bottom <= nav.getBoundingClientRect().top + 1 || scrollY + innerHeight < document.documentElement.scrollHeight; }));
  await q.click(REJECT); await q.waitForSelector('h1:has-text("الجودة")');
  await q.waitForTimeout(600); const qt = (await txt(q)).replace(/\s+/g, ' '); ok('الثوب المرفوض ظهر في «رُفضت وتحتاج إصلاحاً»', /رُفضت وتحتاج إصلاحاً \(1\)/.test(qt), qt.slice(0, 300));
  // الخياط: لا إعادة للخياطة دون وصف الإصلاح
  const t2 = await newCtx('tail1'); await t2.p.goto(BASE + '/#/orders/' + orderId); await t2.p.click('button:has-text("إعادة للإصلاح")'); await t2.p.waitForSelector('.sheet');
  ok('الخياط يرى سبب الرفض السابق', /الكتف أوسع/.test(await t2.p.innerText('.sheet')));
  await t2.p.click('.sheet button:has-text("حفظ")'); await t2.p.waitForTimeout(400); ok('لا إعادة للخياطة دون وصف الإصلاح', await t2.p.locator('.sheet').count() === 1);
  await t2.p.fill('.sheet textarea', 'ضُيّق الكتف وأُعيد الكي'); await t2.p.click('.sheet button:has-text("حفظ")'); await t2.p.waitForSelector('button:has-text("إرسال للفحص")'); await t2.p.click('button:has-text("إرسال للفحص")'); await t2.p.waitForSelector('.chip:has-text("بانتظار الفحص")');
  ok('الخياط أعاد الثوب بعد الإصلاح', true); await t2.ctx.close();
  await q.reload(); await q.waitForSelector('.top'); await q.goto(BASE + '/#/qc'); await q.waitForSelector('h2:has-text("بانتظار الفحص (1)")', { timeout: 15000 }); await q.click('section:has(h2:has-text("بانتظار الفحص")) .list a'); await q.waitForSelector('.mbig');
  ok('إعادة الفحص تعرض سبب الرفض السابق وما أُصلح', /الكتف أوسع/.test(await q.innerText('.qc-prev')) && /ضُيّق الكتف/.test(await q.innerText('.qc-prev')));
  for (let i = 0; i < qn; i++) await ins.nth(i).fill(await q.locator('.mcell .mreq b').nth(i).innerText());
  ok('بنود الجودة غير مؤشرة تمنع الاعتماد', await q.locator(APPROVE).isDisabled());
  for (const c of await q.locator('section:has-text("بنود الجودة") input[type=checkbox]').all()) await c.check();
  await q.waitForTimeout(100); ok('بعد التطابق وكل البنود: الاعتماد متاح', await q.locator(APPROVE).isEnabled());
  await junk(q, 'إعادة الفحص'); await q.screenshot({ path: OUT + '/qc-mobile-ok.png', fullPage: true });
  await q.click(APPROVE); await q.waitForSelector('h1:has-text("الجودة")'); await q.waitForSelector('#syncchip:has-text("متزامن")', { timeout: 15000 }); 
  await q.goto(BASE + '/#/orders/' + orderId); await q.waitForSelector('.chip:has-text("اجتاز الفحص")', { timeout: 15000 }).catch(async () => { console.log('DUMP', (await q.innerText('body')).slice(0, 900), '| chip:', await q.innerText('#syncchip')); }); ok('الثوب اجتاز الفحص بعد الإصلاح', await q.locator('.chip:has-text("اجتاز الفحص")').count() > 0);
  ok('سجل الإصلاحات يظهر في بطاقة الثوب', /ضُيّق الكتف/.test(await txt(q))); await qc.ctx.close();
  // ----- الاستقبال: السداد والتسليم -----
  await p.goto(BASE + '/#/orders/' + orderId); await p.waitForSelector('button:has-text("تسليم")', { timeout: 10000 });
  await p.click('button:has-text("تسليم")'); await p.waitForSelector('.sheet'); ok('التسليم بمتبقٍ يطلب تأكيد الدين', /تسليم بالدين/.test(await p.innerText('.sheet')));
  await p.click('.sheet button:has-text("تأكيد التسليم")'); await p.waitForTimeout(300); ok('لا تسليم بالدين دون تأكيد وسبب', await p.locator('.sheet').count() === 1);
  await p.click('.sheet .btn.ghost'); await p.click('button:has-text("+ سند")'); await p.waitForSelector('.sheet');
  await p.click('.sheet button:has-text("تسجيل")'); await p.waitForTimeout(500); await p.waitForSelector('.sheet', { state: 'detached' }, { timeout: 5000 }).catch(() => {});
  await p.reload(); await p.waitForSelector('button:has-text("تسليم")'); await p.click('button:has-text("تسليم")'); await p.click('.sheet button:has-text("تأكيد التسليم")'); await p.waitForSelector('.chip:has-text("سُلِّم")');
  ok('سُلِّم الطلب بعد السداد والجودة', /سُلِّم/.test(await txt(p)));
  // ----- المالك: الإدارة والتقارير والنسخ -----
  const ow = await newCtx('owner'); const o = ow.p;
  await o.goto(BASE + '/#/reports'); await o.waitForSelector('h1:has-text("تقارير")'); await junk(o, 'التقارير'); ok('تقرير الجودة يعرض نتيجة أول فحص', /0%|100%|\d+%/.test(await txt(o)));
  await o.goto(BASE + '/#/admin'); await o.waitForSelector('table'); ok('الإدارة تعرض المستخدمين', /rec1/.test(await txt(o)));
  await o.click('button:has-text("سجل التدقيق")'); await o.waitForSelector('table:has-text("العملية")'); const audit = await txt(o); ok('سجل التدقيق يسجّل الأشخاص والعمليات', /فحص جودة/.test(audit) && /مفتش الجودة/.test(audit) && /تسليم/.test(audit));
  await o.screenshot({ path: OUT + '/admin-audit.png', fullPage: true });
  await o.goto(BASE + '/#/finance'); await o.waitForSelector('h1:has-text("المالية")'); ok('المالية تحذّر من غياب المصروفات', /لم تُسجَّل مصروفات/.test(await txt(o)));
  await o.screenshot({ path: OUT + '/finance.png', fullPage: true });
  await junk(o, 'المالية'); await o.goto(BASE + '/#/home'); await o.waitForSelector('.tiles'); await junk(o, 'الرئيسية'); await o.screenshot({ path: OUT + '/home-desktop.png' });
  await ow.ctx.close();
  // ----- الجوال: الرئيسية والطلبات -----
  const mob = await newCtx('rec1', { width: 390, height: 844 }); await mob.p.goto(BASE + '/#/orders'); await mob.p.waitForSelector('.cards'); await mob.p.selectOption('.bar select', 'all'); await mob.p.waitForSelector('.ocard'); await mob.p.screenshot({ path: OUT + '/orders-mobile.png' });
  await mob.p.goto(BASE + '/#/orders/new'); await mob.p.waitForSelector('select'); await mob.p.screenshot({ path: OUT + '/new-order-mobile.png', fullPage: true });
  const overflow = await mob.p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2); ok('لا تمرير أفقي في الجوال', !overflow);
  // الخروج يمسح بيانات الجهاز
  await mob.p.evaluate(() => { document.querySelector('.top .btn.ghost').click(); }); await mob.p.waitForSelector('.sheet'); mob.p.once('dialog', (d) => d.accept()); await mob.p.click('.sheet button:has-text("تسجيل الخروج")'); await mob.p.waitForSelector('.login');
  const dbs = await mob.p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => n.startsWith('miyar-')));
  ok('الخروج يمسح بيانات الجهاز المحلية', dbs.length === 0, JSON.stringify(dbs));
  await browser.close(); srv.kill(); rmSync(dir, { recursive: true, force: true });
  ok('لا أخطاء في وحدة التحكم', errs.length === 0, JSON.stringify(errs.slice(0, 5)));
  const bad = results.filter((r) => !r[1]).length; console.log(`\n${results.length - bad}/${results.length} نجح`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('E2E CRASH', e); process.exit(2); });
