"""Custom MCP server: "voice-studio".

- Wraps ElevenLabs / Cartesia / Hakim behind one natural-language-friendly tool
  (generate_voiceover) that applies templates, naming, MP3/WAV, and verifies audio.
- Exposes Hakim AI (no official MCP exists) via its official REST API.
- Deliberately has NO delete / purchase / billing tools.

Keys come from env vars only (HAKIM_API_KEY, ELEVENLABS_API_KEY, CARTESIA_API_KEY)
or from the Claude Code cloud proxy. Run:  python3 voice-studio/studio/mcp_server.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import httpx
try:  # mcp SDK v2
    from mcp.server.mcpserver import MCPServer as FastMCP
except ImportError:  # mcp SDK v1
    from mcp.server.fastmcp import FastMCP

sys.path.insert(0, str(Path(__file__).resolve().parent))
import core  # noqa: E402
import compare  # noqa: E402

mcp = FastMCP("voice-studio")


@mcp.tool()
def list_templates() -> list[dict]:
    """List voice-over templates (formal-ad, hype-promo, comedy, intro, storytelling) with their style notes."""
    out = []
    for p in sorted(core.TEMPLATES.glob("*.json")):
        t = json.loads(p.read_text(encoding="utf-8"))
        out.append({k: t.get(k) for k in ("id", "name_ar", "default_category", "style", "tips", "sample")})
    return out


@mcp.tool()
def generate_voiceover(text: str, provider: str = "elevenlabs", template: str | None = None,
                       folder: str | None = None, voice: str = "my_voice",
                       formats: list[str] | None = None, title: str | None = None) -> dict:
    """Create a voice-over and save it in the studio.

    text: script (Gulf Arabic recommended; ElevenLabs v3 accepts tags like [excited], Hakim v2/v3 accepts [laugh]).
    provider: elevenlabs | cartesia | hakim.
    template: formal-ad | hype-promo | comedy | intro | storytelling (sets model + delivery settings).
    folder: ads/إعلانات, promo/تسويقي, comedy/كوميدي, intro/تعريفي, stories/قصص, tests, misc.
    voice: "my_voice" (the user's APPROVED clone from voices.json) or an explicit provider voice id.
    formats: ["mp3"], ["wav"] or ["mp3","wav"].
    Returns saved file paths and an audio check (duration, codec, loudness). Fails if audio is not real.
    """
    return core.render(text=text, provider=provider, voice=voice, template=template, category=folder,
                       formats=tuple(formats or ["mp3"]), title=title)


@mcp.tool()
def list_outputs(folder: str | None = None, limit: int = 20) -> list[str]:
    """List the most recent generated files (optionally in one folder)."""
    base = core.OUTPUT / core.resolve_category(folder) if folder else core.OUTPUT
    files = sorted((p for p in base.rglob("*") if p.suffix in (".mp3", ".wav")),
                   key=lambda p: p.stat().st_mtime, reverse=True)
    return [str(p.relative_to(core.ROOT)) for p in files[:limit]]


@mcp.tool()
def hakim_list_voices(language: str | None = "ar", dialect: str | None = None) -> list[dict]:
    """List Hakim AI voices (filter by language, e.g. 'ar', and dialect, e.g. 'khaleeji')."""
    params = {k: v for k, v in {"language": language, "dialect": dialect}.items() if v}
    r = httpx.get(f"{core.HAKIM_BASE}/v1/audio/voices", headers=core.hakim_headers(), params=params, timeout=30)
    r.raise_for_status()
    data = r.json()
    items = data.get("data", data) if isinstance(data, dict) else data
    return items


@mcp.tool()
def hakim_clone_voice(file_path: str, name: str, language: str = "ar-SA",
                      consent_confirmed: bool = False, user_approved_this_clone: bool = False) -> dict:
    """Clone a voice on Hakim from a recording in voice-studio/recordings/approved/.

    Only call after the user uploaded THEIR OWN recording and explicitly approved cloning
    in this conversation. Both flags must be true or the call is refused.
    """
    if not (consent_confirmed and user_approved_this_clone):
        raise PermissionError("Refused: cloning needs the speaker's consent AND the user's explicit approval.")
    p = Path(file_path).resolve()
    approved = (core.ROOT / "recordings" / "approved").resolve()
    if approved not in p.parents:
        raise PermissionError(f"Recording must be in {approved} (move it there after the user approves).")
    with p.open("rb") as fh:
        r = httpx.post(f"{core.HAKIM_BASE}/v1/audio/voices", headers=core.hakim_headers(),
                       data={"name": name, "language": language, "consent_confirmed": "true"},
                       files={"file": (p.name, fh)}, timeout=120)
    r.raise_for_status()
    return r.json()


@mcp.tool()
def run_comparison(providers: dict[str, str], formats: list[str] | None = None) -> dict:
    """Run the 5-criteria comparison test set on several providers.

    providers: {"elevenlabs": "<voice id or my_voice>", "cartesia": "...", "hakim": "..."}.
    Saves audio to output/tests/<run>/ and a scoring sheet (scores.csv) to fill in by ear.
    """
    return compare.run(providers, formats=tuple(formats or ["mp3"]))


if __name__ == "__main__":
    mcp.run()
