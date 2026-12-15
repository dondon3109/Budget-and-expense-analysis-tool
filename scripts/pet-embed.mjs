// Builds and checks the phone app's offline 3D pet page: the web's three.js pet scene
// (apps/web/src/components/pet/pet3d/) bundled from apps/web/pet-embed.html into ONE
// self-contained HTML file with its script inlined and no network access, which the mobile app
// loads into a WebView (apps/mobile/src/features/pet/PetFigure3D.tsx, docs/pet.md).
//
//   pnpm --filter @zoption/web build:pet-embed   # node scripts/pet-embed.mjs build
//   node scripts/pet-embed.mjs check             # also run by pet-embed.test.mjs in pnpm verify
//
// The build also writes a manifest of every module the bundle contains (a hash of each workspace
// file, the version of each package) and of the output itself. `check` re-hashes those inputs,
// so a change to the scene, its shared imports, three.js, or a hand edit of the output fails
// until the page is rebuilt, without running the bundler.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB_DIR = join(REPO_ROOT, "apps/web");
const ENTRY_HTML = "pet-embed.html";
export const OUTPUT_HTML = "apps/mobile/assets/pet3d/pet3d.html";
export const OUTPUT_MANIFEST = "apps/mobile/assets/pet3d/pet3d.manifest.json";
// Files that shape the output without being bundled modules.
const BUILD_INPUTS = ["scripts/pet-embed.mjs", `apps/web/${ENTRY_HTML}`];

const sha256 = (content) => createHash("sha256").update(content).digest("hex");

const toPosix = (path) => path.split(sep).join("/");

/** The package (name and version) that owns `file` inside node_modules, or null. */
function owningPackage(file) {
  let dir = dirname(file);
  while (dir.includes(`${sep}node_modules${sep}`)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      const { name, version } = JSON.parse(readFileSync(manifest, "utf8"));
      if (name && version) return { name, version };
    }
    dir = dirname(dir);
  }
  return null;
}

/**
 * One manifest entry per bundled module: a workspace file by repo path and content hash, a
 * dependency by package name and version (its files never change within a version). Virtual
 * modules the bundler makes up are left out.
 */
export function describeInputs(moduleIds, root = REPO_ROOT) {
  const files = new Map();
  const packages = new Map();
  for (const id of moduleIds) {
    const file = id.split("?")[0];
    if (!file || file.startsWith("\0") || !existsSync(file)) continue;
    const owner = file.includes(`${sep}node_modules${sep}`) ? owningPackage(file) : null;
    if (owner) packages.set(owner.name, owner.version);
    else files.set(toPosix(relative(root, file)), sha256(readFileSync(file)));
  }
  for (const path of BUILD_INPUTS) files.set(path, sha256(readFileSync(join(root, path))));
  const sorted = (map) => Object.fromEntries([...map].sort(([a], [b]) => a.localeCompare(b)));
  return { files: sorted(files), packages: sorted(packages) };
}

/**
 * Inlines the entry script into the HTML and pins it with a Content Security Policy: nothing
 * loads from anywhere (no network, no frames, no forms), and only this exact script runs.
 */
export function inlinePage(html, script) {
  // `</script` inside the code would end the element early; `<\/script` means the same in JS.
  const code = script.replaceAll("</script", "<\\/script");
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${createHash("sha256").update(code).digest("base64")}'`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const scriptTag = /<script type="module"[^>]*><\/script>/;
  if (!scriptTag.test(html)) throw new Error("pet-embed: the built page has no entry script tag.");
  return html
    .replace(scriptTag, () => "")
    .replace(
      '<meta charset="UTF-8" />',
      () =>
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
    )
    .replace("</body>", () => `<script type="module">${code}</script>\n  </body>`);
}

/** Bundles the page with Vite (from apps/web, where three.js lives) and writes it and its manifest. */
export async function buildPetEmbed() {
  const require = createRequire(join(WEB_DIR, "package.json"));
  const { build } = await import(pathToFileURL(require.resolve("vite")).href);
  const shared = join(REPO_ROOT, "packages/shared/src") + sep;
  const result = await build({
    configFile: false,
    root: WEB_DIR,
    mode: "production",
    logLevel: "warn",
    build: {
      write: false,
      modulePreload: false,
      sourcemap: false,
      reportCompressedSize: false,
      rolldownOptions: {
        input: join(WEB_DIR, ENTRY_HTML),
        output: { codeSplitting: false },
        // The shared barrel builds every zod schema at module scope; only its import of
        // zodJitless (the page's CSP forbids eval too) matters here, so drop the rest unused.
        treeshake: {
          moduleSideEffects: (id) =>
            !id.startsWith(shared) || id.endsWith("zodJitless.ts") || id === `${shared}index.ts`,
        },
      },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  const chunks = output.filter((item) => item.type === "chunk");
  const page = output.find((item) => item.type === "asset" && item.fileName === ENTRY_HTML);
  if (chunks.length !== 1 || !page)
    throw new Error(`pet-embed: expected one script and the page, got ${output.length} files.`);
  const [chunk] = chunks;
  const html = inlinePage(String(page.source), chunk.code);
  const manifest = {
    note: "Generated by `node scripts/pet-embed.mjs build`; do not edit.",
    output: { path: OUTPUT_HTML, bytes: Buffer.byteLength(html), sha256: sha256(html) },
    ...describeInputs(chunk.moduleIds),
  };
  mkdirSync(dirname(join(REPO_ROOT, OUTPUT_HTML)), { recursive: true });
  writeFileSync(join(REPO_ROOT, OUTPUT_HTML), html);
  writeFileSync(join(REPO_ROOT, OUTPUT_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** The installed version of `name` as the web app or the shared package resolves it, or null. */
function installedVersion(name) {
  for (const base of ["apps/web", "packages/shared", "."]) {
    const manifest = join(REPO_ROOT, base, "node_modules", name, "package.json");
    if (existsSync(manifest)) return JSON.parse(readFileSync(manifest, "utf8")).version ?? null;
  }
  return null;
}

/** Every way the committed page differs from its sources; empty when it is current. */
export function checkPetEmbed({ root = REPO_ROOT, versionOf = installedVersion } = {}) {
  const manifestPath = join(root, OUTPUT_MANIFEST);
  if (!existsSync(manifestPath)) return [`${OUTPUT_MANIFEST} is missing.`];
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const problems = [];
  const outputPath = join(root, manifest.output.path);
  if (!existsSync(outputPath)) problems.push(`${manifest.output.path} is missing.`);
  else if (sha256(readFileSync(outputPath)) !== manifest.output.sha256)
    problems.push(`${manifest.output.path} was changed by hand.`);
  for (const [path, hash] of Object.entries(manifest.files)) {
    const file = join(root, path);
    if (!existsSync(file)) problems.push(`${path} no longer exists.`);
    else if (sha256(readFileSync(file)) !== hash) problems.push(`${path} changed.`);
  }
  for (const [name, version] of Object.entries(manifest.packages)) {
    const installed = versionOf(name);
    if (installed !== version)
      problems.push(`${name} is ${installed ?? "missing"}, not ${version}.`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === "build") {
    const manifest = await buildPetEmbed();
    console.log(`pet-embed: wrote ${OUTPUT_HTML} (${manifest.output.bytes} bytes).`);
  } else if (command === "check") {
    const problems = checkPetEmbed();
    if (problems.length > 0) {
      console.error(
        `pet-embed: ${OUTPUT_HTML} is stale. Run \`pnpm --filter @zoption/web build:pet-embed\`.\n- ${problems.join("\n- ")}`,
      );
      process.exit(1);
    }
    console.log("pet-embed: the committed page matches its sources.");
  } else {
    console.error("Usage: node scripts/pet-embed.mjs build|check");
    process.exit(2);
  }
}
