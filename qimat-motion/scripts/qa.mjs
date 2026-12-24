// Technical checks for a finished ad. Run: npm run qa -- exports/ad.mp4
import { spawnSync } from "node:child_process";

const file = process.argv[2];
if (!file) { console.error("Usage: npm run qa -- exports/ad.mp4"); process.exit(2); }
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28 }); return { out: r.stdout ?? "", err: r.stderr ?? "", ok: r.status === 0 }; };
const probe = run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]);
if (!probe.ok) { console.error(probe.err); process.exit(2); }
const info = JSON.parse(probe.out);
const v = info.streams.find((s) => s.codec_type === "video") ?? {};
const a = info.streams.find((s) => s.codec_type === "audio");
const [n, d] = (v.r_frame_rate ?? "0/1").split("/").map(Number);
const filters = ["-hide_banner", "-nostats", "-i", file, "-vf", "blackdetect=d=0.3:pix_th=0.03,freezedetect=n=0.0003:d=2"];
if (a) filters.push("-af", "ebur128=peak=true,silencedetect=n=-55dB:d=3");
const scan = run("ffmpeg", [...filters, "-f", "null", "-"]).err;
const tail = scan.slice(scan.lastIndexOf("Summary:"));
const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(tail)?.[1]);
const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(tail)?.[1]);
const seconds = Number(info.format.duration);
const mb = Number(info.format.size) / 1e6;
const decode = run("ffmpeg", ["-v", "error", "-i", file, "-f", "null", "-"]).err.trim();

const checks = [
  ["المقاس 1080×1920", v.width === 1080 && v.height === 1920, `${v.width}x${v.height}`],
  ["30 إطاراً في الثانية", n / d === 30, `${n / d}`],
  ["H.264 بصيغة yuv420p", v.codec_name === "h264" && /^yuvj?420p$/.test(v.pix_fmt), `${v.codec_name} ${v.pix_fmt}`],
  ["ألوان bt709", v.color_space === "bt709", v.color_space ?? "غير محدد"],
  ["صوت AAC", a?.codec_name === "aac", a?.codec_name ?? "لا يوجد صوت"],
  ["الملف سليم بلا أخطاء", decode === "", decode.slice(0, 120) || "سليم"],
  ["ذروة الصوت أقل من -1 ديسيبل", peak <= -1, `${peak} dBTP`],
  ["المدة 6 إلى 60 ثانية", seconds >= 6 && seconds <= 60, `${seconds.toFixed(1)} ث`],
  ["بلا شاشة سوداء", !/black_start/.test(scan), /black_start:[\d.]+/.exec(scan)?.[0] ?? "لا يوجد"],
  ["بلا صورة متجمدة أكثر من ثانيتين", !/freeze_start/.test(scan), /freeze_start: [\d.]+/.exec(scan)?.[0] ?? "لا يوجد"],
  ["الحجم أقل من 60 ميجا", mb < 60, `${mb.toFixed(1)} MB`],
];
for (const [name, ok, value] of checks) console.log(`${ok ? "✅" : "❌"} ${name}: ${value}`);
console.log(`ℹ️  متوسط علو الصوت: ${lufs} LUFS (الإعلان الذي فيه كلام: حوالي -14)`);
console.log(`
يحتاج عينك وأذنك قبل النشر:
☐ أول ثانيتين تشد الانتباه
☐ الحركات متناسقة ولكل حركة سبب
☐ القماش واضح ولونه حقيقي
☐ الخط العربي سليم ولا يغطي المنتج
☐ المؤثرات أخفض من الكلام وغير مزعجة
☐ الشخص والمنتج بلا تشويه
☐ الشعار الأصلي و«مصدر الأناقة» في الختام`);
process.exit(checks.every((c) => c[1]) ? 0 : 1);
