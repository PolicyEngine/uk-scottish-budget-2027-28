// @vitest-environment node
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// The guard must read NEXT_PUBLIC_RELEASE as `next build` does: from the
// shell, else from the env files Next loads for a production build. The
// command is package.json's own, run in a copy of the dashboard's guard and
// public files, so a runtime that loads .env first (Bun without
// --no-env-file) fails here.
const dashboard = process.cwd();
const scripts = JSON.parse(readFileSync(resolve(dashboard, "package.json"), "utf8")).scripts;
const guard = scripts["check-public"];

let dir;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** Runs the guard in a fresh copy with these env files; the shell sets no flag. */
function runGuard(envFiles) {
  dir = mkdtempSync(join(tmpdir(), "guard-env-"));
  mkdirSync(join(dir, "scripts"));
  cpSync(resolve(dashboard, "scripts/check-public-files.mjs"), join(dir, "scripts/check-public-files.mjs"));
  cpSync(resolve(dashboard, "src/lib"), join(dir, "src/lib"), { recursive: true });
  // The pre-release files (placeholder results, a forecast pending), from the frozen template copies in
  // src/test/: the committed public files are the final ones from the day on, which a released build accepts
  mkdirSync(join(dir, "public/data"), { recursive: true });
  cpSync(resolve(dashboard, "src/test/templateResults.json"), join(dir, "public/data/results.json"));
  cpSync(resolve(dashboard, "src/test/templateForecasts.json"), join(dir, "public/data/sfc_forecasts.json"));
  symlinkSync(resolve(dashboard, "node_modules"), join(dir, "node_modules"), "dir");
  for (const [name, text] of Object.entries(envFiles)) writeFileSync(join(dir, name), text);
  const env = { ...process.env };
  delete env.NEXT_PUBLIC_RELEASE;
  // As `next build` runs: Vitest's NODE_ENV=test would make Next read .env.test
  delete env.NODE_ENV;
  return spawnSync("sh", ["-c", guard], { cwd: dir, env, encoding: "utf8", timeout: 30000 });
}

describe("the guard reads the release flag as next build does", () => {
  it("runs before next build, with package.json's command", () => {
    expect(scripts.build.startsWith(`${guard} && `)).toBe(true);
  });

  it("refuses the pre-release files when .env.production releases over .env", () => {
    const run = runGuard({ ".env": "NEXT_PUBLIC_RELEASE=0\n", ".env.production": "NEXT_PUBLIC_RELEASE=1\n" });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/a released build needs the final results/);
  });

  it("passes them when only .env sets the flag, at 0", () => {
    const run = runGuard({ ".env": "NEXT_PUBLIC_RELEASE=0\n" });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/^0 problem\(s\) in public\/data/m);
  });
});
