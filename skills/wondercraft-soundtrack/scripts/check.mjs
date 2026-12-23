// Finds where the sound does not fit the video, and says how to fix it.
import { measureFile } from "./audio.mjs";
import { findAudio, PlanError } from "./plan.mjs";

const WORDS_PER_SECOND = 2.5;
const CHARS_PER_SECOND = 5; // Chinese and Japanese
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const CANNOT_ESTIMATE = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Estimated seconds for a spoken line, or null when the language gives no way to guess. */
export function estimateSeconds(voice) {
  if (CANNOT_ESTIMATE.test(voice)) return null;
  const { chars, words } = countSpeech(voice);
  return chars + words === 0 ? null : chars / CHARS_PER_SECOND + words / WORDS_PER_SECOND;
}

function countSpeech(voice) {
  const chars = (voice.match(NO_SPACES) ?? []).length;
  const words = voice.replace(NO_SPACES, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return { chars, words };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "about 3 words", worked out from how fast this line is really spoken. */
function cutAdvice(line, frames) {
  const { chars, words } = countSpeech(line.voice);
  const share = frames / line.frames;
  if (CANNOT_ESTIMATE.test(line.voice) || chars + words === 0) return `about ${Math.ceil(share * 100)}% of its length`;
  return chars > words ? `about ${plural(Math.ceil(chars * share), "character")}` : `about ${plural(Math.ceil(words * share), "word")}`;
}

export function checkPlan(plan) {
  const { fps, total } = plan;
  const sec = (frames) => `${(frames / fps).toFixed(1)} s`;
  const span = (frames) => `${plural(frames, "frame")} (${(frames / fps).toFixed(2)} s)`;
  const problems = plan.warnings.map((message) => ({ level: "warning", code: "plan", message }));
  const add = (level, code, message, scene) => problems.push({ level, code, ...(scene && { scene }), message });
  const missing = new Map();
  const measuredFiles = new Map();

  // Length in frames, rounded up so the last sound is never cut. Null when there is no usable file.
  const measure = (file, describe) => {
    if (!file) return null;
    if (measuredFiles.has(file)) return measuredFiles.get(file);
    let result = null;
    try {
      const real = findAudio(plan, file);
      if (!real) missing.set(file, describe || missing.get(file) || "");
      else {
        const { seconds, note } = measureFile(real);
        result = { seconds, frames: Math.max(1, Math.ceil(seconds * fps - 0.001)) };
        if (note) add("warning", "audio-file", `${file}: ${note}.`);
      }
    } catch (err) {
      if (err instanceof PlanError) throw err;
      add("error", "audio-file", `${file}: cannot measure it, ${err.message}.`);
    }
    measuredFiles.set(file, result);
    return result;
  };

  const lines = plan.scenes.filter((s) => s.file).map((scene) => {
    const start = scene.from + scene.delay;
    const real = measure(scene.file, scene.voice && `voice: "${scene.voice}"`);
    const guess = real ? null : estimateSeconds(scene.voice);
    const frames = real ? real.frames : guess === null ? null : Math.ceil(guess * fps);
    return {
      id: scene.id, file: scene.file, voice: scene.voice, start, frames, end: frames === null ? null : start + frames,
      sceneEnd: scene.from + scene.duration, source: real ? "measured" : guess === null ? "unknown" : "estimated",
    };
  }).sort((a, b) => a.start - b.start);

  // The script never sees the video, so a hole between scenes is the only sign that one was forgotten.
  let covered = 0;
  const hole = (from, to) => add("warning", "no-scene", `No scene covers frames ${from} to ${to} (${sec(from)} to ${sec(to)}). Read the composition again: a scene may be missing or have the wrong start or length.`);
  for (const scene of [...plan.scenes].sort((x, y) => x.from - y.from)) {
    if (scene.from > covered) hole(covered, scene.from);
    covered = Math.max(covered, scene.from + scene.duration);
  }
  if (covered < total) hole(covered, total);

  // An estimate can only warn. A measured length is a fact, so it can fail the check.
  const levelFor = (line) => (line.source === "measured" ? "error" : "warning");
  const ends = (line) => `${line.id}: the voice ${line.source === "measured" ? "ends" : "should end (estimate)"} at ${sec(line.end)}`;

  const known = lines.filter((l) => l.frames !== null);
  const voiceTotal = known.reduce((sum, l) => sum + l.frames, 0);
  if (known.length > 1 && voiceTotal > total) {
    const over = voiceTotal - total;
    const allMeasured = known.every((l) => l.source === "measured");
    add(allMeasured ? "error" : "warning", "too-much-voice", `All the lines together are ${sec(voiceTotal)}${allMeasured ? "" : " (partly estimated)"}, but the video is ${sec(total)}. Moving lines cannot fix this. Make the video at least ${span(over)} longer, or cut ${cutAdvice({ voice: known.map((l) => l.voice).join(" "), frames: voiceTotal }, over)} in total.`);
  }

  let previous = null;
  for (const line of lines) {
    if (previous && line.start < previous.end) {
      const over = previous.end - line.start;
      const nextStillFits = line.end === null || line.end + over <= total;
      const cut = `cut the line by ${cutAdvice(previous, over)}`;
      add(levelFor(previous), "lines-overlap", `${ends(previous)}, the next line starts at ${sec(line.start)}. ${nextStillFits ? `Start "${line.id}" ${span(over)} later, or ${cut}.` : `There is no room to start "${line.id}" later, so ${cut}, or make the video longer.`}`, previous.id);
    }
    if (line.end !== null) {
      if (line.end > total) {
        const over = line.end - total;
        const room = line.start - (previous?.end ?? 0);
        add(levelFor(line), "past-video-end", `${ends(line)}, but the video ends at ${sec(total)}, so the end is cut off. ${room >= over ? `Start it ${span(over)} earlier, cut` : "Cut"} the line by ${cutAdvice(line, over)}, or make the video ${span(over)} longer.`, line.id);
      } else if (line.end > line.sceneEnd) {
        const over = line.end - line.sceneEnd;
        add("warning", "past-scene-end", `${ends(line)}, its scene ends at ${sec(line.sceneEnd)}. This is often fine over a transition. If not, make the scene ${span(over)} longer, or cut the line by ${cutAdvice(line, over)}.`, line.id);
      }
      if (!previous || line.end > previous.end) previous = line;
    }
  }

  const effects = plan.effects.map((effect) => {
    const real = measure(effect.file, effect.describe);
    if (real && effect.at + real.frames > total) add("warning", "effect-cut", `${effect.file}: the effect at ${sec(effect.at)} runs ${span(effect.at + real.frames - total)} past the end of the video and is cut off. Start it earlier or use a shorter one.`);
    return { ...effect, frames: real?.frames ?? null };
  });
  const musicFile = plan.music && measure(plan.music.file, plan.music.describe);
  const music = plan.music && { ...plan.music, seconds: musicFile?.seconds ?? null };
  if (musicFile && musicFile.frames < total - music.at) {
    add("warning", "music-short", `${music.file}: the music is ${sec(musicFile.frames)}, but it has to play for ${sec(total - music.at)}. It is ${span(total - music.at - musicFile.frames)} short, so build repeats it. Use a longer track if you hear the join.`);
  }

  const errors = problems.filter((p) => p.level === "error").length;
  const count = (source) => lines.filter((l) => l.source === source).length;
  const measured = [...measuredFiles.values()].filter(Boolean).length;
  const complete = measuredFiles.size > 0 && measured === measuredFiles.size;
  return {
    status: errors ? "errors" : complete ? "measured" : "incomplete",
    fps, durationInFrames: total, audioDir: plan.audioDir,
    files: { named: measuredFiles.size, measured }, voiceLines: { measured: count("measured"), estimated: count("estimated"), unknown: count("unknown") },
    errors, warnings: problems.length - errors, problems, lines, effects, music,
    missing: [...missing].map(([file, describe]) => ({ file, describe })),
  };
}

/** The report as text for people and agents. */
export function formatReport(report) {
  const { fps, durationInFrames: total, files, voiceLines, lines, missing } = report;
  const at = (frame) => (frame === null ? "?" : `${(frame / fps).toFixed(1)} s (${frame})`);
  const out = [`Video: ${(total / fps).toFixed(1)} s, ${total} frames at ${fps} fps. Times are in seconds, with frames in brackets.`, ""];
  const rows = lines.map((l) => [l.id, at(l.start), at(l.end), at(l.sceneEnd), l.frames === null ? "cannot estimate" : `${(l.frames / fps).toFixed(1)} s ${l.source}`]);
  if (rows.length) {
    rows.unshift(["Voice line", "Starts", "Ends", "Scene ends", "Length"]);
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    out.push(...rows.map((r) => r.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd()), "");
  }
  for (const e of report.effects) out.push(`Effect  ${at(e.at)}  ${e.file}`);
  if (report.music) out.push(`Music   ${report.music.file}  ${report.music.seconds === null ? "not measured" : `${report.music.seconds.toFixed(1)} s measured`}`);
  if (report.effects.length || report.music) out.push("");
  for (const level of ["error", "warning"]) {
    for (const p of report.problems.filter((x) => x.level === level)) out.push(`${level === "error" ? "ERROR  " : "Warning"}  ${p.message}`);
  }
  if (report.problems.length) out.push("");
  if (missing.length) {
    out.push(`Not in ${report.audioDir} yet (${missing.length}). Ask the user for files the project already uses, and make the others:`);
    for (const m of missing) out.push(`  ${m.file}${m.describe ? `  ${m.describe.replace(/\s+/g, " ")}` : ""}`);
    out.push("");
  }
  out.push(`Measured ${files.measured} of ${plural(files.named, "audio file")}.${voiceLines.estimated ? ` ${plural(voiceLines.estimated, "voice length")} estimated from the text at about ${WORDS_PER_SECOND} words a second.` : ""}${voiceLines.unknown ? ` ${plural(voiceLines.unknown, "voice length")} could not be estimated.` : ""}`);
  if (report.status === "errors") out.push(`Result: ${plural(report.errors, "error")}, ${plural(report.warnings, "warning")}. Fix the errors, then run check again.`);
  else if (files.named === 0) out.push("Result: nothing was checked. The plan names no audio files.");
  else if (report.status === "incomplete") out.push(`Result: no errors so far, ${plural(report.warnings, "warning")}. Run check again when every file is there.`);
  else out.push(`Result: every file was measured. No sound errors, ${plural(report.warnings, "warning")}.`);
  return out.join("\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ");
}
