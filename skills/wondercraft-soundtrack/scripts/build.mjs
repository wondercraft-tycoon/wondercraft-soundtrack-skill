// Writes the mount code and captions from a plan whose files have all been measured.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { makeCues, toSrt, toVtt } from "./captions.mjs";

const MARK = "Made by wondercraft-soundtrack";
const NOTE = `${MARK}. Change soundtrack.json and build again instead of editing this file.`;
const FADE_SECONDS = 0.3;
const END_FADE_SECONDS = 1.5;
const MAX_POINTS = 512; // HyperFrames' limit for one volume lane

export class BuildError extends Error {}

/** Joins voice windows that touch, overlap or are less than a second apart, so the music does not jump up and down. */
export function mergeWindows(windows, fps) {
  const fade = Math.max(1, Math.round(FADE_SECONDS * fps));
  const gap = Math.max(2 * fade, Math.round(fps));
  const merged = [];
  for (const [start, end] of [...windows].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start - last[1] < gap) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Music volume as [frame, volume] points. Frames are whole, strictly rising, and stay inside the video. */
export function musicPoints({ windows, total, fps, volume, underVoice }) {
  const fade = Math.max(1, Math.round(FADE_SECONDS * fps));
  const last = total - 1;
  const endFade = Math.max(1, Math.min(last, Math.round(END_FADE_SECONDS * fps)));
  const merged = mergeWindows(windows, fps);
  // When little time is left after the last line, the music goes straight to its fade-out instead of swelling first.
  if (merged.length && last - merged.at(-1)[1] < endFade + 2 * fade) merged.at(-1)[1] = last;
  const valueAt = (frame) => {
    const away = Math.min(fade, ...merged.map(([s, e]) => Math.max(s - frame, frame - e, 0)));
    const level = underVoice + (volume - underVoice) * (away / fade);
    return Number((last > 0 ? level * Math.min(1, (last - frame) / endFade) : level).toFixed(4));
  };
  const frames = new Set([0, last - endFade, last, ...merged.flatMap(([s, e]) => [s - fade, s, e, e + fade])]);
  const points = [...frames].filter((f) => f >= 0 && f <= last).sort((a, b) => a - b).map((f) => [f, valueAt(f)]);
  // Points inside a flat stretch add nothing.
  return points.filter(([, v], i) => i === 0 || i === points.length - 1 || v !== points[i - 1][1] || v !== points[i + 1][1]);
}

/** A string literal that is safe inside TSX, whatever the text holds. */
const tsString = (text) => JSON.stringify(text).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const html = (text) => text.replace(/[&<>"']/g, (c) => (c === '"' ? "&quot;" : `&#${c.charCodeAt(0)};`));

export function buildRemotion(plan, report) {
  const folders = plan.audioDir.split("/");
  if (folders[0] !== "public") throw new BuildError(`audioDir is "${plan.audioDir}", but Remotion can only load files from public/. Move the audio to public/audio and set "audioDir": "public/audio".`);
  const src = (file) => `staticFile(${tsString([...folders.slice(1), file].join("/"))})`;
  const clip = (name, from, file, volume) => [
    `    <Sequence name={${tsString(name)}} from={${from}} layout="none">`,
    `      <Audio src={${src(file)}}${volume === undefined ? "" : ` volume={${volume}}`} />`,
    "    </Sequence>",
  ];
  const { music, durationInFrames: total } = report;
  const body = [
    ...report.lines.flatMap((l) => clip(`Voice: ${l.id}`, l.start, l.file)),
    ...report.effects.flatMap((e) => clip(`Effect: ${e.file}`, e.at, e.file, e.volume)),
    ...(music ? ["    <Music />"] : []),
  ];
  const names = [...(music ? ["interpolate"] : []), ...(report.lines.length + report.effects.length || music?.at ? ["Sequence"] : []), "staticFile", ...(music ? ["useCurrentFrame"] : [])];
  const out = [`// ${NOTE}`, "// Mount <Soundtrack /> once, at the top level of the composition and outside every Sequence.", 'import { Audio } from "@remotion/media";', `import { ${names.join(", ")} } from "remotion";`, ""];
  if (music) {
    let points = musicPoints({ ...music, windows: report.lines.map((l) => [l.start, l.end]), total, fps: plan.fps });
    if (points.length === 1) points = [points[0], [1, points[0][1]]];
    const loop = music.seconds * plan.fps < total - music.at ? " loop" : "";
    out.push(
      "// The music drops while a voice line plays, then fades out at the end of the video.",
      `const musicFrames = [${points.map((p) => p[0]).join(", ")}];`, `const musicVolumes = [${points.map((p) => p[1]).join(", ")}];`, "",
      "const Music = () => {", "  const frame = useCurrentFrame();",
      "  const volume = interpolate(frame, musicFrames, musicVolumes, {", '    extrapolateLeft: "clamp",', '    extrapolateRight: "clamp",', "  });",
      ...(music.at
        ? ["  return (", `    <Sequence name="Music" from={${music.at}} layout="none">`, `      <Audio src={${src(music.file)}} volume={volume}${loop} />`, "    </Sequence>", "  );"]
        : [`  return <Audio name="Music" src={${src(music.file)}} volume={volume}${loop} />;`]), "};", "",
    );
  }
  out.push("export const Soundtrack = () => (", "  <>", ...body, "  </>", ");", "");
  return { "Soundtrack.tsx": out.join("\n") };
}

export function buildHyperframes(plan, report) {
  const { fps } = plan;
  const total = report.durationInFrames / fps;
  const s = (seconds) => Number(seconds.toFixed(3));
  const src = (file) => html([plan.audioDir, file].join("/").split("/").map(encodeURIComponent).join("/"));
  const clip = (id, file, start, length, track, volume, extra = "") => `<audio id="soundtrack-${id}" class="clip" src="${src(file)}" data-start="${s(start)}" data-duration="${s(Math.min(length, total - start))}" data-track-index="${track}" data-volume="${volume}"${extra}></audio>`;
  const out = [`<!-- ${NOTE} -->`, "<!-- Paste inside the root composition element of the HTML file that sits next to soundtrack.json. -->"];
  report.lines.forEach((l, i) => out.push(clip(`voice-${i + 1}`, l.file, l.start / fps, l.frames / fps, 20, 1)));
  report.effects.forEach((e, i) => out.push(clip(`effect-${i + 1}`, e.file, e.at / fps, e.frames / fps, 21, e.volume)));
  const { music } = report;
  if (music) {
    const points = musicPoints({ ...music, windows: report.lines.map((l) => [l.start, l.end]), total: report.durationInFrames, fps }).map(([f, v]) => [f / fps, v]);
    const first = music.at / fps;
    const copies = Math.ceil((total - first) / music.seconds - 0.001);
    if (copies > 100) throw new BuildError(`${music.file} is only ${music.seconds.toFixed(2)} s. Use a longer music file.`);
    // HyperFrames documents no loop for audio, so short music is placed again and again, each copy with its own volume lane.
    for (let i = 0; i < copies; i += 1) {
      const start = first + i * music.seconds;
      const length = Math.min(music.seconds, total - start);
      const lane = cutLane(points, start, start + length).map(([t, v]) => ({ t: s(t - start), v }));
      if (lane.length > MAX_POINTS) throw new BuildError(`The music volume changes more than ${MAX_POINTS} times, which HyperFrames does not allow. Split the video into parts.`);
      const automation = html(JSON.stringify({ version: 1, lanes: [{ target: "volume", points: lane }] }));
      out.push(clip(`music-${i + 1}`, music.file, start, length, 22, 1, ` data-automation="${automation}"`));
    }
  }
  return { "soundtrack-snippet.html": `${out.join("\n")}\n` };
}

/** The part of a volume curve between two times, with exact values at both ends. */
export function cutLane(points, start, end) {
  const valueAt = (t) => {
    const next = points.findIndex((p) => p[0] >= t);
    if (next === -1) return points.at(-1)[1];
    if (next === 0) return points[0][1];
    const [[t0, v0], [t1, v1]] = [points[next - 1], points[next]];
    return Number((v0 + ((v1 - v0) * (t - t0)) / (t1 - t0)).toFixed(4));
  };
  return [[start, valueAt(start)], ...points.filter(([t]) => t > start + 0.001 && t < end - 0.001), [end, valueAt(end)]];
}

const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");

export function buildFiles(plan, report) {
  if (report.files.named === 0) throw new BuildError("The plan names no audio files, so there is nothing to build.");
  const files = plan.format === "remotion" ? buildRemotion(plan, report) : buildHyperframes(plan, report);
  const cues = report.lines.filter((l) => l.voice).flatMap((l) => makeCues(l.voice, l.start / plan.fps, l.end / plan.fps));
  if (cues.length) {
    const srt = toSrt(cues);
    files["captions.srt"] = srt;
    // SRT has no comments, so the VTT file remembers which SRT file is ours.
    files["captions.vtt"] = toVtt(cues, [NOTE, `captions.srt ${hash(srt)}`]);
  }
  return files;
}

function read(filePath) {
  try {
    if (!fs.lstatSync(filePath).isFile()) throw new BuildError(`${filePath} is not a normal file. Choose another --out folder.`);
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

/** Writes all files, or none when one of them belongs to someone else. */
export function writeFiles(files, outDir, force) {
  const vtt = read(path.join(outDir, "captions.vtt")) ?? "";
  for (const name of Object.keys(files)) {
    const old = read(path.join(outDir, name));
    if (old === null || force) continue;
    const ours = name === "captions.srt" ? old === files[name] || vtt.includes(`captions.srt ${hash(old)}`) : old.split("\n", 1)[0].includes(MARK);
    if (!ours) throw new BuildError(`${path.join(outDir, name)} was not made by this tool, or was edited since. Move it, choose another --out folder, or add --force to replace it.`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), content);
}
