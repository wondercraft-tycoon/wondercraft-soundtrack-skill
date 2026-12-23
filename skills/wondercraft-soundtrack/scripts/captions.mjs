// Splits voice text into short captions and spreads them over the time the voice was measured to take.
const LINE_WIDTH = 42;
const MAX_LINES = 2;
const WIDE = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u3000-\\u303f\\uff01-\\uff60";
const CLOSING = "、。，！？：；」』）】…";
const TOKENS = new RegExp(`\\s+|[${WIDE}][${CLOSING}]*|[^\\s${WIDE}]+`, "gu");
const wideChars = new RegExp(`[${WIDE}]`, "gu");
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Chinese and Japanese characters are twice as wide on screen, so they count as two. */
const width = (text) => [...graphemes.segment(text)].length + (text.match(wideChars) ?? []).length;

function wrap(text) {
  const lines = [""];
  const add = (piece) => {
    if (width(lines.at(-1) + piece.trimEnd()) > LINE_WIDTH && lines.at(-1)) lines.push("");
    if (lines.at(-1) || piece.trim()) lines[lines.length - 1] += piece;
  };
  for (const token of text.match(TOKENS) ?? []) {
    if (width(token) <= LINE_WIDTH) add(token);
    else for (const { segment } of graphemes.segment(token)) add(segment);
  }
  return lines.map((line) => line.trim()).filter(Boolean);
}

/** Returns [{ start, end, lines }] in seconds. */
export function makeCues(voice, start, end) {
  const sentences = voice.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim().split(/(?<=[.!?…]["'”’)]*)\s+|(?<=[。！？][」』）]*)(?![」』）。！？])/u);
  const parts = [];
  for (const sentence of sentences.filter(Boolean)) {
    const last = parts.at(-1);
    if (last && width(last) + 1 + width(sentence) <= LINE_WIDTH) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  const cues = [];
  for (const part of parts) {
    const lines = wrap(part);
    for (let i = 0; i < lines.length; i += MAX_LINES) cues.push({ lines: lines.slice(i, i + MAX_LINES) });
  }
  const sizes = cues.map((cue) => width(cue.lines.join("")));
  const all = sizes.reduce((a, b) => a + b, 0);
  let done = 0;
  return cues.map((cue, i) => {
    const from = start + ((end - start) * done) / all;
    done += sizes[i];
    return { start: from, end: start + ((end - start) * done) / all, lines: cue.lines };
  });
}

function clock(seconds, separator) {
  const ms = Math.round(seconds * 1000);
  const two = (n) => String(Math.floor(n)).padStart(2, "0");
  return `${two(ms / 3600000)}:${two((ms / 60000) % 60)}:${two((ms / 1000) % 60)}${separator}${String(ms % 1000).padStart(3, "0")}`;
}

const cueText = (cues, separator, escape) => cues.map((cue, i) => `${i + 1}\n${clock(cue.start, separator)} --> ${clock(cue.end, separator)}\n${cue.lines.map(escape).join("\n")}\n`).join("\n");

export const toSrt = (cues) => cueText(cues, ",", (line) => line.replace(/-->/g, "->"));

const VTT_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
export const toVtt = (cues, notes) => `WEBVTT - ${notes[0]}\n\nNOTE ${notes.slice(1).join("\n")}\n\n${cueText(cues, ".", (line) => line.replace(/[&<>]/g, (c) => VTT_ESCAPES[c]))}`;
