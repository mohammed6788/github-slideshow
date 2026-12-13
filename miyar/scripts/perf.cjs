// قياس زمن الفتح على شبكة ضعيفة محاكاة: أول زيارة (باردة) ثم زيارة ثانية (دافئة).
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const { mkdtempSync, rmSync } = require('node:fs'); const { tmpdir } = require('node:os'); const { join } = require('node:path');
const PORT = 8797, BASE = `http://127.0.0.1:${PORT}`, PW = 'Own-' + require('node:crypto').randomBytes(12).toString('hex');
const PROFILE = { offline: false, latency: 300, downloadThroughput: 50 * 1024, uploadThroughput: 25 * 1024 }; // ~400kbps
(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'miyar-perf-')); const srv = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT, MIYAR_DB: join(dir, 'p.db'), MIYAR_OWNER_PASSWORD: PW }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /يعمل/.test(String(d)) && r()));
  const browser = await chromium.launch(); const ctx = await browser.newContext({ locale: 'ar', viewport: { width: 390, height: 844 } });
  const run = async (label, login) => {
    const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', PROFILE);
    let bytes = 0, reqs = 0; cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; reqs++; });
    const t0 = Date.now(); await p.goto(BASE, { waitUntil: 'commit' });
    await p.waitForSelector(login ? '#lu' : '.top', { timeout: 120000 }); const tUI = Date.now() - t0;
    if (login) { await p.fill('#lu', 'owner'); await p.fill('#lp', PW); await p.click('button[type=submit]'); await p.waitForSelector('.top', { timeout: 120000 }); }
    const tApp = Date.now() - t0; await p.waitForTimeout(500);
    console.log(`${label}: شاشة أولى ${(tUI / 1000).toFixed(1)}ث | جاهز ${(tApp / 1000).toFixed(1)}ث | ${(bytes / 1024).toFixed(0)} كيلوبايت في ${reqs} طلب`); await p.close();
  };
  await run('زيارة أولى (باردة)', true); await new Promise((r) => setTimeout(r, 1500)); await run('زيارة ثانية (دافئة)', false); await run('زيارة ثالثة', false);
  await browser.close(); srv.kill(); rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(2); });
