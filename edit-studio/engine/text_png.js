// Render text overlays to transparent full-frame PNGs with Chromium (correct Arabic shaping + RTL).
// stdin: {"w":1080,"h":1920,"items":[{"html": "<full html>", "out": "/path.png"}]}
const { chromium } = require('playwright');
(async () => {
  const job = JSON.parse(require('fs').readFileSync(0, 'utf8'));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: job.w, height: job.h } });
  for (const it of job.items) {
    await page.setContent(it.html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: it.out, omitBackground: true });
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
