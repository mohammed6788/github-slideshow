// نقطة دخول Vercel للنظام الحقيقي. كل الأسرار من متغيرات البيئة في لوحة Vercel (لا شيء منها في الكود).
// الخادم نفسه (server/index.js) بلا حالة مشتركة بين النسخ: كل كتابة تعيد قراءة الأحداث تحت قفل القاعدة،
// فلا يضيع شيء ولا يتكرر عند تعدد النسخ أو إعادة الإقلاع.
import { createApp } from '../../server/index.js';

let appPromise;
const getApp = () => (appPromise ||= createApp().catch((e) => { appPromise = undefined; throw e; }));

export default async function handler(req, res) {
  let app;
  try { app = await getApp(); }
  catch (e) {
    // سبب الفشل للسجل الخاص بالمشروع فقط؛ المتصفح لا يرى تفاصيل الإعداد
    console.error('تعذّر إقلاع مِعيار:', e.message);
    res.statusCode = 503; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store');
    return res.end(JSON.stringify({ error: 'النظام غير مهيأ بعد' }));
  }
  app.server.emit('request', req, res);
}
