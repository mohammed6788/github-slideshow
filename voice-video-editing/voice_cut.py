#!/usr/bin/env python3
"""
voice_cut.py — قصّ الفيديو تلقائياً حسب الأوامر الصوتية التي تنطقها أثناء التصوير.

الأوامر المدعومة (انطقها بوضوح مع وقفة نصف ثانية قبلها وبعدها):
  «أعد اللقطة»   يحذف آخر جملة قبل الأمر، ويحذف الأمر نفسه
  «ابدأ من هنا»  يحذف كل ما قبل هذه اللحظة
  «انتهى»        يحذف كل ما بعد هذه اللحظة
  حذف الصمت      تلقائي: أي فراغ أطول من --max-gap ثانية يُختصر

الاستخدام:
  python3 voice_cut.py raw.mp4 -o final.mp4            # يعرض قائمة القرارات ثم يطلب التأكيد
  python3 voice_cut.py raw.mp4 --dry-run               # قائمة القرارات فقط بدون تصدير
  python3 voice_cut.py raw.mp4 --words words.json      # استخدام تفريغ جاهز بدل Whisper

المتطلبات: ffmpeg، و openai-whisper (pip install -U openai-whisper).
الملف الأصلي لا يُعدَّل أبداً؛ النتيجة تُحفظ في ملف جديد.
"""
import argparse
import json
import re
import subprocess
import sys

# ---------- تطبيع النص العربي لمطابقة الأوامر رغم اختلاف الإملاء ----------
_DIACRITICS = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")


def normalize(text: str) -> str:
    text = _DIACRITICS.sub("", text)
    text = re.sub("[إأآٱ]", "ا", text)
    text = text.replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي")
    text = re.sub(r"[^\w\s]", " ", text)
    return " ".join(text.split())


# كل أمر = قائمة صيغ مقبولة (بعد التطبيع). أضف صيغك الخاصة هنا.
COMMANDS = {
    "retake": ["اعد اللقطه", "اعيد اللقطه", "عيد اللقطه", "اعاده اللقطه"],
    "start": ["ابدا من هنا", "ابدء من هنا", "نبدا من هنا"],
    "end": ["انتهي", "انتهينا", "خلصنا"],
}


def load_words(video: str, words_path: str | None, model: str, language: str):
    """يرجع قائمة كلمات: [{"word": str, "start": float, "end": float}, ...]"""
    if words_path:
        with open(words_path, encoding="utf-8") as f:
            return json.load(f)
    try:
        import whisper  # type: ignore
    except ImportError:
        sys.exit("Whisper غير مثبّت. ثبّته بالأمر: pip install -U openai-whisper")
    print(f"⏳ جاري التفريغ بـ Whisper ({model})… قد يستغرق وقتاً مع الفيديوهات الطويلة.")
    result = whisper.load_model(model).transcribe(video, language=language, word_timestamps=True)
    words = []
    for seg in result["segments"]:
        for w in seg.get("words", []):
            words.append({"word": w["word"].strip(), "start": float(w["start"]), "end": float(w["end"])})
    return words


def find_commands(words):
    """يبحث عن الأوامر في تسلسل الكلمات. يرجع [(type, i_first, i_last), ...] مرتبة زمنياً."""
    norm = [normalize(w["word"]) for w in words]
    found = []
    i = 0
    while i < len(words):
        hit = None
        for ctype, phrases in COMMANDS.items():
            for p in phrases:
                n = len(p.split())
                if " ".join(norm[i:i + n]) == p:
                    hit = (ctype, i, i + n - 1)
                    break
            if hit:
                break
        if hit:
            found.append(hit)
            i = hit[2] + 1
        else:
            i += 1
    return found


def plan_cuts(words, duration, pause=0.6, max_gap=0.8, pad=0.15):
    """يحسب المقاطع المحذوفة. يرجع (removed_intervals, decisions_log)."""
    removed, log = [], []
    commands = find_commands(words)

    for ctype, a, b in commands:
        cmd_start, cmd_end = words[a]["start"], words[b]["end"]
        said = " ".join(w["word"] for w in words[a:b + 1])
        if ctype == "start":
            removed.append((0.0, cmd_end + pad))
            log.append((cmd_start, said, f"حذف كل ما قبل {fmt(cmd_end)}"))
        elif ctype == "end":
            removed.append((max(0.0, cmd_start - pad), duration))
            log.append((cmd_start, said, f"حذف كل ما بعد {fmt(cmd_start)}"))
        elif ctype == "retake":
            # بداية الجملة السابقة = أول كلمة بعد آخر وقفة أطول من pause قبل الأمر
            j = a
            while j > 0 and words[j]["start"] - words[j - 1]["end"] < pause:
                j -= 1
            # إن كان الأمر نفسه بعد وقفة، فالجملة المُعادة هي التي قبلها
            if j == a and a > 0:
                j = a - 1
                while j > 0 and words[j]["start"] - words[j - 1]["end"] < pause:
                    j -= 1
            drop_from = words[j]["start"]
            removed.append((max(0.0, drop_from - pad), cmd_end + pad))
            sentence = " ".join(w["word"] for w in words[j:a])
            log.append((cmd_start, said, f"حذف المحاولة «{sentence}» ({fmt(drop_from)}–{fmt(cmd_end)})"))

    # حذف الصمت الطويل بين الكلمات
    silences = 0
    for prev, nxt in zip(words, words[1:]):
        gap_a, gap_b = prev["end"] + pad, nxt["start"] - pad
        if nxt["start"] - prev["end"] > max_gap and gap_b > gap_a:
            removed.append((gap_a, gap_b))
            silences += 1
    if words and words[0]["start"] > max_gap:
        removed.append((0.0, words[0]["start"] - pad))
        silences += 1
    if silences:
        log.append((None, "—", f"اختصار {silences} فراغ صامت أطول من {max_gap} ث"))

    return merge(removed, duration), log


def merge(intervals, duration):
    out = []
    for s, e in sorted((max(0.0, s), min(duration, e)) for s, e in intervals):
        if e <= s:
            continue
        if out and s <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], e))
        else:
            out.append((s, e))
    return out


def keep_from_removed(removed, duration, min_len=0.1):
    keep, t = [], 0.0
    for s, e in removed:
        if s - t >= min_len:
            keep.append((t, s))
        t = max(t, e)
    if duration - t >= min_len:
        keep.append((t, duration))
    return keep


def fmt(t):
    return f"{int(t // 60)}:{t % 60:05.2f}"


def probe_duration(video):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def has_audio(video):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", video],
        capture_output=True, text=True,
    )
    return bool(out.stdout.strip())


def export(video, keep, output):
    audio = has_audio(video)
    parts, labels = [], []
    for k, (s, e) in enumerate(keep):
        parts.append(f"[0:v]trim=start={s:.3f}:end={e:.3f},setpts=PTS-STARTPTS[v{k}]")
        labels.append(f"[v{k}]")
        if audio:
            parts.append(f"[0:a]atrim=start={s:.3f}:end={e:.3f},asetpts=PTS-STARTPTS[a{k}]")
            labels.append(f"[a{k}]")
    concat = "".join(labels) + f"concat=n={len(keep)}:v=1:a={1 if audio else 0}[outv]" + ("[outa]" if audio else "")
    graph = ";".join(parts + [concat])
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-stats", "-i", video, "-filter_complex", graph, "-map", "[outv]"]
    if audio:
        cmd += ["-map", "[outa]", "-c:a", "aac", "-b:a", "192k"]
    cmd += ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-movflags", "+faststart", output]
    subprocess.run(cmd, check=True)


def main():
    ap = argparse.ArgumentParser(description="قصّ الفيديو حسب الأوامر الصوتية داخله")
    ap.add_argument("video")
    ap.add_argument("-o", "--output", default="final.mp4")
    ap.add_argument("--words", help="ملف JSON بالكلمات وتوقيتها بدل تشغيل Whisper")
    ap.add_argument("--model", default="small", help="نموذج Whisper: tiny/base/small/medium/large")
    ap.add_argument("--language", default="ar")
    ap.add_argument("--max-gap", type=float, default=0.8, help="أطول صمت مسموح (ثانية)")
    ap.add_argument("--dry-run", action="store_true", help="اعرض القرارات فقط")
    ap.add_argument("--yes", action="store_true", help="صدّر بدون سؤال تأكيد")
    args = ap.parse_args()

    if args.output == args.video:
        sys.exit("لن أكتب فوق الملف الأصلي. اختر اسماً آخر للنتيجة.")

    duration = probe_duration(args.video)
    words = load_words(args.video, args.words, args.model, args.language)
    if not words:
        sys.exit("لم يُعثر على كلام في الفيديو.")

    removed, log = plan_cuts(words, duration, max_gap=args.max_gap)
    keep = keep_from_removed(removed, duration)

    print("\n📋 قائمة القرارات")
    print(f"{'التوقيت':>9}  {'ما قلته':<22} القرار")
    for t, said, decision in sorted(log, key=lambda x: (x[0] is None, x[0] or 0)):
        print(f"{fmt(t) if t is not None else '':>9}  {said:<22} {decision}")
    kept = sum(e - s for s, e in keep)
    print(f"\nالمدة: {fmt(duration)} ← بعد القص: {fmt(kept)} ({len(keep)} مقطع)")

    if not keep:
        sys.exit("القرارات تحذف الفيديو كله. راجع الأوامر.")
    if args.dry_run:
        return
    if not args.yes and input("\nأصدّر الآن؟ (y/n) ").strip().lower() not in ("y", "yes", "ن", "نعم"):
        print("أُلغي التصدير.")
        return
    export(args.video, keep, args.output)
    print(f"✅ حُفظت النتيجة في {args.output}")


if __name__ == "__main__":
    main()
