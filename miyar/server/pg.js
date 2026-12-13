// محوّل PostgreSQL: نفس واجهة SqliteStore تماماً (غير متزامنة)، ليعمل النظام على قاعدة سحابية.
// السلوك المضمون هنا مثبت باختبارات التطابق في test/store.parity.test.js (نفس الاختبارات على الاثنين).
//   • سجل الأحداث: لا تعديل ولا حذف ولا TRUNCATE (مشغّلات على مستوى القاعدة).
//   • كل عملية مزامنة في معاملة واحدة مع قفل استشاري يسلسل الكتّاب عبر النسخ المتعددة من الخادم.
//   • منع التكرار: id الحدث UNIQUE.
//   • لا أسرار هنا: رابط الاتصال يأتي من المتغير MIYAR_DATABASE_URL.
import pg from 'pg';
import { createHash } from 'node:crypto';

const LOCK_KEY = 7340218; // مفتاح القفل الاستشاري لكتابة الأحداث
const LOCK_INIT = 7340219; // مفتاح قفل إنشاء الجداول

// الترحيلات: مرقّمة وتُطبَّق مرة واحدة بالترتيب داخل معاملة تحت قفل. لا تُعدَّل ترحيلات سبق تطبيقها؛ يُضاف رقم جديد دائماً.
// لا ترحيل يحذف بيانات أو يعيد إنشاء جدول موجود. قاعدة أُنشئت قبل نظام الترحيلات تُسجَّل كمطبَّق عليها v1 دون المساس ببياناتها.
const V1 = `
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  extra_perms TEXT NOT NULL DEFAULT '[]', pass_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
-- seq بلا فجوات: يُحسب داخل المعاملة المقفولة (max+1)، بخلاف التسلسل الذي تستهلك المعاملات الملغاة أرقامه
CREATE TABLE IF NOT EXISTS events(seq BIGINT PRIMARY KEY, id TEXT UNIQUE NOT NULL, ts BIGINT NOT NULL, server_ts BIGINT NOT NULL,
  user_id TEXT NOT NULL, user_name TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_log(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ts BIGINT NOT NULL, username TEXT, ip TEXT, ok INTEGER NOT NULL, note TEXT);
CREATE OR REPLACE FUNCTION miyar_events_guard() RETURNS trigger AS $f$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'سجل الأحداث لا يُعدَّل'; END IF;
  RAISE EXCEPTION 'سجل الأحداث لا يُحذف';
END $f$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS events_immutable ON events;
CREATE TRIGGER events_immutable BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION miyar_events_guard();
DROP TRIGGER IF EXISTS events_no_truncate ON events;
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON events FOR EACH STATEMENT EXECUTE FUNCTION miyar_events_guard();
`;
// v2: نسخ احتياطية مشفّرة داخل القاعدة (للتشغيل على خادم بلا قرص دائم). المحتوى مغلّف مشفّر؛ لا نصوص صريحة.
const V2 = `
CREATE TABLE IF NOT EXISTS backups(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ts BIGINT NOT NULL, kind TEXT NOT NULL, events_count INTEGER NOT NULL, bytes INTEGER NOT NULL, envelope TEXT NOT NULL);
`;
export const MIGRATIONS = [{ version: 1, name: 'core', sql: V1 }, { version: 2, name: 'db-backups', sql: V2 }];

const rowToEvent = (r) => ({ seq: Number(r.seq), id: r.id, ts: Number(r.ts), serverTs: Number(r.server_ts), user: { id: r.user_id, name: r.user_name }, type: r.type, payload: JSON.parse(r.payload) });
const num = (r) => ({ ...r, created_at: r.created_at == null ? r.created_at : Number(r.created_at) });

// العمليات مشتركة بين الاتصال العام (pool) والمعاملة (client)
class Ops {
  constructor(runner) { this.r = runner; }
  async q(sql, params = []) { return (await this.r.query(sql, params)).rows; }
  async one(sql, params = []) { return (await this.q(sql, params))[0]; }
  async userCount() { return (await this.one('SELECT COUNT(*)::int c FROM users')).c; }
  async getUserByName(u) { const r = await this.one('SELECT * FROM users WHERE username=$1', [u]); return r && num(r); }
  async getUserById(i) { const r = await this.one('SELECT * FROM users WHERE id=$1', [i]); return r && num(r); }
  async listUsers() { return (await this.q('SELECT id,username,name,role,extra_perms,active,created_at FROM users ORDER BY created_at, id')).map(num); }
  async insertUser(u) { await this.q('INSERT INTO users(id,username,name,role,extra_perms,pass_hash,active,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [u.id, u.username, u.name, u.role, JSON.stringify(u.extraPerms || []), u.passHash, u.active ?? 1, u.createdAt ?? Date.now()]); }
  async updateUser(id, f) {
    const sets = [], vals = [];
    for (const [k, col] of [['name', 'name'], ['role', 'role'], ['passHash', 'pass_hash'], ['active', 'active']]) if (f[k] !== undefined) { vals.push(f[k]); sets.push(`${col}=$${vals.length}`); }
    if (f.extraPerms !== undefined) { vals.push(JSON.stringify(f.extraPerms)); sets.push(`extra_perms=$${vals.length}`); }
    if (sets.length) { vals.push(id); await this.q(`UPDATE users SET ${sets.join(',')} WHERE id=$${vals.length}`, vals); }
  }
  async putSession(h, uid, ttl) { const n = Date.now(); await this.q('INSERT INTO sessions VALUES($1,$2,$3,$4)', [h, uid, n, n + ttl]); }
  async getSession(h) { const r = await this.one('SELECT * FROM sessions WHERE token_hash=$1 AND expires_at>$2', [h, Date.now()]); return r && { ...r, created_at: Number(r.created_at), expires_at: Number(r.expires_at) }; }
  async delSession(h) { await this.q('DELETE FROM sessions WHERE token_hash=$1', [h]); }
  async delUserSessions(uid) { await this.q('DELETE FROM sessions WHERE user_id=$1', [uid]); }
  async delOtherSessions(uid, keep) { await this.q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [uid, keep]); }
  async delAllSessions() { await this.q('DELETE FROM sessions'); }
  async countSessions() { return (await this.one('SELECT COUNT(*)::int c FROM sessions')).c; }
  async logAuth(username, ip, ok, note = '') { await this.q('INSERT INTO auth_log(ts,username,ip,ok,note) VALUES($1,$2,$3,$4,$5)', [Date.now(), username, ip, ok ? 1 : 0, note]); }
  async recentFails(username, ip, since) { return (await this.one('SELECT COUNT(*)::int c FROM auth_log WHERE ok=0 AND ts>$1 AND (username=$2 OR ip=$3)', [since, username, ip])).c; }
  async authLog(limit = 100) { return (await this.q('SELECT ts,username,ip,ok,note FROM auth_log ORDER BY id DESC LIMIT $1', [limit])).map((r) => ({ ...r, ts: Number(r.ts) })); }
  async countAuth() { return (await this.one('SELECT COUNT(*)::int c FROM auth_log')).c; }
  async hasEvent(id) { return !!(await this.one('SELECT 1 x FROM events WHERE id=$1', [id])); }
  async appendEvent(e) {
    // يجب أن يُستدعى داخل tx() (القفل الاستشاري ممسوك) فلا يتنافس كاتبان على الرقم نفسه
    const r = await this.one('INSERT INTO events(seq,id,ts,server_ts,user_id,user_name,type,payload) SELECT COALESCE(MAX(seq),0)+1,$1,$2,$3,$4,$5,$6,$7 FROM events RETURNING seq', [e.id, e.ts, e.serverTs, e.user.id, e.user.name, e.type, JSON.stringify(e.payload)]);
    return Number(r.seq);
  }
  async eventsSince(seq, limit = 5000) { return (await this.q('SELECT * FROM events WHERE seq>$1 ORDER BY seq LIMIT $2', [seq, limit])).map(rowToEvent); }
  async countEvents() { return (await this.one('SELECT COUNT(*)::int c FROM events')).c; }
  async exportAll() {
    const users = (await this.q('SELECT id,username,name,role,extra_perms,pass_hash,active,created_at FROM users')).map(num);
    const authLog = (await this.q('SELECT ts,username,ip,ok,note FROM auth_log ORDER BY id')).map((r) => ({ ...r, ts: Number(r.ts) }));
    return { format: 'miyar-backup', version: 2, exportedAt: Date.now(), authLog, users, events: await this.eventsSince(0, 2e9) };
  }
}

export class PgStore extends Ops {
  kind = 'postgres';
  // url: رابط الاتصال (من المتغير MIYAR_DATABASE_URL). schema: لعزل الاختبارات أو تعدد المحلات.
  static async open(url, { schema = 'public', max = Number(process.env.MIYAR_PG_POOL || 4) } = {}) {
    if (!/^[a-z_][a-z0-9_]{0,40}$/.test(schema)) throw new Error('اسم المخطط غير صالح');
    if (schema !== 'public') { const c = new pg.Client({ connectionString: url }); await c.connect(); try { await c.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`); }
      catch (e) { if (e.code !== '23505' && e.code !== '42P06') throw e; } // إقلاعان متزامنان أنشآ المخطط معاً: سليم
      finally { await c.end(); } }
    const types = { getTypeParser: (oid, fmt) => (oid === 20 ? Number : pg.types.getTypeParser(oid, fmt)) };
    // options (search_path) فقط لمخطط غير public: خدمات التجميع (pgbouncer) ترفض معاملات الإقلاع الإضافية
    const pool = new pg.Pool({ connectionString: url, max, types, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, ...(schema !== 'public' ? { options: `-c search_path=${schema}` } : {}) });
    pool.on('error', () => {});
    const s = new PgStore(pool); s.schema = schema; await s.init(); return s;
  }
  constructor(pool) { super(pool); this.pool = pool; }
  async init() {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_INIT]);
      await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at BIGINT NOT NULL, checksum TEXT NOT NULL)');
      const done = new Map((await c.query('SELECT version, checksum FROM schema_migrations')).rows.map((r) => [r.version, r.checksum]));
      for (const m of MIGRATIONS) {
        const sum = createHash('sha256').update(m.sql).digest('hex');
        if (done.has(m.version)) { if (done.get(m.version) !== sum) throw new Error(`الترحيل ${m.version} تغيّر بعد تطبيقه. أضف ترحيلاً جديداً بدل التعديل`); continue; }
        await c.query(m.sql);
        await c.query('INSERT INTO schema_migrations VALUES($1,$2,$3,$4)', [m.version, m.name, Date.now(), sum]);
      }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }
  async schemaVersion() { return (await this.one('SELECT COALESCE(MAX(version),0)::int v FROM schema_migrations')).v; }
  async saveBackup(envelope, kind, eventsCount, keep = 14) {
    const body = JSON.stringify(envelope);
    await this.q('INSERT INTO backups(ts,kind,events_count,bytes,envelope) VALUES($1,$2,$3,$4,$5)', [Date.now(), kind, eventsCount, Buffer.byteLength(body), body]);
    await this.q('DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY id DESC LIMIT $1)', [keep]);
  }
  async listBackups() { return (await this.q('SELECT id,ts,kind,events_count,bytes FROM backups ORDER BY id DESC')).map((r) => ({ ...r, ts: Number(r.ts), id: Number(r.id) })); }
  async getBackup(id) { const r = await this.one('SELECT envelope FROM backups WHERE id=$1', [id]); return r && JSON.parse(r.envelope); }
  // معاملة واحدة لكل عملية؛ القفل الاستشاري يسلسل الكتّاب (مكافئ BEGIN IMMEDIATE في SQLite)
  async tx(fn) {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      const r = await fn(new Ops(c)); await c.query('COMMIT'); return r;
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }
  async restoreAll(b, { replace = false } = {}) {
    if (b?.format !== 'miyar-backup' || !Array.isArray(b.events) || !Array.isArray(b.users)) throw new Error('ملف النسخة الاحتياطية غير صالح');
    if ((await this.countEvents()) > 0 && !replace) throw new Error('القاعدة ليست فارغة. الاستعادة فوق بيانات موجودة تتطلب تأكيداً صريحاً');
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      // تعطيل الحماية وإعادتها داخل المعاملة نفسها: إن فشل شيء يتراجع كل شيء بما فيه الحماية
      await c.query('ALTER TABLE events DISABLE TRIGGER events_immutable');
      await c.query('DELETE FROM events'); await c.query('DELETE FROM sessions'); await c.query('DELETE FROM users');
      for (const u of b.users) await c.query('INSERT INTO users(id,username,name,role,extra_perms,pass_hash,active,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [u.id, u.username, u.name, u.role, u.extra_perms, u.pass_hash, u.active, u.created_at]);
      const hadAuth = (await c.query('SELECT COUNT(*)::int c FROM auth_log')).rows[0].c;
      if (Array.isArray(b.authLog) && hadAuth === 0) for (const a of b.authLog) await c.query('INSERT INTO auth_log(ts,username,ip,ok,note) VALUES($1,$2,$3,$4,$5)', [a.ts, a.username, a.ip, a.ok, a.note]);
      let last = 0;
      for (const e of b.events) {
        if (e.seq <= last) throw new Error('ترتيب الأحداث في النسخة غير سليم');
        last = e.seq;
        await c.query('INSERT INTO events(seq,id,ts,server_ts,user_id,user_name,type,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [e.seq, e.id, e.ts, e.serverTs, e.user.id, e.user.name, e.type, JSON.stringify(e.payload)]);
      }
      await c.query('ALTER TABLE events ENABLE TRIGGER events_immutable');
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }
  appendEvent(e) { return this.tx((t) => t.appendEvent(e)); } // خارج معاملة: ننشئ واحدة مقفولة
  async dropSchema() { if (this.schema !== 'public') await this.pool.query(`DROP SCHEMA IF EXISTS ${this.schema} CASCADE`); }
  async close() { await this.pool.end(); }
}
