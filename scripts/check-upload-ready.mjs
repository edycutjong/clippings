#!/usr/bin/env node
// Upload-readiness gate (CI "Stage 6 · Deploy Gate"). Run after `npm run build`. It never uploads: the Devvit upload
// stays a manual, logged-in step (`npm run upload`) so no Reddit credential ever lives in the repo or in CI.
// Checks: (a) devvit.json validates against its own $schema; (b) every file devvit.json points at exists in the build
// output; (c) every server endpoint it names is routed in the built server bundle; (d) the @devvit/* runtime packages
// and the devvit CLI are on one version.
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = process.cwd();
const fail = [];
const ok = [];
const check = (cond, pass, msg) => (cond ? ok.push(pass) : fail.push(msg));

const cfg = JSON.parse(readFileSync(join(root, "devvit.json"), "utf8"));

// (a) schema
const schemaUrl = cfg.$schema;
const getJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
};
try {
  // the schema $refs sibling schemas (e.g. products.json) — loadSchema fetches them on demand
  const ajv = new Ajv2020({ allErrors: true, strict: false, loadSchema: getJson });
  addFormats(ajv);
  ajv.addFormat("https-url", /^https:\/\/\S+$/);
  const validate = await ajv.compileAsync(await getJson(schemaUrl));
  check(validate(cfg), `devvit.json valid against ${schemaUrl}`, `devvit.json schema errors: ${JSON.stringify(validate.errors, null, 2)}`);
} catch (e) {
  fail.push(`schema check could not run: ${e.message}`);
}

// (b) referenced files
const file = (p, what) => check(existsSync(join(root, p)) && statSync(join(root, p)).size > 0, `${what}: ${p}`, `missing ${what}: ${p}`);
if (cfg.post) {
  check(existsSync(join(root, cfg.post.dir)), `post.dir: ${cfg.post.dir}`, `missing post.dir ${cfg.post.dir}`);
  for (const [name, ep] of Object.entries(cfg.post.entrypoints ?? {})) file(join(cfg.post.dir, ep.entry), `post entrypoint "${name}"`);
}
if (cfg.server) file(join(cfg.server.dir, cfg.server.entry), "server entry");
if (cfg.marketingAssets?.icon) file(cfg.marketingAssets.icon, "marketing icon");

// (c) endpoints routed in the built server
if (cfg.server) {
  const bundle = readFileSync(join(root, cfg.server.dir, cfg.server.entry), "utf8");
  const endpoints = [
    ...Object.values(cfg.triggers ?? {}),
    ...Object.values(cfg.scheduler?.tasks ?? {}).map((t) => (typeof t === "string" ? t : t.endpoint)),
    ...(cfg.menu?.items ?? []).map((m) => m.endpoint),
    ...Object.values(cfg.forms ?? {}),
  ].filter(Boolean);
  for (const ep of endpoints) check(bundle.includes(`"${ep}"`) || bundle.includes(`'${ep}'`) || bundle.includes(`\`${ep}\``), `routed: ${ep}`, `endpoint not found in server bundle: ${ep}`);
}

// (d) one Devvit version
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
const devvitVersions = Object.entries(deps).filter(([n]) => n === "devvit" || n.startsWith("@devvit/"));
const versions = new Set(devvitVersions.map(([, v]) => v.replace(/^[\^~]/, "")));
check(versions.size === 1, `devvit packages on one version: ${[...versions].join("")} (${devvitVersions.map(([n]) => n).join(", ")})`, `devvit package versions differ: ${JSON.stringify(Object.fromEntries(devvitVersions))}`);

for (const l of ok) console.log(`  ✓ ${l}`);
for (const l of fail) console.log(`  ✗ ${l}`);
if (fail.length) {
  console.log(`\n✗ NOT ready for upload: ${fail.length} problem(s).`);
  process.exit(1);
}
console.log(`\n✓ ${ok.length} checks passed — ready for \`npm run upload\` (${cfg.name}).`);
