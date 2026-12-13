// نسخ احتياطي مشفّر: AES-256-GCM، والمفتاح مشتق من عبارة سرية بـ scrypt. العبارة لا تُكتب في الكود ولا في الملف.
// يكشف GCM أي عبث بالملف أو خطأ في العبارة (يفشل فك التشفير ولا يعيد بيانات تالفة).
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdirSync, writeFileSync, readdirSync, unlinkSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const FORMAT = 'miyar-enc-backup';
const keyOf = (pass, salt) => scryptSync(String(pass), salt, 32, { N: 16384, r: 8, p: 1 });

export function encryptBackup(obj, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 12) throw new Error('عبارة التشفير يجب ألا تقل عن 12 حرفاً');
  const salt = randomBytes(16), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(passphrase, salt), iv);
  const data = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]);
  return { format: FORMAT, v: 1, kdf: 'scrypt', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
export function decryptBackup(env, passphrase) {
  if (env?.format !== FORMAT || env.v !== 1) throw new Error('ملف نسخة مشفّرة غير صالح');
  try {
    const d = createDecipheriv('aes-256-gcm', keyOf(passphrase, Buffer.from(env.salt, 'base64')), Buffer.from(env.iv, 'base64'));
    d.setAuthTag(Buffer.from(env.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(env.data, 'base64')), d.final()]).toString('utf8'));
  } catch { throw new Error('تعذّر فك التشفير: العبارة خاطئة أو الملف معدَّل'); }
}

const stamp = (d = new Date()) => d.toISOString().replace(/[:T.]/g, '-').slice(0, 23); // حتى الميلي ثانية: نسختان متتاليتان لا تُكتب إحداهما فوق الأخرى
// يكتب نسخة الآن (كتابة إلى ملف مؤقت ثم إعادة تسمية، فلا يبقى ملف نصف مكتوب) ويحذف الأقدم
export async function backupNow(store, dir, passphrase, keep = 28) {
  mkdirSync(dir, { recursive: true });
  const env = encryptBackup(await store.exportAll(), passphrase);
  let name = `miyar-${stamp()}.enc.json`; const tmp = join(dir, name + '.tmp');
  writeFileSync(tmp, JSON.stringify(env), { mode: 0o600 });
  renameSync(tmp, join(dir, name));
  const files = readdirSync(dir).filter((f) => /^miyar-.*\.enc\.json$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) unlinkSync(join(dir, f));
  return join(dir, name);
}
export const lastBackupAge = (dir) => {
  try { const fs = readdirSync(dir).filter((f) => /^miyar-.*\.enc\.json$/.test(f)); if (!fs.length) return Infinity; return Date.now() - Math.max(...fs.map((f) => statSync(join(dir, f)).mtimeMs)); } catch { return Infinity; }
};
// جدولة: عند الإقلاع إن مضى أكثر من الفاصل، ثم دورياً. لا تمنع إغلاق العملية.
export function startAutoBackup({ store, dir, key, everyMs = 6 * 3600e3, keep = 28, onError = (e) => console.error('فشل النسخ الاحتياطي:', e.message) }) {
  const run = () => backupNow(store, dir, key, keep).catch(onError);
  if (lastBackupAge(dir) >= everyMs) run();
  const t = setInterval(run, everyMs); t.unref?.();
  return { stop: () => clearInterval(t), runNow: () => backupNow(store, dir, key, keep) };
}
