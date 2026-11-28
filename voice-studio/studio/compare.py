"""Comparison test runner for cloned voices across providers.

Objective checks (automatic): audio validity, duration, loudness, and — if a
Hakim key is available — round-trip STT accuracy (character error rate) as a
proxy for Arabic pronunciation clarity. Optional speaker similarity to your
reference recording if `resemblyzer` is installed.
Subjective checks: scores.csv with 1–5 columns for each criterion, filled by ear.
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import re
import unicodedata
from pathlib import Path

import httpx

import core

SCRIPTS = core.ROOT / "tests" / "test_scripts.json"


def _norm(s: str) -> str:
    s = re.sub(r"\[[^\]]*\]", "", s)                      # drop tags
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))  # drop tashkeel
    s = re.sub("[إأآا]", "ا", s).replace("ة", "ه").replace("ى", "ي")
    return re.sub(r"[^\w]", "", s)


def cer(ref: str, hyp: str) -> float:
    a, b = _norm(ref), _norm(hyp)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return round(prev[-1] / max(len(a), 1), 3)


def transcribe(path: Path) -> str | None:
    try:
        with path.open("rb") as fh:
            r = httpx.post(f"{core.HAKIM_BASE}/v1/audio/transcriptions", headers=core.hakim_headers(),
                           data={"model": "hakim-arab-v2", "language": "ar", "response_format": "json"},
                           files={"file": (path.name, fh)}, timeout=120)
        r.raise_for_status()
        return r.json().get("text")
    except Exception:
        return None


def speaker_similarity(ref_wav: Path | None, path: Path) -> float | None:
    if not ref_wav or not ref_wav.exists():
        return None
    try:
        from resemblyzer import VoiceEncoder, preprocess_wav  # optional
        enc = VoiceEncoder()
        a, b = enc.embed_utterance(preprocess_wav(ref_wav)), enc.embed_utterance(preprocess_wav(path))
        return round(float((a * b).sum()), 3)
    except Exception:
        return None


def run(providers: dict[str, str], formats=("mp3",), reference: str | None = None, stt: bool = True) -> dict:
    spec = json.loads(SCRIPTS.read_text(encoding="utf-8"))
    run_dir = core.OUTPUT / "tests" / dt.datetime.now().strftime("run-%Y%m%d-%H%M%S")
    run_dir.mkdir(parents=True, exist_ok=True)
    ref = Path(reference) if reference else None
    rows, errors = [], []
    for provider, voice in providers.items():
        for s in spec["scripts"]:
            try:
                meta = core.render(s["text"], provider, voice=voice, template=s["template"], category="tests",
                                   formats=formats, title=s["id"], out_dir=run_dir)
                f = core.ROOT / next(iter(meta["files"].values()))
                hyp = transcribe(f) if stt else None
                rows.append({"provider": provider, "voice": meta["voice"], "test": s["id"], "criterion": s["criterion"],
                             "file": f.name, "duration_s": meta["checks"][next(iter(meta["checks"]))]["duration_s"],
                             "stt_cer": cer(s["text"], hyp) if hyp else "", "speaker_sim": speaker_similarity(ref, f) or "",
                             "clarity": "", "dialect": "", "naturalness": "", "expression": "", "identity": "", "notes": ""})
            except Exception as e:  # keep going; report per provider
                errors.append({"provider": provider, "test": s["id"], "error": str(e)[:300]})
    with (run_dir / "scores.csv").open("w", newline="", encoding="utf-8-sig") as fh:
        if rows:
            w = csv.DictWriter(fh, fieldnames=list(rows[0]))
            w.writeheader(); w.writerows(rows)
    (run_dir / "errors.json").write_text(json.dumps(errors, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"run_dir": str(run_dir.relative_to(core.ROOT)), "generated": len(rows), "errors": errors,
            "criteria": spec["criteria"]}
