import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzip, brotliCompress, constants as zc } from 'node:zlib';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { join, normalize, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { PgStore } from './pg.js';
import { startAutoBackup, encryptBackup, decryptBackup } from './backup.js';
import { hashPassword, verifyPassword, newToken, tokenHash, passwordProblem } from './auth.js';
import { emptyState, apply, validate, ROLES, permsOf, PERMS } from '../shared/core.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(HERE, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SESSION_TTL = 7 * 24 * 3600e3, LOCK_WINDOW = 10 * 60e3, MAX_FAILS = 5, MAX_BODY = 2 * 1024 * 1024;
const COOKIE = 'miyar_sid';
// خصوصية البيانات حسب الدور: من لا يحتاج المال أو الهواتف في عمله لا يستلمها أصلاً من الخادم
// (الإخفاء في الواجهة وحده لا يكفي لأن الأحداث تُرسل كاملة إلى المتصفح).
const canMoney = (perms) => perms.has('payment.add') || perms.has('payment.void') || perms.has('order.deliver') || perms.has('order.create');
const canExpenses = (perms) => perms.has('expense.add');
const canPhone = (perms) => perms.has('customer.write');
export function visibleEvent(ev, perms) {
  const t = ev.type, money = canMoney(perms);
  if (!money && t.startsWith('payment.')) return null;
  if (t.startsWith('expense.') && !canExpenses(perms)) return null;
  let out = ev;
  const edit = (fn) => { if (out === ev) out = { ...ev, payload: { ...ev.payload } }; fn(out.payload); };
  if (!money && t === 'order.create') edit((p) => { p.total = 0; delete p.deposit; delete p.depositId; delete p.depositMethod; delete p.depositCurrency; delete p.depositFx; });
  if (!money && t === 'order.deliver') edit((p) => { delete p.creditReason; delete p.onCredit; });
  if (!money && t === 'order.cancel') edit((p) => { delete p.refund; });
  if (!canPhone(perms) && (t === 'customer.create' || t === 'customer.update') && 'phone' in ev.payload) edit((p) => { delete p.phone; });
  return out;
}
const userView = (r) => ({ id: r.id, username: r.username, name: r.name, role: r.role, extraPerms: JSON.parse(r.extra_perms || '[]'), active: !!r.active });


// ── وضع الإنتاج ──────────────────────────────────────────────────────────────
// يُفعَّل بـ MIYAR_ENV=production أو عند التشغيل على Vercel الإنتاجي. في هذا الوضع يرفض الخادم الإقلاع بإعداد غير آمن
// بدل أن يعمل بصمت: بلا قاعدة سحابية، أو بكلمة مالك ضعيفة/معروفة، أو بلا مفتاح تشفير للنسخ الاحتياطية.
export const isProduction = (env = process.env) => env.MIYAR_ENV === 'production' || env.VERCEL_ENV === 'production';
const BANNED_PW = new Set(['demo', 'password', 'admin', '123456', 'changeme', 'owner']);
export function productionProblems({ databaseUrl, ownerPassword, backupKey, usersExist }, env = process.env) {
  const out = [];
  if (!databaseUrl) out.push('MIYAR_DATABASE_URL (أو DATABASE_URL) غير مضبوط: لا قاعدة بيانات سحابية');
  if (!usersExist) {
    if (!ownerPassword) out.push('MIYAR_OWNER_PASSWORD غير مضبوط ولا يوجد مالك بعد');
    else if (ownerPassword.length < 12) out.push('كلمة مرور المالك يجب ألا تقل عن 12 حرفاً في الإنتاج');
    else if (BANNED_PW.has(ownerPassword.toLowerCase()) || /demo/i.test(ownerPassword)) out.push('كلمة مرور المالك معروفة أو تجريبية');
  }
  if (!backupKey) out.push('MIYAR_BACKUP_KEY غير مضبوط: لا نسخ احتياطي مشفّر');
  else if (String(backupKey).length < 12) out.push('MIYAR_BACKUP_KEY يجب ألا يقل عن 12 حرفاً');
  if (env.MIYAR_DEMO === '1') out.push('MIYAR_DEMO مفعّل: ممنوع في الإنتاج');
  return out;
}
const dbUrlFromEnv = (env = process.env) => env.MIYAR_DATABASE_URL || env.DATABASE_URL || env.POSTGRES_URL || undefined;

export async function createApp({ dbFile = process.env.MIYAR_DB || join(ROOT, 'data', 'miyar.db'), ownerUser = process.env.MIYAR_OWNER_USER || 'owner', ownerPassword = process.env.MIYAR_OWNER_PASSWORD, secure = process.env.MIYAR_SECURE === '1' || isProduction(), publicDir = join(ROOT, 'public'), shared = join(ROOT, 'shared'), databaseUrl = dbUrlFromEnv(), pgSchema = process.env.MIYAR_PG_SCHEMA || 'public', store: injected, backupDir = process.env.MIYAR_BACKUP_DIR, backupKey = process.env.MIYAR_BACKUP_KEY, backupEveryMs = Number(process.env.MIYAR_BACKUP_EVERY_MS || 6 * 3600e3), backupKeep = Number(process.env.MIYAR_BACKUP_KEEP || 28), cronSecret = process.env.CRON_SECRET || '' } = {}) {
  const prod = isProduction();
  if (prod && !injected && !databaseUrl) throw new Error('وضع الإنتاج: ' + productionProblems({ databaseUrl, ownerPassword, backupKey, usersExist: true })[0]);
  const store = injected || (databaseUrl ? await PgStore.open(databaseUrl, { schema: pgSchema }) : new (await import('./db.js')).SqliteStore(dbFile));
  const usersExist = (await store.userCount()) > 0;
  if (prod) {
    const problems = productionProblems({ databaseUrl: databaseUrl || (injected ? 'injected' : ''), ownerPassword, backupKey, usersExist });
    if (problems.length) { await store.close?.().catch?.(() => {}); throw new Error('وضع الإنتاج: ' + problems.join(' | ')); }
  }
  if (!usersExist) {
    if (!ownerPassword) throw new Error('لا يوجد مستخدمون. اضبط MIYAR_OWNER_PASSWORD (10 أحرف فأكثر) ثم أعد التشغيل');
    const pr = passwordProblem(ownerPassword, ownerUser);
    if (pr) throw new Error(pr);
    // إقلاعان متزامنان (نسخ خادم متعددة) قد يحاولان إنشاء المالك معاً: اسم المستخدم UNIQUE فيفشل الثاني، وهذا سليم
    try { await store.insertUser({ id: 'u_' + randomUUID().slice(0, 8), username: ownerUser, name: 'المالك', role: 'owner', passHash: hashPassword(ownerPassword) }); }
    catch (e) { if ((await store.userCount()) === 0) throw e; }
  }
  const mem = { st: emptyState(), seq: 0 };
  const refresh = async (s = store) => { for (;;) { const evs = await s.eventsSince(mem.seq); if (!evs.length) break; for (const ev of evs) { apply(mem.st, ev); mem.seq = ev.seq; mem.st.lastSeq = ev.seq; } } };
  const rebuild = async () => { mem.st = emptyState(); mem.seq = 0; await refresh(); };
  await refresh();
  const DUMMY = hashPassword('dummy-password-for-timing');

  const gz = promisify(gzip), br = promisify(brotliCompress);
  const accepts = (req, enc) => new RegExp('(^|[ ,])' + enc + '(;|,|$)').test(String(req?.headers?.['accept-encoding'] || ''));
  // الردود الكبيرة (المزامنة والنسخ) تُضغط: الأحداث نص متكرر ويصغر نحو 10 أضعاف على الشبكة الضعيفة
  const send = async (res, code, body, headers = {}, req = null) => {
    const isStr = typeof body === 'string' || Buffer.isBuffer(body);
    let out = isStr ? body : JSON.stringify(body); const h = { 'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...headers };
    if (req && out.length > 1024 && accepts(req, 'gzip')) { out = await gz(Buffer.from(out), { level: 6 }); h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding'; }
    res.writeHead(code, h); res.end(out);
  };
  const staticCache = new Map(); // مسار + وقت التعديل → نسخة مضغوطة جاهزة
  const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
  const readBody = (req) => new Promise((ok, no) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { no(Object.assign(new Error('الطلب كبير جداً'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { no(Object.assign(new Error('JSON غير صالح'), { code: 400 })); } });
    req.on('error', no);
  });
  const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));
  const authed = async (req) => {
    const t = cookies(req)[COOKIE]; if (!t) return null;
    const s = await store.getSession(tokenHash(t)); if (!s) return null;
    const u = await store.getUserById(s.user_id); if (!u || !u.active) return null;
    return { ...userView(u), tokenHash: tokenHash(t) };
  };
  // خلف وكيل (Vercel) يكون عنوان المقبس عنوان الوكيل لكل الزوار: قفل المحاولات يعتمد عنوان العميل الحقيقي من ترويسة الوكيل.
  // لا نثق بالترويسة إلا حين نعمل خلف وكيل موثوق (MIYAR_TRUST_PROXY=1 أو بيئة Vercel)، وإلا يستطيع أي زائر انتحال عنوانه.
  const trustProxy = process.env.MIYAR_TRUST_PROXY === '1' || !!process.env.VERCEL;
  const ip = (req) => (trustProxy && String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 64)) || req.socket.remoteAddress || '';
  const cookieStr = (v, maxAge) => `${COOKIE}=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

  async function api(req, res, url) {
    const m = req.method, path = url.pathname;
    if (m !== 'GET' && m !== 'HEAD') {
      if (req.headers['x-requested-with'] !== 'miyar') return send(res, 403, { error: 'طلب غير موثوق' });
      const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) return send(res, 403, { error: 'مصدر غير موثوق' });
    }
    if (path === '/api/health') {
      // فحص حقيقي للقاعدة بلا كشف أي بيانات: نجاح الاتصال ونسخة المخطط فقط
      try { const v = store.schemaVersion ? await store.schemaVersion() : null; return send(res, 200, { ok: true, db: store.kind || 'sqlite', schema: v, production: prod }); }
      catch { return send(res, 503, { ok: false, db: 'unreachable' }); }
    }
    if (path === '/api/login' && m === 'POST') {
      const b = await readBody(req); const username = String(b.username || '').trim().toLowerCase().slice(0, 60);
      if (await store.recentFails(username, ip(req), Date.now() - LOCK_WINDOW) >= MAX_FAILS) { await store.logAuth(username, ip(req), false, 'محظور مؤقتاً'); return send(res, 429, { error: 'محاولات كثيرة. انتظر 10 دقائق' }); }
      const u = await store.getUserByName(username);
      const ok = verifyPassword(String(b.password || ''), u ? u.pass_hash : DUMMY) && !!u && !!u.active;
      await store.logAuth(username, ip(req), ok, ok ? '' : 'كلمة مرور أو مستخدم خاطئ');
      if (!ok) return send(res, 401, { error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
      const tok = newToken(); await store.putSession(tokenHash(tok), u.id, SESSION_TTL);
      return send(res, 200, { user: userView(u), perms: [...permsOf(userView(u))] }, { 'Set-Cookie': cookieStr(tok, SESSION_TTL / 1000) });
    }
    // نسخة احتياطية مجدولة (Vercel Cron). تُرسل Vercel الترويسة Authorization: Bearer <CRON_SECRET>. بلا CRON_SECRET يبقى المسار معطّلاً.
    if (path === '/api/cron/backup' && m === 'GET') {
      const sec = cronSecret;
      if (!sec || sec.length < 16 || !store.saveBackup || !backupKey) return send(res, 404, { error: 'غير موجود' });
      const got = String(req.headers.authorization || '');
      const a = Buffer.from(got), b = Buffer.from('Bearer ' + sec);
      if (a.length !== b.length || !timingSafeEqual(a, b)) { await store.logAuth('cron', ip(req), false, 'نسخة مجدولة مرفوضة'); return send(res, 401, { error: 'غير مصرّح' }); }
      const dump = await store.exportAll();
      await store.saveBackup(encryptBackup(dump, backupKey), 'cron', dump.events.length, backupKeep);
      await store.logAuth('cron', ip(req), true, 'نسخة احتياطية مجدولة');
      return send(res, 200, { ok: true, events: dump.events.length });
    }
    const me = await authed(req);
    if (path === '/api/logout' && m === 'POST') { if (me) await store.delSession(me.tokenHash); return send(res, 200, { ok: true }, { 'Set-Cookie': cookieStr('', 0) }); }
    if (!me) return send(res, 401, { error: 'سجّل الدخول' });
    const perms = permsOf(me);
    if (path === '/api/me') return send(res, 200, { user: (({ tokenHash: _t, ...u }) => u)(me), perms: [...perms], roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])), permLabels: PERMS });
    if (path === '/api/password' && m === 'POST') {
      const b = await readBody(req); const u = await store.getUserById(me.id);
      if (!verifyPassword(String(b.old || ''), u.pass_hash)) return send(res, 400, { error: 'كلمة المرور الحالية خاطئة' });
      const pr = passwordProblem(b.new, me.username); if (pr) return send(res, 400, { error: pr });
      await store.updateUser(me.id, { passHash: hashPassword(b.new) });
      await store.delOtherSessions(me.id, me.tokenHash);
      await store.logAuth(me.username, ip(req), true, 'تغيير كلمة المرور');
      return send(res, 200, { ok: true });
    }
    if (path === '/api/sync' && m === 'POST') {
      const b = await readBody(req); const ops = Array.isArray(b.ops) ? b.ops : [];
      if (ops.length > 200) return send(res, 413, { error: 'عمليات كثيرة في دفعة واحدة' });
      const cursor = Number.isInteger(b.cursor) && b.cursor >= 0 ? b.cursor : 0;
      const accepted = [], rejected = [];
      try { await store.tx(async (tx) => {
        await refresh(tx);
        for (const op of ops) {
          if (!op || typeof op.id !== 'string') { rejected.push({ id: String(op?.id), error: 'عملية غير صالحة' }); continue; }
          if (await tx.hasEvent(op.id)) { accepted.push(op.id); continue; } // إعادة إرسال: لا تكرار
          const now = Date.now(); const ts = Number.isFinite(op.ts) ? Math.min(op.ts, now + 5 * 60e3) : now;
          const ev = { id: op.id, type: String(op.type), ts, serverTs: now, payload: op.payload, user: { id: me.id, name: me.name } };
          const err = validate(mem.st, ev, me);
          if (err) { rejected.push({ id: op.id, error: err }); continue; }
          ev.seq = await tx.appendEvent(ev); apply(mem.st, ev); mem.seq = ev.seq; mem.st.lastSeq = ev.seq; accepted.push(op.id);
        }
      }); } catch (e) { await rebuild(); throw e; }
      const raw = await store.eventsSince(cursor, 2000);
      const events = raw.map((e) => visibleEvent(e, perms)).filter(Boolean);
      return send(res, 200, { accepted, rejected, events, cursor: raw.length ? raw[raw.length - 1].seq : cursor, more: raw.length === 2000 }, {}, req);
    }
    if (path === '/api/users' && m === 'GET') { if (!perms.has('admin.users')) return send(res, 403, { error: 'غير مصرّح' }); return send(res, 200, { users: (await store.listUsers()).map(userView) }); }
    if (path === '/api/users' && m === 'POST') {
      if (!perms.has('admin.users')) return send(res, 403, { error: 'غير مصرّح' });
      const b = await readBody(req); const uname = String(b.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(uname)) return send(res, 400, { error: 'اسم المستخدم: 3-30 حرفاً لاتينياً أو أرقاماً' });
      if (await store.getUserByName(uname)) return send(res, 409, { error: 'اسم المستخدم مستخدم' });
      if (!ROLES[b.role]) return send(res, 400, { error: 'الدور غير معروف' });
      const pr = passwordProblem(b.password, uname); if (pr) return send(res, 400, { error: pr });
      const extra = Array.isArray(b.extraPerms) ? b.extraPerms.filter((p) => PERMS[p]) : [];
      if (!String(b.name || '').trim()) return send(res, 400, { error: 'الاسم مطلوب' });
      const id = 'u_' + randomUUID().slice(0, 8);
      await store.insertUser({ id, username: uname, name: String(b.name).trim().slice(0, 60), role: b.role, extraPerms: extra, passHash: hashPassword(b.password) });
      await store.logAuth(me.username, ip(req), true, `إنشاء مستخدم ${uname} (${b.role})${extra.length ? ' + ' + extra.join(',') : ''}`);
      return send(res, 201, { user: userView(await store.getUserById(id)) });
    }
    const um = path.match(/^\/api\/users\/([\w-]+)$/);
    if (um && m === 'PATCH') {
      if (!perms.has('admin.users')) return send(res, 403, { error: 'غير مصرّح' });
      const u = await store.getUserById(um[1]); if (!u) return send(res, 404, { error: 'غير موجود' });
      const b = await readBody(req); const f = {};
      if (b.name !== undefined) f.name = String(b.name).trim().slice(0, 60);
      if (b.role !== undefined) { if (!ROLES[b.role]) return send(res, 400, { error: 'الدور غير معروف' }); f.role = b.role; }
      if (b.extraPerms !== undefined) f.extraPerms = (Array.isArray(b.extraPerms) ? b.extraPerms : []).filter((p) => PERMS[p]);
      if (b.active !== undefined) f.active = b.active ? 1 : 0;
      if (b.password !== undefined) { const pr = passwordProblem(b.password, u.username); if (pr) return send(res, 400, { error: pr }); f.passHash = hashPassword(b.password); }
      const owners = (await store.listUsers()).filter((x) => x.role === 'owner' && x.active);
      const losing = u.role === 'owner' && u.active && ((f.role && f.role !== 'owner') || f.active === 0);
      if (losing && owners.length <= 1) return send(res, 400, { error: 'لا يمكن إزالة آخر مالك نشط' });
      await store.updateUser(u.id, f);
      if (f.active === 0 || f.passHash || f.role || f.extraPerms) await store.delUserSessions(u.id);
      await store.logAuth(me.username, ip(req), true, `تعديل مستخدم ${u.username}: ${Object.keys(f).filter((k) => k !== 'passHash').join(',')}${f.passHash ? ' +كلمة مرور' : ''}`);
      return send(res, 200, { user: userView(await store.getUserById(u.id)) });
    }
    if (path === '/api/authlog' && m === 'GET') { if (!perms.has('audit.view')) return send(res, 403, { error: 'غير مصرّح' }); return send(res, 200, { log: await store.authLog(200) }); }
    if (path === '/api/backup' && m === 'GET') {
      if (!perms.has('admin.backup')) return send(res, 403, { error: 'غير مصرّح' });
      await store.logAuth(me.username, ip(req), true, 'تنزيل نسخة احتياطية');
      return send(res, 200, await store.exportAll(), { 'Content-Disposition': `attachment; filename="miyar-backup-${new Date().toISOString().slice(0, 10)}.json"` });
    }
    if (path === '/api/backup/encrypted' && m === 'POST') {
      if (!perms.has('admin.backup')) return send(res, 403, { error: 'غير مصرّح' });
      const b = await readBody(req); let env;
      try { env = encryptBackup(await store.exportAll(), b.passphrase); } catch (e) { return send(res, 400, { error: e.message }); }
      await store.logAuth(me.username, ip(req), true, 'تنزيل نسخة احتياطية مشفّرة');
      return send(res, 200, env, { 'Content-Disposition': `attachment; filename="miyar-backup-${new Date().toISOString().slice(0, 10)}.enc.json"` });
    }
    if (path === '/api/backup/store' && m === 'POST') {
      if (!perms.has('admin.backup')) return send(res, 403, { error: 'غير مصرّح' });
      if (!store.saveBackup || !backupKey) return send(res, 501, { error: 'حفظ النسخ داخل القاعدة غير مفعّل (يلزم قاعدة PostgreSQL والمتغير MIYAR_BACKUP_KEY)' });
      const dump = await store.exportAll(); await store.saveBackup(encryptBackup(dump, backupKey), 'manual', dump.events.length, backupKeep);
      await store.logAuth(me.username, ip(req), true, 'حفظ نسخة احتياطية في القاعدة');
      return send(res, 200, { ok: true, events: dump.events.length });
    }
    if (path === '/api/backup/list' && m === 'GET') {
      if (!perms.has('admin.backup')) return send(res, 403, { error: 'غير مصرّح' });
      return send(res, 200, { backups: store.listBackups ? await store.listBackups() : [] });
    }
    const sbm = path.match(/^\/api\/backup\/stored\/(\d{1,12})$/);
    if (sbm && m === 'GET') {
      if (!perms.has('admin.backup') || !store.getBackup) return send(res, 403, { error: 'غير مصرّح' });
      const env = await store.getBackup(Number(sbm[1])); if (!env) return send(res, 404, { error: 'غير موجود' });
      await store.logAuth(me.username, ip(req), true, 'تنزيل نسخة محفوظة #' + sbm[1]);
      return send(res, 200, env, { 'Content-Disposition': `attachment; filename="miyar-stored-${sbm[1]}.enc.json"` });
    }
    if (path === '/api/restore' && m === 'POST') {
      if (!perms.has('admin.backup')) return send(res, 403, { error: 'غير مصرّح' });
      const b = await readBody(req);
      if (b.replace && b.confirm !== 'استعادة') return send(res, 400, { error: 'اكتب كلمة «استعادة» للتأكيد' });
      let backup = b.backup;
      if (b.storedId !== undefined) { if (!store.getBackup || !backupKey) return send(res, 501, { error: 'غير مفعّل' }); const env = await store.getBackup(Number(b.storedId)); if (!env) return send(res, 404, { error: 'النسخة غير موجودة' }); try { backup = decryptBackup(env, backupKey); } catch (e) { return send(res, 400, { error: e.message }); } }
      if (b.encrypted) { try { backup = decryptBackup(b.encrypted, String(b.passphrase || '')); } catch (e) { return send(res, 400, { error: e.message }); } }
      try { await store.restoreAll(backup, { replace: !!b.replace }); await rebuild(); await store.logAuth(me.username, ip(req), true, 'استعادة نسخة احتياطية'); return send(res, 200, { ok: true, events: await store.countEvents() }); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    return send(res, 404, { error: 'غير موجود' });
  }

  async function staticFile(req, res, url) {
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    let base = publicDir, rel = p;
    if (p.startsWith('/shared/')) { base = shared; rel = p.slice('/shared'.length); }
    const full = normalize(join(base, rel));
    if (full !== base && !full.startsWith(base + sep)) return send(res, 403, 'ممنوع');
    if (!existsSync(full)) return send(res, 404, 'غير موجود');
    try {
      const ext = extname(full), stt = await stat(full), etag = 'W/"' + createHash('sha1').update(full + stt.mtimeMs + stt.size).digest('hex').slice(0, 16) + '"';
      const isFont = ext === '.woff2'; // الخطوط لا تتغير: تُحفظ سنة دون إعادة تحقق
      const hd = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': isFont ? 'public, max-age=31536000, immutable' : 'no-cache', ETag: etag, Vary: 'Accept-Encoding', ...SEC };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, hd); return res.end(); }
      let buf = await readFile(full); const textual = ['.js', '.css', '.html', '.json', '.webmanifest', '.svg'].includes(ext);
      if (textual && buf.length > 512) {
        const enc = accepts(req, 'br') ? 'br' : accepts(req, 'gzip') ? 'gzip' : null;
        if (enc) { const key = enc + etag; let z = staticCache.get(key); if (!z) { z = enc === 'br' ? await br(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 9 } }) : await gz(buf, { level: 9 }); staticCache.set(key, z); } buf = z; hd['Content-Encoding'] = enc; }
      }
      res.writeHead(200, hd); res.end(buf);
    } catch { send(res, 404, 'غير موجود'); }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'غير مسموح');
      return await staticFile(req, res, url);
    } catch (e) { send(res, e.code === 413 || e.code === 400 ? e.code : 500, { error: e.code ? e.message : 'خطأ في الخادم' }); if (!e.code) console.error(e); }
  });
  const auto = backupDir && backupKey ? startAutoBackup({ store, dir: backupDir, key: backupKey, everyMs: backupEveryMs, keep: backupKeep }) : null;
  return { server, store, mem, close: async () => { await new Promise((ok) => { server.close(() => ok()); server.closeAllConnections?.(); }); auto?.stop(); await store.close(); }, backup: auto };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const app = await createApp(); const port = Number(process.env.PORT || 8787);
    app.server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`مِعيار يعمل على http://${process.env.HOST || '127.0.0.1'}:${port}`));
  } catch (e) { console.error('تعذّر التشغيل:', e.message); process.exit(1); }
}
