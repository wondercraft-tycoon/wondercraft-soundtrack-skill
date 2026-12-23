<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo-light.svg" alt="Wondercraft" width="240">
</picture>

# Wondercraft soundtrack skill

Adds a voiceover that fits, music that drops under it, and captions to a video you render from code.

It is a skill for coding agents, and it works with **Remotion** and **HyperFrames** projects.

## Install

```bash
npx skills add wondercraft-tycoon/wondercraft-soundtrack-skill
```

Then ask your agent: "Add a voiceover and music to my launch video."

## What happens

1. Your agent reads your video code and writes a short plan, `soundtrack.json`: the scenes, the spoken lines, the effects and the music.
2. `check` measures your audio files and finds every line that is cut off or talks over the next one.
3. `build` writes the audio code and the captions.

This is what `check` prints when lines are too long:

```text
Video: 16.5 s, 495 frames at 30 fps. Times are in seconds, with frames in brackets.

Voice line  Starts        Ends          Scene ends    Length
hook        0.2 s (6)     3.3 s (100)   4.0 s (120)   3.1 s measured
record      3.9 s (117)   7.5 s (226)   7.0 s (210)   3.6 s measured
find        6.9 s (207)   9.4 s (283)   10.0 s (300)  2.5 s measured
edit        9.9 s (297)   12.5 s (376)  13.0 s (390)  2.6 s measured
cta         13.0 s (390)  17.2 s (517)  16.5 s (495)  4.2 s measured

Music   music.mp3  20.0 s measured

ERROR    record: the voice ends at 7.5 s, the next line starts at 6.9 s. Start "find" 19 frames (0.63 s) later, or cut the line by about 1 word.
ERROR    cta: the voice ends at 17.2 s, but the video ends at 16.5 s, so the end is cut off. Cut the line by about 2 words, or make the video 22 frames (0.73 s) longer.
Warning  record: the voice ends at 7.5 s, its scene ends at 7.0 s. This is often fine over a transition. If not, make the scene 16 frames (0.53 s) longer, or cut the line by about 1 word.

Measured 6 of 6 audio files.
Result: 2 errors, 1 warning. Fix the errors, then run check again.
```

## What build writes

| File | What it is for |
| :--- | :--- |
| `Soundtrack.tsx` (Remotion) | One component that plays every line, effect and the music at the right frame |
| `soundtrack-snippet.html` (HyperFrames) | The same, as `<audio>` clips to paste into your page |
| `captions.srt`, `captions.vtt` | Captions timed to the real voice files |

In both, the music gets quieter while someone speaks, and fades out at the end.

## Get the audio

Use MP3 or WAV files you already have, or make them with any tool.

Your agent can also make them with the [Wondercraft MCP server](https://www.wondercraft.ai/mcp?utm_source=soundtrack_skill&utm_medium=oss_cli&utm_campaign=exp07_soundtrack_skill&ref=exp07_soundtrack_skill). This needs a paid plan and spends credits. The skill tells your agent to show you the price and wait for your yes.

```bash
claude mcp add --transport http wondercraft https://mcp.wondercraft.ai/mcp --header "X-API-KEY: $WONDERCRAFT_API_KEY"
```

Setup for other apps: [docs.wondercraft.ai/mcp-server](https://docs.wondercraft.ai/mcp-server).

## Good to know

- `check` and `build` run on your machine with Node 18.3 or newer. They need no login, no API key and no network, and have no dependencies.
- Tested on the code of 14 public Remotion launch videos. Remotion could tell us the exact length of 8 of them, and the agent's plan matched all 8.
- The HyperFrames example was rendered with HyperFrames 0.10.66. Every sound was at its planned time, to within 0.05 seconds.
- `check` cannot see your video. It warns when a part has no scene, but not when a scene has the wrong start.
- Before the audio exists, `check` estimates each line from its text and says so.
- Silence at the start or end of a file counts as part of its length.
- Caption times are spread over each line by text length. They are not matched word by word.
- `build` does not replace files it did not make.
- Try it by hand: `node bin/wondercraft-soundtrack.mjs check examples/remotion-launch/soundtrack.json`. There is a HyperFrames example in `examples/hyperframes-ad/`.
- Something broken? [Open an issue](https://github.com/wondercraft-tycoon/wondercraft-soundtrack-skill/issues) with your `soundtrack.json`.

MIT licensed. Made by Wondercraft. Run the tests with `npm test`.
