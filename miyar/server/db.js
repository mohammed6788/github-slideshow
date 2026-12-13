// طبقة التخزين: SQLite (node:sqlite). الواجهة مقصودة بسيطة ليسهل استبدالها بـ Postgres سحابي لاحقاً.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

class SqliteCore {
  constructor(file) {
    this.file = file;
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
        extra_perms TEXT NOT NULL DEFAULT '[]', pass_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, ts INTEGER NOT NULL, server_ts INTEGER NOT NULL,
        user_id TEXT NOT NULL, user_name TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'سجل الأحداث لا يُعدَّل'); END;
      CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'سجل الأحداث لا يُحذف'); END;
      CREATE TABLE IF NOT EXISTS auth_log(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, username TEXT, ip TEXT, ok INTEGER NOT NULL, note TEXT);
    `);
  }
  close() { this.db.close(); }
  // مستخدمون
  userCount() { return this.db.prepare('SELECT COUNT(*) c FROM users').get().c; }
  getUserByName(u) { return this.db.prepare('SELECT * FROM users WHERE username=?').get(u); }
  getUserById(i) { return this.db.prepare('SELECT * FROM users WHERE id=?').get(i); }
  listUsers() { return this.db.prepare('SELECT id,username,name,role,extra_perms,active,created_at FROM users ORDER BY created_at').all(); }
  insertUser(u) { this.db.prepare('INSERT INTO users(id,username,name,role,extra_perms,pass_hash,active,created_at) VALUES(?,?,?,?,?,?,?,?)').run(u.id, u.username, u.name, u.role, JSON.stringify(u.extraPerms || []), u.passHash, u.active ?? 1, u.createdAt ?? Date.now()); }
  updateUser(id, f) {
    const sets = [], vals = [];
    for (const [k, col] of [['name', 'name'], ['role', 'role'], ['passHash', 'pass_hash'], ['active', 'active']]) if (f[k] !== undefined) { sets.push(`${col}=?`); vals.push(f[k]); }
    if (f.extraPerms !== undefined) { sets.push('extra_perms=?'); vals.push(JSON.stringify(f.extraPerms)); }
    if (sets.length) this.db.prepare(`UPDATE users SET ${sets.join(',')} WHERE id=?`).run(...vals, id);
  }
  // جلسات
  putSession(h, uid, ttl) { const n = Date.now(); this.db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(h, uid, n, n + ttl); }
  getSession(h) { return this.db.prepare('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?').get(h, Date.now()); }
  delSession(h) { this.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(h); }
  delUserSessions(uid) { this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(uid); }
  delOtherSessions(uid, keepHash) { this.db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(uid, keepHash); }
  delAllSessions() { this.db.exec('DELETE FROM sessions'); }
  countSessions() { return this.db.prepare('SELECT COUNT(*) c FROM sessions').get().c; }
  // سجل الدخول
  logAuth(username, ip, ok, note = '') { this.db.prepare('INSERT INTO auth_log(ts,username,ip,ok,note) VALUES(?,?,?,?,?)').run(Date.now(), username, ip, ok ? 1 : 0, note); }
  recentFails(username, ip, since) { return this.db.prepare('SELECT COUNT(*) c FROM auth_log WHERE ok=0 AND ts>? AND (username=? OR ip=?)').get(since, username, ip).c; }
  authLog(limit = 100) { return this.db.prepare('SELECT ts,username,ip,ok,note FROM auth_log ORDER BY id DESC LIMIT ?').all(limit); }
  // أحداث (إلحاق فقط)
  hasEvent(id) { return !!this.db.prepare('SELECT 1 FROM events WHERE id=?').get(id); }
  appendEvent(e) {
    const r = this.db.prepare('INSERT INTO events(id,ts,server_ts,user_id,user_name,type,payload) VALUES(?,?,?,?,?,?,?)').run(e.id, e.ts, e.serverTs, e.user.id, e.user.name, e.type, JSON.stringify(e.payload));
    return Number(r.lastInsertRowid);
  }
  eventsSince(seq, limit = 5000) {
    return this.db.prepare('SELECT * FROM events WHERE seq>? ORDER BY seq LIMIT ?').all(seq, limit).map(rowToEvent);
  }
  countEvents() { return this.db.prepare('SELECT COUNT(*) c FROM events').get().c; }
  begin() { this.db.exec('BEGIN IMMEDIATE'); }
  commit() { this.db.exec('COMMIT'); }
  rollback() { try { this.db.exec('ROLLBACK'); } catch { /* لا معاملة مفتوحة */ } }
  tx(fn) { this.begin(); try { const r = fn(); this.commit(); return r; } catch (e) { this.rollback(); throw e; } }
  countAuth() { return this.db.prepare('SELECT COUNT(*) c FROM auth_log').get().c; }
  // نسخة احتياطية كاملة
  exportAll() {
    return { format: 'miyar-backup', version: 2, exportedAt: Date.now(), authLog: this.db.prepare('SELECT ts,username,ip,ok,note FROM auth_log ORDER BY id').all(), users: this.db.prepare('SELECT id,username,name,role,extra_perms,pass_hash,active,created_at FROM users').all(), events: this.eventsSince(0, 1e9) };
  }
  // استعادة: تُرفض إن كانت القاعدة غير فارغة إلا بـ replace=true (مع نسخة ملف قبل الاستبدال)
  restoreAll(b, { replace = false } = {}) {
    if (b?.format !== 'miyar-backup' || !Array.isArray(b.events) || !Array.isArray(b.users)) throw new Error('ملف النسخة الاحتياطية غير صالح');
    if (this.countEvents() > 0 && !replace) throw new Error('القاعدة ليست فارغة. الاستعادة فوق بيانات موجودة تتطلب تأكيداً صريحاً');
    if (replace && this.file !== ':memory:' && existsSync(this.file)) { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); copyFileSync(this.file, `${this.file}.before-restore-${Date.now()}`); }
    this.db.exec('DROP TRIGGER IF EXISTS events_no_delete; DROP TRIGGER IF EXISTS events_no_update;');
    try {
      this.tx(() => {
        this.db.exec('DELETE FROM events; DELETE FROM sessions; DELETE FROM users;');
        let last = 0;
        for (const u of b.users) this.db.prepare('INSERT INTO users(id,username,name,role,extra_perms,pass_hash,active,created_at) VALUES(?,?,?,?,?,?,?,?)').run(u.id, u.username, u.name, u.role, u.extra_perms, u.pass_hash, u.active, u.created_at);
        if (Array.isArray(b.authLog) && this.countAuth() === 0) for (const a of b.authLog) this.db.prepare('INSERT INTO auth_log(ts,username,ip,ok,note) VALUES(?,?,?,?,?)').run(a.ts, a.username, a.ip, a.ok, a.note);
        for (const e of b.events) {
          if (e.seq <= last) throw new Error('ترتيب الأحداث في النسخة غير سليم');
          last = e.seq;
          this.db.prepare('INSERT INTO events(seq,id,ts,server_ts,user_id,user_name,type,payload) VALUES(?,?,?,?,?,?,?,?)').run(e.seq, e.id, e.ts, e.serverTs, e.user.id, e.user.name, e.type, JSON.stringify(e.payload));
        }
      });
    } finally {
      this.db.exec(`CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'سجل الأحداث لا يُعدَّل'); END;
        CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'سجل الأحداث لا يُحذف'); END;`);
    }
  }
}
const rowToEvent = (r) => ({ seq: r.seq, id: r.id, ts: r.ts, serverTs: r.server_ts, user: { id: r.user_id, name: r.user_name }, type: r.type, payload: JSON.parse(r.payload) });

// واجهة غير متزامنة موحّدة مع PgStore. المعاملات تُسلسَل، وأي استدعاء خارجها ينتظر انتهاء المعاملة الجارية
// (اتصال SQLite واحد، فلا يجوز أن تتخلل عملية أخرى معاملة مفتوحة).
const NAMES = ['userCount', 'getUserByName', 'getUserById', 'listUsers', 'insertUser', 'updateUser', 'putSession', 'getSession', 'delSession', 'delUserSessions', 'delOtherSessions', 'delAllSessions', 'countSessions', 'logAuth', 'recentFails', 'authLog', 'hasEvent', 'appendEvent', 'eventsSince', 'countEvents', 'countAuth', 'exportAll'];
export class SqliteStore {
  kind = 'sqlite';
  constructor(file) { this.core = new SqliteCore(file); this.file = file; this._tail = Promise.resolve(); this._depth = 0; }
  async init() {}
  async _idle() { await this._tail; }
  async tx(fn) {
    const prev = this._tail; let release; this._tail = new Promise((r) => (release = r));
    await prev;
    this.core.begin();
    try {
      const scoped = {}; for (const n of NAMES) scoped[n] = async (...a) => this.core[n](...a);
      const r = await fn(scoped); this.core.commit(); return r;
    } catch (e) { this.core.rollback(); throw e; } finally { release(); }
  }
  async restoreAll(b, o) { await this._idle(); return this.core.restoreAll(b, o); }
  async close() { await this._tail; this.core.close(); }
  get db() { return this.core.db; } // للاختبارات فقط
}
for (const n of NAMES) SqliteStore.prototype[n] = async function (...a) { await this._idle(); return this.core[n](...a); };
