#!/usr/bin/env node
// Checks that a soundtrack fits a Remotion or HyperFrames video, then writes the code and captions for it.
// Works on local files only: no network, no other programs, no API keys.
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { BuildError, buildFiles, writeFiles } from "./build.mjs";
import { checkPlan, formatReport } from "./check.mjs";
import { loadPlan, PlanError } from "./plan.mjs";

const HELP = `wondercraft-soundtrack 0.2.0

  check <soundtrack.json> [--json]
      Measure the audio files and report anything that is cut off or overlaps.
  build <soundtrack.json> --out <dir> [--force] [--json]
      Run check, then write the mount code and captions.
      --force replaces files this tool did not make.

Exit codes: 0 no errors, 1 errors in the soundtrack or build, 2 bad plan or wrong command.`;

function usage(message) {
  console.error(`${message}\n\n${HELP}`);
  return 2;
}

function main(argv) {
  let args;
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: { out: { type: "string" }, force: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  } catch (err) {
    return usage(err.message);
  }
  const { values, positionals: [command, planPath, ...extra] } = args;
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (command !== "check" && command !== "build") return usage(command ? `Unknown command: ${command}` : "Say check or build.");
  if (!planPath || extra.length) return usage(`Give one plan file, for example: ${command} soundtrack.json`);
  if (command === "build" && !values.out) return usage("build needs --out <dir>.");
  if (command === "check" && (values.out || values.force)) return usage("--out and --force only work with build.");

  let report = null;
  const finish = (code, text, extraJson = {}) => {
    if (values.json) console.log(JSON.stringify({ ...report, ...extraJson }, null, 2));
    else if (code) console.error(text);
    else console.log(text);
    return code;
  };
  try {
    const plan = loadPlan(planPath);
    report = checkPlan(plan);
    if (!values.json) console.log(formatReport(report));
    if (command === "check") {
      if (values.json) finish(0);
      return report.errors ? 1 : 0;
    }
    if (report.errors) return finish(1, "\nNothing was built. Fix the errors above first.", { built: [] });
    if (report.missing.length) return finish(1, `\nERROR  Nothing was built. Missing in ${plan.audioDir}: ${report.missing.map((m) => m.file).join(", ")}.`, { built: [], buildError: "missing audio files" });
    const files = buildFiles(plan, report);
    writeFiles(files, path.resolve(values.out), values.force);
    const built = Object.keys(files).map((name) => path.join(values.out, name));
    return finish(0, `\nWrote:\n${built.map((f) => `  ${f}`).join("\n")}${files["captions.srt"] ? "" : "\nNo captions: the plan has no voice text."}`, { built });
  } catch (err) {
    if (err instanceof PlanError) return finish(2, `The plan needs fixing:\n${err.problems.map((p) => `  ${p}`).join("\n")}`, { status: "bad-plan", planErrors: err.problems });
    if (err instanceof BuildError || err.code) return finish(1, `\nERROR  ${err.message}`, { built: [], buildError: err.message });
    throw err;
  }
}

process.exitCode = main(process.argv.slice(2));
