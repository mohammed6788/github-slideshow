// يجمع الواجهة (public) والقواعد المشتركة (shared) في deploy/public ليقدّمها Vercel كملفات ثابتة.
import { cpSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const here = fileURLToPath(new URL('.', import.meta.url)), root = resolve(here, '..');
const out = resolve(here, 'public');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const skip = (f) => /demo|\.map$/.test(f); // ملفات العرض التجريبي لا تدخل نسخة الإنتاج
cpSync(resolve(root, 'public'), out, { recursive: true, filter: (f) => !skip(f.split('/').pop()) });
cpSync(resolve(root, 'shared'), resolve(out, 'shared'), { recursive: true, filter: (f) => !skip(f.split('/').pop()) });
// الدالة السحابية تحتاج server وshared بجوار node_modules الخاصة بمجلد deploy
for (const d of ['server', 'shared']) { rmSync(resolve(here, d), { recursive: true, force: true }); cpSync(resolve(root, d), resolve(here, d), { recursive: true }); }
if (!existsSync(resolve(out, 'index.html'))) throw new Error('index.html مفقود');
console.log('جاهز: deploy/public');
