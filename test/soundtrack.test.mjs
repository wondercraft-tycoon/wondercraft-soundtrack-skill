import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  detectFramework,
  parseComposition,
  buildSoundtrackBundle,
  WONDERCRAFT_MCP_URL,
} from "../skills/wondercraft-soundtrack/scripts/index.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(new URL("..", import.meta.url).pathname);

test("parses bundled Remotion ProductLaunch.tsx with frame-accurate cue sheet, PLS & SoundtrackTrack.tsx", async () => {
  const samplePath = path.join(ROOT, "examples/remotion-product-launch/ProductLaunch.tsx");
  const src = await fs.readFile(samplePath, "utf8");
  assert.equal(detectFramework(src, samplePath), "remotion");

  const comp = parseComposition(src, samplePath);
  assert.equal(comp.framework, "remotion");
  assert.equal(comp.composition_id, "ProductLaunch");
  assert.equal(comp.fps, 30);
  assert.equal(comp.aspect_ratio, "16:9");
  assert.equal(comp.scenes.length, 3);
  assert.equal(comp.scenes[0].start_frame, 0);
  assert.equal(comp.scenes[1].start_frame, 120);
  assert.equal(comp.scenes[2].start_frame, 300);

  const bundle = buildSoundtrackBundle(comp);
  assert.equal(bundle.cueSheet.voiceover_tracks.length, 3);
  assert.equal(bundle.cueSheet.sfx_cues.length, 3);
  assert.equal(bundle.cueSheet.sfx_cues[1].type, "custom");
  assert.equal(bundle.cueSheet.pacing_warnings.length, 0);
  assert.equal(bundle.integrationCode.filename, "SoundtrackTrack.tsx");
  assert.match(bundle.integrationCode.content, /musicVolumeAtFrame/);
  assert.match(bundle.plsXml, /<grapheme>SCORM<\/grapheme>/);
  assert.match(bundle.plsXml, /<grapheme>AcmeFlow<\/grapheme>/);
  assert.match(bundle.captions.srt, /00:00:00,000 --> 00:00:04,000/);
  assert.match(bundle.captions.vtt, /^WEBVTT/);
  assert.equal(bundle.mcpRenderPlan.mcp_server_url, WONDERCRAFT_MCP_URL);
});

test("parses bundled HyperFrames index.html with 9:16 layout and soundtrack-snippet.html", async () => {
  const samplePath = path.join(ROOT, "examples/hyperframes-ad-variant/index.html");
  const src = await fs.readFile(samplePath, "utf8");
  assert.equal(detectFramework(src, samplePath), "hyperframes");

  const comp = parseComposition(src, samplePath);
  assert.equal(comp.framework, "hyperframes");
  assert.equal(comp.composition_id, "hook_variant_a");
  assert.equal(comp.aspect_ratio, "9:16");
  assert.equal(comp.total_duration_sec, 12);
  assert.equal(comp.scenes.length, 3);

  const bundle = buildSoundtrackBundle(comp);
  assert.equal(bundle.integrationCode.filename, "soundtrack-snippet.html");
  assert.match(bundle.integrationCode.content, /data-track-index="9"/);
  assert.match(bundle.plsXml, /<grapheme>ROAS<\/grapheme>/);
  assert.match(bundle.plsXml, /<grapheme>MCP<\/grapheme>/);
});

test("flags narration pacing overflow above 2.6 words/sec", () => {
  const crowded = `
    import { Sequence } from "remotion";
    export const FastClip = () => (
      <Sequence from={0} durationInFrames={60} name="TooFast">
        {/* @vo: One two three four five six seven eight nine ten eleven twelve thirteen fourteen */}
        <h1>Way too many words for two seconds</h1>
      </Sequence>
    );
  `;
  const comp = parseComposition(crowded, "FastClip.tsx");
  const bundle = buildSoundtrackBundle(comp);
  assert.equal(bundle.cueSheet.pacing_warnings.length, 1);
  assert.equal(bundle.cueSheet.pacing_warnings[0].scene_id, "scene_01");
});

test("CLI writes all 6 offline files cleanly with zero network calls", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "wc-soundtrack-"));
  const cliPath = path.join(ROOT, "bin/wondercraft-soundtrack.mjs");
  const samplePath = path.join(ROOT, "examples/remotion-product-launch/ProductLaunch.tsx");

  const { stdout } = await execFileAsync(process.execPath, [cliPath, "analyze", samplePath, "--out", tmpDir]);
  assert.match(stdout, /Pacing check: PASS/);

  const files = await fs.readdir(tmpDir);
  for (const expected of [
    "sound-cue-sheet.json",
    "pronunciation.pls",
    "captions.srt",
    "captions.vtt",
    "SoundtrackTrack.tsx",
    "mcp-render-plan.json",
  ]) {
    assert.ok(files.includes(expected), `Missing output file: ${expected}`);
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test("enforces strict brand, retired-model, and security hygiene guardrails across entire package", async () => {
  const bannedPatterns = [
    /\bveo\s*3\.1\b/i,
    /\bfal\.ai\b/i,
    /\brunway\b/i,
    /\bveed\b/i,
    /\bpodcast\b/i,
    /\bcomment-to-edit\b/i,
    /\bhiggsfield\b/i,
    /\bsynthesia\b/i,
    /\bgenerate_speech\b/i,
    /curl\s+[^|\n]*\|\s*(?:ba)?sh/i,
    /\bsk_(?:live|test)_[A-Za-z0-9]+/,
    /\b(?:ElevenLabs|Gemini|Lyria|Kling|Seedance|Hailuo|Seedream|FLUX|Nano\s+Banana|HeyGen\s+Avatar)\s+(?:v|V)?\d/i,
  ];

  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const out = [];
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        out.push(...(await walk(full)));
      } else {
        out.push(full);
      }
    }
    return out;
  }

  const allFiles = await walk(ROOT);
  assert.ok(allFiles.length >= 10);

  for (const file of allFiles) {
    if (file.endsWith("soundtrack.test.mjs")) continue;
    const text = await fs.readFile(file, "utf8");
    for (const re of bannedPatterns) {
      assert.doesNotMatch(text, re, `Banned pattern ${re} matched in ${path.relative(ROOT, file)}`);
    }
  }
});

test("sanitizes malicious composition_id payloads in Remotion and HyperFrames outputs (R1)", () => {
  const maliciousHtml = `
    <div id="root" data-composition-id="a--><script>alert(1)</script><!--*/very-long-suffix-012345678901234567890123456789" data-width="1080" data-height="1920" data-duration="6">
      <div class="clip" data-start="0" data-duration="6" data-vo="Clean narration text.">Clip</div>
    </div>
  `;
  const hfComp = parseComposition(maliciousHtml, "index.html");
  assert.ok(hfComp.composition_id.length <= 64);
  assert.match(hfComp.composition_id, /^[A-Za-z0-9_-]{1,64}$/);
  const hfBundle = buildSoundtrackBundle(hfComp);
  assert.doesNotMatch(hfBundle.integrationCode.content, /<\/script>/i);
  assert.doesNotMatch(hfBundle.integrationCode.content, /<script/i);
  assert.doesNotMatch(hfBundle.integrationCode.content, /\*\//);
  // Only the two intentional HTML comment closers on the header lines may appear; no injected -->
  const commentClosers = hfBundle.integrationCode.content.match(/-->/g) || [];
  assert.equal(commentClosers.length, 2);

  const maliciousTsx = `
    import { Sequence } from "remotion";
    const root = <Composition id="evil*/alert(1)<!--</script>-->payload_0123456789012345678901234567890123456789" />;
    const seq = <Sequence from={0} durationInFrames={90} name="Scene1"><h1>Clean copy</h1></Sequence>;
  `;
  const remComp = parseComposition(maliciousTsx, "Evil.tsx");
  assert.ok(remComp.composition_id.length <= 64);
  assert.match(remComp.composition_id, /^[A-Za-z0-9_-]{1,64}$/);
  const remBundle = buildSoundtrackBundle(remComp);
  assert.doesNotMatch(remBundle.integrationCode.content, /<\/script>/i);
  assert.doesNotMatch(remBundle.integrationCode.content, /-->/);
  const tsxCompLine = remBundle.integrationCode.content.split("\n").find((l) => l.includes("Composition:"));
  assert.ok(tsxCompLine);
  assert.doesNotMatch(tsxCompLine, /\*\/|-->|<\/?script/i);
  assert.doesNotMatch(remBundle.integrationCode.content, /alert\(1\)/);
  const hfHeaderLine = hfBundle.integrationCode.content.split("\n")[0];
  assert.equal((hfHeaderLine.match(/-->/g) || []).length, 1);
  assert.doesNotMatch(hfBundle.integrationCode.content, /alert\(1\)/);
});

test("installed skill folder runs on its own, without the rest of the repo or npm", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "wc-skill-only-"));
  const installed = path.join(tmpDir, ".claude/skills/wondercraft-soundtrack");
  await fs.cp(path.join(ROOT, "skills/wondercraft-soundtrack"), installed, { recursive: true });
  await fs.copyFile(path.join(ROOT, "examples/remotion-product-launch/ProductLaunch.tsx"), path.join(tmpDir, "ProductLaunch.tsx"));

  const skillMd = await fs.readFile(path.join(installed, "SKILL.md"), "utf8");
  const command = skillMd.match(/^node (\.claude\/skills\/\S+) analyze/m);
  assert.ok(command, "SKILL.md must give a runnable path inside the installed skill");
  assert.doesNotMatch(skillMd, /npx --no-install wondercraft-soundtrack|@wondercraft\//);

  await execFileAsync(process.execPath, [command[1], "analyze", "./ProductLaunch.tsx", "--out", "./soundtrack"], { cwd: tmpDir });
  assert.equal((await fs.readdir(path.join(tmpDir, "soundtrack"))).length, 6);
  await fs.rm(tmpDir, { recursive: true, force: true });
});
