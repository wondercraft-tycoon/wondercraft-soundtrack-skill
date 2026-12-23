import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { measureBuffer } from "../skills/wondercraft-soundtrack/scripts/audio.mjs";
import { cutLane, mergeWindows, musicPoints } from "../skills/wondercraft-soundtrack/scripts/build.mjs";
import { makeCues, toSrt, toVtt } from "../skills/wondercraft-soundtrack/scripts/captions.mjs";
import { estimateSeconds } from "../skills/wondercraft-soundtrack/scripts/check.mjs";
import { mp3, wav } from "./fixtures.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), "soundtrack-test-"));
after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

const FRAME = 1 / 30;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= FRAME, `${actual} is not within a frame of ${expected}`);

let projects = 0;
/** Makes a project with a plan and audio. audio maps a file name to seconds or to a Buffer. */
function project(plan, audio = {}) {
  const dir = path.join(TEMP, `p${(projects += 1)}`);
  const full = { format: "remotion", fps: 30, durationInFrames: 300, audioDir: "public/audio", scenes: [{ id: "one", from: 0, duration: 300 }], ...plan };
  const audioDir = path.join(dir, "public/audio");
  fs.mkdirSync(audioDir, { recursive: true });
  fs.writeFileSync(path.join(dir, "soundtrack.json"), JSON.stringify(full));
  for (const [name, value] of Object.entries(audio)) fs.writeFileSync(path.join(audioDir, name), Buffer.isBuffer(value) ? value : wav(value));
  return dir;
}
function run(dir, ...args) {
  const r = spawnSync(process.execPath, [path.join(ROOT, "bin/wondercraft-soundtrack.mjs"), ...args], { cwd: dir, encoding: "utf8", timeout: 10000 });
  return { code: r.status, text: r.stdout + r.stderr, stdout: r.stdout };
}
const check = (dir) => run(dir, "check", "soundtrack.json");
const build = (dir, ...more) => run(dir, "build", "soundtrack.json", "--out", "out", ...more);
const readOut = (dir, name) => fs.readFileSync(path.join(dir, "out", name), "utf8");
const scene = (id, from, duration, more = {}) => ({ id, from, duration, voice: "one two three four five", file: `${id}.wav`, ...more });

test("WAV: PCM, float, extensible, stereo and streamed sizes", () => {
  for (const kind of ["pcm", "float", "extensible"]) near(measureBuffer(wav(2.5, { kind })).seconds, 2.5);
  near(measureBuffer(wav(1.25, { rate: 44100, channels: 2 })).seconds, 1.25);
  near(measureBuffer(wav(1.5, { size: 0xffffffff })).seconds, 1.5);
});

test("MP3: every version, CBR, VBR with and without a header, ID3 and end tags", () => {
  for (const version of [1, 2, 2.5]) {
    for (const mono of [false, true]) {
      for (const options of [{}, { vbr: true }, { vbr: true, header: "Xing" }, { header: "Info" }, { vbr: true, header: "VBRI" }, { vbr: true, id3: 3000, tail: true }]) {
        near(measureBuffer(mp3(4, { version, mono, ...options })).seconds, 4);
      }
    }
  }
});

test("MP3: silence added by the encoder is taken off", () => {
  const plain = measureBuffer(mp3(3, { header: "Info" })).seconds;
  const trimmed = measureBuffer(mp3(3, { header: "Info", lame: [576, 1000] })).seconds;
  assert.ok(Math.abs(plain - trimmed - 1576 / 44100) < 1e-6);
});

test("damaged and garbage files give a clear error and never hang", () => {
  const throws = (buf, pattern) => assert.throws(() => measureBuffer(buf), pattern);
  throws(Buffer.alloc(0), /empty/);
  throws(Buffer.alloc(50000), /not a readable/);
  throws(Buffer.alloc(300000, 0xff), /not a readable/);
  throws(Buffer.from("<html>404 not found</html>"), /not a readable/);
  throws(Buffer.from("RIFF"), /not a valid WAV/);
  throws(wav(2).subarray(0, 9000), /cut short/);
  throws(wav(2).subarray(0, 40), /damaged|no sound/);
  throws(wav(0), /no sound/);
  throws(mp3(5, { header: "Xing", vbr: true }).subarray(0, 20000), /cut short/);
  throws(mp3(1, { id3: 5000 }).subarray(0, 3000), /not a readable/);
  assert.match(measureBuffer(mp3(5).subarray(0, 20000)).note, /cut short/);
  // Every possible cut either measures or throws a normal Error.
  for (const whole of [wav(0.05), wav(0.05, { kind: "extensible" }), mp3(0.2, { header: "Info", lame: [576, 900], id3: 40 }), mp3(0.2, { header: "VBRI" })]) {
    for (let n = 0; n < whole.length; n += 1) {
      try {
        assert.ok(measureBuffer(whole.subarray(0, n)).seconds > 0);
      } catch (err) {
        assert.equal(err.constructor, Error, `${n} bytes: ${err.stack}`);
      }
    }
  }
});

test("a line that starts before the previous one has finished is an error with an exact fix", () => {
  const dir = project({ scenes: [scene("hook", 0, 135, { voice: "a b c d e f g h i j k l m" }), scene("problem", 135, 165)] }, { "hook.wav": 5.2, "problem.wav": 2 });
  const r = check(dir);
  assert.equal(r.code, 1);
  assert.match(r.text, /hook: the voice ends at 5\.2 s, the next line starts at 4\.5 s\. Start "problem" 21 frames \(0\.70 s\) later, or cut the line by about 2 words\./);
  assert.match(r.text, /Result: 1 error/);
});

test("a long line is compared with every later line, not only the next one", () => {
  const r = check(project({ scenes: [scene("a", 0, 100), scene("b", 30, 20), scene("c", 90, 100)] }, { "a.wav": 4, "b.wav": 0.5, "c.wav": 1 }));
  assert.match(r.text, /a: the voice ends at 4\.0 s, the next line starts at 3\.0 s\. Start "c" 30 frames/);
});

test("a line past the end of the video is an error, past its scene only a warning", () => {
  const late = check(project({ scenes: [scene("end", 240, 60)] }, { "end.wav": 3 }));
  assert.equal(late.code, 1);
  assert.match(late.text, /the video ends at 10\.0 s, so the end is cut off\. Start it 30 frames \(1\.00 s\) earlier, cut the line by about 2 words, or make the video 30 frames \(1\.00 s\) longer/);
  const over = check(project({ scenes: [scene("a", 0, 60), { id: "b", from: 60, duration: 240 }] }, { "a.wav": 3 }));
  assert.equal(over.code, 0);
  assert.match(over.text, /Warning {2}a: the voice ends at 3\.0 s, its scene ends at 2\.0 s.*fine over a transition/);
  const exact = check(project({ scenes: [scene("a", 0, 300)] }, { "a.wav": 10 }));
  assert.doesNotMatch(exact.text, /ERROR|Warning/);
});

test("more voice than video is reported as a whole", () => {
  const r = check(project({ scenes: [scene("a", 0, 150), scene("b", 150, 150)] }, { "a.wav": 8, "b.wav": 9 }));
  assert.match(r.text, /All the lines together are 17\.0 s, but the video is 10\.0 s\. Moving lines cannot fix this\..*210 frames/);
  assert.match(r.text, /no room to start "b" later/);
});

test("before the audio exists lengths are estimates, and nothing is called fine", () => {
  const r = check(project({ scenes: [scene("a", 0, 30, { voice: "word ".repeat(40) })], music: { file: "music.mp3", describe: "calm piano" } }));
  assert.equal(r.code, 0);
  assert.match(r.text, /16\.0 s estimated/);
  assert.match(r.text, /Warning {2}a: the voice should end \(estimate\) at 16\.0 s, but the video ends/);
  assert.match(r.text, /Not in public\/audio yet \(2\)/);
  assert.match(r.text, /music\.mp3 {2}calm piano/);
  assert.match(r.text, /Measured 0 of 2 audio files/);
  assert.match(r.text, /no errors so far/);
  assert.doesNotMatch(r.text, /PASS|No sound errors/i);
  assert.match(check(project({})).text, /nothing was checked/);
  const partly = check(project({ scenes: [scene("a", 0, 150), scene("b", 150, 150)] }, { "a.wav": 1 }));
  assert.match(partly.text, /Measured 1 of 2[\s\S]*no errors so far/);
});

test("estimates for languages without spaces", () => {
  assert.equal(estimateSeconds("one two three four five"), 2);
  assert.equal(estimateSeconds("今日はいい天気です。"), 9 / 5);
  assert.equal(estimateSeconds("สวัสดีครับ"), null);
  assert.match(check(project({ scenes: [scene("a", 0, 300, { voice: "สวัสดีครับ" })] })).text, /cannot estimate[\s\S]*could not be estimated/);
});

test("short music, a cut effect and an unreadable file", () => {
  const plan = { music: { file: "music.wav" }, effects: [{ file: "boom.wav", at: 285 }] };
  const r = check(project(plan, { "music.wav": 4, "boom.wav": 1 }));
  assert.equal(r.code, 0);
  assert.match(r.text, /the music is 4\.0 s, but it has to play for 10\.0 s\. It is 180 frames/);
  assert.match(r.text, /effect at 9\.5 s runs 15 frames/);
  const broken = check(project(plan, { "music.wav": Buffer.from("nope"), "boom.wav": 0.2 }));
  assert.equal(broken.code, 1);
  assert.match(broken.text, /ERROR {4}music\.wav: cannot measure it/);
});

test("bad plans say what to fix and where, and exit 2", () => {
  const ok = { id: "a", from: 0, duration: 30 };
  const cases = [
    [{ format: "video" }, /format: must be/], [{ fps: "30" }, /fps: must be/], [{ durationInFrames: 0 }, /durationInFrames: .*at least 1 frame/],
    [{ scenes: [] }, /scenes: must be a list with at least one/], [{ scenes: {} }, /scenes: must be a list/], [{ scenes: [null] }, /scenes\[0\]: must be an object/],
    [{ scenes: [ok, ok] }, /scenes\[1\] \(a\)\.id: "a" is used twice/], [{ scenes: [{ ...ok, from: 280 }] }, /ends at frame 310, but the video ends at frame 300/],
    [{ scenes: [{ ...ok, from: -5 }] }, /\.from: is -5\. It must be 0 or more/], [{ scenes: [{ ...ok, from: "-1s" }] }, /0 or more/],
    [{ scenes: [{ ...ok, from: 4.5 }] }, /not a whole number of frames\. If you mean seconds, write "4\.5s"/], [{ scenes: [{ ...ok, from: "soon" }] }, /wrong type/],
    [{ scenes: [{ id: "a", from: 0 }] }, /duration: is missing/], [{ scenes: [{ ...ok, voice: 5 }] }, /voice: must be text/], [{ scenes: [{ ...ok, voice: "hi" }] }, /file: is missing/],
    [{ effects: [{ file: "a.mp3", at: 300 }] }, /after the end of the video/], [{ effects: [{ file: "a.mp3", at: 1, volume: 3 }] }, /from 0 to 1/], [{ music: "x.mp3" }, /music: must be an object/],
    [{ music: { file: "x.aac" } }, /must end in \.mp3 or \.wav/], [{ audioDir: "/etc" }, /audioDir: must be/], [{ audioDir: "public/../.." }, /audioDir: must be/],
  ];
  for (const [plan, pattern] of cases) {
    const r = check(project(plan));
    assert.equal(r.code, 2, JSON.stringify(plan));
    assert.match(r.text, pattern);
  }
  const dir = project({});
  fs.writeFileSync(path.join(dir, "soundtrack.json"), "{ nope");
  assert.match(check(dir).text, /not valid JSON/);
  const typo = check(project({ music: { file: "m.wav", vol: 1 }, durationInFrames: 12, scenes: [{ ...ok, duration: 12 }] }, { "m.wav": 1 }));
  assert.equal(typo.code, 0);
  assert.match(typo.text, /unknown key "vol" is ignored/);
  assert.match(typo.text, /less than a second/);
});

test("seconds and frames mean the same thing", () => {
  const r = check(project({ durationInFrames: "10s", scenes: [scene("a", "4.5s", "5.5s", { delay: "0.2s" })] }, { "a.wav": 1 }));
  assert.match(r.text, /a +4\.7 s \(141\) +5\.7 s \(171\) +10\.0 s \(300\)/);
  assert.equal(check(project({ durationInFrames: "0.7s", scenes: [{ id: "a", from: "0.35s", duration: "0.35s" }] })).code, 0);
});

test("file names cannot leave audioDir", () => {
  for (const file of ["../a.mp3", "/etc/a.mp3", "x/../../a.mp3", "x//a.mp3", "./a.mp3", "..\\a.mp3", "C:\\a.mp3", "a\n.mp3"]) {
    const r = check(project({ effects: [{ file, at: 0 }] }));
    assert.equal(r.code, 2);
    assert.match(r.text, /must be a file inside audioDir/);
  }
  const dir = project({ effects: [{ file: "link.wav", at: 0 }] });
  fs.writeFileSync(path.join(dir, "secret.wav"), wav(1));
  fs.symlinkSync("../../secret.wav", path.join(dir, "public/audio/link.wav"));
  const r = check(dir);
  assert.equal(r.code, 2);
  assert.match(r.text, /link that leads outside/);
});

test("audio files can sit in folders inside audioDir", () => {
  for (const [format, name, expected] of [["remotion", "Soundtrack.tsx", 'staticFile("vo/a b.wav")'], ["hyperframes", "soundtrack-snippet.html", 'src="public/vo/a%20b.wav"']]) {
    const dir = project({ format, audioDir: "public", scenes: [scene("a", 0, 150, { file: "vo/a b.wav" })] });
    fs.mkdirSync(path.join(dir, "public/vo"));
    fs.writeFileSync(path.join(dir, "public/vo/a b.wav"), wav(2));
    assert.equal(build(dir).code, 0);
    assert.ok(readOut(dir, name).includes(expected), readOut(dir, name));
  }
});

test("a part of the video with no scene gets a warning", () => {
  const r = check(project({ scenes: [scene("a", 0, 100), scene("c", 200, 50)] }));
  assert.equal(r.code, 0);
  assert.match(r.text, /No scene covers frames 100 to 200/);
  assert.match(r.text, /No scene covers frames 250 to 300/);
  assert.doesNotMatch(check(project({ scenes: [scene("b", 85, 215), scene("a", 0, 100)] })).text, /No scene covers/);
});

test("a silent WAV is called out", () => {
  const silent = Buffer.from(wav(2));
  silent.fill(0, silent.indexOf("data") + 8);
  assert.match(check(project({ scenes: [scene("a", 0, 300)] }, { "a.wav": silent })).text, /a\.wav: the whole file is silent/);
});

test("music can start later", () => {
  const plan = { scenes: [scene("a", 0, 300)], music: { file: "music.wav", at: 90 } };
  const dir = project(plan, { "a.wav": 1, "music.wav": 7 });
  assert.equal(build(dir).code, 0);
  const tsx = readOut(dir, "Soundtrack.tsx");
  assert.match(tsx, /<Sequence name="Music" from=\{90\} layout="none">\s*<Audio src=\{staticFile\("audio\/music.wav"\)\} volume=\{volume\} \/>/);
  const short = project({ ...plan, format: "hyperframes" }, { "a.wav": 1, "music.wav": 4 });
  const r = build(short);
  assert.match(r.text, /has to play for 7\.0 s/);
  const html = readOut(short, "soundtrack-snippet.html");
  assert.match(html, /id="soundtrack-music-1"[^>]*data-start="3" data-duration="4"/);
  assert.match(html, /id="soundtrack-music-2"[^>]*data-start="7" data-duration="3"/);
  assert.equal(check(project({ music: { file: "music.wav", at: 300 } })).code, 2);
});

const rising = (points) => points.every(([f], i) => Number.isInteger(f) && (i === 0 || f > points[i - 1][0]));
test("music volume points always rise, for any set of voice windows", () => {
  const base = { total: 300, fps: 30, volume: 0.5, underVoice: 0.1 };
  const cases = [[], [[0, 300]], [[0, 50]], [[250, 300]], [[299, 300]], [[10, 50], [50, 90]], [[10, 90], [40, 60]], [[10, 50], [55, 80]], [[3, 40], [200, 296]]];
  for (const windows of cases) for (const total of [1, 2, 10, 300]) for (const fps of [1, 23.976, 30, 60]) {
    const points = musicPoints({ ...base, windows, total, fps });
    assert.ok(rising(points), JSON.stringify({ windows, total, fps, points }));
    assert.ok(points[0][0] === 0 && points.at(-1)[0] === total - 1);
    assert.ok(points.every(([, v]) => v >= 0 && v <= 0.5));
  }
  assert.deepEqual(musicPoints({ ...base, windows: [[60, 120]] }), [[0, 0.5], [51, 0.5], [60, 0.1], [120, 0.1], [129, 0.5], [254, 0.5], [299, 0]]);
  const end = musicPoints({ ...base, windows: [[200, 270]] }).filter(([f]) => f >= 200).map(([, v]) => v);
  assert.ok(end.every((v, i) => i === 0 || v <= end[i - 1]), `the music swells at the end: ${end}`);
  assert.deepEqual(mergeWindows([[50, 90], [10, 50], [95, 100], [200, 210]], 30), [[10, 100], [200, 210]]);
  assert.deepEqual(cutLane([[0, 0], [10, 1]], 2, 4), [[2, 0.2], [4, 0.4]]);
});

test("Remotion build: paths, volumes, looping, and no loop when the music is long enough", () => {
  const plan = { scenes: [scene("a", 0, 150, { delay: 6 })], effects: [{ file: "hit.wav", at: 127, volume: 0.3 }], music: { file: "music.wav" } };
  const dir = project(plan, { "a.wav": 2, "hit.wav": 0.2, "music.wav": 4 });
  assert.equal(build(dir).code, 0);
  const tsx = readOut(dir, "Soundtrack.tsx");
  for (const part of ['import { Audio } from "@remotion/media"', 'staticFile("audio/a.wav")', "from={6}", "from={127}", "volume={0.3}", "volume={volume} loop"]) assert.ok(tsx.includes(part), part);
  const long = project(plan, { "a.wav": 2, "hit.wav": 0.2, "music.wav": 10 });
  assert.equal(build(long).code, 0);
  assert.doesNotMatch(readOut(long, "Soundtrack.tsx"), / loop/);
  const outside = project({ audioDir: "assets", scenes: [scene("a", 0, 300)] });
  fs.mkdirSync(path.join(outside, "assets"));
  fs.writeFileSync(path.join(outside, "assets/a.wav"), wav(1));
  const r = build(outside);
  assert.equal(r.code, 1);
  assert.match(r.text, /can only load files from public/);
});

test("HyperFrames build: seconds, volume lane, and short music repeated to the end", () => {
  const dir = project({ format: "hyperframes", scenes: [scene("a", 30, 150)], music: { file: "music.wav" } }, { "a.wav": 2, "music.wav": 4 });
  assert.equal(build(dir).code, 0);
  const html = readOut(dir, "soundtrack-snippet.html");
  assert.match(html, /src="public\/audio\/a\.wav" data-start="1" data-duration="2"/);
  const lanes = [...html.matchAll(/data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*data-automation="([^"]*)"/g)];
  assert.deepEqual(lanes.map((m) => [Number(m[1]), Number(m[2])]), [[0, 4], [4, 4], [8, 2]]);
  const points = JSON.parse(lanes[0][3].replaceAll("&quot;", '"')).lanes[0].points;
  assert.deepEqual(points, [{ t: 0, v: 0.5 }, { t: 0.7, v: 0.5 }, { t: 1, v: 0.12 }, { t: 3, v: 0.12 }, { t: 3.3, v: 0.5 }, { t: 4, v: 0.5 }]);
});

const NASTY = '</script><script>alert(1)</script> "q" \'s\' `b` ${process.exit(1)} */ --> {x} \u2028 & end';
test("plan text cannot inject code", () => {
  const file = "a\"'`${x}<b>&{y}.wav";
  const plan = { scenes: [scene("a", 0, 300, { id: "\"}<x>`${1}*/", voice: `${NASTY}\n\n00:00 --> 00:01\nnew line`, file })], effects: [{ file, at: 0, describe: NASTY }] };
  const dir = project(plan, { [file]: 5 });
  assert.equal(build(dir).code, 0);
  const tsx = readOut(dir, "Soundtrack.tsx");
  assert.doesNotMatch(tsx, /<x>|<b>|script>/);
  const names = [...tsx.matchAll(/name=\{(".*")\} from/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(names, ["Voice: \"}<x>`${1}*/", `Effect: ${file}`]);
  const vtt = readOut(dir, "captions.vtt");
  const text = vtt.split("\n").filter((l) => !/^\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}$/.test(l)).join("\n");
  assert.doesNotMatch(text, /[<>]|&(?!amp;|lt;|gt;)/);
  const srt = readOut(dir, "captions.srt").split("\n").filter((l) => l.includes("-->"));
  assert.ok(srt.every((l) => /^[\d:,]+ --> [\d:,]+$/.test(l)));

  const hyper = project({ ...plan, format: "hyperframes" }, { [file]: 5 });
  assert.equal(build(hyper).code, 0);
  const snippet = readOut(hyper, "soundtrack-snippet.html");
  assert.doesNotMatch(snippet, /<(?!audio |\/audio>|!-- )/);
  assert.match(snippet, /src="public\/audio\/a%22&#39;%60%24%7Bx%7D%3Cb%3E%26%7By%7D\.wav"/);
});

test("captions are short, in order, and fill the voice window", () => {
  const voice = "Cutroom turns one recording into a finished demo that your whole team can edit, share and ship today. It is quick. Try it now!";
  const cues = makeCues(voice, 1, 9);
  assert.equal(cues[0].start, 1);
  assert.ok(Math.abs(cues.at(-1).end - 9) < 1e-9);
  cues.forEach((cue, i) => {
    assert.ok(cue.lines.length <= 2 && cue.lines.every((l) => l.length <= 42) && cue.end > cue.start);
    if (i) assert.equal(cue.start, cues[i - 1].end);
  });
  assert.equal(cues.flatMap((c) => c.lines).join(" "), voice);
  assert.match(toSrt(cues), /^1\n00:00:01,000 --> /);
  assert.match(toVtt(cues, ["x", "y"]), /^WEBVTT - x\n\nNOTE y\n\n1\n00:00:01\.000 --> /);
  const wide = "これはとても長い文章なので、字幕は二行に分けて表示する必要があります。次の文です。".repeat(2);
  const lines = makeCues(wide, 0, 5).flatMap((c) => c.lines);
  assert.ok(lines.every((l) => l.length <= 22 && !/^[、。]/.test(l)));
  assert.equal(lines.join(""), wide);
  assert.ok(makeCues("x".repeat(100), 0, 5).flatMap((c) => c.lines).every((l) => l.length <= 42));
});

test("build refuses on errors and on missing files, and writes nothing", () => {
  const missing = project({ scenes: [scene("a", 0, 300)] });
  const m = build(missing);
  assert.equal(m.code, 1);
  assert.match(m.text, /Missing in public\/audio: a\.wav/);
  const broken = project({ scenes: [scene("a", 0, 300)] }, { "a.wav": 11 });
  assert.equal(build(broken).code, 1);
  for (const dir of [missing, broken]) assert.equal(fs.existsSync(path.join(dir, "out")), false);
});

test("build never replaces a file it did not make unless forced", () => {
  const plan = { scenes: [scene("a", 0, 300)] };
  const dir = project(plan, { "a.wav": 2 });
  assert.equal(build(dir).code, 0);
  assert.equal(build(dir).code, 0, "our own files can be replaced");
  fs.writeFileSync(path.join(dir, "public/audio/a.wav"), wav(3));
  assert.equal(build(dir).code, 0, "also when the captions change");
  for (const name of ["Soundtrack.tsx", "captions.srt", "captions.vtt"]) {
    const other = project(plan, { "a.wav": 2 });
    fs.mkdirSync(path.join(other, "out"));
    fs.writeFileSync(path.join(other, "out", name), "mine\n");
    const r = build(other);
    assert.equal(r.code, 1);
    assert.match(r.text, /was not made by this tool/);
    assert.deepEqual(fs.readdirSync(path.join(other, "out")), [name]);
    assert.equal(readOut(other, name), "mine\n");
    assert.equal(build(other, "--force").code, 0);
    assert.notEqual(readOut(other, name), "mine\n");
  }
});

test("wrong commands exit 2, help exits 0, --json is valid JSON", () => {
  const dir = project({ scenes: [scene("a", 0, 300)] }, { "a.wav": 11 });
  for (const args of [[], ["analyze", "x"], ["check"], ["check", "none.json"], ["build", "soundtrack.json"], ["check", "soundtrack.json", "--nope"], ["check", "soundtrack.json", "--force"]]) assert.equal(run(dir, ...args).code, 2, args.join(" "));
  assert.equal(run(dir, "--help").code, 0);
  const bad = run(dir, "check", "soundtrack.json", "--json");
  assert.equal(bad.code, 1);
  const report = JSON.parse(bad.stdout);
  assert.equal(report.status, "errors");
  assert.deepEqual(report.files, { named: 1, measured: 1 });
  assert.equal(report.problems[0].code, "past-video-end");
  assert.equal(JSON.parse(run(dir, "check", "none.json", "--json").stdout).status, "bad-plan");
});

test("both examples pass check, then build with generated audio", () => {
  for (const name of ["remotion-launch", "hyperframes-ad"]) {
    const dir = path.join(TEMP, name);
    fs.cpSync(path.join(ROOT, "examples", name), dir, { recursive: true });
    const first = check(dir);
    assert.equal(first.code, 0);
    assert.doesNotMatch(first.text, /Warning|ERROR/);
    const plan = JSON.parse(fs.readFileSync(path.join(dir, "soundtrack.json"), "utf8"));
    const audioDir = path.join(dir, plan.audioDir);
    fs.mkdirSync(audioDir, { recursive: true });
    const make = (file, seconds) => fs.writeFileSync(path.join(audioDir, file), file.endsWith(".mp3") ? mp3(seconds, { vbr: true, header: "Xing" }) : wav(seconds));
    for (const s of plan.scenes) make(s.file, estimateSeconds(s.voice));
    for (const e of plan.effects) make(e.file, 0.4);
    make(plan.music.file, 20);
    const r = build(dir);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /every file was measured\. No sound errors, 0 warnings/);
  }
});
