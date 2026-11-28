# استوديو الأصوات بالذكاء الاصطناعي — قمة الشياكة

استوديو تعليق صوتي يعمل من Claude Code بأوامر طبيعية، مع ثلاث خدمات: ElevenLabs وCartesia (خوادم MCP الرسمية) وHakim AI (خادم MCP مخصص فوق الـ API الرسمي).

## الحالة الحالية

| الخدمة | طريقة الربط | الحالة |
|---|---|---|
| ElevenLabs | MCP رسمي `https://api.elevenlabs.io/v1/mcp` (OAuth) + REST للاستوديو | ⏳ المفتاح المحفوظ غير صالح، ولم يُنتج أي ملف صوتي بعد |
| Cartesia | MCP رسمي `https://mcp.cartesia.ai/mcp` (OAuth) + REST للاستوديو | ⏳ لم يُضف مفتاح بعد |
| Hakim AI | MCP مخصص `voice-studio` → `https://api.tryhakim.ai` | ⏳ المفتاح المحفوظ غير صالح، ولم يُنتج أي ملف صوتي بعد |

> لا تُعتبر الخدمة متصلة إلا بعد أن تُنتج ملفاً صوتياً حقيقياً يجتاز الفحص (`core.probe`): ملف صالح، مدته أطول من 0.3 ثانية، وليس صامتاً.

## الهيكل

```
.mcp.json                  ← تعريف خوادم MCP (بدون أي مفاتيح)
CLAUDE.md                  ← قواعد التشغيل وتحويل الأوامر الطبيعية إلى أدوات
voice-studio/
  studio/core.py           ← المزودون، التسمية، الحفظ MP3/WAV، فحص الصوت
  studio/mcp_server.py     ← خادم MCP «voice-studio» (يشمل Hakim)
  studio/compare.py        ← اختبارات المقارنة
  studio/cli.py            ← واجهة سطر الأوامر
  studio/voices.json       ← معرّفات الأصوات (ليست أسراراً)؛ my_voice فارغ حتى توافق على الاستنساخ
  templates/*.json         ← قوالب: formal-ad, hype-promo, comedy, intro, storytelling
  tests/test_scripts.json  ← نصوص الاختبار للمعايير الخمسة
  recordings/raw/          ← ارفع تسجيلك هنا (لا يُرفع إلى GitHub)
  recordings/approved/     ← يُنقل إليه التسجيل بعد موافقتك على الاستنساخ
  output/{ads,promo,comedy,intro,stories,tests,misc}/  ← الملفات الناتجة (لا تُرفع إلى GitHub)
```

## تسمية الملفات

`<التاريخ-الوقت>_<المجلد>_<القالب>_<المزود>_<الصوت>_<العنوان>.mp3|wav`

مثال: `20261128-211150_ads_hype-promo_elevenlabs_my-voice_friday-sale.mp3`

يُحفظ مع كل ملف ملف `.json` بنفس الاسم، فيه النص والإعدادات ونتيجة فحص الصوت.

- **MP3** (192kbps): للنشر والسوشال، وهو الافتراضي.
- **WAV** (48kHz/16bit): للمونتاج. ElevenLabs يُطلب منه MP3 ثم يُحوَّل محلياً، لأن الـ WAV/PCM عالي الجودة عنده يحتاج خطة مدفوعة.

## أوامر طبيعية

- «أنشئ تعليقاً صوتياً بصوتي ولهجة خليجية حماسية لهذا النص، واحفظه في مجلد الإعلانات»
  ← `generate_voiceover(voice="my_voice", template="hype-promo", folder="ads")`
- «سوّ نسخة رسمية بصيغة WAV للمونتاج» ← `template="formal-ad", formats=["wav"]`
- «قارن الأصوات الثلاثة» ← `run_comparison`

CLI:
```bash
python3 voice-studio/studio/cli.py say "النص" --provider hakim --template hype-promo --folder إعلانات --formats mp3 wav
python3 voice-studio/studio/cli.py compare --elevenlabs <id> --cartesia <id> --hakim <id> --reference voice-studio/recordings/approved/me.wav
```

## اختبارات المقارنة (5 معايير)

`run_comparison` ينتج 5 نصوص لكل مزود في `output/tests/run-.../`، مع ملف `scores.csv` فيه:
- **قياسات آلية:** المدة، فحص الصلاحية، و`stt_cer` (نسبة الخطأ عند إعادة تفريغ الصوت بـ Hakim STT، وهو مؤشر لوضوح النطق)، و`speaker_sim` (التشابه مع تسجيلك، إذا ثُبّتت مكتبة `resemblyzer`).
- **تقييم بالأذن (1–5):** clarity الوضوح · dialect اللهجة · naturalness الطبيعية · expression التعبير · identity الهوية.

## المفاتيح والأمان

- لا توجد أي مفاتيح في المشروع. `.env` وكل ملفات الصوت مستثناة في `.gitignore`.
- **في جلسات Claude Code السحابية:** المفاتيح محفوظة كـ «network secrets» على البيئة، والوكيل يحقنها في الطلبات. تُدار من إعدادات البيئة في claude.ai/code.
- **على جهازك:** `export ELEVENLABS_API_KEY=... CARTESIA_API_KEY=... HAKIM_API_KEY=...` في الطرفية فقط.
- خوادم ElevenLabs وCartesia الرسمية تستخدم OAuth: على جهازك شغّل `/mcp` داخل Claude Code وسجّل الدخول. وفي الجلسات السحابية أضفهما كموصلات (Custom connector) من claude.ai/customize/connectors، ثم ابدأ جلسة جديدة.
- لا يوجد في خادم `voice-studio` أي أداة حذف أو دفع. الاستنساخ يُرفض ما لم تكن الموافقة صريحة والتسجيل في `recordings/approved/`.

## ملاحظات الخطط المجانية (بدون شراء)

- **Hakim:** 10,000 رصيد شهرياً بدون بطاقة، ويشمل استنساخ الصوت (حوالي 10 ثوانٍ من التسجيل). نموذج `hakim-v2` يستهلك 1.5 رصيد لكل حرف.
- **ElevenLabs:** الخطة المجانية تسمح بتحويل النص إلى صوت، لكن الاستنساخ الفوري (Instant Voice Cloning) يحتاج خطة مدفوعة. لن يُشترى شيء دون موافقتك.
- **Cartesia:** يستنسخ من مقطع قصير (10–20 ثانية). تحقق من حدود الخطة المجانية قبل الاستنساخ.

## تسجيل عينة صوتك

- مدة 1–3 دقائق لـ ElevenLabs، و10–20 ثانية لـ Cartesia وHakim (يمكن قصّها من نفس التسجيل).
- غرفة هادئة، ميكروفون قريب ثابت، بلا موسيقى أو صدى، WAV أو MP3 بجودة عالية.
- تكلّم بنفس الأسلوب المطلوب: لهجة خليجية طبيعية، مع مقطع حماسي ومقطع هادئ.
