#!/bin/bash
# Installs the Qimt video studio: analysis, editing, audio and SFX tools, models, Remotion and the YouTube skills.
# Safe to run more than once. Usage: bash video-tools/install.sh
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"

# system packages: EGL for MediaPipe, Mesa lavapipe (software Vulkan) for RIFE on CPU
apt-get install -y -q libegl1 libgles2 mesa-vulkan-drivers libvulkan1 >/dev/null 2>&1 || \
  (apt-get update -q >/dev/null && apt-get install -y -q libegl1 libgles2 mesa-vulkan-drivers libvulkan1 >/dev/null)

# python: analysis, OCR, VAD, editing, upscaling, background removal, denoise
pip install -q mediapipe earshot "scenedetect[opencv-headless]" openai-whisper yt-dlp moviepy \
  easyocr "rembg[cpu]" spandrel noisereduce
npm install -g hyperframes >/dev/null 2>&1 || true

# models
mkdir -p /opt/audiomodels /opt/studio-models/rife
[ -f /opt/audiomodels/yamnet.tflite ] || curl -sSfL -o /opt/audiomodels/yamnet.tflite \
  https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/latest/yamnet.tflite
[ -f /opt/studio-models/realesr-general-x4v3.pth ] || curl -sSfL -o /opt/studio-models/realesr-general-x4v3.pth \
  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth
if ! ls -d /opt/studio-models/rife/rife-ncnn-vulkan-*/ >/dev/null 2>&1; then
  curl -sSfL -o /opt/studio-models/rife/rife.zip \
    https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/rife-ncnn-vulkan-20221029-ubuntu.zip
  (cd /opt/studio-models/rife && unzip -oq rife.zip && rm rife.zip)
fi

# command-line tools
install -m 755 "$HERE"/bin/* /usr/local/bin/

# Remotion (React video) template
mkdir -p /opt/studio-remotion && cp -r "$HERE"/remotion/. /opt/studio-remotion/
(cd /opt/studio-remotion && npm install --silent >/dev/null 2>&1) || true

# YouTube agent skills (MIT, github.com/Jakeschincariol/youtube-agent-skill)
SK=/tmp/youtube-agent-skill
[ -d "$SK" ] || GIT_LFS_SKIP_SMUDGE=1 git clone -q --depth 1 https://github.com/Jakeschincariol/youtube-agent-skill "$SK"
mkdir -p ~/.claude/skills ~/.claude/youtube && cp -r "$SK"/skills/yt-* ~/.claude/skills/

echo "video studio installed: $(ls "$HERE"/bin | tr '\n' ' ')+ remotion + 11 yt-* skills"
