/**
 * Tells Bing and other IndexNow engines which public URLs changed in a release. IndexNow is for
 * changed pages only: resubmitting unchanged URLs on every deploy teaches engines to ignore the
 * pings. So `Production Release` runs this twice:
 *
 *   node scripts/submit-indexnow.mjs snapshot <file>   before the site deploy: saves the live sitemap
 *   node scripts/submit-indexnow.mjs submit <file>     after it: submits URLs that are new or whose
 *                                                      <lastmod> changed since the snapshot
 *
 * `<lastmod>` is each page's declared content date (siteMetadata.ts), kept honest by
 * apps/site/tests/content-freshness.test.ts, so a changed date means changed copy. With no snapshot,
 * nothing is submitted: a missed ping only delays a recrawl, while a blind resubmit is the problem
 * this script exists to avoid. The key is public by design: IndexNow verifies it by fetching
 * `apps/site/public/<key>.txt` from the host.
 */
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const INDEXNOW_KEY = "f5c64240721195163af5a0371f83e9dc";
export const SITE_ORIGIN = "https://zoption.site";
const ENDPOINT = "https://api.indexnow.org/indexnow";

/** Sitemap URL to its `<lastmod>` ("" when the entry has none). */
export function sitemapEntries(xml) {
  const entries = new Map();
  for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = body.match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim();
    if (!loc) continue;
    entries.set(loc, body.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]?.trim() ?? "");
  }
  return entries;
}

/** URLs in `after` that `before` lacks or lists with another `<lastmod>`, in sitemap order. */
export function changedUrls(beforeXml, afterXml) {
  const before = sitemapEntries(beforeXml);
  return [...sitemapEntries(afterXml)]
    .filter(([url, lastmod]) => before.get(url) !== lastmod)
    .map(([url]) => url);
}

export function indexNowPayload(urls) {
  return {
    host: new URL(SITE_ORIGIN).host,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`,
    urlList: urls,
  };
}

async function liveSitemap() {
  const response = await fetch(`${SITE_ORIGIN}/sitemap.xml`);
  if (!response.ok) throw new Error(`sitemap.xml returned ${response.status}.`);
  const xml = await response.text();
  if (sitemapEntries(xml).size === 0) throw new Error("sitemap.xml lists no URLs.");
  return xml;
}

async function snapshot(file) {
  await writeFile(file, await liveSitemap());
  console.log(`Saved the live sitemap to ${file}.`);
}

async function submit(file) {
  let before;
  try {
    before = await readFile(file, "utf8");
  } catch {
    console.log(`No sitemap snapshot at ${file}, so no URLs are submitted.`);
    return;
  }

  const urls = changedUrls(before, await liveSitemap());
  if (urls.length === 0) {
    console.log("No public page changed in this release, so no URLs are submitted.");
    return;
  }

  const keyFile = await fetch(`${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`);
  if ((await keyFile.text()).trim() !== INDEXNOW_KEY) {
    throw new Error("The IndexNow key file is not served from the site.");
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(indexNowPayload(urls)),
  });
  // 200 accepted, 202 accepted pending key validation.
  if (response.status !== 200 && response.status !== 202) {
    throw new Error(`IndexNow returned ${response.status}: ${await response.text()}`);
  }
  console.log(`IndexNow accepted ${urls.length} changed URLs (${response.status}):`);
  for (const url of urls) console.log(`  ${url}`);
}

async function main([command, file]) {
  if (!file || (command !== "snapshot" && command !== "submit")) {
    throw new Error("Usage: submit-indexnow.mjs <snapshot|submit> <file>");
  }
  await (command === "snapshot" ? snapshot(file) : submit(file));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await main(process.argv.slice(2));
