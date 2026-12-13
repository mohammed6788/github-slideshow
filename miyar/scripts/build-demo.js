// يبني صفحة تجريبية واحدة (HTML) ببيانات مصطنعة: dist/demo.html. للعرض فقط.
import { buildSync } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const out = buildSync({ entryPoints: ['public/demo-entry.js'], bundle: true, format: 'iife', write: false, minify: true, target: 'es2020', legalComments: 'none' });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync('public/style.css', 'utf8'); const guard = readFileSync('public/boot-guard.js', 'utf8');
const html = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex"><title>Meyar · نسخة تجريبية</title><style>${css}</style></head>
<body><div id="app"><p class="boot">جارٍ التحميل…</p></div><script>${guard}</script><script>${js}</script></body></html>`;
mkdirSync('dist', { recursive: true }); writeFileSync('dist/demo.html', html); console.log('dist/demo.html', (html.length / 1024).toFixed(0) + ' KB');
