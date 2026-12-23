// Reads soundtrack.json, checks its shape, and finds the audio files it names.
import fs from "node:fs";
import path from "node:path";

const PLAN_KEYS = ["format", "fps", "durationInFrames", "audioDir", "scenes", "effects", "music"];
const SCENE_KEYS = ["id", "from", "duration", "voice", "file", "delay"];
const EFFECT_KEYS = ["file", "at", "volume", "describe"];
const MUSIC_KEYS = ["file", "at", "volume", "underVoice", "describe"];
const MAX_FRAMES = 10_000_000;

export class PlanError extends Error {
  constructor(problems) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

export function loadPlan(planPath) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(planPath, "utf8").replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new PlanError([err instanceof SyntaxError ? `${planPath} is not valid JSON: ${err.message}` : `Cannot read ${planPath}: ${err.message}`]);
  }
  return { ...validatePlan(raw), root: path.dirname(path.resolve(planPath)) };
}

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const hasControl = (v) => /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(v);

/** Returns the plan with every time as a whole number of frames, or throws PlanError listing every mistake. */
export function validatePlan(raw) {
  const bad = [];
  const warnings = [];
  if (!isObject(raw)) throw new PlanError(["The plan must be one JSON object with format, fps, durationInFrames, audioDir and scenes."]);

  const checkKeys = (obj, allowed, where) => {
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key)) warnings.push(`${where}: unknown key ${JSON.stringify(key)} is ignored. Known keys: ${allowed.join(", ")}.`);
    }
  };
  const fps = typeof raw.fps === "number" && raw.fps > 0 && raw.fps <= 240 ? raw.fps : null;
  if (!fps) bad.push('fps: must be a number from 1 to 240, for example "fps": 30.');

  // The one unit rule: a plain number is frames, text such as "4.5s" is seconds.
  const time = (value, where, { min = 0, fallback } = {}) => {
    if (value === undefined && fallback !== undefined) return fallback;
    const seconds = typeof value === "string" ? /^(-?\d+(?:\.\d+)?)s$/.exec(value) : null;
    if (typeof value !== "number" && !seconds) {
      bad.push(`${where}: ${value === undefined ? "is missing. It" : "wrong type. It"} must be a number of frames such as 135, or seconds as text such as "4.5s".`);
      return min;
    }
    const frames = seconds ? Math.round(Number(seconds[1]) * (fps ?? 30)) : value;
    if (frames < min) bad.push(`${where}: is ${JSON.stringify(value)}. It must be ${min === 0 ? "0 or more" : "at least 1 frame"}.`);
    else if (frames > MAX_FRAMES) bad.push(`${where}: ${JSON.stringify(value)} is too large.`);
    else if (!Number.isInteger(frames)) bad.push(`${where}: ${value} is not a whole number of frames. If you mean seconds, write "${value}s".`);
    else return frames;
    return min;
  };
  const text = (value, where) => {
    if (value === undefined) return "";
    if (typeof value === "string") return value.trim();
    bad.push(`${where}: must be text in quotes.`);
    return "";
  };
  const level = (value, where, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value === "number" && value >= 0 && value <= 1) return value;
    bad.push(`${where}: must be a number from 0 to 1.`);
    return fallback;
  };
  const fileName = (value, where) => {
    if (typeof value !== "string" || !value) {
      bad.push(`${where}: must be a file name such as "voice-hook.mp3".`);
    } else if (value.includes("\\") || value.split("/").some((part) => ["", ".", ".."].includes(part)) || hasControl(value)) {
      bad.push(`${where}: ${JSON.stringify(value)} must be a file inside audioDir, such as "hook.mp3" or "voice/hook.mp3", with no "..".`);
    } else if (!/\.(mp3|wav)$/i.test(value)) {
      bad.push(`${where}: ${JSON.stringify(value)} must end in .mp3 or .wav. Convert other formats first.`);
    } else return value;
    return "";
  };

  checkKeys(raw, PLAN_KEYS, "plan");
  if (raw.format !== "remotion" && raw.format !== "hyperframes") bad.push('format: must be "remotion" or "hyperframes".');
  const total = time(raw.durationInFrames, "durationInFrames", { min: 1 });
  const totalIsGood = bad.every((line) => !line.startsWith("durationInFrames"));
  if (fps && totalIsGood && total < fps) warnings.push(`durationInFrames: the whole video is only ${total} frames, less than a second. If you meant seconds, write "${raw.durationInFrames}s".`);

  let audioDir = "";
  if (typeof raw.audioDir !== "string" || !raw.audioDir) bad.push('audioDir: must be a folder such as "public/audio".');
  else if (/^([\\/]|[A-Za-z]:)/.test(raw.audioDir) || raw.audioDir.split(/[\\/]/).includes("..") || hasControl(raw.audioDir)) {
    bad.push('audioDir: must be a folder path relative to soundtrack.json, with no "..".');
  } else audioDir = path.posix.normalize(raw.audioDir.replace(/\\/g, "/")).replace(/\/$/, "");

  const scenes = [];
  const seen = new Set();
  if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) bad.push("scenes: must be a list with at least one scene. Read the composition and add one entry per scene.");
  else raw.scenes.forEach((scene, i) => {
    let where = `scenes[${i}]`;
    if (!isObject(scene)) return bad.push(`${where}: must be an object with id, from and duration.`);
    if (typeof scene.id !== "string" || !scene.id.trim() || hasControl(scene.id)) bad.push(`${where}.id: must be a short name such as "hook".`);
    else {
      where += ` (${scene.id})`;
      if (seen.has(scene.id)) bad.push(`${where}.id: "${scene.id}" is used twice. Give each scene its own id.`);
      seen.add(scene.id);
    }
    checkKeys(scene, SCENE_KEYS, where);
    const from = time(scene.from, `${where}.from`);
    let duration = time(scene.duration, `${where}.duration`, { min: 1 });
    // Two times in seconds can each round up, which must not push the last scene one frame past the end.
    if (typeof scene.duration === "string" && from + duration === total + 1 && duration > 1) duration -= 1;
    const delay = time(scene.delay, `${where}.delay`, { fallback: 0 });
    if (totalIsGood && from + duration > total) bad.push(`${where}: ends at frame ${from + duration}, but the video ends at frame ${total}. Fix from or duration, or raise durationInFrames.`);
    const voice = text(scene.voice, `${where}.voice`);
    if (voice && scene.file === undefined) bad.push(`${where}.file: is missing. Say which file will hold this line, for example "voice-${i + 1}.mp3".`);
    const file = scene.file === undefined ? "" : fileName(scene.file, `${where}.file`);
    if (file && !voice) warnings.push(`${where}: has a file but no voice text, so it gets no captions.`);
    scenes.push({ id: scene.id, from, duration, delay, voice, file });
  });

  const effects = [];
  if (raw.effects !== undefined && !Array.isArray(raw.effects)) bad.push("effects: must be a list.");
  else (raw.effects ?? []).forEach((effect, i) => {
    const where = `effects[${i}]`;
    if (!isObject(effect)) return bad.push(`${where}: must be an object with file and at.`);
    checkKeys(effect, EFFECT_KEYS, where);
    const at = time(effect.at, `${where}.at`);
    if (totalIsGood && at >= total) bad.push(`${where}.at: frame ${at} is after the end of the video (frame ${total}).`);
    effects.push({ file: fileName(effect.file, `${where}.file`), at, volume: level(effect.volume, `${where}.volume`, 0.3), describe: text(effect.describe, `${where}.describe`) });
  });

  let music = null;
  if (raw.music !== undefined && !isObject(raw.music)) bad.push("music: must be an object with file.");
  else if (raw.music) {
    checkKeys(raw.music, MUSIC_KEYS, "music");
    const volume = level(raw.music.volume, "music.volume", 0.5);
    const underVoice = level(raw.music.underVoice, "music.underVoice", Math.min(0.12, volume));
    if (underVoice > volume) warnings.push("music.underVoice: is louder than music.volume, so the music gets louder under the voice.");
    const at = time(raw.music.at, "music.at", { fallback: 0 });
    if (totalIsGood && at >= total) bad.push(`music.at: frame ${at} is after the end of the video (frame ${total}).`);
    music = { file: fileName(raw.music.file, "music.file"), at, volume, underVoice, describe: text(raw.music.describe, "music.describe") };
  }
  if (bad.length) throw new PlanError(bad);
  return { format: raw.format, fps, total, audioDir, scenes, effects, music, warnings };
}

/** Returns the real path of an audio file, or null when it does not exist yet. Refuses links that lead out of audioDir. */
export function findAudio(plan, file) {
  const dir = path.resolve(plan.root, plan.audioDir);
  let real;
  try {
    real = fs.realpathSync(path.join(dir, file));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new PlanError([`${file}: cannot be opened (${err.code}).`]);
  }
  if (!real.startsWith(fs.realpathSync(dir) + path.sep)) {
    throw new PlanError([`${file}: is a link that leads outside ${plan.audioDir}. Put the real file there.`]);
  }
  if (!fs.statSync(real).isFile()) throw new PlanError([`${file}: is not a file.`]);
  return real;
}
