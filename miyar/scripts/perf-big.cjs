// قياس الفتح بحجم قريب من محل حقيقي (بيانات مصطنعة مولَّدة): ~840 عميلاً و~850 طلباً وآلاف الأحداث، مع شبكة ضعيفة ومعالج أبطأ 4 مرات.
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const { mkdtempSync, rmSync } = require('node:fs'); const { tmpdir } = require('node:os'); const { join } = require('node:path'); const crypto = require('node:crypto');
const PORT = 8796, BASE = `http://127.0.0.1:${PORT}`, OPW = 'Own-' + crypto.randomBytes(12).toString('hex'), RPW = 'Rc-' + crypto.randomBytes(12).toString('hex');
const N = +process.env.ORDERS || 850; let k = 0; const uid = (p) => `${p}_${(k++).toString(36)}${crypto.randomBytes(4).toString('hex')}`;
const C = require('../shared/core.js'); const g = C.GARMENTS['ثوب سعودي']; const options = Object.fromEntries(g.groups.map((gr) => [gr.key, gr.options[0]]));
const meas = Object.fromEntries(g.meas.map((m, i) => [m, 20 + i]));
(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'miyar-big-')); const srv = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT, MIYAR_DB: join(dir, 'b.db'), MIYAR_OWNER_PASSWORD: OPW }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /يعمل/.test(String(d)) && r()));
  const api = async (ck, path, body) => { const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'miyar', cookie: ck }, body: JSON.stringify(body || {}) }); return { r, j: await r.json().catch(() => ({})) }; };
  const oc = (await api('', '/api/login', { username: 'owner', password: OPW })).r.headers.get('set-cookie').split(';')[0];
  await api(oc, '/api/users', { username: 'rec1', name: 'سلمى', role: 'reception', password: RPW });
  const rc = (await api('', '/api/login', { username: 'rec1', password: RPW })).r.headers.get('set-cookie').split(';')[0];
  let ops = []; const flush = async () => { while (ops.length) { const b = ops.splice(0, 100); const x = await api(rc, '/api/sync', { cursor: 0, ops: b }); if ((x.j.rejected || []).length) throw new Error(JSON.stringify(x.j.rejected[0])); } };
  const E = (type, payload) => ({ id: uid('e'), type, payload });
  for (let i = 0; i < N; i++) {
    const cid = uid('c'), mid = uid('m'), oid = uid('o'); const nit = i % 3 === 0 ? 2 : 1;
    ops.push(E('customer.create', { id: cid, name: 'عميل ' + i, phone: '77' + String(1000000 + i) }), E('measure.add', { id: mid, customerId: cid, garmentType: 'ثوب سعودي', values: meas }));
    ops.push(E('order.create', { id: oid, no: 'B' + i, customerId: cid, dueDate: '2026-12-20', urgent: false, notes: '', total: 30000, deposit: 10000, depositId: uid('p'), depositMethod: 'نقداً', items: Array.from({ length: nit }, () => ({ id: uid('i'), garmentType: 'ثوب سعودي', fabric: 'قماش', color: 'أبيض', options, measureSetId: mid })) }));
    if (i % 2) ops.push(E('payment.add', { id: uid('p'), orderId: oid, kind: 'payment', amount: 5000, currency: 'YER', method: 'نقداً' }));
    if (ops.length >= 300) await flush();
  } await flush();
  const total = (await api(oc, '/api/sync', { cursor: 0, ops: [] })).j; console.log(`بيانات مصطنعة: ${N} طلباً. أول صفحة من المزامنة: ${total.events.length} حدثاً، more=${total.more}`);
  const browser = await chromium.launch(); const ctx = await browser.newContext({ locale: 'ar', viewport: { width: 390, height: 844 } });
  const NET = process.env.NET === 'fast' ? null : { offline: false, latency: 300, downloadThroughput: 50 * 1024, uploadThroughput: 25 * 1024 };
  const run = async (label, login) => {
    const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); if (NET) await cdp.send('Network.emulateNetworkConditions', NET); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0, reqs = 0; cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; reqs++; });
    if (process.env.CPUPROF && !login) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
    const t0 = Date.now(); await p.goto(BASE, { waitUntil: 'commit' }); await p.waitForSelector(login ? '#lu' : '.top', { timeout: 240000 }); const tUI = Date.now() - t0;
    if (login) { await p.fill('#lu', 'rec1'); await p.fill('#lp', RPW); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 240000 }); }
    const tApp = Date.now() - t0; if (process.env.CPUPROF && !login) { const { profile } = await cdp.send('Profiler.stop'); const dt = profile.timeDeltas; const self = new Map(); profile.samples.forEach((id, i) => self.set(id, (self.get(id) || 0) + (dt[i] || 0))); const byFn = new Map(); for (const n of profile.nodes) { const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`; byFn.set(k, (byFn.get(k) || 0) + (self.get(n.id) || 0)); } console.log('  أثقل الدوال (مللي ثانية، المعالج مبطّأ ×4):'); [...byFn].sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([k, v]) => console.log('   ', Math.round(v / 1000), k)); }
    await p.waitForSelector('#syncchip:has-text("متزامن")', { timeout: 240000 }); const tSync = Date.now() - t0;
    if (process.env.PROFILE) { const m = await p.evaluate(() => { const t = {}; for (const e of performance.getEntriesByType('measure')) t[e.name] = Math.round(e.duration); return t; }); console.log('  تفصيل:', JSON.stringify(m)); }
    console.log(`${label}: شاشة أولى ${(tUI / 1000).toFixed(1)}ث | التطبيق ظاهر ${(tApp / 1000).toFixed(1)}ث | متزامن ${(tSync / 1000).toFixed(1)}ث | ${(bytes / 1024).toFixed(0)} كيلوبايت في ${reqs} طلب`); await p.close();
  };
  await run('زيارة أولى (تنزيل كل البيانات)', true); await new Promise((r) => setTimeout(r, 1500)); await run('زيارة ثانية', false); await run('زيارة ثالثة', false);
  await browser.close(); srv.kill(); rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(2); });
