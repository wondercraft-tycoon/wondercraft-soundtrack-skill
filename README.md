# @wondercraft/soundtrack-skill

Zero-dependency offline soundtrack cue-sheet generator, W3C pronunciation lexicon builder, caption exporter, and **Wondercraft MCP** audio adapter for **Remotion** (React) and **HyperFrames** (HTML/CSS/GSAP) programmatic video compositions.

Built for software engineers, DevRel teams, and performance marketers who render video from code and want studio voiceover, brand pronunciation control, UI/transition SFX, and ducked music underscores from one place instead of duct-taping 3–4 separate APIs.

## Why This Exists

Remotion and HyperFrames let coding agents render crisp, deterministic visuals from React or HTML — but leave audio up to you. Wiring separate accounts for TTS, pronunciation overrides, transition SFX, music ducking, and captions takes hours per template.

`wondercraft-soundtrack` works **100% locally offline** first (zero login, zero API keys, zero network calls):

1. Parses your Remotion `.tsx`/`.jsx` (`<Sequence from={...} durationInFrames={...}>`) or HyperFrames `.html` (`class="clip" data-start="..." data-duration="..."`).
2. Checks narration pacing (`<= 2.6 words/sec`) so voiceovers never bleed across scene cuts.
3. Outputs 6 ready-to-use files in one command:
   - `sound-cue-sheet.json` — frame- and ms-accurate voiceover, SFX, and `-18 dB` ducking envelope
   - `pronunciation.pls` — W3C PLS 1.0 lexicon auto-seeded with your acronyms and PascalCase product names
   - `captions.srt` & `captions.vtt` — frame-aligned subtitles
   - `SoundtrackTrack.tsx` (Remotion) or `soundtrack-snippet.html` (HyperFrames) — copy-paste multi-track audio mount with automatic music ducking
   - `mcp-render-plan.json` — verified [Wondercraft MCP](https://www.wondercraft.ai/mcp?utm_source=soundtrack_skill&utm_medium=oss_cli&utm_campaign=exp07_soundtrack_skill&ref=exp07_soundtrack_skill) tool calls (`search_voices`, `generate_music`, `generate_sound_effect`, plus optional `generate_image` / `generate_video` B-roll)

## Quick Start (Zero Dependencies, Node 18+)

```bash
# Analyze the bundled Remotion 16:9 product launch example
node ./bin/wondercraft-soundtrack.mjs analyze \
  ./examples/remotion-product-launch/ProductLaunch.tsx \
  --out /tmp/remotion-soundtrack

# Analyze the bundled HyperFrames 9:16 commercial ad example
node ./bin/wondercraft-soundtrack.mjs analyze \
  ./examples/hyperframes-ad-variant/index.html \
  --out /tmp/hyperframes-soundtrack
```

## Install the Agent Skill (`SKILL.md`)

Drop [`skills/wondercraft-soundtrack/SKILL.md`](skills/wondercraft-soundtrack/SKILL.md) into your project's `.agents/skills/` or `.claude/skills/` folder so Claude Code, Cursor, Gemini CLI, or Codex automatically generates frame-locked cue sheets and connects to Wondercraft MCP:

```bash
claude mcp add --transport http wondercraft https://mcp.wondercraft.ai/mcp
gemini mcp add --transport http wondercraft https://mcp.wondercraft.ai/mcp
```

## Run Tests

```bash
npm test
```

## Security & Privacy

- Offline `analyze` command performs **zero network calls** and **zero telemetry**.
- Never executes user TSX/HTML code (static regex/markup extraction only).
- Never embeds or persists API keys (reads `WONDERCRAFT_API_KEY` solely from environment when users connect MCP).

## License

MIT — see [LICENSE](LICENSE). Built by Wondercraft Developer Relations. Full MCP reference: [docs.wondercraft.ai/mcp-server](https://docs.wondercraft.ai/mcp-server).
