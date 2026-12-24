import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

export const root = new URL("../", import.meta.url);
const cwd = fileURLToPath(root);

// Tab order on the site
export const STYLES = ["line", "solid", "duotone", "bold", "colored", "misc"];

export const loadScript = (name) => createRequire(import.meta.url)(`../${name}`);

// Line endings differ between Windows and Linux checkouts, so ignore them when hashing
export const readText = (name) => readFileSync(new URL(name, root), "utf8").replace(/\r\n/g, "\n");

export function listIcons() {
  return execFileSync("git", ["ls-files", "-s", "-z", "freeawesome"], { cwd, maxBuffer: 1e9 })
    .toString()
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [meta, path] = line.split("\t");
      const [, style, file] = path.split("/");
      return { hash: meta.split(" ")[1], path, style, name: file.replace(/\.svg$/, "") };
    });
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^[>]*(?:\[[\s\S]*?\])?\s*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|[^<]+/gy;

export const PAID = "needs a paid license";

// Browsers refuse to show an SVG file that is not strictly valid XML, so check what they check
export function findProblem(svg) {
  const text = svg.replace(/^\uFEFF/, "").trim();
  if (!text) return "empty file";
  if (/<script[\s>]|javascript:|<[^>]+\son[a-z]+\s*=/i.test(text)) return "contains a script";
  if (/commercial license/i.test(text)) return PAID;

  const open = [];
  const prefixes = new Set(["xml", "xmlns"]);
  let finished = false;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (!match) return `broken markup at character ${at}`;
    const [token, isClosing, tag, attributes, isEmpty] = match;
    if (!tag) {
      if (!open.length && !token.startsWith("<") && token.trim()) return "text outside the drawing";
      continue;
    }
    if (isClosing) {
      if (open.pop() !== tag) return `unexpected </${tag}>`;
      finished = !open.length;
      continue;
    }
    if (finished) return "more than one drawing";
    if (!open.length && tag !== "svg" && !tag.endsWith(":svg")) return "not an SVG";

    const names = [...attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"[^"]*"|'[^']*')/g)].map((attribute) => attribute[1]);
    if (new Set(names).size !== names.length) return `repeated attribute in <${tag}>`;
    names.filter((name) => name.startsWith("xmlns:")).forEach((name) => prefixes.add(name.slice(6)));
    const unknown = [tag, ...names].find((name) => name.includes(":") && !prefixes.has(name.split(":")[0]));
    if (/^(use|image)$/.test(tag) && !names.some((name) => /^(xlink:)?href$/.test(name))) return `<${tag}> lost its link`;
    if (unknown) return `undeclared prefix in "${unknown}"`;
    if (!open.length && !names.some((name) => name === "xmlns" || name.startsWith("xmlns:"))) return "missing xmlns";
    if (!isEmpty) open.push(tag);
    else finished = !open.length;
  }
  return open.length ? "file is cut off" : null;
}

// Returns a Map of hash -> problem, for icons that must not be listed.
// A git hash always means the same content, so icons that passed once are not read again.
export async function readIcons(icons) {
  const rules = createHash("sha256").update(`${TOKEN}${findProblem}`).digest("hex").slice(0, 10);
  const cache = new URL(`.cache/passed-${rules}.txt`, root);
  let passed = new Set();
  try {
    passed = new Set(readFileSync(cache, "utf8").split("\n"));
  } catch {
    // First run, or the rules changed: read everything
  }

  const hashes = [...new Set(icons.map((icon) => icon.hash))].filter((hash) => !passed.has(hash));
  const workers = Math.min(4, availableParallelism(), Math.ceil(hashes.length / 1000));
  const size = Math.ceil(hashes.length / workers);
  const results = await Promise.all(Array.from({ length: workers }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { hashes: hashes.slice(index * size, (index + 1) * size) } });
    worker.once("message", resolve);
    worker.once("error", reject);
  })));
  const problems = new Map(results.flat());

  mkdirSync(new URL(".cache/", root), { recursive: true });
  writeFileSync(cache, [...passed, ...hashes.filter((hash) => !problems.has(hash))].join("\n"));
  return problems;
}

function readBatch(hashes) {
  return new Promise((resolve, reject) => {
    const problems = [];
    const git = spawn("git", ["cat-file", "--batch", "--buffer"], { cwd, stdio: ["pipe", "pipe", "inherit"] });
    let pending = Buffer.alloc(0);
    let seen = 0;

    git.stdout.on("data", (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let start = 0;
      for (;;) {
        const lineEnd = pending.indexOf(10, start);
        if (lineEnd < 0) break;
        const [hash, , length] = pending.toString("latin1", start, lineEnd).split(" ");
        const end = lineEnd + 1 + Number(length);
        if (pending.length < end + 1) break;
        const problem = findProblem(pending.toString("utf8", lineEnd + 1, end));
        if (problem) problems.push([hash, problem]);
        seen += 1;
        start = end + 1;
      }
      pending = pending.subarray(start);
    });
    git.on("error", reject);
    git.on("close", () => {
      if (seen === hashes.length) resolve(problems);
      else reject(new Error(`Read ${seen} of ${hashes.length} icons from git.`));
    });
    git.stdin.end(`${hashes.join("\n")}\n`);
  });
}

if (!isMainThread && workerData?.hashes) parentPort.postMessage(await readBatch(workerData.hashes));

export const leftOut = new Set(readText("scripts/left-out.txt").split("\n").filter((line) => line && !line.startsWith("#")));

export function packManifest(icons, problems) {
  const byStyle = Object.fromEntries(STYLES.map((style) => [style, []]));
  const skipped = { duplicates: 0, broken: [] };
  const seen = new Set();
  const numberOf = (name) => Number(name.match(/^(\d{6})-./)?.[1] ?? Infinity);

  const ordered = [...icons].sort((a, b) => {
    const [first, second] = [numberOf(a.name), numberOf(b.name)];
    if (first !== second) return first - second;
    return a.name < b.name ? -1 : 1;
  });
  for (const { hash, path, style, name } of ordered) {
    if (!byStyle[style]) throw new Error(`Unknown style folder: ${path}`);
    if (leftOut.has(`${style}/${name}`)) continue;
    if (problems.has(hash)) {
      skipped.broken.push([path, problems.get(hash)]);
      continue;
    }
    // The same drawing with the same name in the same style only needs to appear once
    const identity = `${style}/${hash}/${name.replace(/^\d{6}-(?=.)/, "").toLowerCase()}`;
    if (seen.has(identity)) {
      skipped.duplicates += 1;
      continue;
    }
    seen.add(identity);
    byStyle[style].push(name);
  }
  return { byStyle, skipped };
}

// index.html with ?v=<content hash> on every local file, so browsers can cache them for a year
export function stampIndex(icons) {
  const iconVersion = createHash("sha256").update(icons.map((icon) => icon.hash).join()).digest("hex").slice(0, 10);
  const html = readText("index.html").replace(/data-icons="\w*"/, `data-icons="${iconVersion}"`);
  return html.replace(/((?:src|href)=")([\w-]+\.(?:js|css|svg))(?:\?v=\w+)?"/g, (_, start, file) => {
    const hash = createHash("sha256").update(readText(file)).digest("hex").slice(0, 10);
    return `${start}${file}?v=${hash}"`;
  });
}
