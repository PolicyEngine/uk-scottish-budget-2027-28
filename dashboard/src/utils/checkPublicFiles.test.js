import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFolder } from "../../scripts/check-public-files.mjs";

// The cases scripts/check_public_data.py also runs on, so the two guards
// keep the same rules. Paths are from the dashboard folder, where the tests run.
const fixture = resolve(process.cwd(), "../tests/fixtures/public_data_cases.json");
const { cases } = JSON.parse(readFileSync(fixture, "utf8"));

describe("public files guard", () => {
  for (const c of cases) {
    it(`agrees with the Python guard: ${c.name}`, () => {
      const dir = mkdtempSync(join(tmpdir(), "public-guard-"));
      try {
        writeFileSync(join(dir, c.file), typeof c.content === "string" ? c.content : JSON.stringify(c.content));
        const problems = checkFolder(dir, c.floors);
        expect(problems).toHaveLength(c.problems.length);
        for (const piece of c.problems) expect(problems.filter((p) => p.includes(piece))).toHaveLength(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  it("passes the committed public files", () => {
    expect(checkFolder(resolve(process.cwd(), "public/data"))).toEqual([]);
  });
});
