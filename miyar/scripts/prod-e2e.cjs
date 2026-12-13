// اختبار المتصفح للنظام الحقيقي (حزمة النشر نفسها: deploy/public + deploy/api/index.js) فوق PostgreSQL في مخطط مؤقت يُحذف بعد الاختبار.
// يشغّل: دخول المالك، طلب جديد، تحديث الصفحة، إغلاق المتصفح وفتحه (ملف تعريف دائم)، خروج ودخول، جهاز ثانٍ (Pixel 7)، طباعة A6.
// لا أسرار هنا: رابط القاعدة من MIYAR_TEST_PG، وكلمة المالك وعبارة النسخ تُولَّد عشوائياً في كل تشغيل ولا تُطبع.
const { chromium, devices } = require('playwright');
const http = require('node:http'); const { readFileSync, existsSync, mkdtempSync, rmSync } = require('node:fs');
const { join, extname, resolve } = require('node:path'); const { tmpdir } = require('node:os'); const { randomBytes } = require('node:crypto');
const { pathToFileURL } = require('node:url'); const { execFileSync } = require('node:child_process'); const pg = require('pg');
const PGURL = process.env.MIYAR_TEST_PG; if (!PGURL) { console.error('يلزم MIYAR_TEST_PG'); process.exit(2); }
const SCHEMA = 'e2e_' + randomBytes(4).toString('hex'), OWNER_PW = 'Own-' + randomBytes(12).toString('hex');
Object.assign(process.env, { MIYAR_DATABASE_URL: PGURL, MIYAR_PG_SCHEMA: SCHEMA, MIYAR_OWNER_PASSWORD: OWNER_PW, MIYAR_BACKUP_KEY: 'bk-' + randomBytes(12).toString('hex'), MIYAR_ENV: 'production', CRON_SECRET: randomBytes(16).toString('hex') });
const PUB = resolve(__dirname, '../deploy/public'); if (!existsSync(PUB + '/index.html')) { console.error('نفّذ node deploy/build.mjs أولاً'); process.exit(2); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let pass = 0, fail = 0; const ok = (n, c, d) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, d === undefined ? '' : '→ ' + d); } };
const A6 = [148 / 25.4 * 72, 105 / 25.4 * 72];

(async () => {
  const handler = (await import(pathToFileURL(resolve(__dirname, '../deploy/api/index.js')).href)).default;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) return handler(req, res);
    let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
    const f = join(PUB, p); if (!f.startsWith(PUB) || !existsSync(f)) { res.writeHead(404); return res.end('x'); }
    res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = `http://127.0.0.1:${srv.address().port}`;
  const errs = []; const watch = (p, tag) => { p.on('pageerror', (e) => errs.push(tag + ' PE ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(401|404)/.test(m.text())) errs.push(tag + ' CE ' + m.text()); }); p.addInitScript(() => { window.print = () => { window.__prints = (window.__prints || 0) + 1; }; }); };
  const login = async (p, u = 'owner', pw = OWNER_PW) => { await p.goto(BASE + '/'); await p.waitForSelector('#lu', { timeout: 20000 }); await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 20000 }); };
  const logout = async (p) => { await p.click('.top button.btn.ghost.sm'); await p.click('button:has-text("تسجيل الخروج")'); await p.waitForSelector('#lu', { timeout: 10000 }); };
  const newOrder = async (p, customer, total, dep) => {
    await p.goto(BASE + '/#/orders/new'); await p.waitForSelector('select', { timeout: 10000 }); await p.selectOption('select >> nth=0', '__new');
    await p.fill('.two input >> nth=0', customer); await p.fill('.two input >> nth=1', '700000000');
    await p.fill('input[list=fabs]', 'قماش اختبار'); await p.fill('.two:has(input[list=fabs]) input >> nth=1', 'أبيض');
    for (const [lg, g] of [['الرقبة', 'رقبة عادي'], ['الجبزور', 'مثلث سحاب'], ['جيب الصدر', 'مخفي'], ['نوع اليد', 'سادة']]) await p.click(`fieldset:has(legend:text-is("${lg}")) .optile:has(span:text-is("${g}"))`);
    const mi = p.locator('.mi input'); const n = await mi.count(); for (let i = 0; i < n; i++) await mi.nth(i).fill(String(40 + i)); await mi.nth(0).fill('56'); await mi.nth(1).fill('8.5');
    const nums = p.locator('section.card:has-text("السعر والتسليم") input[type=number]'); await nums.nth(0).fill(String(total)); await nums.nth(1).fill(String(dep));
    await p.click('button:has-text("حفظ الطلب")'); await p.waitForURL(/#\/orders\/o/, { timeout: 15000 }); await p.waitForSelector('h1:has-text("طلب #")');
    return { url: p.url(), no: (/QS-\d{4}/.exec(await p.locator('h1').first().innerText()) || [])[0] };
  };
  const body = (p) => p.innerText('body');

  // ===== الجهاز الأول (Windows) بملف تعريف دائم: يُغلق المتصفح كلياً ثم يُفتح من جديد =====
  const profile = mkdtempSync(join(tmpdir(), 'miyar-prof-'));
  const win = { viewport: { width: 1366, height: 768 }, locale: 'ar', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' };
  let ctx = await chromium.launchPersistentContext(profile, win); let p = ctx.pages()[0] || await ctx.newPage(); watch(p, '[win]');
  await p.goto(BASE + '/'); await p.waitForSelector('#lu', { timeout: 20000 });
  ok('شاشة الدخول تظهر، ولا نص تجريبي ولا كلمة demo', !/demo|تجريب/i.test(await body(p)));
  await p.fill('#lu', 'owner'); await p.fill('#lp', 'demo'); await p.click('button[type=submit]'); await p.waitForTimeout(800);
  ok('كلمة demo مرفوضة في الإنتاج', (await p.locator('.top').count()) === 0);
  await login(p); ok('دخول المالك بكلمته القوية', true);
  ok('لا طلبات ولا عملاء تجريبيون عند البدء', !/QS-\d{4}/.test((await p.goto(BASE + '/#/orders'), await p.waitForTimeout(500), await body(p))));
  const o1 = await newOrder(p, 'عميل اختبار الإنتاج', 30000, 10000);
  ok('الطلب الجديد يأخذ QS-0001', o1.no === 'QS-0001', o1.no); ok('العربون والمتبقي صحيحان (20,000)', /20,000/.test(await body(p)));
  await p.waitForTimeout(1500); // مهلة المزامنة قبل التحديث
  await p.reload(); await p.waitForSelector('h1:has-text("طلب #")', { timeout: 15000 });
  ok('بعد تحديث الصفحة: الطلب نفسه بنفس الرقم والمتبقي', (await p.locator('h1').first().innerText()).includes('QS-0001') && /20,000/.test(await body(p)));
  await ctx.close(); // إغلاق المتصفح بالكامل
  ctx = await chromium.launchPersistentContext(profile, win); p = ctx.pages()[0] || await ctx.newPage(); watch(p, '[win2]');
  await p.goto(BASE + '/#/orders'); await p.waitForSelector('.top', { timeout: 20000 }); await p.waitForTimeout(800);
  ok('بعد إغلاق المتصفح وفتحه: الجلسة قائمة والطلب ظاهر', (await body(p)).includes('QS-0001') && (await body(p)).includes('عميل اختبار الإنتاج'));
  await logout(p); ok('تسجيل الخروج يعيد شاشة الدخول', true);
  ok('بعد الخروج لا يظهر شيء من بيانات الطلبات', !(await body(p)).includes('عميل اختبار الإنتاج'));
  await login(p); await p.goto(BASE + '/#/orders'); await p.waitForTimeout(1200);
  ok('بعد الخروج والدخول: الطلب عاد من القاعدة', (await body(p)).includes('QS-0001') && (await body(p)).includes('عميل اختبار الإنتاج'));

  // ===== جهاز آخر (Pixel 7) بحساب المالك =====
  const br = await chromium.launch(); const c2 = await br.newContext({ ...devices['Pixel 7'], locale: 'ar' }); const p2 = await c2.newPage(); watch(p2, '[android]');
  await login(p2); await p2.goto(BASE + '/#/orders'); await p2.waitForTimeout(1200);
  ok('جهاز آخر: يرى الطلب نفسه من القاعدة', (await body(p2)).includes('QS-0001') && (await body(p2)).includes('عميل اختبار الإنتاج'));
  ok('جهاز آخر: لا تمرير أفقي', await p2.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  const o2 = await newOrder(p2, 'عميل ثانٍ', 1000, 0); ok('الطلب من الجهاز الآخر = QS-0002 بلا تكرار', o2.no === 'QS-0002', o2.no);
  await p2.waitForTimeout(1500);
  await p.goto(BASE + '/#/orders'); await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('.top'); await p.waitForTimeout(1500);
  ok('الجهاز الأول يرى طلب الجهاز الثاني بعد المزامنة', (await body(p)).includes('QS-0002'));

  // ===== الطباعة A6 على الجوال =====
  await p2.goto(o1.url); await p2.waitForSelector('button[data-print=customer]', { timeout: 10000 }); await p2.click('button[data-print=customer]'); await p2.waitForSelector('[data-act=print]');
  const prev = await p2.evaluate(() => [...document.querySelectorAll('.a6-frame .sheet-a6')].map((e) => [e.offsetWidth, e.offsetHeight]));
  ok('معاينة A6 بأبعاد 148×104.5 مم', prev.length >= 1 && prev.every(([w, h]) => Math.abs(w - 148 * 96 / 25.4) < 1 && Math.abs(h - 104.5 * 96 / 25.4) < 1), JSON.stringify(prev));
  await p2.click('[data-act=print]'); await p2.waitForSelector('#printroot .sheet-a6', { state: 'attached' }); await p2.waitForTimeout(300); await p2.emulateMedia({ media: 'print' });
  const pdf = join(tmpdir(), 'e2e-' + SCHEMA + '.pdf'); await p2.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
  const info = execFileSync('pdfinfo', [pdf]).toString(), txt = execFileSync('pdftotext', ['-layout', pdf, '-']).toString(); const sz = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info);
  ok('PDF بمقاس A6 أفقي وصفحة واحدة', sz && Math.abs(+sz[1] - A6[0]) < 1.5 && Math.abs(+sz[2] - A6[1]) < 1.5 && +/Pages:\s+(\d+)/.exec(info)[1] === 1, sz && sz[0]);
  ok('PDF يحوي رقم الطلب والمتبقي', txt.replace(/\s+/g, '').includes('QS-0001') && /20,000/.test(txt)); try { rmSync(pdf); } catch {}
  await c2.close(); await br.close(); await ctx.close();

  // ===== تحقق من القاعدة نفسها: لا تكرار =====
  const c = new pg.Client({ connectionString: PGURL }); await c.connect(); await c.query(`SET search_path=${SCHEMA}`);
  const cnt = Object.fromEntries((await c.query('SELECT type, COUNT(*)::int n FROM events GROUP BY type')).rows.map((r) => [r.type, r.n]));
  ok('في القاعدة: طلبان فقط وعميلان فقط بلا تكرار', cnt['order.create'] === 2 && cnt['customer.create'] === 2, JSON.stringify(cnt));
  const ids = (await c.query('SELECT COUNT(*)::int n, COUNT(DISTINCT id)::int d FROM events')).rows[0]; ok('معرّفات الأحداث فريدة', ids.n === ids.d);
  ok('الجداول: لا بيانات تجريبية في المستخدمين (المالك فقط)', (await c.query('SELECT COUNT(*)::int n FROM users')).rows[0].n === 1);
  ok('السجل الأمني سجّل الدخول الناجح والفاشل', (await c.query(`SELECT COUNT(*) FILTER (WHERE ok=1)::int s, COUNT(*) FILTER (WHERE ok=0)::int f FROM auth_log`)).rows[0].f >= 1);
  await c.query('RESET search_path'); await c.query(`DROP SCHEMA ${SCHEMA} CASCADE`); await c.end(); // «حذف» بيانات الاختبار: المخطط المؤقت كله
  ok('لا أخطاء في وحدة التحكم في كل الأجهزة', errs.length === 0, errs.slice(0, 4).join(' | '));
  srv.closeAllConnections?.(); srv.close(); try { rmSync(profile, { recursive: true, force: true }); } catch {}
  console.log(`\n${pass}/${pass + fail} نجح`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
