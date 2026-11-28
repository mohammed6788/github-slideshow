"""Real visual + audio analysis of a video file (not just link metadata).

1. ffprobe technical info
2. scene cuts (ffmpeg scene detection)
3. contact sheet JPG of frames (for a human/Claude to look at)
4. loudness + silences (ffmpeg ebur128 / silencedetect)
5. Gemini multimodal "watch" of the actual video+audio -> structured JSON

Gemini key is injected by the cloud proxy (or GEMINI_API_KEY env); never stored in files.
Usage: python3 analyze.py <video> [--out DIR] [--no-ai]
"""
from __future__ import annotations

import argparse, base64, json, os, re, subprocess, time
from pathlib import Path

import httpx

GEMINI = "https://generativelanguage.googleapis.com"
MODELS = ["gemini-2.5-flash", "gemini-flash-latest"]


def _run(cmd: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True)


def probe(path: Path) -> dict:
    r = _run(["ffprobe", "-v", "error", "-show_entries",
              "format=duration,size,bit_rate:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels",
              "-of", "json", str(path)])
    if r.returncode:
        raise RuntimeError(f"Not a readable video: {r.stderr.strip()[:300]}")
    d = json.loads(r.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in d["streams"] if s["codec_type"] == "audio"), None)
    if not v:
        raise RuntimeError("File has no video stream")
    num, den = (v.get("r_frame_rate") or "30/1").split("/")
    return {"duration_s": round(float(d["format"].get("duration", 0)), 2), "size_mb": round(int(d["format"].get("size", 0)) / 1e6, 1),
            "width": v.get("width"), "height": v.get("height"), "fps": round(int(num) / max(int(den), 1), 2),
            "video_codec": v.get("codec_name"), "has_audio": bool(a), "audio_codec": a and a.get("codec_name"),
            "orientation": "vertical" if v["height"] > v["width"] else "horizontal" if v["width"] > v["height"] else "square"}


def scenes(path: Path, threshold: float = 0.3) -> list[float]:
    r = _run(["ffmpeg", "-hide_banner", "-i", str(path), "-vf", f"select='gt(scene,{threshold})',showinfo", "-an", "-f", "null", "-"])
    return [round(float(x), 2) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)]


def contact_sheet(path: Path, out: Path, duration: float, cols: int = 4, rows: int = 3) -> Path:
    n = cols * rows
    step = max(duration / n, 0.1)
    sheet = out / f"{path.stem}_sheet.jpg"
    _run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(path), "-vf",
          f"fps=1/{step:.3f},scale=320:-2,drawtext=fontfile={Path(__file__).parent.parent/'fonts'/'Tajawal-Bold.ttf'}:text='%{{pts\\:hms}}':x=6:y=6:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6,tile={cols}x{rows}",
          "-frames:v", "1", "-q:v", "3", str(sheet)])
    return sheet


def audio_stats(path: Path) -> dict:
    r = _run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "ebur128,silencedetect=n=-35dB:d=0.6", "-vn", "-f", "null", "-"])
    lufs = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr)
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    return {"integrated_lufs": float(lufs[-1]) if lufs else None,
            "silences": [[round(max(s, 0), 2), round(e, 2)] for s, e in zip(starts, ends)]}


PROMPT = """You are a senior short-form video editor. WATCH this video (frames AND audio) and answer in JSON only:
{"summary_ar": "2-3 sentences in Arabic",
 "scenes": [{"start": s, "end": s, "visual": "what is on screen", "camera": "shot type/motion", "audio": "speech/music/sfx"}],
 "transcript": [{"start": s, "end": s, "text": "exact spoken words in original language"}],
 "on_screen_text": ["..."], "music": "genre/energy or none", "pacing": "cuts per 10s + feel",
 "hook_first_3s": "what grabs attention", "best_moments": [{"start": s, "end": s, "why": "..."}],
 "editing_style": "transitions, captions, effects", "quality_issues": ["shaky, dark, noisy audio..."],
 "suggestions_ar": ["Arabic editing suggestions for a Gulf fashion brand ad"]}"""


def gemini_watch(path: Path, prompt: str = PROMPT) -> dict:
    headers = {"x-goog-api-key": os.environ.get("GEMINI_API_KEY", "proxy-injected")}
    size = path.stat().st_size
    mime = {".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska"}.get(path.suffix.lower(), "video/mp4")
    if size < 15e6:
        part = {"inline_data": {"mime_type": mime, "data": base64.b64encode(path.read_bytes()).decode()}}
    else:  # resumable upload via Files API
        start = httpx.post(f"{GEMINI}/upload/v1beta/files", headers={**headers, "X-Goog-Upload-Protocol": "resumable",
                           "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": str(size),
                           "X-Goog-Upload-Header-Content-Type": mime}, json={"file": {"display_name": path.name}}, timeout=60)
        start.raise_for_status()
        up = httpx.post(start.headers["x-goog-upload-url"], headers={"X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize"},
                        content=path.read_bytes(), timeout=600)
        up.raise_for_status()
        f = up.json()["file"]
        while f.get("state") == "PROCESSING":
            time.sleep(3)
            f = httpx.get(f"{GEMINI}/v1beta/{f['name']}", headers=headers, timeout=30).json()
        if f.get("state") != "ACTIVE":
            raise RuntimeError(f"Gemini file processing failed: {f}")
        part = {"file_data": {"mime_type": mime, "file_uri": f["uri"]}}
    body = {"contents": [{"parts": [part, {"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2}}
    last = None
    for m in MODELS:
        r = httpx.post(f"{GEMINI}/v1beta/models/{m}:generateContent", headers=headers, json=body, timeout=600)
        if r.status_code == 200:
            txt = r.json()["candidates"][0]["content"]["parts"][0]["text"]
            out = json.loads(txt)
            out["_model"] = m
            return out
        last = f"{m}: HTTP {r.status_code} {r.text[:300]}"
    raise RuntimeError(f"Gemini analysis failed: {last}")


def analyze(path: str | Path, out: str | Path | None = None, ai: bool = True) -> dict:
    path = Path(path)
    out = Path(out or path.parent)
    out.mkdir(parents=True, exist_ok=True)
    info = probe(path)
    res = {"file": path.name, "tech": info, "scene_cuts": scenes(path), "audio": audio_stats(path) if info["has_audio"] else None}
    res["contact_sheet"] = str(contact_sheet(path, out, info["duration_s"]))
    if ai:
        try:
            res["ai"] = gemini_watch(path)
        except Exception as e:
            res["ai_error"] = str(e)[:500]
    (out / f"{path.stem}_analysis.json").write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("video"); ap.add_argument("--out"); ap.add_argument("--no-ai", action="store_true")
    a = ap.parse_args()
    print(json.dumps(analyze(a.video, a.out, ai=not a.no_ai), ensure_ascii=False, indent=2))
