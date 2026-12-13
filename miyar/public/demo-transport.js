// خادم تجريبي داخل الصفحة: نفس قواعد النواة، بيانات مصطنعة، بلا شبكة. للعرض فقط، وليس للأمان.
import { validate, apply, emptyState, ROLES, PERMS, permsOf } from '../shared/core.js';
import { buildDemo } from '../shared/demo-data.js';

export class DemoTransport {
  constructor() { const d = buildDemo(); this.userList = d.users.map((u) => ({ ...u, extraPerms: [], active: true })); this.events = d.events.map((e) => ({ ...e })); this.st = d.state; this.cur = null; this.log = []; }
  view(u) { return { id: u.id, username: u.username, name: u.name, role: u.role, extraPerms: u.extraPerms, active: u.active }; }
  meta(u) { return { user: this.view(u), perms: [...permsOf(u)], roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])), permLabels: PERMS }; }
  async login(username, password) {
    const u = this.userList.find((x) => x.username === String(username).trim().toLowerCase() && x.active);
    if (!u || password !== 'demo') { this.log.unshift({ ts: Date.now(), username, ok: 0, note: 'كلمة مرور أو مستخدم خاطئ' }); throw Object.assign(new Error('اسم المستخدم أو كلمة المرور غير صحيحة'), { status: 401 }); }
    this.cur = u; this.log.unshift({ ts: Date.now(), username, ok: 1, note: '' }); return this.meta(u);
  }
  async logout() { this.cur = null; }
  async me() { if (!this.cur) throw Object.assign(new Error('سجّل الدخول'), { status: 401 }); return this.meta(this.cur); }
  async sync({ cursor = 0, ops = [] }) {
    if (!this.cur) throw Object.assign(new Error('سجّل الدخول'), { status: 401 });
    const accepted = [], rejected = [];
    for (const op of ops) {
      if (this.events.some((e) => e.id === op.id)) { accepted.push(op.id); continue; }
      const ev = { id: op.id, type: op.type, ts: Math.min(op.ts, Date.now() + 3e5), serverTs: Date.now(), payload: op.payload, user: { id: this.cur.id, name: this.cur.name } };
      const err = validate(this.st, ev, this.cur);
      if (err) { rejected.push({ id: op.id, error: err }); continue; }
      ev.seq = this.events.length + 1; apply(this.st, ev); this.st.lastSeq = ev.seq; this.events.push(ev); accepted.push(op.id);
    }
    const events = this.events.filter((e) => e.seq > cursor);
    return structuredClone({ accepted, rejected, events, cursor: events.length ? events[events.length - 1].seq : cursor, more: false });
  }
  async users_() { return { users: this.userList.map((u) => this.view(u)) }; }
  users() { return this.users_(); }
  async addUser(b) { throw new Error('إضافة المستخدمين غير متاحة في النسخة التجريبية'); }
  async patchUser() { throw new Error('تعديل المستخدمين غير متاح في النسخة التجريبية'); }
  async authLog() { return { log: this.log }; }
  async changePassword() { throw new Error('غير متاح في النسخة التجريبية'); }
  async backup() { return { format: 'miyar-backup', version: 1, exportedAt: Date.now(), users: [], events: this.events }; }
  async restore() { throw new Error('الاستعادة غير متاحة في النسخة التجريبية'); }
}
