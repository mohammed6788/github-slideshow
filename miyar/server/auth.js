import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
export const hashPassword = (pw) => { const salt = randomBytes(16); const h = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }); return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`; };
export function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored).split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const calc = scryptSync(pw, Buffer.from(s, 'hex'), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(h, 'hex');
  return calc.length === want.length && timingSafeEqual(calc, want);
}
export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (t) => createHash('sha256').update(t).digest('hex');
// سياسة كلمة المرور: 10 أحرف فأكثر، وليست مكررة بسيطة أو أرقاماً فقط
export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string' || pw.length < 10) return 'كلمة المرور 10 أحرف على الأقل';
  if (pw.length > 200) return 'كلمة المرور طويلة جداً';
  if (/^(.)\1+$/.test(pw) || /^\d+$/.test(pw)) return 'كلمة المرور ضعيفة (أرقام فقط أو حرف مكرر)';
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return 'كلمة المرور لا تحتوي اسم المستخدم';
  return null;
}
