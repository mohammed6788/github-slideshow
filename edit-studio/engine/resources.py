"""Check whether this machine can handle video work before installing/processing anything."""
import json, os, shutil, subprocess

def check() -> dict:
    cpu = os.cpu_count() or 1
    mem_gb = round(int(open("/proc/meminfo").read().split("MemAvailable:")[1].split()[0]) / 1e6, 1)
    disk = shutil.disk_usage(os.path.expanduser("~"))
    free_gb = round(disk.free / 1e9, 1)
    enc = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True).stdout
    gpu = any(x in enc for x in ("h264_nvenc",)) and shutil.which("nvidia-smi") is not None
    ok_1080 = cpu >= 2 and mem_gb >= 2 and free_gb >= 5 and "libx264" in enc
    ok_4k = cpu >= 4 and mem_gb >= 8 and free_gb >= 20 and "libx264" in enc
    return {"cpu_cores": cpu, "ram_available_gb": mem_gb, "disk_free_gb": free_gb, "gpu_encoder": gpu,
            "x264": "libx264" in enc, "x265": "libx265" in enc,
            "can_1080p": ok_1080, "can_4k": ok_4k,
            "advice": ("4K OK on CPU (slower: ~0.3-1x realtime)" if ok_4k else
                       "1080p only — propose a cloud GPU/CPU server for 4K" if ok_1080 else
                       "Too small — propose a cloud render server")}

if __name__ == "__main__":
    print(json.dumps(check(), indent=2))
