// Run only in the extracted standalone project, after npm ci.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

process.chdir(import.meta.dirname);
if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Use Node 24 or newer");
if (!existsSync("node_modules/.bin/upwind")) throw Error("Run npm ci first");
const cases = {
  small:          ["pass"],
  shared:         ["base",   /About ([\d.]+) MiB is in every Worker/, 100.5],
  isolated:       ["pass"],
  heavy:          ["routes", /([\d.]+) MiB, which 104 routes share/, 112.5],
  full:           ["routes", /About ([\d.]+) MiB is in every Worker/, 51.8],
  "full-single":  ["single", /server bundle is ([\d.]+) MiB/, 419.6],
  "cluster-single": ["single", /server bundle is ([\d.]+) MiB/, 285.4],
};
const args = process.argv.slice(2);
const chosen = args.length ? args : ["small", "shared", "isolated"];
if (chosen.some(name => !Object.hasOwn(cases, name))) {
  throw Error("Choose one or more of " + Object.keys(cases).join(", "));
}
const env = {
  ...process.env, NEXT_TELEMETRY_DISABLED: "1", UPWIND_TELEMETRY_DISABLED: "1",
  WRANGLER_SEND_METRICS: "false", CI: "1", RAYON_NUM_THREADS: "4",
  NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=8300",
};
function run(command, params) {
  const result = spawnSync(command, params, {
    env, encoding: "utf8", maxBuffer: 24 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.signal) throw Error(command + " stopped by " + result.signal);
  return { status: result.status, log: result.stdout + "\n" + result.stderr };
}
function classify({ status, log }) {
  if (!status && /Your Workers build is ready/.test(log)) return "pass";
  if (status !== 1 || !log.includes("AuditError:") || !log.includes("64.0 MiB limit")) return "unexpected";
  if (log.includes("no split of the routes")) return "base";
  if (log.includes("do not fit in a Worker")) return "routes";
  if (log.includes("functions.split is false")) return "single";
  return "unexpected";
}
for (const name of chosen) {
  console.log("\nBuilding", name);
  const [profile, mode] = name.split("-");
  const generated = run(process.execPath, ["generate.mjs", profile, ...(mode ? ["--single"] : [])]);
  if (generated.status !== 0) throw Error(generated.log);
  const result = run("npm", ["run", "build"]);
  const [expected, pattern, target] = cases[name];
  const actual = classify(result);
  console.log(result.log.split("\n").filter(s =>
    /AuditError:|^About |is the instrumentation hook|routes share|app Functions instead|^  app[-\d]*:|Workers build is ready|^The whole build/.test(s)
  ).map(line => line.split("; its largest modules")[0]).join("\n"));
  const shapeOk = (name !== "full" || (/230 of the 749 routes/.test(result.log) &&
    ["112.5", "109.2", "101.2"].every(size => result.log.includes(size + " MiB, which ")))) &&
    (name !== "shared" || /78\.3 MiB is the instrumentation hook/.test(result.log)) &&
    (name !== "isolated" || /split across \d+ app Functions/.test(result.log));
  if (actual !== expected || !shapeOk) {
    console.error("Expected", expected, "observed", actual, "exit", result.status);
    console.error(result.log.slice(-1800));
    process.exitCode = 1;
    break;
  }
  if (pattern) {
    const measured = Number(result.log.match(pattern)?.[1]);
    if (!Number.isFinite(measured) || Math.abs(measured - target) > 0.5) {
      console.error("Size drift: expected", target, "MiB ± 0.5, got", measured);
      process.exitCode = 1;
    }
  }
  console.log("Observed expected build outcome:", actual);
}
