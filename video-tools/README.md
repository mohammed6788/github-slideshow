# أدوات مونتاج قمة الشياكة

أدوات مساعدة لتحرير فيديوهات قمة الشياكة في جلسات Claude Code السحابية.

## التثبيت

```bash
bash video-tools/install.sh
```

يثبّت الأدوات التالية في `/usr/local/bin`، ومعها مهارات YouTube Agent الإحدى عشرة (`/yt-script` و`/yt-package` وغيرها).

## الأدوات

| الأداة | الاستخدام | ماذا تفعل |
|---|---|---|
| `listen` | `listen video.mp4 [--speech] [--spec out.png]` | تصنّف الأصوات ثانية بثانية (كلام، موسيقى، طبيعة...) وتكشف وجود موسيقى |
| `vad` | `vad video.mp4 --gap 0.5` | تحدد مقاطع الكلام وفترات الصمت (لقص الوقت الميت) |
| `sfx-search` | `sfx-search "sea waves" 8` | تبحث في Wikimedia Commons عن تسجيلات صوتية حقيقية برخص مجانية |
| `real-sfx` | `real-sfx "scissors cutting" -o out.wav --len 2` | تبحث في Openverse/Freesound وWikimedia، وتختار أفضل جزء مطابق، وتقصّه وتضبط مستواه، وتسجّل الرخصة في `credits.txt` |

## ملاحظات

- البحث عن الأصوات بالإنجليزية.
- `real-sfx` تقبل فقط الرخص المسموحة تجاريًا: CC0، الملكية العامة، CC BY، CC BY-SA. أصوات CC BY وCC BY-SA تحتاج ذكر المصدر من ملف `credits.txt`.
- تحتاج الشبكة: `api.openverse.org` و`cdn.freesound.org` و`commons.wikimedia.org` و`upload.wikimedia.org`.
- قاعدة المشروع: لا موسيقى في الفيديوهات. `listen` و`real-sfx` تطبعان «Music: no/YES» للتحقق.
