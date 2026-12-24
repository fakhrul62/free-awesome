/*
 * Rebuilds icon-manifest.js from the icons in git and stamps index.html with file hashes.
 *
 *   git add freeawesome      (new icons must be staged first)
 *   node scripts/build.mjs
 *
 * Reads icons from git instead of the disk because opening 250,000 files is very slow.
 */
import { writeFileSync } from "node:fs";
import { listIcons, loadScript, packManifest, readIcons, root, stampIndex } from "./lib.mjs";

const { encode } = loadScript("search.js");
const icons = listIcons();
const problems = await readIcons(icons);
const { byStyle, skipped } = packManifest(icons, problems);

writeFileSync(new URL("icon-manifest.js", root), `window.ICON_DATA = ${JSON.stringify(encode(byStyle))};\n`);
writeFileSync(new URL("index.html", root), stampIndex(icons));

const total = Object.values(byStyle).reduce((sum, names) => sum + names.length, 0);
console.log(`Listed ${total.toLocaleString("en")} icons. Left out ${skipped.duplicates.toLocaleString("en")} duplicates.`);
if (skipped.broken.length) console.log(`Left out ${skipped.broken.length} damaged icons:`);
for (const [path, reason] of skipped.broken) console.log(`  ${path}: ${reason}`);
