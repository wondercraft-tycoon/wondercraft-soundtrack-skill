#!/usr/bin/env node
/**
 * wondercraft-soundtrack — Zero-dependency offline soundtrack cue-sheet & Wondercraft MCP adapter
 * for Remotion and HyperFrames compositions.
 *
 * Strictly offline: zero network calls, zero telemetry, zero API keys required for `analyze`.
 */

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parseComposition, buildSoundtrackBundle, WONDERCRAFT_MCP_URL } from "../src/index.mjs";

function printHelp() {
  console.log(`@wondercraft/soundtrack-skill (v0.1.0)
Offline soundtrack cue-sheet, W3C pronunciation lexicon, captions, and Wondercraft MCP adapter
for Remotion (.tsx/.jsx) and HyperFrames (.html) compositions.

Usage:
  wondercraft-soundtrack analyze <composition-file> [--out <dir>] [--fps <num>] [--framework remotion|hyperframes] [--json]
  wondercraft-soundtrack --help

Options:
  --out <dir>         Write sound-cue-sheet.json, pronunciation.pls, captions.srt/vtt,
                      SoundtrackTrack.tsx (or soundtrack-snippet.html), and mcp-render-plan.json
  --fps <num>         Override frame rate (default: auto-detected or 30)
  --framework <name>  Force parser: remotion or hyperframes
  --json              Print cue-sheet JSON summary to stdout
  --help              Show this help text

Connect Wondercraft MCP to render music, SFX, and video B-roll:
  claude mcp add --transport http wondercraft ${WONDERCRAFT_MCP_URL}
`);
}

function parseArgs(argv) {
  const args = { command: null, input: null, out: null, fps: null, framework: null, json: false, help: false };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      args.help = true;
    } else if (a === "--json") {
      args.json = true;
    } else if (a === "--out" && argv[i + 1]) {
      args.out = argv[++i];
    } else if (a === "--fps" && argv[i + 1]) {
      args.fps = Number(argv[++i]);
    } else if (a === "--framework" && argv[i + 1]) {
      args.framework = argv[++i];
    } else if (!a.startsWith("-")) {
      positional.push(a);
    }
  }
  if (positional.length >= 1) {
    if (positional[0] === "analyze") {
      args.command = "analyze";
      args.input = positional[1] || null;
    } else {
      args.command = "analyze";
      args.input = positional[0];
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.input) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const inputPath = path.resolve(args.input);
  const sourceText = await fs.readFile(inputPath, "utf8");
  const composition = parseComposition(sourceText, inputPath, {
    fps: args.fps || undefined,
    framework: args.framework || undefined,
  });
  const bundle = buildSoundtrackBundle(composition);

  if (args.out) {
    const outDir = path.resolve(args.out);
    await fs.mkdir(outDir, { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(outDir, "sound-cue-sheet.json"), `${JSON.stringify(bundle.cueSheet, null, 2)}\n`, "utf8"),
      fs.writeFile(path.join(outDir, "pronunciation.pls"), bundle.plsXml, "utf8"),
      fs.writeFile(path.join(outDir, "captions.srt"), bundle.captions.srt, "utf8"),
      fs.writeFile(path.join(outDir, "captions.vtt"), bundle.captions.vtt, "utf8"),
      fs.writeFile(path.join(outDir, bundle.integrationCode.filename), bundle.integrationCode.content, "utf8"),
      fs.writeFile(path.join(outDir, "mcp-render-plan.json"), `${JSON.stringify(bundle.mcpRenderPlan, null, 2)}\n`, "utf8"),
    ]);
  }

  if (args.json) {
    console.log(JSON.stringify(bundle.cueSheet, null, 2));
    return;
  }

  console.log(`Wondercraft Soundtrack Analysis — ${composition.composition_id} (${composition.framework})`);
  console.log(`  Canvas: ${composition.width}x${composition.height} (${composition.aspect_ratio}) @ ${composition.fps} fps · ${composition.total_duration_sec}s`);
  console.log(`  Scenes: ${composition.scenes.length} · Voiceover tracks: ${bundle.cueSheet.voiceover_tracks.length} · SFX cues: ${bundle.cueSheet.sfx_cues.length} · Pronunciation terms: ${bundle.pronunciationEntries.length}`);
  if (bundle.cueSheet.pacing_warnings.length > 0) {
    console.log(`  Pacing warnings (${bundle.cueSheet.pacing_warnings.length}):`);
    for (const w of bundle.cueSheet.pacing_warnings) {
      console.log(`    - [${w.scene_id}] ${w.message}`);
    }
  } else {
    console.log("  Pacing check: PASS (all scenes <= 2.6 words/sec)");
  }
  if (args.out) {
    console.log(`  Wrote 6 files to ${path.resolve(args.out)}/ (sound-cue-sheet.json, pronunciation.pls, captions.srt, captions.vtt, ${bundle.integrationCode.filename}, mcp-render-plan.json)`);
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
