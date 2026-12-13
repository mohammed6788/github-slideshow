// المحرّك المحلي أولاً: IndexedDB + صندوق صادر + مزامنة. لا تضيع عملية عند انقطاع الإنترنت.
import { replay, apply, emptyState, applyPending, validate } from '../shared/core.js';

const idb = () => globalThis.__MIYAR_IDB__ || indexedDB; // العرض التجريبي يمرّر قاعدة في الذاكرة دون الكتابة فوق window.indexedDB (Safari يرفضها)
const open = (name) => new Promise((ok, no) => {
  const r = idb().open(name, 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('events', { keyPath: 'seq' }); d.createObjectStore('outbox', { keyPath: 'id' }); d.createObjectStore('rejected', { keyPath: 'id' }); d.createObjectStore('meta'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = (db, stores, mode = 'readonly') => { const t = db.transaction(stores, mode); return { t, s: (n) => t.objectStore(n), done: new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error); }) }; };

export class Engine {
  constructor(transport, user, { dbName = 'miyar-' + user.id, onChange = () => {}, onAuthLost = () => {} } = {}) {
    Object.assign(this, { t: transport, user, dbName, onChange, onAuthLost, confirmed: emptyState(), pending: [], rejected: [], cursor: 0, online: true, syncing: false, _view: null, lastSync: 0, n: 0 });
  }
  async init() {
    this.db = await open(this.dbName);
    const x = tx(this.db, ['events', 'outbox', 'rejected', 'meta']);
    const [evs, out, rej, cur] = await Promise.all([req(x.s('events').getAll()), req(x.s('outbox').getAll()), req(x.s('rejected').getAll()), req(x.s('meta').get('cursor'))]);
    evs.sort((a, b) => a.seq - b.seq); this.confirmed = replay(evs); this.cursor = cur || 0;
    this.pending = out.sort((a, b) => a.n - b.n); this.rejected = rej; this.n = this.pending.reduce((m, o) => Math.max(m, o.n), 0);
    this._view = null; return this;
  }
  get view() { if (!this._view) this._view = applyPending(this.confirmed, this.pending, this.user); return this._view.state; }
  get blocked() { return this._view ? this._view.results.filter((r) => r.error) : []; }
  emit() { this._view = null; this.onChange(); }
  // يتحقق محلياً ثم يحفظ في الصندوق الصادر قبل أي اتصال. يعيد {error} أو {ok}
  async submit(ops) {
    const st = structuredClone(this.view);
    const list = ops.map((o) => ({ ...o, ts: o.ts ?? Date.now() }));
    for (const op of list) {
      const ev = { ...op, user: { id: this.user.id, name: this.user.name } };
      const err = validate(st, ev, this.user); if (err) return { error: err };
      apply(st, ev);
    }
    const x = tx(this.db, ['outbox'], 'readwrite');
    for (const op of list) { op.n = ++this.n; x.s('outbox').put(op); }
    await x.done; this.pending.push(...list); this.emit();
    this.sync(); // لا ننتظر الشبكة
    return { ok: true };
  }
  // مزامنة واحدة في كل مرة؛ من يستدعيها أثناء المزامنة ينتظر انتهاءها (لا يتجاوزها)
  sync() { if (!this._p) this._p = this._sync().finally(() => { this._p = null; }); return this._p; }
  async _sync() {
    this.syncing = true; this.emit();
    try {
      for (let guard = 0; guard < 60; guard++) {
        const ops = this.pending.slice(0, 100).map(({ n, ...o }) => o);
        const r = await this.t.sync({ cursor: this.cursor, ops });
        const x = tx(this.db, ['events', 'outbox', 'rejected', 'meta'], 'readwrite');
        const acc = new Set(r.accepted);
        for (const id of r.accepted) x.s('outbox').delete(id);
        for (const rj of r.rejected) { const op = this.pending.find((o) => o.id === rj.id); x.s('outbox').delete(rj.id); const row = { id: rj.id, error: rj.error, type: op?.type, payload: op?.payload, at: Date.now() }; x.s('rejected').put(row); this.rejected.push(row); acc.add(rj.id); }
        this.pending = this.pending.filter((o) => !acc.has(o.id));
        for (const ev of r.events) if (ev.seq > this.confirmed.lastSeq) { x.s('events').put(ev); apply(this.confirmed, ev); this.confirmed.lastSeq = ev.seq; }
        this.cursor = r.cursor; x.s('meta').put(this.cursor, 'cursor'); await x.done;
        this.online = true; this.lastSync = Date.now(); this.emit();
        if (!r.more && this.pending.length === 0) break;
        if (!r.more && ops.length === 0) break;
      }
    } catch (e) {
      if (e && e.status === 401) this.onAuthLost(); else this.online = false;
    } finally { this.syncing = false; this.emit(); }
  }
  async dismissRejected(id) { const x = tx(this.db, ['rejected'], 'readwrite'); x.s('rejected').delete(id); await x.done; this.rejected = this.rejected.filter((r) => r.id !== id); this.emit(); }
  async allEvents() { const x = tx(this.db, ['events']); const r = await req(x.s('events').getAll()); return r.sort((a, b) => a.seq - b.seq); }
  async wipe() { this.db.close(); await new Promise((ok) => { const r = idb().deleteDatabase(this.dbName); r.onsuccess = r.onerror = r.onblocked = ok; }); }
}
export class HttpTransport {
  async call(method, path, body) {
    let r; const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 20000); // شبكة بطيئة لا تعلّق المزامنة للأبد
    try { r = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'miyar' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal: ac.signal }); }
    catch { throw Object.assign(new Error('دون اتصال'), { offline: true }); }
    finally { clearTimeout(to); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'خطأ'), { status: r.status });
    return data;
  }
  login(username, password) { return this.call('POST', '/api/login', { username, password }); }
  logout() { return this.call('POST', '/api/logout').catch(() => {}); }
  me() { return this.call('GET', '/api/me'); }
  sync(b) { return this.call('POST', '/api/sync', b); }
  users() { return this.call('GET', '/api/users'); }
  addUser(b) { return this.call('POST', '/api/users', b); }
  patchUser(id, b) { return this.call('PATCH', '/api/users/' + id, b); }
  authLog() { return this.call('GET', '/api/authlog'); }
  changePassword(old, nw) { return this.call('POST', '/api/password', { old, new: nw }); }
  backup() { return this.call('GET', '/api/backup'); }
  restore(b) { return this.call('POST', '/api/restore', b); }
}
