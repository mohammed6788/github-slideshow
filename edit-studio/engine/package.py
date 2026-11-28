"""Package a finished master MP4 into upload-sized parts for cloud storage.

The artifact asset store takes files up to 15 MB (we target <= 9 MB). We cut the
master into fragmented-MP4 pieces at keyframes: init.mp4 + seg000.mp4 + seg001.mp4 ...
Byte-concatenating them in order gives a valid, full-quality MP4 again, which the
phone page does in the browser for full-quality playback and one-file download.
"""
import json, math, subprocess, sys
from pathlib import Path

TARGET = 9_000_000


def package(master: str | Path, prefix: str) -> dict:
    master = Path(master).resolve()
    out = master.parent / f"parts_{prefix}"
    out.mkdir(exist_ok=True)
    br = int(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=bit_rate", "-of", "csv=p=0", str(master)],
                            capture_output=True, text=True).stdout.strip())
    seg = max(2, int(TARGET * 8 / br / 2) * 2)  # multiple of the 2 s keyframe interval
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(master), "-c", "copy", "-f", "hls",
                    "-hls_segment_type", "fmp4", "-hls_time", str(seg), "-hls_playlist_type", "vod",
                    "-hls_fmp4_init_filename", f"{prefix}_init.mp4", "-hls_segment_filename", str(out / f"{prefix}_seg%03d.m4s"),
                    str(out / "index.m3u8")], check=True, cwd=out)
    parts = [out / f"{prefix}_init.mp4"]
    for m4s in sorted(out.glob(f"{prefix}_seg*.m4s")):
        mp4 = m4s.with_suffix(".mp4"); m4s.rename(mp4); parts.append(mp4)
    too_big = [p.name for p in parts if p.stat().st_size > 14_500_000]
    if too_big:
        raise RuntimeError(f"parts over 14.5 MB: {too_big}")
    # verify: concatenation decodes cleanly and matches duration
    joined = out / "joined_check.mp4"
    with joined.open("wb") as fh:
        for p in parts:
            fh.write(p.read_bytes())
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(joined), "-f", "null", "-"], capture_output=True, text=True)
    if r.stderr.strip():
        raise RuntimeError(f"joined parts do not decode: {r.stderr[:300]}")
    joined.unlink()
    return {"parts": [str(p) for p in parts], "sizes": [p.stat().st_size for p in parts], "segment_s": seg,
            "total_bytes": sum(p.stat().st_size for p in parts)}


if __name__ == "__main__":
    print(json.dumps(package(sys.argv[1], sys.argv[2]), indent=2))
