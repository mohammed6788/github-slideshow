# استوديو مونتاج قمة الشياكة

نظام مونتاج وتحليل فيديو يعمل داخل جلسات Claude Code السحابية: أدوات مفتوحة المصدر لتحليل الفيديو بصريًا وصوتيًا، وتنفيذ المونتاج وإخراجه، بدون إضافة موسيقى.

## التثبيت

```bash
bash video-tools/install.sh
```

يثبّت كل الأدوات أدناه في `/usr/local/bin`، ونماذج الذكاء الاصطناعي، وقالب Remotion في `/opt/studio-remotion`، ومهارات YouTube الإحدى عشرة (`/yt-script` وغيرها).

## الأوامر الطبيعية وما يحدث خلفها

| تقول لـ Claude | ما يحدث |
|---|---|
| «حلل هذا الفيديو: [رابط]» | `analyze-video الرابط`. إنستغرام وتيك توك ويوتيوب محظورة من هذه البيئة، فيطلب منك رفع الملف، أو يعرض تحليل vidIQ للرابط (برصيد، بعد موافقتك). لا يدّعي المشاهدة أبدًا |
| «حلل هذا الفيديو» + ملف | `analyze-video الملف`: تقرير بالمشاهد والقطع والانتقالات والحركة والنصوص والكلام والمؤثرات |
| «اصنع مونتاجًا بنفس أسلوب هذا الفيديو» | تحليل المرجع، ثم خطة مونتاج (جدول زمني)، ثم تنفيذ نسخة أصلية بدون نسخ شعارات أو محتوى محمي |
| «اجعله أكثر احترافية» | تصحيح ألوان، `clean-audio`، قص الوقت الميت بـ `vad`، انتقالات هادئة |
| «أضف Motion Graphics» | نصوص وعناوين متحركة بـ HTML/Playwright أو Remotion بألوان الهوية |
| «أضف مؤثرات صوتية دون موسيقى» | `sfx-gen` و`real-sfx`، مع فحص `listen` أن لا موسيقى |
| «الشعار في النهاية فقط» | خاتمة كحلية مع الشعار الأصلي في آخر 2–4 ثوانٍ |
| «نسخة إعلانية ونسخة كوميدية» | نفس المقاطع بأسلوبين: قصات وإيقاع ومؤثرات مختلفة |

## الأدوات

### التحليل
| الأداة | الاستخدام | ماذا تفعل |
|---|---|---|
| `analyze-video` | `analyze-video video.mp4 -o out/` | مشاهد + توقيت القطع + نوع الانتقال + حركة الكاميرا والزوم + نصوص الشاشة (EasyOCR عربي/إنجليزي) + النص المنطوق (Whisper) + المؤثرات والموسيقى (YAMNet) + الوقت الميت. يخرج `report.md` و`analysis.json` و`contact.png` |
| `listen` | `listen file [--speech] [--spec out.png]` | تصنيف الأصوات ثانية بثانية وكشف الموسيقى |
| `vad` | `vad file --gap 0.5` | مقاطع الكلام وفترات الصمت (earshot) |

### المونتاج والصورة
| الأداة | الاستخدام | ماذا تفعل |
|---|---|---|
| `reframe` | `reframe in out 9:16 blur 1080` | تغيير المقاس: 9:16، 16:9، 1:1، 4:5. `crop` يملأ الإطار، و`blur` يضع الصورة كاملة على خلفية مموّهة. `2160` للـ 4K |
| `slowmo` | `slowmo in out 2` / `--fast` | حركة بطيئة حقيقية بـ RIFE (بطيئة: ~25 ث لكل ثانية 360p)، أو سريعة بـ FFmpeg |
| `upscale` | `upscale img.png --scale 2` | تحسين الجودة بـ Real-ESRGAN (~5–7 ث للصورة). للمقاطع القصيرة فقط |
| `cutout` | `cutout img.png` | إزالة الخلفية (PNG شفاف) |
| `vfilter` | `vfilter preview v.mp4` / `vfilter apply in out haram` / `vfilter export cinematic` | فلاتر ألوان مبنية على LUT حقيقية (.cube): natural، cinematic، warm، golden، cool، vivid، film، haram (أبيض نقي للمساجد)، night، bw، sepia. يقبل أي ملف .cube من برامج أخرى، و`--strength` لشدة الفلتر |
| `new-project` | `new-project اسم` | مجلد مشروع منظّم مع `project.json` (قواعد: بدون موسيقى، الشعار في النهاية) |
| Remotion | `cd /opt/studio-remotion && npx remotion render src/index.ts BrandTitle out.mp4 --browser-executable=$(ls -d /opt/pw-browsers/chromium-*/chrome-linux*/chrome)` | فيديو برمجي بـ React (قالب عنوان بالهوية موجود) |
| MoviePy / FFmpeg / OpenCV | من Python أو سطر الأوامر | تحرير آلي، دمج، قص، تحليل |

### الصوت
| الأداة | الاستخدام | ماذا تفعل |
|---|---|---|
| `sfx-gen` | `sfx-gen whoosh -o w.wav` أو `sfx-gen --pack dir/` | 16 مؤثرًا مولّدًا بدون نغمة: whoosh، whoosh-long، swipe، impact، soft-impact، hit، riser، downer، boom، click، tick، pop، shutter، air، fabric، glitch. كلها مفحوصة: لا موسيقى |
| `real-sfx` | `real-sfx "rain" -o rain.wav --pd-only` | أصوات حقيقية من Openverse/Freesound وWikimedia برخص تجارية فقط، تختار أفضل جزء وتسجّل المصدر في `credits.txt` |
| `sfx-search` | `sfx-search "sea waves"` | بحث يدوي في Wikimedia Commons |
| `clean-audio` | `clean-audio video.mp4` | تنظيف الحوار: إزالة الضوضاء الثابتة، بوابة صمت، EQ، ضبط المستوى (‎-15 LUFS)، والصورة تبقى كما هي |

## حدود معروفة
- لا يوجد معالج رسوميات (GPU): RIFE وReal-ESRGAN بطيئان، فهما للقطات القصيرة والصور. التحسين الكامل لفيديو طويل غير عملي هنا.
- روابط إنستغرام وتيك توك ويوتيوب لا تُحمَّل من هذه البيئة. الحل رفع الملف، أو تحليل vidIQ (رصيد).
- `clean-audio` يزيل الضوضاء الثابتة (مروحة، طنين)، لا الأصوات المتغيرة (سيارة، كلام بعيد).
- اللهجات اليمنية صعبة على Whisper: النص المنطوق تقريبي ويحتاج مراجعة.
- Remotion مجاني للأفراد والشركات حتى 3 موظفين، ولأكبر من ذلك تلزم رخصة شركة.

## يحتاج اشتراكًا أو مفتاحًا (لم يُفعَّل)
- ElevenLabs / Cartesia (تعليق صوتي واستنساخ صوت): مفتاح API، والباقات المجانية محدودة. أو عبر Speko المتصل (بسعر المزوّد).
- vidIQ: مشاهدة الروابط 10 رصيد، وتعليق صوتي ~28 رصيدًا لكل 1000 حرف.
- Eddie AI: تنظيف صوت متقدم وعزل الكلام (برصيد).

## الشبكة المطلوبة
`api.openverse.org`، `cdn.freesound.org`، `commons.wikimedia.org`، `upload.wikimedia.org`، `openaipublic.azureedge.net` (Whisper). النماذج من GitHub وGoogle Storage متاحة افتراضيًا.
