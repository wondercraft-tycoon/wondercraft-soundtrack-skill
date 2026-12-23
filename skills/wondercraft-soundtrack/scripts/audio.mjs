// Reads the real length of WAV and MP3 files. Pure Node, no decoding.
import fs from "node:fs";

/** Returns { seconds, note? } or throws an Error that says what is wrong with the file. */
export function measureFile(filePath) {
  return measureBuffer(fs.readFileSync(filePath));
}

export function measureBuffer(buf) {
  if (buf.length === 0) throw new Error("the file is empty");
  const tag = buf.toString("latin1", 0, 4);
  if (tag === "RF64" || tag === "RIFX") throw new Error(`${tag} WAV files are not supported. Save it as a normal WAV or MP3`);
  const result = tag === "RIFF" ? measureWav(buf) : measureMp3(buf);
  if (!(result.seconds > 0)) throw new Error("the file has no sound in it");
  return result;
}

function measureWav(buf) {
  if (buf.length < 12 || buf.toString("latin1", 8, 12) !== "WAVE") throw new Error("not a valid WAV file");
  let format = null;
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("latin1", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const start = pos + 8;
    const left = buf.length - start;
    if (id === "fmt ") {
      if (size < 16 || left < size) throw new Error("the WAV format block is damaged");
      format = readWavFormat(buf, start, size);
    } else if (id === "data") {
      if (!format) throw new Error("the WAV file has no format block before its sound");
      // Tools that stream a WAV write a huge placeholder size. Then the sound is the rest of the file.
      const streamed = size >= 0x7fff0000;
      if (!streamed && size > left) {
        throw new Error(`the file is cut short: it should hold ${(size / format.bytesPerSecond).toFixed(1)} s but holds ${(left / format.bytesPerSecond).toFixed(1)} s. Download or make it again`);
      }
      const seconds = (streamed ? left : size) / format.bytesPerSecond;
      const silent = isSilent(buf.subarray(start, start + (streamed ? left : size)), format);
      return silent ? { seconds, note: "the whole file is silent, so it may be a placeholder. Use a new file name for the real sound" } : { seconds };
    }
    pos = start + size + (size % 2);
  }
  throw new Error("the WAV file has no sound data");
}

function readWavFormat(buf, start, size) {
  let kind = buf.readUInt16LE(start);
  const channels = buf.readUInt16LE(start + 2);
  const sampleRate = buf.readUInt32LE(start + 4);
  const blockAlign = buf.readUInt16LE(start + 12);
  const bits = buf.readUInt16LE(start + 14);
  if (kind === 0xfffe && size >= 40) kind = buf.readUInt16LE(start + 24);
  if (kind !== 1 && kind !== 3) throw new Error(`this kind of WAV (format ${kind}) is not supported. Save it as PCM WAV or MP3`);
  if (!channels || !sampleRate || !bits || blockAlign !== channels * Math.ceil(bits / 8)) {
    throw new Error("the WAV format block is damaged");
  }
  return { bytesPerSecond: sampleRate * blockAlign, bits };
}

/** True when every sample is exactly silent. 8-bit WAV puts silence at 128, all others at 0. */
function isSilent(samples, { bits }) {
  const zero = bits === 8 ? 128 : 0;
  return samples.every((byte) => byte === zero);
}

const KBPS_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const KBPS_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Reads one Layer III frame header, or returns null. Version is 3 = MPEG 1, 2 = MPEG 2, 0 = MPEG 2.5. */
function readFrame(buf, pos) {
  if (pos + 4 > buf.length || buf[pos] !== 0xff || (buf[pos + 1] & 0xe0) !== 0xe0) return null;
  const version = (buf[pos + 1] >> 3) & 3;
  const layer = (buf[pos + 1] >> 1) & 3;
  const rateIndex = (buf[pos + 2] >> 2) & 3;
  const kbps = (version === 3 ? KBPS_V1 : KBPS_V2)[buf[pos + 2] >> 4];
  if (version === 1 || layer !== 1 || rateIndex === 3 || !kbps) return null;
  const sampleRate = RATES[version][rateIndex];
  const samples = version === 3 ? 1152 : 576;
  const padding = (buf[pos + 2] >> 1) & 1;
  const mono = buf[pos + 3] >> 6 === 3;
  return { version, sampleRate, samples, mono, size: Math.floor((samples / 8) * kbps * 1000 / sampleRate) + padding };
}

const sameStream = (a, b) => Boolean(a && b) && a.version === b.version && a.sampleRate === b.sampleRate;

/** Finds the next real frame. One header can be chance, so the frame after it must match or the file must end there. */
function findFrame(buf, from, like) {
  for (let pos = from; pos + 4 <= buf.length; pos += 1) {
    const frame = readFrame(buf, pos);
    if (!frame || (like && !sameStream(frame, like))) continue;
    const next = pos + frame.size;
    if (next === buf.length || sameStream(frame, readFrame(buf, next)) || (next < buf.length && atEndTag(buf, next))) return pos;
  }
  return -1;
}

const atEndTag = (buf, pos) => /^(TAG|APETAGEX|LYRICS|ID3)/.test(buf.toString("latin1", pos, pos + 8));

function skipId3(buf) {
  let pos = 0;
  while (pos + 10 <= buf.length && buf.toString("latin1", pos, pos + 3) === "ID3") {
    const size = ((buf[pos + 6] & 127) << 21) | ((buf[pos + 7] & 127) << 14) | ((buf[pos + 8] & 127) << 7) | (buf[pos + 9] & 127);
    pos += 10 + size + (buf[pos + 5] & 0x10 ? 10 : 0);
  }
  return pos;
}

/** Reads a Xing, Info or VBRI header: the promised frame count, and the silence the encoder added. */
function readInfoFrame(buf, pos, frame) {
  const end = Math.min(buf.length, pos + frame.size);
  const has = (at, text) => at + text.length <= end && buf.toString("latin1", at, at + text.length) === text;
  const xing = pos + 4 + (frame.version === 3 ? (frame.mono ? 17 : 32) : frame.mono ? 9 : 17);
  if (has(xing, "Xing") || has(xing, "Info")) {
    if (xing + 8 > end) return { frames: null, trim: 0 };
    const flags = buf.readUInt32BE(xing + 4);
    let at = xing + 8;
    const frames = flags & 1 && at + 4 <= end ? buf.readUInt32BE(at) : null;
    at += (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
    const gapless = (has(at, "LAME") || has(at, "Lav")) && at + 24 <= end;
    return { frames, trim: gapless ? (buf.readUInt16BE(at + 21) >> 4) + (buf.readUInt16BE(at + 22) & 0xfff) : 0 };
  }
  const vbri = pos + 36;
  if (has(vbri, "VBRI")) return { frames: vbri + 18 <= end ? buf.readUInt32BE(vbri + 14) : null, trim: 0 };
  return null;
}

function measureMp3(buf) {
  const start = findFrame(buf, skipId3(buf), null);
  if (start < 0) throw new Error("not a readable MP3 or WAV file");
  const first = readFrame(buf, start);
  const info = readInfoFrame(buf, start, first);
  let pos = info ? start + first.size : start;
  let samples = 0;
  let cutShort = false;
  // Every frame is counted even when a header gives the total, so a half-downloaded file is noticed.
  while (pos < buf.length) {
    const frame = readFrame(buf, pos);
    if (sameStream(frame, first)) {
      cutShort = pos + frame.size > buf.length;
      if (cutShort) break;
      samples += frame.samples;
      pos += frame.size;
    } else {
      if (atEndTag(buf, pos)) break;
      pos = findFrame(buf, pos + 1, first);
      if (pos < 0) break;
    }
  }
  const promised = info?.frames ? info.frames * first.samples : 0;
  if (samples + first.samples < promised) {
    throw new Error(`the file is cut short: it should hold ${(promised / first.sampleRate).toFixed(1)} s but holds ${(samples / first.sampleRate).toFixed(1)} s. Download or make it again`);
  }
  const seconds = Math.max(0, samples - (info?.trim ?? 0)) / first.sampleRate;
  return cutShort ? { seconds, note: "the last piece of the file is incomplete, so it may be cut short. Listen to its end" } : { seconds };
}
