// نسخ احتياطي مشفّر تلقائي، واستعادة كاملة، وعدم فقدان سجل التدقيق.
import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, statSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stableHash, replay, dayOf } from '../shared/core.js';
import { encryptBackup, decryptBackup, backupNow, lastBackupAge } from '../server/backup.js';
import { BACKENDS, Client, OWNER_PW, pwFor, uid, op } from './harness.js';
import { measures, optionsOf } from './helpers.js';

const KEY = 'عبارة-اختبار-سرية-طويلة-12';
const dirs = []; const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'miyar-bk-')); dirs.push(d); return d; };
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const sample = { format: 'miyar-backup', version: 2, users: [{ id: 'u1', username: 'سر-المستخدم' }], events: [{ seq: 1, payload: { name: 'عميل سري جداً', phone: '700555444' } }] };

describe('التشفير (AES-256-GCM + scrypt)', () => {
  // أسرار العيّنة: أي ظهور لأحدها في الملف المشفّر = تسرّب. "u1" مقتبسة لأن حرفين مجردين قد يصادفان base64 العشوائي.
  const SECRETS = ['عميل سري', '700555444', 'سر-المستخدم', '"u1"', 'sample-secret-token'];
  const leaksOf = (txt) => SECRETS.filter((x) => txt.includes(x));
  test('تشفير ثم فك: يعيد البيانات كما هي، والنص المشفّر لا يكشف شيئاً', () => {
    const env = encryptBackup(sample, KEY); const txt = JSON.stringify(env);
    assert.equal(env.format, 'miyar-enc-backup'); assert.deepEqual(decryptBackup(env, KEY), sample);
    assert.deepEqual(leaksOf(txt), [], 'تسرّبت أسرار في الملف المشفّر');
    assert.notEqual(JSON.stringify(encryptBackup(sample, KEY)), txt, 'ملح وIV عشوائيان في كل مرة');
  });
  test('ضابط سلبي: كاشف التسرب يفشل فعلاً إذا تسرّب معرّف أو اسم أو هاتف (يثبت أن الفحص ليس شكلياً)', () => {
    const env = encryptBackup(sample, KEY);
    for (const [field, value, leak] of [['note', 'عميل سري', 'عميل سري'], ['phone', '700555444', '700555444'], ['user', 'سر-المستخدم', 'سر-المستخدم'], ['token', 'sample-secret-token', 'sample-secret-token']]) {
      const bad = JSON.stringify({ ...env, [field]: value }); assert.ok(leaksOf(bad).includes(leak), `الكاشف لم يلتقط تسرب ${field}`);
    }
    // تسرّب معرّف مستخدم كما يظهر فعلاً في JSON: "id":"u1"
    assert.ok(leaksOf(JSON.stringify({ ...env, users: [{ id: 'u1' }] })).includes('"u1"'), 'الكاشف لم يلتقط تسرب معرّف المستخدم');
    // ومعرّف عشوائي داخل النص المشفّر نفسه لا يُعدّ تسرباً (لا إنذار كاذب)
    assert.deepEqual(leaksOf(JSON.stringify(env)), []);
    const plain = JSON.stringify(sample); assert.ok(leaksOf(plain).length >= 4, 'نسخة غير مشفّرة يجب أن تُكتشف كلها');
    // وفوق ذلك: ملف يحوي النص الصريح لا يُقبل كنسخة مشفّرة سليمة
    assert.throws(() => decryptBackup({ ...env, data: Buffer.from(plain).toString('base64') }, KEY), /تعذّر فك التشفير/);
  });
  test('عبارة خاطئة أو ملف معدَّل (أي حقل) يفشل ولا يعيد بيانات', () => {
    const env = encryptBackup(sample, KEY);
    assert.throws(() => decryptBackup(env, 'عبارة-خاطئة-تماماً-99'), /تعذّر فك التشفير/);
    for (const f of ['data', 'tag', 'iv', 'salt']) {
      const buf = Buffer.from(env[f], 'base64'); buf[0] ^= 1;
      assert.throws(() => decryptBackup({ ...env, [f]: buf.toString('base64') }, KEY), /تعذّر فك التشفير/, f);
    }
    assert.throws(() => decryptBackup({ format: 'x' }, KEY), /غير صالح/);
  });
  test('عبارة قصيرة أو غير نصية ترفض', () => {
    assert.throws(() => encryptBackup(sample, 'قصيرة'), /12 حرفاً/);
    assert.throws(() => encryptBackup(sample, undefined), /12 حرفاً/);
  });
});

for (const be of BACKENDS) describe(`النسخ الاحتياطي والاستعادة على ${be.name}`, () => {
  async function seeded(extra) {
    const app = await be.make({ extra }); const cl = await new Client(app).listen();
    await cl.login('owner', OWNER_PW);
    await cl.call('POST', '/api/users', { username: 'rec01', name: 'ر', role: 'reception', password: pwFor('rec01') }); await cl.login('rec01', pwFor('rec01'));
    const c = uid('c'), m = uid('m'), o = uid('o'), i = uid('i');
    const r = await cl.sync('rec01', [op('customer.create', { id: c, name: 'عميل نسخة', phone: '700111222' }), op('measure.add', { id: m, customerId: c, garmentType: 'ثوب سعودي', values: measures('ثوب سعودي') }),
      op('order.create', { id: o, no: uid('N'), customerId: c, dueDate: dayOf(Date.now() + 5 * 864e5), total: 20000, deposit: 5000, depositId: uid('p'), items: [{ id: i, garmentType: 'ثوب سعودي', fabric: 'ق', color: 'أبيض', options: optionsOf('ثوب سعودي'), measureSetId: m }] })]);
    assert.equal(r.data.rejected.length, 0, JSON.stringify(r.data.rejected));
    return { app, cl, c, o };
  }

  test('النسخ التلقائي يعمل عند الإقلاع ودورياً، والملف مشفّر بصلاحيات 0600 وبلا ملفات مؤقتة', async () => {
    const dir = tmp(); const { app } = await seeded({ backupDir: dir, backupKey: KEY, backupEveryMs: 40, backupKeep: 3 });
    try {
      await new Promise((r) => setTimeout(r, 300));
      const files = readdirSync(dir); assert.ok(files.length >= 1, 'لم تُنشأ أي نسخة'); assert.ok(files.length <= 3, 'الاحتفاظ بآخر 3 فقط');
      assert.ok(files.every((f) => /^miyar-.*\.enc\.json$/.test(f)), 'لا ملفات مؤقتة: ' + files);
      assert.equal(statSync(join(dir, files[0])).mode & 0o777, 0o600);
      const raw = readFileSync(join(dir, files[0]), 'utf8'); assert.ok(!raw.includes('عميل نسخة') && !raw.includes('700111222') && !raw.includes('rec01'));
      assert.ok(lastBackupAge(dir) < 5000);
      const back = decryptBackup(JSON.parse(raw), KEY); assert.equal(back.format, 'miyar-backup');
    } finally { await app.close(); }
  });
  test('لا نسخ تلقائي بلا مفتاح تشفير (لا يكتب نسخة غير مشفّرة أبداً)', async () => {
    const dir = tmp(); const { app } = await seeded({ backupDir: dir, backupKey: undefined, backupEveryMs: 20 });
    try { await new Promise((r) => setTimeout(r, 150)); assert.equal(readdirSync(dir).length, 0); } finally { await app.close(); }
  });
  test('backupNow يحتفظ بعدد محدد ويحذف الأقدم', async () => {
    const dir = tmp(); const { app } = await seeded();
    try {
      for (let i = 0; i < 4; i++) { await backupNow(app.store, dir, KEY, 2); await new Promise((r) => setTimeout(r, 5)); }
      assert.equal(readdirSync(dir).length, 2);
    } finally { await app.close(); }
  });

  test('استعادة كاملة من نسخة مشفّرة: نفس الحالة، ويبقى سجل التدقيق، وتسجَّل الاستعادة، ويبقى السجل محمياً', async () => {
    const src = await seeded(); const dst = await seeded();
    try {
      await src.cl.call('POST', '/api/users', { username: 'acc01', name: 'م', role: 'accountant', password: pwFor('acc01') });
      const enc = await src.cl.call('POST', '/api/backup/encrypted', { passphrase: KEY }); assert.equal(enc.status, 200); assert.equal(enc.data.format, 'miyar-enc-backup');
      assert.ok(!JSON.stringify(enc.data).includes('عميل نسخة'));
      const want = stableHash(replay(await src.app.store.eventsSince(0)));
      const auditBefore = (await dst.app.store.authLog(500)).map((r) => `${r.ts}|${r.username}|${r.note}`);
      const eventsBefore = (await dst.app.store.eventsSince(0)).length; assert.ok(eventsBefore > 0 && auditBefore.length > 0);
      // عبارة خاطئة: لا تمسّ شيئاً
      let r = await dst.cl.call('POST', '/api/restore', { encrypted: enc.data, passphrase: 'عبارة-خاطئة-تماماً-99', replace: true, confirm: 'استعادة' });
      assert.equal(r.status, 400); assert.match(r.data.error, /تعذّر فك التشفير/); assert.equal((await dst.app.store.eventsSince(0)).length, eventsBefore);
      // الصحيحة
      r = await dst.cl.call('POST', '/api/restore', { encrypted: enc.data, passphrase: KEY, replace: true, confirm: 'استعادة' }); assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(stableHash(replay(await dst.app.store.eventsSince(0))), want, 'الحالة المستعادة مطابقة');
      assert.equal(stableHash(dst.app.mem.st), want, 'ذاكرة الخادم أعيد بناؤها');
      assert.deepEqual((await dst.app.store.eventsSince(0)), (await src.app.store.eventsSince(0)), 'سجل الأحداث (أصل التدقيق) مطابق حرفياً بما فيه من فعل ومتى');
      // سجل الدخول القديم لم يُمسح، والاستعادة نفسها مسجّلة
      const after = (await dst.app.store.authLog(500)).map((x) => `${x.ts}|${x.username}|${x.note}`);
      for (const line of auditBefore) assert.ok(after.includes(line), 'فُقد سجل تدقيق: ' + line);
      assert.ok(after.some((l) => l.includes('استعادة نسخة احتياطية')));
      // الجلسات أُبطلت والمستخدمون من النسخة، والحماية قائمة
      assert.equal(await dst.app.store.countSessions(), 0);
      assert.equal((await dst.cl.login('acc01', pwFor('acc01'), 'acc')).status, 200);
      await assert.rejects(be.sql(dst.app, 'DELETE FROM events'), /لا يُحذف/);
      await assert.rejects(be.sql(dst.app, "UPDATE events SET type='x'"), /لا يُعدَّل/);
      // الإضافة بعد الاستعادة تكمل التسلسل بلا تعارض
      const last = (await dst.app.store.eventsSince(0)).at(-1).seq;
      const rr = await dst.cl.sync('acc', [op('expense.add', { id: uid('x'), category: 'إيجار', amount: 1000, date: dayOf(Date.now()) })]); assert.equal(rr.data.accepted.length, 1, JSON.stringify(rr.data));
      assert.equal((await dst.app.store.eventsSince(0)).at(-1).seq, last + 1);
    } finally { await src.app.close(); await dst.app.close(); }
  });
  test('استعادة بلا تأكيد أو فوق بيانات دون replace تُرفض، والنسخة التالفة لا تمسّ شيئاً', async () => {
    const a = await seeded();
    try {
      const bk = (await a.cl.call('GET', '/api/backup')).data; const n = (await a.app.store.eventsSince(0)).length;
      assert.equal((await a.cl.call('POST', '/api/restore', { backup: bk })).status, 400);
      assert.equal((await a.cl.call('POST', '/api/restore', { backup: bk, replace: true })).status, 400);
      const bad = { ...bk, events: [bk.events[2], bk.events[0]] };
      const r = await a.cl.call('POST', '/api/restore', { backup: bad, replace: true, confirm: 'استعادة' }); assert.equal(r.status, 400);
      assert.equal((await a.app.store.eventsSince(0)).length, n);
      await assert.rejects(be.sql(a.app, 'DELETE FROM events'), /لا يُحذف/); // الحماية لم تبقَ معطّلة بعد فشل الاستعادة
    } finally { await a.app.close(); }
  });
});
