import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { INDEXNOW_KEY, changedUrls, indexNowPayload, sitemapEntries } from "./submit-indexnow.mjs";

function sitemap(entries) {
  const urls = entries.map(
    ([loc, lastmod]) =>
      `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>monthly</changefreq>\n  </url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset>\n${urls.join("\n")}\n</urlset>\n`;
}

describe("submit-indexnow", () => {
  it("serves the key from the public folder so engines can verify it", async () => {
    const file = await readFile(`apps/site/public/${INDEXNOW_KEY}.txt`, "utf8");
    expect(file.trim()).toBe(INDEXNOW_KEY);
  });

  it("reads each sitemap URL with its lastmod", () => {
    expect(
      sitemapEntries(
        sitemap([
          ["https://zoption.site", "2026-12-07"],
          ["https://zoption.site/pricing", "2026-11-21"],
        ]),
      ),
    ).toEqual(
      new Map([
        ["https://zoption.site", "2026-12-07"],
        ["https://zoption.site/pricing", "2026-11-21"],
      ]),
    );
  });

  it("submits nothing when no page changed", () => {
    const xml = sitemap([
      ["https://zoption.site", "2026-12-07"],
      ["https://zoption.site/pricing", "2026-11-21"],
    ]);
    expect(changedUrls(xml, xml)).toEqual([]);
  });

  it("submits only new pages and pages whose lastmod changed", () => {
    const before = sitemap([
      ["https://zoption.site", "2026-12-07"],
      ["https://zoption.site/pricing", "2026-11-21"],
      ["https://zoption.site/faq", "2026-12-03"],
    ]);
    const after = sitemap([
      ["https://zoption.site", "2026-12-07"],
      ["https://zoption.site/pricing", "2026-12-14"],
      ["https://zoption.site/tools/new-calculator", "2026-12-14"],
    ]);
    expect(changedUrls(before, after)).toEqual([
      "https://zoption.site/pricing",
      "https://zoption.site/tools/new-calculator",
    ]);
  });

  it("builds the payload from the changed URLs", () => {
    expect(indexNowPayload(["https://zoption.site/pricing"])).toEqual({
      host: "zoption.site",
      key: INDEXNOW_KEY,
      keyLocation: `https://zoption.site/${INDEXNOW_KEY}.txt`,
      urlList: ["https://zoption.site/pricing"],
    });
  });
});
