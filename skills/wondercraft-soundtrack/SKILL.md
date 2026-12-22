---
name: wondercraft-soundtrack
description: "Add frame-accurate studio voiceover, brand pronunciation lexicons, transition SFX, ducked music underscores, and captions to Remotion (React) and HyperFrames (HTML) programmatic video projects. Offline cue-sheet extraction plus single-endpoint Wondercraft MCP rendering."
metadata:
  version: 0.1.1
---

# Wondercraft Soundtrack Skill (Remotion & HyperFrames)

Use this skill whenever a user is building a programmatic marketing video, product launch clip, changelog walkthrough, or multilingual L&D explainer in **Remotion** (React/TypeScript) or **HyperFrames** (HTML/CSS/GSAP) and needs voiceover narration, brand pronunciation control, sound effects, music that drops under the voice, or timed captions.

## Workflow (Offline First, Then Render)

### Step 1: Extract a deterministic cue sheet locally (zero network calls, zero login)

The CLI ships inside this skill, in the `scripts/` folder next to this file. It needs Node 18+ and nothing else. Run it from the user's project root, using the folder this skill was installed to:

```bash
# Claude Code project install
node .claude/skills/wondercraft-soundtrack/scripts/wondercraft-soundtrack.mjs analyze ./src/ProductLaunch.tsx --out ./soundtrack
# Other agents: same command, with .agents/skills/ in place of .claude/skills/
```

Replace `./src/ProductLaunch.tsx` with the user's Remotion `.tsx`/`.jsx` or HyperFrames `.html` file. There is no npm package to install.

This generates 6 files locally with zero API keys:
1. `sound-cue-sheet.json`: frame- and millisecond-aligned voiceover windows, transition SFX cues, music ducking envelope (`-18 dB` under narration, `-6 dB` in gaps), and pacing checks (`<= 2.6 words/sec`).
2. `pronunciation.pls`: W3C PLS 1.0 XML pronunciation lexicon pre-seeded with acronyms (`API`, `SSO`, `SCORM`, `MCP`, `CLI`) and PascalCase product names found in the composition.
3. `captions.srt` & `captions.vtt`: frame-aligned subtitle tracks for muted social feeds.
4. `SoundtrackTrack.tsx` (Remotion) or `soundtrack-snippet.html` (HyperFrames): copy-paste multi-track `<Audio>` scaffold with automatic frame-level music ducking.
5. `mcp-render-plan.json`: structured Wondercraft MCP tool plan using verified tools only.

### Step 2: Fix pacing warnings before generating audio

If `sound-cue-sheet.json` flags any scene above `2.6 words/sec`, tighten the spoken copy or extend `durationInFrames` / `data-duration` BEFORE spending credits on renders.

### Step 3: Render music, SFX, and optional B-roll via Wondercraft MCP

This step needs a paid Wondercraft plan and an API key. Steps 1, 2 and 4 don't. Connect Wondercraft's hosted MCP server (`https://mcp.wondercraft.ai/mcp`):

```bash
claude mcp add --transport http wondercraft https://mcp.wondercraft.ai/mcp --header "X-API-KEY: $WONDERCRAFT_API_KEY"
# Or Gemini CLI:
gemini mcp add -s user --transport http --header 'X-API-KEY: $WONDERCRAFT_API_KEY' wondercraft https://mcp.wondercraft.ai/mcp
```

Or leave out `--header` and sign in through `/mcp` in Claude Code. Read the key from the `WONDERCRAFT_API_KEY` environment variable. Never write it into a file in the repository.

1. **Free discovery first (zero credits):**
   - Call `search_voices` / `list_voice_filters` to pick a consistent brand voice (ElevenLabs, Google Gemini TTS, or a custom cloned workspace voice).
   - Call `list_music_models` and `list_sound_effect_models` to confirm available models.
2. **Confirm credit estimate with the user** before calling any billable generation tool.
3. **Generate soundtrack assets:**
   - Call `generate_music` (Google Lyria or ElevenLabs Music) and poll `get_music_job` for `audio/underscore.mp3`.
   - Call `generate_sound_effect` and poll `get_sound_effect_job` for each transition/UI cue in `sound-cue-sheet.json`.
   - Generate word-timed studio voiceover narration (with pauses, emphasis, and `pronunciation.pls`) inside Wondercraft Studio Speech (`https://www.wondercraft.ai/studio`).
   - Optionally generate photorealistic keyframes (`generate_image`: Nano Banana, FLUX, ByteDance Seedream) or commercial video B-roll (`generate_video`: ByteDance Seedance, Kling, MiniMax Hailuo, Google Gemini, HeyGen Avatar) for establishing shots inside your Remotion or HyperFrames canvas (see live model catalog at [wondercraft.ai/ai-models](https://www.wondercraft.ai/ai-models)).

### Step 4: Mount and render

- **Remotion:** Copy rendered `.mp3` files into `public/audio/`, mount `<SoundtrackTrack />` inside your root composition, and run `npx remotion render`.
- **HyperFrames:** Copy rendered `.mp3` files into `./audio/`, paste `soundtrack-snippet.html` inside `#root`, run `npx hyperframes lint .`, and render with `npx hyperframes render -o output.mp4`.

Docs & setup: [docs.wondercraft.ai/mcp-server](https://docs.wondercraft.ai/mcp-server) · Start at [wondercraft.ai/mcp](https://www.wondercraft.ai/mcp?utm_source=soundtrack_skill&utm_medium=oss_skill&utm_campaign=exp07_soundtrack_skill&ref=exp07_soundtrack_skill).
