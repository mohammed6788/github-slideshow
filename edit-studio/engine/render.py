"""Render a video from an editable project file (EDL JSON).

Re-editing never starts from zero: change the project JSON (trim, order, text,
music, voice-over, resolution) and render again; every render is a new version.

Project schema (see edit-studio/projects/example.json):
{
  "id": "p001", "title": "...", "aspect": "9:16|16:9|1:1|4:5", "resolution": "1080p|4k", "fps": 30,
  "sources": {"s1": "path/to/clip.mp4", ...},
  "timeline": [{"src": "s1", "in": 0.0, "out": 3.2, "speed": 1.0,
                "text": "نص على الشاشة", "text_pos": "top|center|bottom", "fade_in": 0.2}],
  "transition": 0.25,                        # crossfade seconds between clips (0 = hard cut)
  "keep_source_audio": true, "source_volume": 1.0,
  "voiceover": {"path": "...", "volume": 1.0, "start": 0.0},
  "music": {"path": "...", "volume": 0.18, "duck": true},
  "captions": [{"start": 0.0, "end": 2.0, "text": "..."}],
  "outro": {"text": "قمة الشياكة", "seconds": 1.5}
}
Usage: python3 render.py project.json [--preview-only]
"""
from __future__ import annotations

import argparse, json, math, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "fonts"
SIZES = {("9:16", "1080p"): (1080, 1920), ("9:16", "4k"): (2160, 3840),
         ("16:9", "1080p"): (1920, 1080), ("16:9", "4k"): (3840, 2160),
         ("1:1", "1080p"): (1080, 1080), ("1:1", "4k"): (2160, 2160),
         ("4:5", "1080p"): (1080, 1350), ("4:5", "4k"): (2160, 2700)}
PREVIEW_MAX_MB = 14  # fits the artifact asset store (15 MB) for in-browser preview


def _ff(args: list[str], progress=None, total: float | None = None) -> None:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", *args]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    for line in p.stdout:
        if progress and total and line.startswith("out_time_us="):
            try:
                progress(min(int(line.split("=")[1]) / 1e6 / total, 1.0))
            except ValueError:
                pass
    err = p.stderr.read()
    if p.wait():
        raise RuntimeError(f"ffmpeg failed: {err[-800:]}")


def _ass_time(t: float) -> str:
    h, r = divmod(max(t, 0), 3600); m, s = divmod(r, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def build_ass(events: list[dict], w: int, h: int, path: Path) -> Path:
    """Arabic-safe text via libass (HarfBuzz shaping + FriBidi)."""
    fs = round(h * 0.055)
    styles = {"top": 8, "center": 5, "bottom": 2}
    lines = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {w}", f"PlayResY: {h}", "WrapStyle: 0", "",
             "[V4+ Styles]",
             "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding"]
    for name, al in styles.items():
        lines.append(f"Style: {name},Tajawal,{fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,{max(fs//14,2)},{max(fs//20,1)},{al},{w//12},{w//12},{round(h*0.09)},1")
    lines.append(f"Style: caption,Tajawal,{round(fs*0.8)},&H00FFFFFF,&H00FFFFFF,&H00000000,&HA0000000,1,0,0,0,100,100,0,0,3,{max(fs//18,2)},0,2,{w//14},{w//14},{round(h*0.16)},1")
    lines += ["", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
    for e in events:
        txt = str(e["text"]).replace("\n", "\\N").replace("{", "(").replace("}", ")")
        lines.append(f"Dialogue: 0,{_ass_time(e['start'])},{_ass_time(e['end'])},{e.get('style','bottom')},,0,0,0,,{{\\fad(200,150)}}{txt}")
    path.write_text("\n".join(lines), encoding="utf-8")
    return path


TEXT_CSS = {
    "top":     "justify-content:flex-start;padding-top:9%",
    "center":  "justify-content:center",
    "bottom":  "justify-content:flex-end;padding-bottom:12%",
    "caption": "justify-content:flex-end;padding-bottom:18%",
}


BRAND = json.loads((ROOT / "brand" / "brand.json").read_text(encoding="utf-8"))
# role -> (font-size as share of frame height, weight) — brand: 700 titles, 600 subtitles, 500 body, 400 details
ROLES = {"top": (0.058, 700), "center": (0.058, 700), "bottom": (0.050, 600), "caption": (0.036, 500), "detail": (0.030, 400)}


def _font_faces() -> str:
    import base64 as _b64
    def uri(f): return "data:font/ttf;base64," + _b64.b64encode((FONTS / f).read_bytes()).decode()
    css = [f"@font-face{{font-family:PlexArabic;font-weight:{wt};src:url('{uri(f'IBMPlexSansArabic-{n}.ttf')}')}}"
           for n, wt in (("Regular", 400), ("Medium", 500), ("SemiBold", 600), ("Bold", 700))]
    # IBM Plex Sans (variable) for Latin letters and Western digits only
    css.append(f"@font-face{{font-family:PlexLatin;font-weight:100 700;src:url('{uri('IBMPlexSans-Variable.ttf')}');"
               "unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+2000-206F,U+20AC,U+2122}")
    css.append(f"@font-face{{font-family:Tajawal;font-weight:700;src:url('{uri('Tajawal-Bold.ttf')}')}}")
    return "".join(css)


def text_pngs(events: list[dict], w: int, h: int, work: Path) -> list[dict]:
    """Render each text overlay as a transparent full-frame PNG with Chromium.

    Chromium gives correct Arabic shaping AND right-to-left word order (libass in
    some ffmpeg builds shapes letters but lays words out left-to-right).
    Brand fonts: IBM Plex Sans Arabic (Arabic), IBM Plex Sans (Latin/digits), Tajawal fallback.
    """
    if not events:
        return []
    import html as _h
    faces = _font_faces()
    accent = BRAND["colors"]["cyan"]
    out, items = [], []
    for i, e in enumerate(events):
        style = e.get("style", "bottom")
        size, weight = ROLES.get(style, ROLES["bottom"])
        weight = e.get("weight", weight)
        fs = round(h * size)
        if style == "caption":
            deco = f"background:rgba(0,21,52,.72);border-radius:.35em;padding:.2em .6em;"
        else:
            deco = "text-shadow:0 .05em .14em rgba(0,0,0,.85),0 0 .6em rgba(0,0,0,.45);"
        color = accent if e.get("accent") else "#fff"
        doc = (f"""<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>{faces}
html,body{{margin:0;width:{w}px;height:{h}px;background:transparent}}
body{{display:flex;flex-direction:column;align-items:center;box-sizing:border-box;padding-left:7%;padding-right:7%;{TEXT_CSS.get(style, TEXT_CSS['bottom'])}}}
p{{margin:0;font-family:PlexLatin,PlexArabic,Tajawal,sans-serif;font-weight:{weight};font-size:{fs}px;line-height:1.4;color:{color};
   text-align:center;unicode-bidi:plaintext;{deco}}}</style></head><body><p>{_h.escape(str(e['text'])).replace(chr(10), '<br>')}</p></body></html>""")
        png = work / f"text{i:02d}.png"
        items.append({"html": doc, "out": str(png)})
        out.append({**e, "png": png})
    r = subprocess.run(["node", str(Path(__file__).parent / "text_png.js")], input=json.dumps({"w": w, "h": h, "items": items}),
                       capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"text render failed: {r.stderr[-500:]}")
    return out


def _probe_dur(p: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)], capture_output=True, text=True)
    return float(r.stdout.strip() or 0)


def _has_audio(p: Path) -> bool:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(p)], capture_output=True, text=True)
    return bool(r.stdout.strip())


def render(project_file: str | Path, progress=None, preview_only: bool = False) -> dict:
    pf = Path(project_file).resolve()
    proj = json.loads(pf.read_text(encoding="utf-8"))
    base = pf.parent
    work = ROOT / "work" / proj["id"]
    work.mkdir(parents=True, exist_ok=True)
    w, h = SIZES[(proj.get("aspect", "9:16"), proj.get("resolution", "1080p"))]
    fps = proj.get("fps", 30)
    src = {k: (base / v).resolve() if not Path(v).is_absolute() else Path(v) for k, v in proj["sources"].items()}
    tl = proj["timeline"]
    xf = float(proj.get("transition", 0) or 0)
    report = (lambda stage, frac: progress and progress(stage, frac))

    # 1) normalise each clip: trim, speed, cover-crop to WxH, fps, audio 48k stereo
    segs, t, text_events = [], 0.0, []
    for i, c in enumerate(tl):
        p = src[c["src"]]
        speed = float(c.get("speed", 1.0))
        dur = (float(c["out"]) - float(c["in"])) / speed
        vf = (f"trim={c['in']}:{c['out']},setpts=(PTS-STARTPTS)/{speed},"
              f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},fps={fps},setsar=1,format=yuv420p")
        if proj.get("keep_source_audio", True) and _has_audio(p):
            atempo = f"atempo={speed}" if speed != 1 else "anull"  # ffmpeg>=5 accepts 0.5..100
            af = f"atrim={c['in']}:{c['out']},asetpts=PTS-STARTPTS,{atempo},volume={proj.get('source_volume',1.0)},aresample=48000,aformat=channel_layouts=stereo"
            fc = f"[0:v]{vf}[v];[0:a]{af}[a]"
            maps = ["-map", "[v]", "-map", "[a]"]
            inputs = ["-i", str(p)]
        else:
            fc = f"[0:v]{vf}[v];[1:a]atrim=0:{dur:.3f}[a]"
            maps = ["-map", "[v]", "-map", "[a]"]
            inputs = ["-i", str(p), "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
        out = work / f"seg{i:02d}.mp4"
        _ff([*inputs, "-filter_complex", fc, *maps, "-c:v", "libx264", "-preset", "veryfast", "-crf", "16",
             "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.3f}", str(out)])
        segs.append((out, dur))
        if c.get("text"):
            text_events.append({"start": t + 0.1, "end": t + dur - 0.1, "text": c["text"], "style": c.get("text_pos", "bottom")})
        t += dur - (xf if i < len(tl) - 1 else 0)
        report("clips", (i + 1) / len(tl) * 0.4)

    # 2) outro card: official logo exactly as provided (uniform scale only) on brand navy
    if proj.get("outro"):
        o = proj["outro"]
        secs = float(o.get("seconds", 2.0))
        vo = proj.get("voiceover")
        if vo:  # never cut the voice-over: stretch the outro until it ends (+0.4 s breath)
            vo_end = float(vo.get("start", 0)) + _probe_dur((base / vo["path"]).resolve())
            visible_end = t - (xf if xf and segs else 0)
            secs = max(secs, round(vo_end - visible_end + 0.4, 2))
        out = work / "outro.mp4"
        logo = ROOT / "brand" / BRAND["logo"]
        lw = round(min(w, h) * 0.78 / 2) * 2
        _ff(["-f", "lavfi", "-i", f"color=c={BRAND['colors']['navy_dark']}:s={w}x{h}:r={fps}:d={secs}",
             "-loop", "1", "-framerate", str(fps), "-t", f"{secs}", "-i", str(logo),
             "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
             "-filter_complex", f"[1:v]scale={lw}:{lw}:flags=lanczos,format=rgba,fade=t=in:st=0:d=0.35:alpha=1[lg];"
                                f"[0:v][lg]overlay=(W-w)/2:(H-h)/2-{round(h*0.04)},format=yuv420p[v]",
             "-map", "[v]", "-map", "2:a", "-t", f"{secs}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16",
             "-c:a", "aac", str(out)])
        if xf and segs:
            t -= xf  # outro joins the last clip with a crossfade too
        tagline = o.get("text", BRAND["tagline"])
        if tagline:
            text_events.append({"start": t + 0.3, "end": t + secs, "text": tagline, "style": "bottom", "weight": 600, "accent": True})
        segs.append((out, secs))
        t += secs

    # 3) join with crossfades (xfade/acrossfade) or concat
    joined = work / "joined.mp4"
    if xf and len(segs) > 1:
        inputs, fc, off = [], [], 0.0
        for p, _ in segs:
            inputs += ["-i", str(p)]
        vprev, aprev = "0:v", "0:a"
        for i in range(1, len(segs)):
            off += segs[i - 1][1] - xf
            fc.append(f"[{vprev}][{i}:v]xfade=transition=fade:duration={xf}:offset={off:.3f}[v{i}]")
            fc.append(f"[{aprev}][{i}:a]acrossfade=d={xf}[a{i}]")
            vprev, aprev = f"v{i}", f"a{i}"
        _ff([*inputs, "-filter_complex", ";".join(fc), "-map", f"[{vprev}]", "-map", f"[{aprev}]",
             "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-c:a", "aac", "-b:a", "192k", str(joined)])
    else:
        lst = work / "list.txt"
        lst.write_text("".join(f"file '{p}'\n" for p, _ in segs))
        _ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(joined)])
    total = _probe_dur(joined)
    report("join", 0.5)

    # 4) audio mix (source + voice-over + ducked music), text/captions, final encode
    events = text_events + [{**c, "style": "caption"} for c in proj.get("captions", [])]
    inputs = ["-i", str(joined)]
    amix = ["[0:a]anull[src]"]
    labels = ["[src]"]
    vo = proj.get("voiceover")
    if vo:
        inputs += ["-i", str((base / vo["path"]).resolve())]
        k = len(inputs) // 2 - 1
        amix.append(f"[{k}:a]adelay={int(vo.get('start',0)*1000)}|{int(vo.get('start',0)*1000)},volume={vo.get('volume',1.0)},aresample=48000,aformat=channel_layouts=stereo,asplit=2[vo][vokey]")
        labels.append("[vo]")
    mu = proj.get("music")
    if mu:
        inputs += ["-stream_loop", "-1", "-i", str((base / mu["path"]).resolve())]
        k = len([x for x in inputs if x == "-i"]) - 1
        amix.append(f"[{k}:a]volume={mu.get('volume',0.18)},aresample=48000,aformat=channel_layouts=stereo,afade=t=out:st={max(total-1.5,0):.2f}:d=1.5[mus0]")
        if mu.get("duck", True) and vo:
            amix.append("[mus0][vokey]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[mus]")
        else:
            amix.append("[mus0]anull[mus]")
            if vo:
                amix.append("[vokey]anullsink")
        labels.append("[mus]")
    elif vo:
        amix.append("[vokey]anullsink")
    amix.append(f"{''.join(labels)}amix=inputs={len(labels)}:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]")
    overlays = text_pngs(events, w, h, work)
    vchain, vprev = [], "0:v"
    for j, e in enumerate(overlays):
        idx = len([x for x in inputs if x == "-i"])
        inputs += ["-loop", "1", "-framerate", str(fps), "-t", f"{total:.3f}", "-i", str(e["png"])]
        st, en = e["start"], e["end"]
        vchain.append(f"[{idx}:v]format=rgba,fade=t=in:st={st:.2f}:d=0.2:alpha=1,fade=t=out:st={max(en-0.15, st):.2f}:d=0.15:alpha=1[t{j}]")
        vchain.append(f"[{vprev}][t{j}]overlay=0:0:enable='between(t,{st:.2f},{en:.2f})'[ov{j}]")
        vprev = f"ov{j}"
    vchain.append(f"[{vprev}]format=yuv420p[vout]")
    vchain = ";".join(vchain)
    fc = ";".join([vchain, *amix])

    stamp = time.strftime("%Y%m%d-%H%M%S")
    outdir = ROOT / "work" / proj["id"] / "renders"
    outdir.mkdir(exist_ok=True)
    version = proj.get("version", 1)
    name = f"{proj['id']}_v{version:02d}_{stamp}"
    results = {}
    if not preview_only:
        master = outdir / f"{name}_{proj.get('resolution','1080p')}.mp4"
        preset = "medium" if proj.get("resolution", "1080p") == "1080p" else "faster"
        _ff([*inputs, "-filter_complex", fc, "-map", "[vout]", "-map", "[aout]", "-t", f"{total:.3f}",
             "-c:v", "libx264", "-preset", preset, "-crf", "19", "-profile:v", "high", "-pix_fmt", "yuv420p",
             "-g", str(fps * 2), "-keyint_min", str(fps * 2), "-sc_threshold", "0",
             "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(master)],
            progress=lambda f: report("master", 0.5 + f * 0.35), total=total)
        results["master"] = str(master)
    # preview: 720p-short-side H.264, bitrate sized to stay under PREVIEW_MAX_MB, iPhone-friendly
    src_for_preview = Path(results["master"]) if results else None
    vbr = max(int((PREVIEW_MAX_MB * 8e6 * 0.92) / max(total, 1) - 128e3), 300_000)
    vbr = min(vbr, 4_000_000)
    pw, ph = (720, round(720 * h / w / 2) * 2) if w <= h else (round(720 * w / h / 2) * 2, 720)
    preview = outdir / f"{name}_preview.mp4"
    if src_for_preview:
        pin, pfc, pmap = ["-i", str(src_for_preview)], f"[0:v]scale={pw}:{ph}[v]", ["-map", "[v]", "-map", "0:a"]
    else:
        pin, pfc, pmap = inputs, fc + f";[vout]scale={pw}:{ph}[v]", ["-map", "[v]", "-map", "[aout]"]
    _ff([*pin, "-filter_complex", pfc, *pmap, "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "medium",
         "-b:v", str(vbr), "-maxrate", str(int(vbr * 1.3)), "-bufsize", str(vbr * 2), "-profile:v", "high", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(preview)],
        progress=lambda f: report("preview", 0.85 + f * 0.15), total=total)
    results["preview"] = str(preview)
    results["duration_s"] = round(total, 2)
    results["sizes_mb"] = {k: round(Path(v).stat().st_size / 1e6, 1) for k, v in results.items() if k in ("master", "preview")}
    report("done", 1.0)
    return results


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("project"); ap.add_argument("--preview-only", action="store_true")
    a = ap.parse_args()
    r = render(a.project, progress=lambda s, f: print(f"[{s}] {f*100:.0f}%", file=sys.stderr), preview_only=a.preview_only)
    print(json.dumps(r, ensure_ascii=False, indent=2))
