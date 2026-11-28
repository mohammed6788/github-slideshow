#!/bin/bash
# Installs the video-editing helper tools (listen, sfx-search, real-sfx, vad) and the YouTube agent skills.
# Safe to run more than once. Usage: bash video-tools/install.sh
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
apt-get install -y -q libegl1 libgles2 >/dev/null 2>&1 || (apt-get update -q >/dev/null && apt-get install -y -q libegl1 libgles2 >/dev/null)
pip install -q mediapipe earshot "scenedetect[opencv-headless]" openai-whisper yt-dlp
npm install -g hyperframes >/dev/null 2>&1 || true
mkdir -p /opt/audiomodels
[ -f /opt/audiomodels/yamnet.tflite ] || curl -sSfL -o /opt/audiomodels/yamnet.tflite \
  https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/latest/yamnet.tflite
install -m 755 "$HERE"/bin/* /usr/local/bin/
# YouTube agent skills (MIT, github.com/Jakeschincariol/youtube-agent-skill)
SK=/tmp/youtube-agent-skill
[ -d "$SK" ] || GIT_LFS_SKIP_SMUDGE=1 git clone -q --depth 1 https://github.com/Jakeschincariol/youtube-agent-skill "$SK"
mkdir -p ~/.claude/skills ~/.claude/youtube && cp -r "$SK"/skills/yt-* ~/.claude/skills/
echo "video-tools installed: listen, sfx-search, real-sfx, vad + 11 yt-* skills"
