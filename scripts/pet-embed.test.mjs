import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  OUTPUT_HTML,
  OUTPUT_MANIFEST,
  REPO_ROOT,
  checkPetEmbed,
  describeInputs,
  inlinePage,
} from "./pet-embed.mjs";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

describe("pet-embed", () => {
  const roots = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function fixture() {
    const root = mkdtempSync(join(tmpdir(), "pet-embed-"));
    roots.push(root);
    const write = (path, text) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    write("src/scene.ts", "export const scene = 1;\n");
    write(OUTPUT_HTML, "<html></html>");
    write(
      OUTPUT_MANIFEST,
      JSON.stringify({
        output: { path: OUTPUT_HTML, sha256: sha256("<html></html>") },
        files: { "src/scene.ts": sha256("export const scene = 1;\n") },
        packages: { three: "0.170.0" },
      }),
    );
    return { root, write };
  }

  it("keeps the committed page in step with the scene, its shared imports, and three.js", () => {
    // Fails when anything the bundle was built from changed: run
    // `pnpm --filter @zoption/web build:pet-embed` and commit the result.
    expect(checkPetEmbed()).toEqual([]);
  });

  it("ships one page that loads nothing from the network", () => {
    const html = readFileSync(join(REPO_ROOT, OUTPUT_HTML), "utf8");
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toMatch(/<link[^>]+href=/);
    expect(html.match(/<script/g)).toHaveLength(1);
  });

  it("accepts a current fixture and names each stale input", () => {
    const { root, write } = fixture();
    const versionOf = () => "0.170.0";
    expect(checkPetEmbed({ root, versionOf })).toEqual([]);

    write("src/scene.ts", "export const scene = 2;\n");
    write(OUTPUT_HTML, "<html>edited</html>");
    expect(checkPetEmbed({ root, versionOf: () => "0.171.0" })).toEqual([
      `${OUTPUT_HTML} was changed by hand.`,
      "src/scene.ts changed.",
      "three is 0.171.0, not 0.170.0.",
    ]);
    rmSync(join(root, "src/scene.ts"));
    expect(checkPetEmbed({ root, versionOf })).toContain("src/scene.ts no longer exists.");
  });

  it("reports a missing manifest", () => {
    const root = mkdtempSync(join(tmpdir(), "pet-embed-"));
    roots.push(root);
    expect(checkPetEmbed({ root })).toEqual([`${OUTPUT_MANIFEST} is missing.`]);
  });

  it("inlines the script under a CSP that pins its hash and escapes a closing tag", () => {
    const html = inlinePage(
      '<head>\n<meta charset="UTF-8" />\n<script type="module" crossorigin src="/assets/a.js"></script>\n</head><body></body>',
      'const tag = "</script>";',
    );
    const code = 'const tag = "<\\/script>";';
    const hash = createHash("sha256").update(code).digest("base64");
    expect(html).toContain(`script-src 'sha256-${hash}'`);
    expect(html).toContain(`<script type="module">${code}</script>`);
    expect(html).not.toContain("/assets/a.js");
    expect(() => inlinePage("<body></body>", "x")).toThrow(/no entry script/);
  });

  it("records workspace modules by hash, packages by version, and skips virtual ones", () => {
    const three = join(REPO_ROOT, "apps/web/node_modules/three/build/three.module.js");
    const scene = join(REPO_ROOT, "apps/web/src/components/pet/pet3d/mountPetScene.ts");
    const inputs = describeInputs(["\0vite/preload-helper", three, `${scene}?used`]);
    expect(inputs.packages).toEqual({ three: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
    expect(inputs.files["apps/web/src/components/pet/pet3d/mountPetScene.ts"]).toBe(
      sha256(readFileSync(scene)),
    );
    expect(Object.keys(inputs.files)).toEqual(
      expect.arrayContaining(["scripts/pet-embed.mjs", "apps/web/pet-embed.html"]),
    );
  });
});
