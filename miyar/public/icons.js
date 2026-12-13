// رسومات تفاصيل الثوب (SVG متجهي يبقى حاداً على شاشات Retina). كل خيار له رسمه الخاص، ولا يُستعمل رسم لخيارين.
// الرسومات مفاتيحها (المجموعة ثم الاسم) فلا يختلط «مخفي» الجيب بـ«مخفي» الجبزور.
// مرسومة يدوياً بالرجوع إلى صور البرنامج: الرقبة (عادي، صيني، قلاب رسمي، قلاب فرنسي) والجيوب والأساور من الصور المفردة،
// والجبزور و«قلاب رسمي 2» من لوحة الخيارات (لا صورة مفردة لها). الخيارات التي لا رسم لها تُعرض بطاقة نصية فقط.
import { svgEl } from './ui.js';

const S = (p, label) => `<svg viewBox="0 0 160 120" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round" role="img" aria-label="${label}" focusable="false">${p}</svg>`;
const ring = (x, y, r = 5) => `<circle cx="${x}" cy="${y}" r="${r + 1.2}" stroke-width="2.4"/><circle cx="${x}" cy="${y}" r="${(r * 0.36).toFixed(1)}" stroke-width="2"/>`;
// حافة الرقبة العلوية (إهليج) مشتركة بين رقبتي الحزام
const BAND_TOP = '<path d="M21 25Q20 14 80 13Q140 14 139 25"/>';

const collar = {
  'رقبة عادي': BAND_TOP + '<path d="M21 25L8 53Q28 90 65 89"/><path d="M139 25L152 53Q130 90 95 91Q80 92 65 91"/><path d="M23 27Q27 50 62 58"/><path d="M137 27Q133 50 100 57"/><path d="M42 47Q80 36 118 47"/><path d="M62 58Q80 61 100 57"/><path d="M65 58V91"/>' + ring(80, 72, 4.6) + ring(80, 84, 4.6),
  'رقبة صيني': BAND_TOP + '<path d="M21 25L8 53Q35 100 74 92"/><path d="M139 25L152 53Q125 100 86 92"/><path d="M23 27Q29 43 41 47"/><path d="M137 27Q131 43 119 47"/><path d="M41 47Q80 38 119 47"/><path d="M41 47Q58 57 75 58"/><path d="M119 47Q102 57 85 58"/><path d="M75 58V90Q80 95 85 90V58"/>',
  'قلاب فرنسي': '<path d="M20 15Q80 3 140 15"/><path d="M20 15Q14 17 14 23L14 46Q14 53 19 59L44 97Q48 102 52 97L66 70"/><path d="M140 15Q146 17 146 23L146 46Q146 53 141 59L116 97Q112 102 108 97L94 70"/><path d="M20 15Q28 32 52 30"/><path d="M140 15Q132 32 108 30"/><path d="M52 30L80 39L108 30"/><path d="M66 70Q72 54 80 39Q88 54 94 70"/><path d="M66 70Q80 73 94 70"/>' + ring(80, 52, 4.6) + ring(80, 63, 4.6),
  'قلاب رسمي': '<path d="M20 15Q80 4 140 15"/><path d="M20 15Q14 17 14 23L14 46Q14 53 20 58L62 100Q67 104 71 100Q75 96 75 90Q77 60 77 44"/><path d="M140 15Q146 17 146 23L146 46Q146 53 140 58L98 100Q93 104 89 100Q85 96 85 90Q83 60 83 44"/><path d="M20 15Q30 31 56 31"/><path d="M140 15Q130 31 104 31"/><path d="M56 31L77 41"/><path d="M104 31L83 41"/><path d="M56 31Q80 29 104 31"/><path d="M77 44Q80 38 83 44"/><path d="M76 48V76Q80 79 84 76V48"/><path d="M77 54H83M77 60H83M77 66H83"/>',
  'قلاب رسمي 2': '<path d="M22 14Q80 3 138 14"/><path d="M22 14Q17 16 17 22L17 40Q17 46 22 52L50 96Q54 101 58 96L70 64"/><path d="M138 14Q143 16 143 22L143 40Q143 46 138 52L110 96Q106 101 102 96L90 64"/><path d="M22 14Q30 30 54 29"/><path d="M138 14Q130 30 106 29"/><path d="M54 29L80 36L106 29"/><path d="M70 64Q76 48 80 36Q84 48 90 64"/><path d="M70 64H90"/>' + ring(80, 78, 4) + ring(80, 92, 4),
};

// جبزور: شريط عمودي. مثلث = طرفه السفلي مدبّب، مربع = مستقيم. سحاب/مخفي/باين = نوع الإغلاق.
const strip = (tri) => (tri ? '<path d="M62 12H98V84L80 106L62 84Z"/>' : '<path d="M62 12H98V106H62Z"/>') + '<path d="M62 84H98"/>';
const zip = '<path d="M54 6V70" stroke-dasharray="3.5 3.5"/><path d="M50 2H58V9"/>';
const jab = {
  'مثلث سحاب': strip(true) + zip, 'مربع سحاب': strip(false) + zip,
  'مثلث مخفي': strip(true), 'مربع مخفي': strip(false),
  'مثلث باين': strip(true) + ring(80, 30, 4.4) + ring(80, 56, 4.4),
  'مربع باين': strip(false) + ring(80, 26, 4.4) + ring(80, 48, 4.4) + ring(80, 70, 4.4),
};

const pocket = {
  'مربع': '<path d="M40 22H120V100H40Z"/><path d="M40 46H120"/>',
  'مشطوف': '<path d="M40 22H120V86L106 100H54L40 86Z"/><path d="M40 46H120"/>',
  'دائري': '<path d="M40 22H120V76Q120 100 96 100H64Q40 100 40 76Z"/><path d="M40 46H120"/>',
  'مخفي': '<path d="M28 46H132V74H28Z"/>',
};

const cuff = {
  'سادة': '<path d="M32 8L129 51L110 97L32 65Z"/><path d="M101 39L82 85"/>',
  'سادة مفتوح': '<path d="M32 8L129 51L110 97L32 65Z"/><path d="M101 39L82 85"/>' + ring(105, 83, 5.2),
  'كبك رسمي': '<path d="M32 6L92 39L127 54"/><path d="M32 66L75 80L111 96"/><path d="M32 6V66"/><path d="M33 46L78 64L112 81"/><path d="M92 39Q77 56 75 80"/><ellipse cx="119" cy="75" rx="7" ry="22" transform="rotate(-22 119 75)"/>' + ring(98, 63, 3.6),
  'كبك فرنسي (يدجبزور)': '<path d="M32 6L92 39L127 54"/><path d="M32 66L77 80L111 96"/><path d="M32 6V66"/><path d="M36 41L43 37L82 52"/><path d="M36 48L78 64"/><path d="M36 41V48"/><path d="M92 39Q77 56 77 80"/><ellipse cx="119" cy="75" rx="7" ry="22" transform="rotate(-22 119 75)"/>' + ring(97, 63, 3.6),
};

export const ICONS = { collar, jab, pocket, cuff };
// الرسم لا يُعاد بين خيارين: اختبار ذلك في test/icons.test.js
export const optIcon = (name, group) => { const p = ICONS[group]?.[name]; return p ? svgEl(S(p, name)) : null; };
export const hasIcon = (name, group) => !!ICONS[group]?.[name];
