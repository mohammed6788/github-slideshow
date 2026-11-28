"""CLI for the voice studio.

  python3 voice-studio/studio/cli.py say "النص" --provider hakim --template hype-promo --folder إعلانات --voice my_voice --formats mp3 wav
  python3 voice-studio/studio/cli.py compare --elevenlabs VOICE --cartesia VOICE --hakim VOICE [--reference recordings/approved/me.wav]
  python3 voice-studio/studio/cli.py templates
"""
import argparse, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import core, compare

ap = argparse.ArgumentParser()
sub = ap.add_subparsers(dest="cmd", required=True)
s = sub.add_parser("say"); s.add_argument("text"); s.add_argument("--provider", default="elevenlabs")
s.add_argument("--template"); s.add_argument("--folder"); s.add_argument("--voice", default="my_voice")
s.add_argument("--formats", nargs="+", default=["mp3"]); s.add_argument("--title"); s.add_argument("--model")
c = sub.add_parser("compare")
for p in core.PROVIDERS: c.add_argument(f"--{p}")
c.add_argument("--reference"); c.add_argument("--formats", nargs="+", default=["mp3"]); c.add_argument("--no-stt", action="store_true")
sub.add_parser("templates")
a = ap.parse_args()
if a.cmd == "say":
    r = core.render(a.text, a.provider, voice=a.voice, template=a.template, category=a.folder,
                    formats=tuple(a.formats), title=a.title, model=a.model)
elif a.cmd == "compare":
    provs = {p: getattr(a, p) for p in core.PROVIDERS if getattr(a, p)}
    r = compare.run(provs, formats=tuple(a.formats), reference=a.reference, stt=not a.no_stt)
else:
    r = [p.stem for p in sorted(core.TEMPLATES.glob("*.json"))]
print(json.dumps(r, ensure_ascii=False, indent=2))
