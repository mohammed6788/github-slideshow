# استوديو المونتاج — قمة الشياكة

تحكّم كامل من الآيفون، والمعالجة الثقيلة على خادم Claude Code السحابي.

```
iPhone (واجهة الويب على claude.ai)  ──db + رفع ملفات──▶  تخزين الصفحة السحابي (1GB)
          │  send_message (Claude Code Remote)                     ▲
          ▼                                                         │ معاينة + أجزاء النسخة الكاملة
جلسة Claude Code السحابية ── ffmpeg / Chromium / Gemini / vidIQ ───┘
```

| الجزء | الملف |
|---|---|
| واجهة الجوال | `ui/studio.html` → https://claude.ai/artifact/XrVF3KPJEhPjA3aqYuvBPW |
| فحص الموارد | `engine/resources.py` |
| التحليل (صورة + صوت) | `engine/analyze.py` |
| المونتاج من ملف مشروع قابل للتعديل | `engine/render.py` + `projects/*.json` |
| تجهيز النسخة الكاملة للتخزين | `engine/package.py` |
| الهوية | `brand/brand.json`، `brand/logo.jpg` (بدون تعديل)، `fonts/` (رخصة OFL) |

- **التخزين:** تخزين الصفحة 1GB، وحد الملف الواحد 15MB، لذلك تُقسَّم النسخة الكاملة إلى أجزاء وتُجمَّع على الجوال. أما Google Drive من هنا فحدّه 10MB للملف.
- **الروابط:** Instagram وTikTok يُشاهدان فعلياً عبر vidIQ بتكلفة 10 أرصدة للرابط، وإن تعذّر الوصول نطلب رفع الفيديو.
- **الموارد الحالية:** 4 أنوية معالج، 15GB ذاكرة، 60GB تخزين، بدون GPU. هذا يكفي لـ 1080p بسرعة جيدة، و4K ممكن لكنه أبطأ.
