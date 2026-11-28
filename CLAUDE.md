# استوديو الأصوات — قمة الشياكة

This repo contains a voice-over studio in `voice-studio/`. Read `voice-studio/README.md`.

## Hard rules (from the owner)
- NEVER buy subscriptions, top up credits, upgrade plans, or call any billing tool.
- NEVER delete voices, files or recordings without explicit approval in the conversation.
- NEVER put API keys in files, commits, `.mcp.json` or chat. Keys live in env vars / the cloud proxy only.
- Clone the owner's voice ONLY from a recording they uploaded, and ONLY after they explicitly approve cloning.
- A provider counts as "connected" only after it produced a real audio file that passed `core.probe` (valid, >0.3 s, not silent).

## Natural commands → tool calls
"أنشئ تعليقاً صوتياً بصوتي ولهجة خليجية حماسية لهذا النص، واحفظه في مجلد الإعلانات"
→ `voice-studio.generate_voiceover(text=..., voice="my_voice", template="hype-promo", folder="ads", provider=<best per latest comparison, default elevenlabs>)`

Tone → template: رسمي=formal-ad · حماسي/تسويقي=hype-promo · كوميدي=comedy · تعريفي=intro · قصة/سرد=storytelling
Folder words: إعلانات=ads · تسويق=promo · كوميدي=comedy · تعريفي=intro · قصص=stories · اختبارات=tests
Formats: default MP3; "WAV" or "للمونتاج" → ["wav"]; "الاثنين" → ["mp3","wav"].
Before synthesis, lightly adapt the script to Gulf dialect if asked (وش، أبي، الحين، هالـ، مرة) and show the adapted text.
CLI fallback: `python3 voice-studio/studio/cli.py say "<text>" --provider ... --template ... --folder ...`
