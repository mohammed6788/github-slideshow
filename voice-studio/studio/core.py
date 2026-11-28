"""Voice studio core: providers, file naming, saving (MP3/WAV).

API keys are read ONLY from environment variables (ELEVENLABS_API_KEY,
CARTESIA_API_KEY, HAKIM_API_KEY). Nothing secret is ever written to disk.
In a Claude Code cloud session the network proxy can inject the key instead;
in that case the placeholder below is sent and replaced by the proxy.
"""
from __future__ import annotations

import datetime as _dt
import json
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field, asdict
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "output"
TEMPLATES = ROOT / "templates"
VOICES_FILE = ROOT / "studio" / "voices.json"

# Natural-language folder names -> output subfolder
CATEGORIES = {
    "ads": ["ads", "إعلانات", "الإعلانات", "اعلانات", "إعلان"],
    "promo": ["promo", "تسويق", "تسويقي", "حماسي"],
    "comedy": ["comedy", "كوميدي", "كوميديا", "ترفيه"],
    "intro": ["intro", "تعريفي", "تعريف"],
    "stories": ["stories", "قصص", "سرد", "قصصي"],
    "tests": ["tests", "اختبارات", "اختبار"],
    "misc": ["misc", "متفرقات", "أخرى"],
}

PLACEHOLDER_KEY = "proxy-injected"
TIMEOUT = httpx.Timeout(120.0, connect=20.0)


def resolve_category(name: str | None) -> str:
    if not name:
        return "misc"
    n = name.strip().lower()
    for cat, aliases in CATEGORIES.items():
        if n == cat or n in aliases:
            return cat
    raise ValueError(f"Unknown folder '{name}'. Use one of: {', '.join(CATEGORIES)}")


def _key(env: str) -> str:
    return os.environ.get(env) or PLACEHOLDER_KEY


def slugify(text: str, max_len: int = 32) -> str:
    """ASCII-safe slug; Arabic text becomes 'ar' + short hash to stay portable."""
    s = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    if len(s) < 3:
        import hashlib
        s = "ar-" + hashlib.sha1(text.encode()).hexdigest()[:8]
    return s[:max_len].strip("-")


def build_filename(category: str, template: str, provider: str, voice: str, title: str) -> str:
    """<YYYYMMDD-HHMMSS>_<category>_<template>_<provider>_<voice>_<title>"""
    ts = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    parts = [ts, category, slugify(template, 16), provider, slugify(voice, 16), slugify(title)]
    return "_".join(p for p in parts if p)


def load_voices() -> dict:
    if VOICES_FILE.exists():
        return json.loads(VOICES_FILE.read_text(encoding="utf-8"))
    return {}


def load_template(name: str) -> dict:
    p = TEMPLATES / f"{name}.json"
    if not p.exists():
        avail = ", ".join(sorted(x.stem for x in TEMPLATES.glob("*.json")))
        raise ValueError(f"Template '{name}' not found. Available: {avail}")
    return json.loads(p.read_text(encoding="utf-8"))


# --------------------------------------------------------------------------- providers

@dataclass
class SynthRequest:
    text: str
    voice: str
    provider: str
    fmt: str = "mp3"           # mp3 | wav
    model: str | None = None
    settings: dict = field(default_factory=dict)
    language: str = "ar"


def synth_elevenlabs(r: SynthRequest) -> bytes:
    # Always MP3 (available on every plan, incl. free); WAV is produced locally via ffmpeg.
    output_format = "mp3_44100_128"
    s = r.settings
    body = {
        "text": r.text,
        "model_id": r.model or "eleven_v3",
        "language_code": r.language,
        "voice_settings": {
            "stability": s.get("stability", 0.5),
            "similarity_boost": s.get("similarity_boost", 0.85),
            "style": s.get("style", 0.3),
            "use_speaker_boost": s.get("use_speaker_boost", True),
            "speed": s.get("speed", 1.0),
        },
    }
    resp = httpx.post(
        f"https://api.elevenlabs.io/v1/text-to-speech/{r.voice}",
        params={"output_format": output_format},
        headers={"xi-api-key": _key("ELEVENLABS_API_KEY")},
        json=body, timeout=TIMEOUT,
    )
    _raise(resp, "ElevenLabs")
    return resp.content


def synth_cartesia(r: SynthRequest) -> bytes:
    fmt = ({"container": "mp3", "sample_rate": 44100, "bit_rate": 128000} if r.fmt == "mp3"
           else {"container": "wav", "encoding": "pcm_s16le", "sample_rate": 44100})
    s = r.settings
    body = {
        "model_id": r.model or "sonic-3",
        "transcript": r.text,
        "voice": {"mode": "id", "id": r.voice},
        "language": r.language,
        "output_format": fmt,
    }
    gen = {k: s[k] for k in ("speed", "volume", "emotion") if k in s}
    if gen:
        body["generation_config"] = gen
    resp = httpx.post(
        "https://api.cartesia.ai/tts/bytes",
        headers={"X-API-Key": _key("CARTESIA_API_KEY"), "Cartesia-Version": "2025-04-16"},
        json=body, timeout=TIMEOUT,
    )
    _raise(resp, "Cartesia")
    return resp.content


HAKIM_BASE = "https://api.tryhakim.ai"


def hakim_headers() -> dict:
    return {"Authorization": f"Bearer {_key('HAKIM_API_KEY')}"}


def synth_hakim(r: SynthRequest) -> bytes:
    s = r.settings
    body = {
        "model": r.model or "hakim-v2",
        "input": r.text,
        "voice": r.voice,
        "response_format": r.fmt,
        "sample_rate": 44100,
        "speed": s.get("speed", 1.0),
    }
    if s.get("voice_prompt") and body["model"] == "hakim-v3":
        body["voice_prompt"] = s["voice_prompt"]
    resp = httpx.post(f"{HAKIM_BASE}/v1/audio/speech", headers=hakim_headers(), json=body, timeout=TIMEOUT)
    _raise(resp, "Hakim")
    return resp.content


PROVIDERS = {"elevenlabs": synth_elevenlabs, "cartesia": synth_cartesia, "hakim": synth_hakim}


def _raise(resp: httpx.Response, name: str) -> None:
    if resp.status_code >= 400:
        raise RuntimeError(f"{name} HTTP {resp.status_code}: {resp.text[:500]}")
    ctype = resp.headers.get("content-type", "")
    if "json" in ctype or "text/html" in ctype:
        raise RuntimeError(f"{name} returned {ctype} instead of audio: {resp.text[:300]}")


# --------------------------------------------------------------------------- verification

def probe(path: Path) -> dict:
    """Verify a file is real, decodable audio (ffprobe). Raises if not."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration,format_name:stream=codec_name,sample_rate,channels",
         "-of", "json", str(path)], capture_output=True, text=True)
    if out.returncode != 0:
        raise RuntimeError(f"Not valid audio: {out.stderr.strip()}")
    info = json.loads(out.stdout)
    dur = float(info.get("format", {}).get("duration", 0) or 0)
    if dur < 0.3:
        raise RuntimeError(f"Audio too short ({dur:.2f}s) — likely an error response")
    # loudness check: reject pure silence
    vol = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", vol)
    mean_db = float(m.group(1)) if m else None
    if mean_db is not None and mean_db < -60:
        raise RuntimeError(f"Audio is silent (mean {mean_db} dB)")
    stream = (info.get("streams") or [{}])[0]
    return {"duration_s": round(dur, 2), "codec": stream.get("codec_name"),
            "sample_rate": stream.get("sample_rate"), "channels": stream.get("channels"),
            "mean_volume_db": mean_db}


def convert(src: Path, dst_fmt: str) -> Path:
    dst = src.with_suffix(f".{dst_fmt}")
    args = ["-codec:a", "libmp3lame", "-b:a", "192k"] if dst_fmt == "mp3" else ["-codec:a", "pcm_s16le", "-ar", "48000"]
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), *args, str(dst)], check=True)
    return dst


def _rel(p: Path) -> str:
    try:
        return str(p.relative_to(ROOT))
    except ValueError:
        return str(p)


# --------------------------------------------------------------------------- main entry

def render(text: str, provider: str, voice: str | None = None, template: str | None = None,
           category: str | None = None, formats: tuple[str, ...] = ("mp3",), title: str | None = None,
           model: str | None = None, overrides: dict | None = None, out_dir: Path | None = None) -> dict:
    """Synthesize text, save as MP3 and/or WAV with standard naming + JSON sidecar, verify audio."""
    provider = provider.lower()
    if provider not in PROVIDERS:
        raise ValueError(f"provider must be one of {list(PROVIDERS)}")
    tpl = load_template(template) if template else {}
    pcfg = tpl.get("providers", {}).get(provider, {})
    settings = {**pcfg.get("settings", {}), **(overrides or {})}
    model = model or pcfg.get("model")
    category = resolve_category(category or tpl.get("default_category"))

    voices = load_voices()
    if not voice or voice in ("my_voice", "صوتي"):
        voice = (voices.get("my_voice") or {}).get(provider)
        if not voice:
            raise RuntimeError(f"No approved clone of your voice on {provider} yet. "
                               "Record a sample, approve cloning, then set it in studio/voices.json.")

    primary = "mp3" if provider == "elevenlabs" else formats[0]
    req = SynthRequest(text=text, voice=voice, provider=provider, fmt=primary, model=model, settings=settings,
                       language=tpl.get("language", "ar"))
    audio = PROVIDERS[provider](req)

    out_dir = Path(out_dir) if out_dir else OUTPUT / category
    out_dir.mkdir(parents=True, exist_ok=True)
    base = build_filename(category, tpl.get("id", template or "free"), provider, voice, title or text[:40])
    first = out_dir / f"{base}.{primary}"
    first.write_bytes(audio)
    files = {primary: first}
    for f in formats:
        if f not in files:
            files[f] = convert(first, f)
    if primary not in formats:  # e.g. ElevenLabs MP3 fetched only to make WAV
        first.unlink(); files.pop(primary)

    checks = {f: probe(p) for f, p in files.items()}
    meta = {"text": text, "provider": provider, "voice": voice, "model": model, "template": template,
            "category": category, "settings": settings, "files": {f: _rel(p) for f, p in files.items()},
            "checks": checks, "created": _dt.datetime.now().isoformat(timespec="seconds")}
    (out_dir / f"{base}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return meta
