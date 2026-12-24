<div dir="rtl">

# نظام موشن قمة الشياكة

مشروع واحد لكل الإعلانات: هوية ثابتة، عشر حركات جاهزة، ومكتبة صوت. مبني على Remotion.

## التشغيل على جهازك

تحتاج Node.js 22 و FFmpeg. ثم داخل المجلد:

```
npm install
npm run dev
```

ضع ملفاتك أولاً، فهي لا تُرفع إلى GitHub لأن المستودع عام:

| الملف | المكان |
|---|---|
| الشعار الأصلي | `public/brand/logo.jpg` |
| مقطع الأقمشة | `public/media/original/fabric-clip.mp4` |

## تعديل النصوص والألوان والتوقيت

افتح `MotionLibrary` في Remotion Studio وعدّل من اللوحة الجانبية، بدون لمس الكود. أو من الطرفية:

```
npx remotion render MotionLibrary exports/test.mp4 --props='{"secondsPerScene":3}'
```

تمرير `texts` أو `colors` من الطرفية يستبدل المجموعة كاملة، فاكتب كل حقولها.

## مكتبة الحركات

| # | المكوّن | الاستخدام | أهم الإعدادات |
|---|---|---|---|
| 1 | `KineticText` | العناوين | `motion`: ‏rise / slam / letters، `stagger`، `accent`، `exitAt` |
| 2 | `MaskReveal` | كشف المنتج | `shape`: ‏slash / strips / iris، `duration` |
| 3 | `SplitScreen` | مقارنة الأقمشة | `panels`، `focus`، `gap` |
| 4 | `ProductShowcase` | كلمات تدور حول المنتج | `words`، `speed`، `box` |
| 5 | `CameraPush` | اقتراب أو ابتعاد أو تحريك أفقي | `from`، `to`، `duration` |
| 6 | `TrackedCallout` | مؤشر ملتصق بالقماش | `track`، `label`، `offset` |
| 7 | `SpeedRamp` | تسريع وتبطيء | `speed` |
| 8 | `MotionBlur` و `Whip` | ضبابية بقدر السرعة، وانتقال سريع | `shutter`، `at`، `axis` |
| 9 | `LightSweep` | ضوء يمر على القماش | `strength`، `duration` |
| 10 | `LogoReveal` | الخاتمة | `cta`، `tagline` |

أمثلة الاستخدام كلها في `src/scenes/index.tsx`.

## الصوت

كل مؤثرات الإعلان في قائمة واحدة منفصلة عن المشاهد:

```tsx
<SoundTrack cues={[{ sound: "impact", at: 30, volume: 0.8, fadeOut: 6 }]} speech={[[60, 140]]} />
```

- `at` هو إطار الحدث في الصورة، وأقوى لحظة في الصوت تقع عليه تماماً.
- لكل مؤثر: `volume`، ‏`fadeIn`، ‏`fadeOut`، ‏`playbackRate`، ‏`align`، ‏`endFrame`.
- `speech` هي إطارات الكلام، والمؤثرات تنخفض خلالها.
- الأصوات مولّدة بالكود في `scripts/generate-sfx.mjs`، فلا تحمل ترخيص طرف آخر.

## إضافة مقطع جديد

1. انسخه إلى `public/media/original/`. الأصل لا يُعدّل.
2. سجّله في `src/lib/media.ts` مع مقاسه وأماكن القطع فيه. التصدير يتوقف برسالة واضحة إذا دخلت لقطة في التي بعدها.
3. لتتبع نقطة على القماش: `python3 scripts/track.py --help`

## قبل نشر أي إعلان

```
npm run qa -- exports/ad.mp4
```

يفحص المواصفات والصوت، ثم يعرض قائمة المراجعة بالعين والأذن.

## قواعد ثابتة

- اللقطات حقيقية، لا صور مولدة، ولا تغيير للشخص أو لون القماش.
- الشعار من ملفه الأصلي، وفي الخاتمة دائماً.
- لا أكثر من مؤثرين بارزين في اللحظة نفسها.
- النص داخل المنطقة الآمنة من واجهة ريلز وتيك توك (`SAFE`).
- كل تعديل يُسجّل في `CHANGELOG.md`.

## التراخيص

- Remotion: مجاني للأفراد والشركات حتى 3 أشخاص، وللشركات الأكبر ترخيص مدفوع.
- خط Alexandria: رخصة OFL، مجاني تجارياً.

</div>
