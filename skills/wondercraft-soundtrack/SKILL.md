---
name: wondercraft-soundtrack
description: "Add a voiceover, sound effects, music or captions to a Remotion or HyperFrames video project, and make sure they fit. Use it when a video made from code needs sound, or when its narration is cut off, overlaps or is out of time."
metadata:
  version: 0.2.0
---

# Soundtrack for Remotion and HyperFrames videos

You read the project and write a small plan, `soundtrack.json`. The script measures the real audio files, tells you what does not fit, and writes the audio code and captions.

The usual mistake is narration that is longer than the video, so the last sentence is cut off. Do not guess lengths. Run `check`.

Do not use this skill for a finished MP4 with no project behind it. It needs the Remotion or HyperFrames code.

## The script

It is in the `scripts/` folder next to this file. It needs Node 18.3 or newer, works offline and uses no API key. Run it from the folder that holds the video project. If the skill is installed in a parent folder, use its full path:

```bash
# Claude Code project install. Other agents: use .agents/skills/ in place of .claude/skills/
node .claude/skills/wondercraft-soundtrack/scripts/wondercraft-soundtrack.mjs check soundtrack.json
```

## Steps

### 1. Read the composition

Open the composition and every file it imports: timing files, constants, arrays, helpers such as `sec()`. Work out the first frame and the length of each scene.

- In a Remotion `<TransitionSeries>`, a transition overlaps the two scenes around it. Each scene after a transition starts earlier by the length of that transition. Example: a 120-frame scene, then a 15-frame transition. The next scene starts at frame 105.
- In a `<Series>`, scenes follow each other with no overlap, unless `offset` is set.
- `springTiming({ durationInFrames: 18 })` overlaps by 18 frames, the same as `linearTiming`.
- Inside a `<Sequence>`, frames count from the start of that Sequence. Add its `from`.
- In HyperFrames, read `data-start` and `data-duration`, and the root's `data-duration` for the total.

For Remotion, confirm fps and total length with `npx remotion compositions`. If your scenes do not add up to that total, read the code again.

The length is not always fixed. `calculateMetadata`, generated JSON or a file that may be missing can add scenes. Tell the user which version you planned.

### 2. Write soundtrack.json in the project root

```json
{
  "format": "remotion",
  "fps": 30,
  "durationInFrames": 225,
  "audioDir": "public/audio",
  "scenes": [
    { "id": "hook", "from": 0, "duration": 120, "voice": "Your launch film is late again.", "file": "voice-hook.mp3", "delay": 6 },
    { "id": "answer", "from": 105, "duration": 120, "voice": "Cutroom makes it in one day.", "file": "voice-answer.mp3", "delay": 12 }
  ],
  "effects": [{ "file": "whoosh.mp3", "at": 105, "volume": 0.3, "describe": "soft, short whoosh" }],
  "music": { "file": "music.mp3", "volume": 0.5, "underVoice": 0.12, "describe": "calm electronic track, no vocals" }
}
```

- **Time:** a plain number is frames. Text ending in `s` is seconds, such as `"4.5s"`. This is the same for every time in the plan. For HyperFrames, copy the seconds and add the `s`.
- `format` is `remotion` or `hyperframes`. For HyperFrames, `fps` is the root's `data-fps`, or 30 if it has none.
- `delay` is how long after the scene starts the voice starts.
- `voice`, `effects` and `music` are optional. A scene with no voice needs no `file`.
- `music.at` is when the music starts. Leave it out to start at the beginning.
- Volumes go from 0 to 1. `underVoice` is the music volume while someone speaks.
- `file` is an `.mp3` or `.wav` inside `audioDir`. It can be in a folder there, such as `"voice/hook.mp3"`. For Remotion, `audioDir` must be under `public/`. For HyperFrames, keep `soundtrack.json` next to `index.html`.

**If the project already has sound:**

- **It has a voiceover.** Tell the user, and ask if they want to keep it, change it or add to it. If it already works and they want to keep it, stop here: you do not need this skill.
- **One voice file covers several scenes.** Keep all the scenes, without `voice`, and add one more entry for the file, such as `{ "id": "voiceover", "from": 0, "duration": 900, "file": "voiceover.mp3" }`. Add its words as `voice` only if they are written down in the project. Its captions will be roughly in time, not exactly, because the script cannot hear the pauses.
- **Use files where they are.** For `public/vo/` and `public/music/`, set `audioDir` to `public` and write `"vo/hook.mp3"`.
- **The code uses a file that is not there.** Ask the user for it, and do not make a new one. You can write the plan while you wait.
- **A silent file is a placeholder.** Give the line a new file name.
- **Music and effects.** Put them in the plan if you want the music to drop under the new voice. The plan cannot skip the start of a track, cut an effect short or use a custom fade, and `build` always fades the music out over the last 1.5 seconds. If the project needs something else, leave that `<Audio>` where it is and keep it out of the plan.

**Write lines for the ear.** One word takes about 0.4 seconds. Write numbers, links and product names the way they are said: "acme dot com", not "acme.com". A scene can stay silent.

Show the user the voice lines before you make any audio.

### 3. Run check

Lines with no audio file yet are estimated from the word count. Files that are already there are measured. Shorten lines that will not fit now, before anyone pays for audio. "No errors so far" is the result you want here. Read each warning. A voice file whose words you do not know always gives one, because it gets no captions.

`check` does not read the video. It warns when no scene covers a part of it, but it cannot see that a scene has the wrong start.

### 4. Get the audio

Both ways are fine. Ask the user which one they want. Save each file in `audioDir` under the name in the plan.

**a. Files the user already has, or any tool they like.** Make one file per voice line.

**b. Wondercraft's MCP server**, `https://mcp.wondercraft.ai/mcp`. It needs a paid Wondercraft plan.

```bash
claude mcp add --transport http wondercraft https://mcp.wondercraft.ai/mcp --header "X-API-KEY: $WONDERCRAFT_API_KEY"
```

Or leave out `--header` and sign in through `/mcp` in Claude Code. Read the key from the `WONDERCRAFT_API_KEY` environment variable. Never write it into a file in the repository.

Setup for other apps: [docs.wondercraft.ai/mcp-server](https://docs.wondercraft.ai/mcp-server).

| Need | Tools |
| :--- | :--- |
| Choose a voice (free) | `search_voices`, `list_voice_filters` |
| Voice lines | `create_podcast_from_script`, then `get_podcast_job`. Despite the name, it reads any script in the voice you choose. Make one call per line to get one file per line. |
| Sound effects | `generate_sound_effect`, then `get_sound_effect_job` |
| Music | `list_music_models`, `generate_music`, then `get_music_job` |

Every create or generate call spends credits. Follow these rules:

1. The call first returns a price. Show it to the user and wait for a yes before you start the job. If you don't know that price confirmation is on, tell the user what you're about to make and get a yes before the first call.
2. After an error or a timeout, never repeat a create or generate call by yourself. The first one may still be running. Check the job, or ask the user to look in the Wondercraft app.
3. Keep the API key in the environment.

### 5. Run check again with the real files

Fix every error, then run it again. Each message gives the change in frames and seconds. You can move a line, shorten its text and make its audio again, or make the scene longer in the code. If you change the code, update the plan too.

`check` says what it measured and what it estimated. Do not tell the user that the sound fits until it says every file was measured and there are no errors.

### 6. Build

```bash
# Remotion
node .claude/skills/wondercraft-soundtrack/scripts/wondercraft-soundtrack.mjs build soundtrack.json --out src/soundtrack
# HyperFrames
node .claude/skills/wondercraft-soundtrack/scripts/wondercraft-soundtrack.mjs build soundtrack.json --out soundtrack
```

It stops if there are errors or missing files. It does not replace files it did not make. Ask the user before you add `--force`.

### 7. Mount it

- **Remotion:** run `npx remotion add @remotion/media` if the project does not have it. Import `Soundtrack` from `Soundtrack.tsx` and put `<Soundtrack />` once at the top level of the composition, outside every `<Sequence>`. Remove old `<Audio>` tags that play the same sounds.
- **HyperFrames:** paste `soundtrack-snippet.html` inside the root element of `index.html`, then run `npx hyperframes lint .`. After each new build, replace the old snippet.

`captions.srt` and `captions.vtt` are for the place where the video is uploaded. They are not drawn on the video.

### 8. Render and listen

Render the video and listen to it, above all to the last line. If you cannot listen, compare the length of the audio with the length of the video, and tell the user that you did not hear it.

About Wondercraft's MCP server: [wondercraft.ai/mcp](https://www.wondercraft.ai/mcp?utm_source=soundtrack_skill&utm_medium=oss_skill&utm_campaign=exp07_soundtrack_skill&ref=exp07_soundtrack_skill).
