// يبني موقع العرض التجريبي الثابت (ببيانات مصطنعة) في مجلد site/ ليُنشر على Vercel.
// لا يحوي أي اتصال بقاعدة بيانات ولا أسرار: كل شيء يعمل داخل المتصفح.
import { mkdirSync, copyFileSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import './build-demo.js';
mkdirSync('site/fonts', { recursive: true });
writeFileSync('site/index.html', readFileSync('dist/demo.html', 'utf8').replace(/url\(\/fonts\//g, 'url(fonts/'));
for (const f of readdirSync('public/fonts')) if (f.endsWith('.woff2')) copyFileSync('public/fonts/' + f, 'site/fonts/' + f);
console.log('site/ جاهز: index.html + fonts (ترويسات الأمان في vercel.json بجذر المشروع)');
