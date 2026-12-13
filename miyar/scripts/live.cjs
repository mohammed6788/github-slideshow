// اختبار الموقع المنشور (نسخة العرض ببيانات مصطنعة) بمحاكاة Windows وAndroid في Chromium.
// الاستعمال: node scripts/live.cjs https://example.vercel.app
// تنبيه: هذه محاكاة متصفح (حجم الشاشة، اللمس، User-Agent)، وليست جهازاً حقيقياً ولا طابعة حقيقية.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https:\/\//.test(BASE)) { console.error('أعطني رابط الموقع'); process.exit(2); }
const OUT = process.env.OUT || '/tmp/meyar-live'; mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const ok = (n, c, d) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, d === undefined ? '' : '→ ' + d); } };
const A6 = [148 / 25.4 * 72, 105 / 25.4 * 72];
const PROFILES = [
  ['Windows 10 Chrome 1366×768', { viewport: { width: 1366, height: 768 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', deviceScaleFactor: 1, locale: 'ar' }],
  ['Windows 11 Edge 1920×1080', { viewport: { width: 1920, height: 1080 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0', deviceScaleFactor: 1, locale: 'ar' }],
  ['Android Pixel 7', { ...devices['Pixel 7'], locale: 'ar' }],
  ['Android جوال صغير 360×640', { ...devices['Galaxy S9+'], viewport: { width: 360, height: 640 }, locale: 'ar' }],
];

(async () => {
  const browser = await chromium.launch();
  const r = await fetch(BASE + '/'); ok('الموقع يرد 200', r.status === 200, r.status);
  ok('ترويسات الأمان على الاستجابة', r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY', [...r.headers.keys()].join(','));
  const fr = await fetch(BASE + '/fonts/plex-ar-400.woff2'); ok('الخط يُخدَّم مخزَّناً سنة', fr.status === 200 && /immutable/.test(fr.headers.get('cache-control') || ''), fr.status + ' ' + fr.headers.get('cache-control'));
  const html = await (await fetch(BASE + '/')).text();
  ok('لا روابط قاعدة بيانات ولا أسرار في الصفحة', !/postgres(ql)?:\/\/|DATABASE_URL|MIYAR_OWNER_PASSWORD|MIYAR_BACKUP_KEY/.test(html));
  ok('الصفحة غير قابلة للفهرسة (noindex)', /name="robots" content="noindex"/.test(html));

  for (const [name, opt] of PROFILES) {
    const tag = (s) => `[${name}] ${s}`; const errs = []; const mobile = !!opt.isMobile;
    const ctx = await browser.newContext(opt); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push('PE ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('CE ' + m.text()); });
    await p.addInitScript(() => { window.print = () => { window.__prints = (window.__prints || 0) + 1; }; });
    const t0 = Date.now(); await p.goto(BASE + '/'); await p.waitForSelector('#lu', { timeout: 20000 }); const loadMs = Date.now() - t0;
    ok(tag('الصفحة تفتح وتعرض الدخول'), true, loadMs + 'ms'); console.log('   زمن الفتح:', loadMs, 'ms');
    const title = await p.title(); ok(tag('العنوان Meyar'), /^Meyar/.test(title), title);
    await p.waitForTimeout(600);
    ok(tag('خط IBM Plex Arabic محمَّل فعلاً'), await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check("16px 'IBM Plex Sans Arabic'", 'مِعيار'); }));
    ok(tag('لا تمرير أفقي في شاشة الدخول'), await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await p.screenshot({ path: `${OUT}/${name.replace(/\W+/g, '_')}_login.png` });

    await p.fill('#lu', 'reception'); await p.fill('#lp', 'demo'); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 15000 });
    ok(tag('دخول الاستقبال'), true);
    ok(tag('لا تمرير أفقي في الرئيسية'), await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (mobile) { const small = await p.evaluate(() => [...document.querySelectorAll('.bottom a, .bl, button.btn')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 40 || r.width < 40); }).length); ok(tag('أزرار اللمس ≥ 40px'), small === 0, small); }

    // ---- طلب جديد وحفظه ----
    await p.goto(BASE + '/#/orders/new'); await p.waitForSelector('select', { timeout: 10000 });
    await p.selectOption('select >> nth=0', '__new');
    await p.fill('.two input >> nth=0', 'عميل اختبار الموقع'); await p.fill('.two input >> nth=1', '700000000');
    await p.fill('input[list=fabs]', 'قماش اختبار'); await p.fill('.two:has(input[list=fabs]) input >> nth=1', 'أبيض');
    for (const [lg, g] of [['الرقبة', 'رقبة عادي'], ['الجبزور', 'مثلث سحاب'], ['جيب الصدر', 'مخفي'], ['نوع اليد', 'سادة']]) await p.click(`fieldset:has(legend:text-is("${lg}")) .optile:has(span:text-is("${g}"))`);
    const mi = p.locator('.mi input'); const n = await mi.count(); for (let i = 0; i < n; i++) await mi.nth(i).fill(String(40 + i));
    await mi.nth(0).fill('56'); await mi.nth(1).fill('8.5');
    const nums = p.locator('section.card:has-text("السعر والتسليم") input[type=number]'); await nums.nth(0).fill('30000'); await nums.nth(1).fill('10000');
    await p.click('button:has-text("حفظ الطلب")'); await p.waitForURL(/#\/orders\/o/, { timeout: 15000 }); await p.waitForSelector('h1:has-text("طلب #")');
    const h1 = await p.locator('h1').first().innerText(); const m = /QS-(\d{4})/.exec(h1);
    ok(tag('الطلب الجديد يأخذ رقم QS تلقائياً'), !!m, h1); const orderUrl = p.url();
    ok(tag('العربون والمتبقي صحيحان (20,000)'), /20,000/.test(await p.innerText('body')));
    await p.screenshot({ path: `${OUT}/${name.replace(/\W+/g, '_')}_order.png`, fullPage: true });
    // نسخة العرض تخزّن في الذاكرة عمداً (لا تبقى بعد تحديث الصفحة)، فنفحص الحفظ داخل الجلسة وظهور الطلب في القائمة
    await p.goto(BASE + '/#/orders'); await p.waitForSelector('input[type=search], input'); await p.waitForTimeout(400);
    ok(tag('الطلب المحفوظ يظهر في قائمة الطلبات بعميله ورقمه'), m && (await p.innerText('body')).includes('QS-' + m[1]) && (await p.innerText('body')).includes('عميل اختبار الموقع'));
    await p.goto(orderUrl); await p.waitForSelector('h1:has-text("طلب #")', { timeout: 10000 });
    ok(tag('فتح الطلب المحفوظ بالرابط يعيد البيانات نفسها'), m && (await p.locator('h1').first().innerText()).includes('QS-' + m[1]));
    // رقم الطلب التالي يزيد بواحد
    await p.goto(BASE + '/#/orders/new'); await p.waitForSelector('select');
    await p.selectOption('select >> nth=0', '__new'); await p.fill('.two input >> nth=0', 'عميل ثانٍ'); await p.fill('.two input >> nth=1', '700000001');
    await p.fill('input[list=fabs]', 'قماش'); await p.fill('.two:has(input[list=fabs]) input >> nth=1', 'أبيض');
    for (const [lg, g] of [['الرقبة', 'رقبة عادي'], ['الجبزور', 'مثلث سحاب'], ['جيب الصدر', 'مخفي'], ['نوع اليد', 'سادة']]) await p.click(`fieldset:has(legend:text-is("${lg}")) .optile:has(span:text-is("${g}"))`);
    const mi2 = p.locator('.mi input'); for (let i = 0; i < (await mi2.count()); i++) await mi2.nth(i).fill(String(40 + i));
    const n2 = p.locator('section.card:has-text("السعر والتسليم") input[type=number]'); await n2.nth(0).fill('1000'); await n2.nth(1).fill('0');
    await p.click('button:has-text("حفظ الطلب")'); await p.waitForURL(/#\/orders\/o/, { timeout: 15000 }); await p.waitForSelector('h1:has-text("طلب #")');
    const m2 = /QS-(\d{4})/.exec(await p.locator('h1').first().innerText()); ok(tag('الطلب الثاني = الأول + 1 (بلا تكرار)'), m && m2 && +m2[1] === +m[1] + 1, `${m && m[0]} → ${m2 && m2[0]}`);

    // ---- الطباعة A6 ----
    await p.goto(orderUrl); await p.waitForSelector('button[data-print=customer]', { timeout: 10000 });
    await p.click('button[data-print=customer]'); await p.waitForSelector('[data-act=print]');
    const prev = await p.evaluate(() => [...document.querySelectorAll('.a6-frame .sheet-a6')].map((e) => [e.offsetWidth, e.offsetHeight]));
    ok(tag('معاينة A6 بأبعاد 148×104.5 مم'), prev.length >= 1 && prev.every(([w, h]) => Math.abs(w - 148 * 96 / 25.4) < 1 && Math.abs(h - 104.5 * 96 / 25.4) < 1), JSON.stringify(prev));
    ok(tag('معاينة A6 لا تخرج عن الشاشة'), await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await p.screenshot({ path: `${OUT}/${name.replace(/\W+/g, '_')}_a6preview.png` });
    await p.click('[data-act=print]'); await p.waitForSelector('#printroot .sheet-a6', { state: 'attached' }); await p.waitForTimeout(300);
    await p.emulateMedia({ media: 'print' }); const f = `${OUT}/${name.replace(/\W+/g, '_')}_customer.pdf`; await p.pdf({ path: f, preferCSSPageSize: true, printBackground: true }); await p.emulateMedia({ media: 'screen' });
    const info = execFileSync('pdfinfo', [f]).toString(); const txt = execFileSync('pdftotext', ['-layout', f, '-']).toString();
    const sz = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info); const pages = +/Pages:\s+(\d+)/.exec(info)[1];
    ok(tag('PDF بمقاس A6 أفقي (148×105 مم)'), sz && Math.abs(+sz[1] - A6[0]) < 1.5 && Math.abs(+sz[2] - A6[1]) < 1.5, sz && sz[0]);
    ok(tag('PDF صفحة واحدة بلا صفحة فارغة'), pages === 1, pages);
    ok(tag('PDF يحوي رقم الطلب والمتبقي'), m && txt.replace(/\s+/g, '').includes('QS-' + m[1]) && /20,000/.test(txt), txt.slice(0, 120).replace(/\n/g, ' '));
    ok(tag('زر الطباعة استدعى window.print'), (await p.evaluate(() => window.__prints || 0)) >= 1);

    ok(tag('لا أخطاء في وحدة التحكم'), errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close(); console.log(`\n${pass}/${pass + fail} نجح`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
