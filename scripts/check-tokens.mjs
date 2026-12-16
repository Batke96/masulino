import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

const root = resolve(process.cwd());
const strict = process.argv.includes("--strict");
const ladder = new Set([375, 640, 767, 768, 960, 1040, 1100, 1199, 1500]);
const skipDir = new Set(["node_modules", "vendor", "dist", ".next", "tokens"]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || skipDir.has(entry.name)) continue;
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(css|tsx|ts)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

const tokenDir = `${sep}app${sep}styles${sep}tokens${sep}`;
const files = ["app", "components"].flatMap((dir) => walk(resolve(root, dir)));
const findings = [];

for (const file of files) {
  if (file.includes(tokenDir)) continue;
  const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const where = relative(root, file);
  for (const media of source.matchAll(/@media[^{]*/g)) {
    for (const length of media[0].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      const value = Number(length[1]);
      if (!ladder.has(value)) findings.push(`${where}: media ${value}px`);
    }
  }
  const body = source.replace(/@media[^{]*/g, "");
  for (const length of body.matchAll(/(^|[^\d.])(-?\d+(?:\.\d+)?)px/g)) {
    const value = Math.abs(Number(length[2]));
    if (value === 0 || value === 1) continue;
    findings.push(`${where}: ${length[2]}px`);
  }
}

if (findings.length === 0) {
  console.log("Token lengths ok");
} else {
  console.log(findings.join("\n"));
  console.log(`\n${findings.length} raw lengths`);
  if (strict) process.exit(1);
}
