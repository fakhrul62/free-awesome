/*
 * Checks that the site is safe to publish. Runs on every push through GitHub Actions.
 *
 *   node --test scripts/check.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { findProblem, listIcons, loadScript, packManifest, readIcons, readText, stampIndex } from "./lib.mjs";

const IconSearch = loadScript("search.js");
const makeZip = loadScript("zip.js");
const packed = JSON.parse(readText("icon-manifest.js").replace(/^window\.ICON_DATA = |;\n$/g, ""));
const icons = IconSearch.decode(packed);
const names = (query, count = 10) => IconSearch.search(icons, query).items.slice(0, count).map((icon) => icon.name.toLowerCase());

test("scripts have no syntax errors", () => {
  for (const file of ["app.js", "svg.js", "search.js", "zip.js", "theme.js"]) {
    execFileSync(process.execPath, ["--check", file], { cwd: new URL("../", import.meta.url) });
  }
});

test("icon list matches the icon files, with no broken or scripted icons", async () => {
  const files = listIcons();
  const { byStyle } = packManifest(files, await readIcons(files));
  assert.ok(IconSearch.encode(byStyle) === packed, "icon-manifest.js is out of date. Run: node scripts/build.mjs");
  const paths = new Set(files.map((file) => file.path));
  const missing = icons.filter((icon) => !paths.has(`freeawesome/${icon.style}/${icon.name}.svg`));
  assert.deepEqual(missing, []);
});

test("index.html points at the current version of every file", () => {
  assert.ok(stampIndex() === readText("index.html"), "File hashes are out of date. Run: node scripts/build.mjs");
});

test("index.html has everything the app looks up, and nothing the security policy blocks", () => {
  const html = readText("index.html");
  for (const [, id] of readText("app.js").matchAll(/\$\("#([\w-]+)"\)/g)) {
    assert.ok(html.includes(`id="${id}"`), `index.html has no #${id}`);
  }
  assert.doesNotMatch(html, /\sstyle=|\son[a-z]+=|<script>|<style/i);
});

test("unsafe and damaged icons are detected", () => {
  const svg = (body, attributes = "") => `<svg xmlns="http://www.w3.org/2000/svg"${attributes}>${body}</svg>`;
  assert.equal(findProblem(`\uFEFF<?xml version="1.0"?>\n<!-- hi -->${svg('<g a="1"><path d="M0 0"/></g>')}\n`), null);
  assert.equal(findProblem(""), "empty file");
  assert.equal(findProblem(svg("").replace("</svg>", "<g/>")), "file is cut off");
  assert.equal(findProblem(`${svg("")}/svg>`), "text outside the drawing");
  assert.equal(findProblem(svg("<script>x</script>")), "contains a script");
  assert.equal(findProblem(svg("", ' onload="x()"')), "contains a script");
  assert.match(findProblem(svg("<g>")), /unexpected/);
  assert.match(findProblem(svg("<i:ref/>")), /undeclared prefix/);
  assert.match(findProblem(svg('<g fill="a" fill="b"/>')), /repeated attribute/);
  assert.match(findProblem(svg("<g style=\"font:\"A'\"/>")), /broken markup/);
  assert.equal(findProblem(svg("<use/>")), "<use> lost its link");
  assert.equal(findProblem(svg('<use href="#a"/>')), null);
  assert.equal(findProblem("<svg></svg>"), "missing xmlns");
});

test("packed list survives a round trip", () => {
  const sample = { line: ["5-a", "6-b", "90-c-d", "0", "10mp", "007-x", "2-back"], solid: ["1-a", "z"] };
  const decoded = IconSearch.decode(IconSearch.encode(sample));
  assert.deepEqual(decoded.map(({ style, name }) => `${style}/${name}`), Object.entries(sample).flatMap(([style, list]) => list.map((name) => `${style}/${name}`)));
});

test("search ranks whole words first and ignores word order", () => {
  assert.match(names("heart", 1)[0], /^\d+-heart$/);
  assert.ok(names("car").every((name) => /\bcar\b/.test(name)));
  const count = (query) => IconSearch.search(icons, query).items.length;
  assert.equal(count("shopping cart"), count("cart shopping"));
  assert.ok(count("garbage") > 400, "synonyms");
  assert.ok(count("hearts") > 400, "plurals");
  assert.equal(count("qqqqzzzz"), 0);
  assert.equal(IconSearch.search(icons, "").items.length, icons.length);
});

test("typos get a suggestion, real words do not", () => {
  const vocabulary = IconSearch.buildVocabulary(icons);
  assert.equal(IconSearch.suggest("hart", vocabulary), "heart");
  assert.equal(IconSearch.suggest("calandar", vocabulary), "calendar");
  assert.equal(IconSearch.suggest("shoping cart", vocabulary), "shopping cart");
  assert.equal(IconSearch.suggest("heart", vocabulary), null);
});

test("names are readable", () => {
  assert.equal(IconSearch.prettyName("307803-Farmer-s-market-farmer&#039;s"), "Farmer s market farmer's");
  assert.equal(IconSearch.prettyName("325914-Fever-(1)"), "Fever");
  assert.equal(IconSearch.prettyName("360-degrees"), "360 degrees");
  assert.equal(IconSearch.prettyName("500"), "500");
});

test("search stays fast", () => {
  // Best of three, so a busy computer does not fail the check
  const times = [1, 2, 3].map(() => {
    const start = performance.now();
    IconSearch.search(icons, "shopping cart");
    return performance.now() - start;
  });
  assert.ok(Math.min(...times) < 400, `took ${Math.round(Math.min(...times))} ms`);
});

test("zip files are valid", () => {
  const zip = Buffer.from(makeZip([{ name: "a.svg", text: "<svg/>" }, { name: "é.svg", text: "ü" }]));
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt32LE(14), crc32("<svg/>"));
  const end = zip.length - 22;
  assert.equal(zip.readUInt16LE(end + 10), 2);
  assert.equal(zip.readUInt32LE(zip.readUInt32LE(end + 16)), 0x02014b50);
});
