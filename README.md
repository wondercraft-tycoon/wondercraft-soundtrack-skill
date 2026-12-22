# Wondercraft soundtrack skill

Plan the sound for a video you render from code. Point it at a **Remotion** (`.tsx`, `.jsx`) or **HyperFrames** (`.html`) composition and it works out where the narration, sound effects and music go, checks that each line fits its scene, and writes the files you need to mount the audio.

It runs on your machine with Node 18+. No login, no API key, no network calls, no dependencies.

## Install it in your coding agent

```bash
npx skills add wondercraft-tycoon/wondercraft-soundtrack-skill
```

Then ask your agent: "Plan the soundtrack for src/ProductLaunch.tsx". The CLI is included in the skill folder. There is no npm package.

## Score a launch video by hand

```bash
git clone https://github.com/wondercraft-tycoon/wondercraft-soundtrack-skill
cd wondercraft-soundtrack-skill
node bin/wondercraft-soundtrack.mjs analyze \
  examples/remotion-product-launch/ProductLaunch.tsx --out soundtrack
```

You should see:

```text
Wondercraft Soundtrack Analysis — ProductLaunch (remotion)
  Canvas: 1920x1080 (16:9) @ 30 fps · 15s
  Scenes: 3 · Voiceover tracks: 3 · SFX cues: 3 · Pronunciation terms: 6
  Pacing check: PASS (all scenes <= 2.6 words/sec)
```

And six files in `soundtrack/`:

| File | What it's for |
| :--- | :--- |
| `sound-cue-sheet.json` | When each voice line and sound effect starts and ends, in frames and milliseconds, and how far the music drops under narration |
| `SoundtrackTrack.tsx` | A Remotion component that mounts every track and lowers the music under the voice (`soundtrack-snippet.html` for HyperFrames) |
| `captions.srt`, `captions.vtt` | Captions timed to the scenes |
| `pronunciation.pls` | Acronyms and product names from your script, ready for you to correct how they're said |
| `mcp-render-plan.json` | Prompts for making the music and effects with Wondercraft |

The component expects your audio in `public/audio/`. Use any MP3s you like. A HyperFrames example is in `examples/hyperframes-ad-variant/`.

## Make the audio with Wondercraft (optional)

The plan in `mcp-render-plan.json` can be run by your agent through the [Wondercraft MCP server](https://www.wondercraft.ai/mcp?utm_source=soundtrack_skill&utm_medium=oss_cli&utm_campaign=exp07_soundtrack_skill&ref=exp07_soundtrack_skill). This part needs a paid plan and spends credits, and the skill tells your agent to ask you before it generates anything.

```bash
claude mcp add --transport http wondercraft https://mcp.wondercraft.ai/mcp --header "X-API-KEY: $WONDERCRAFT_API_KEY"
```

Setup for other apps: [docs.wondercraft.ai/mcp-server](https://docs.wondercraft.ai/mcp-server).

## Good to know

- Your video code is read as text and never executed.
- It understands scenes with plain numbers or simple arithmetic, such as `<Sequence from={120} durationInFrames={90}>`. If it can't read a scene's timing it assumes three seconds, so check the cue sheet when your timing is computed at runtime.
- Something broken? [Open an issue](https://github.com/wondercraft-tycoon/wondercraft-soundtrack-skill/issues) with the composition that caused it.

MIT licensed. Made by Wondercraft. Run the tests with `npm test`.
