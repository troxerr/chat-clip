"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const site = path.join(__dirname, "..", "site");
const read = (url) => fs.readFileSync(path.join(site, url, "index.html"), "utf8");
const toolLinks = (html) => {
  const list = html.match(/<div class="footer-tools"[\s\S]*?<\/div>/);
  return list ? [...list[0].matchAll(/<a href="([^"]+)"( aria-current="page")?>/g)].map((m) => ({ url: m[1], current: Boolean(m[2]) })) : [];
};

test("every page in the footer tool list exists, shows the same list and marks itself", () => {
  const urls = toolLinks(read("/vod-checker/")).map((link) => link.url);
  assert.equal(urls.length, 10);
  for (const url of urls) {
    const links = toolLinks(read(url));
    assert.deepEqual(links.map((link) => link.url), urls, url);
    // analytics.js puts its "Privacy settings" button in the first nav, which must stay the legal links.
    assert.match(read(url).match(/<footer>[\s\S]*?<nav aria-label="([^"]+)"/)[1], /^(Legal|Footer)$/);
    assert.deepEqual(links.filter((link) => link.current).map((link) => link.url), [url]);
  }
});

test("the homepage FAQ matches its structured data", () => {
  const html = read("/");
  const shown = [...html.matchAll(/<details><summary>([^<]+)<\/summary><p>([^<]+)<\/p><\/details>/g)].map((m) => [m[1], m[2]]);
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1])).find((data) => data["@type"] === "FAQPage");
  assert.ok(shown.length > 0);
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
});
