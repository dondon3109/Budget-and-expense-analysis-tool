import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("./bugfix-scrub.mjs", import.meta.url));

function scrub(patch, body = "Fixed the save button.\n") {
  const dir = mkdtempSync(join(tmpdir(), "bugfix-scrub-"));
  writeFileSync(join(dir, "fix.patch"), patch);
  writeFileSync(join(dir, "pr-body.md"), body);
  return spawnSync(process.execPath, [script, join(dir, "fix.patch"), join(dir, "pr-body.md")], {
    encoding: "utf8",
  });
}

const patch = (path, added) =>
  [
    `diff --git a/${path} b/${path}`,
    "index 1111111..2222222 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    "-const label = 'Save';",
    `+${added}`,
    "",
  ].join("\n");

describe("bugfix-scrub", () => {
  it("passes a draft with only reserved addresses", () => {
    const result = scrub(patch("apps/web/src/save.ts", "const email = 'person@example.com';"));
    expect(result.status).toBe(0);
  });

  it("fails an added line that carries a real address without echoing it", () => {
    const result = scrub(patch("apps/web/src/save.ts", "const email = 'someone@gmail.com';"));
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain("someone@gmail.com");
  });

  it("fails a path that carries an identifier", () => {
    const result = scrub(patch("apps/web/src/someone@gmail.com.ts", "const label = 'Saved';"));
    expect(result.status).toBe(1);
  });

  it("refuses a binary hunk, which it cannot read", () => {
    const binary = [
      "diff --git a/logo.png b/logo.png",
      "new file mode 100644",
      "index 0000000..3333333",
      "GIT binary patch",
      "literal 4",
      "LcmZQzWMT#Y01f~L",
      "",
    ].join("\n");
    const result = scrub(binary);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("binary");
  });
});
