#!/usr/bin/env node
/**
 * Read-only advisory audit for Proti v0.8.0 documentation/source drift.
 * Run from monorepo root: node scripts/audit-v080-doc-drift.mjs
 * Add --strict to fail on warnings after documentation has been synchronized.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";

function parseArgs(argv) {
  const args = { root: process.cwd(), strict: false, jsonOut: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--strict") args.strict = true;
    else if (argv[i] === "--root") args.root = resolve(argv[++i] ?? "");
    else if (argv[i] === "--json-out") args.jsonOut = resolve(argv[++i] ?? "");
    else if (argv[i] === "--help") {
      console.log(
        "Usage: node scripts/audit-v080-doc-drift.mjs [--root PATH] [--json-out FILE] [--strict]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

function readIfPresent(file) {
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function matchBlocksFromRegistry(registrySource) {
  return [
    ...registrySource.matchAll(
      /import\s+\{\s*([a-zA-Z]+BlockType)\s*\}\s+from\s+['"]\.\/blocks\/[^'"]+['"]/g,
    ),
  ].map((m) => m[1].replace(/BlockType$/, ""));
}

function toTitle(name) {
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

export function audit(root) {
  const findings = [];
  const add = (code, message, file) => findings.push({ code, file, message });
  const webPackageFile = join(root, "web/package.json");
  const webPackage = readIfPresent(webPackageFile);
  let minoFile = null;
  if (webPackage !== null) {
    try {
      const json = JSON.parse(webPackage);
      const ref =
        json.dependencies?.["mino-ui"] ??
        json.devDependencies?.["mino-ui"] ??
        "";
      if (ref.startsWith("file:")) minoFile = ref.slice(5);
      else
        add(
          "MINO_UNEXPECTED_REFERENCE",
          `Unexpected mino-ui reference: ${ref || "missing"}`,
          "web/package.json",
        );
    } catch {
      add(
        "MANIFEST_UNREADABLE",
        "Could not parse web/package.json",
        "web/package.json",
      );
    }
  } else
    add(
      "MISSING_WEB_MANIFEST",
      "web/package.json not found",
      "web/package.json",
    );

  if (
    existsSync(join(root, "web/pnpm-lock.yaml")) &&
    existsSync(join(root, "pnpm-lock.yaml"))
  ) {
    add(
      "DUPLICATE_LOCKFILE",
      "Both root and web/pnpm-lock.yaml exist. Confirm the monorepo uses only the root lockfile.",
      "web/pnpm-lock.yaml",
    );
  }
  if (minoFile && !existsSync(join(root, "web", minoFile))) {
    add(
      "MISSING_MINO_ARCHIVE",
      `Referenced Mino archive does not exist: ${minoFile}`,
      `web/${minoFile}`,
    );
  }

  // Scan only current guidance docs, not archived release notes.
  const guides = [
    "COMPONENTS.md",
    "CONTENT_MODEL.md",
    "EDITOR_GUIDE.md",
    "GETTING_STARTED.md",
    "DEPLOYMENT_CHECKLIST.md",
    "CI_BRANCH_PROTECTION.md",
  ];
  for (const guide of guides) {
    const file = `docs/${guide}`;
    const content = readIfPresent(join(root, file));
    if (content === null) continue;
    for (const match of content.matchAll(/mino-ui-\d+\.\d+\.\d+\.tgz/g)) {
      if (minoFile && match[0] !== minoFile) {
        add(
          "STALE_MINO_VERSION",
          `Current guide refers to ${match[0]}; manifest references ${minoFile}`,
          file,
        );
      }
    }
  }

  // README is the public entry point and can drift even when docs/ is current.
  const readme = readIfPresent(join(root, "README.md"));
  if (readme) {
    for (const match of readme.matchAll(/mino-ui-\d+\.\d+\.\d+\.tgz/g)) {
      if (minoFile && match[0] !== minoFile) {
        add(
          "STALE_MINO_VERSION",
          `README refers to ${match[0]}; manifest references ${minoFile}`,
          "README.md",
        );
      }
    }
    const rootPackage = readIfPresent(join(root, "package.json"));
    if (rootPackage) {
      try {
        const releaseVersion = JSON.parse(rootPackage).version;
        const target = readme.match(
          /\*\*Release target: v(\d+\.\d+\.\d+)/,
        )?.[1];
        if (releaseVersion && target && target !== releaseVersion) {
          add(
            "STALE_README_RELEASE_TARGET",
            `README targets v${target}; root package declares ${releaseVersion}`,
            "README.md",
          );
        }
      } catch {
        add(
          "MANIFEST_UNREADABLE",
          "Could not parse root package.json",
          "package.json",
        );
      }
    }
  }

  const componentDoc = readIfPresent(join(root, "docs/COMPONENTS.md"));
  const registry = readIfPresent(join(root, "studio/schemaTypes/index.ts"));
  if (componentDoc && registry) {
    const section = componentDoc
      .split(/## Current block catalogue\s*/)[1]
      ?.split(/\n## /)[0];
    if (!section)
      add(
        "MISSING_BLOCK_CATALOGUE",
        "Could not locate the current block catalogue section.",
        "docs/COMPONENTS.md",
      );
    else {
      for (const type of matchBlocksFromRegistry(registry)) {
        const title = toTitle(type);
        if (!section.toLowerCase().includes(`| ${title}`)) {
          add(
            "UNDOCUMENTED_BLOCK",
            `Studio block ${type} is absent from the current block catalogue.`,
            "docs/COMPONENTS.md",
          );
        }
      }
    }
    if (
      /not a ready-made feature in Proti/i.test(componentDoc) &&
      /noticeBlockType/.test(registry)
    ) {
      add(
        "SHIPPED_FEATURE_DESCRIBED_AS_PROPOSAL",
        "Notice is registered in Studio but documented as only a hypothetical block.",
        "docs/COMPONENTS.md",
      );
    }
  }

  const editorDoc = readIfPresent(join(root, "docs/EDITOR_GUIDE.md"));
  if (editorDoc) {
    for (const [name, pattern] of [
      ["Notice", /\bnotice\b/i],
      ["Metrics", /\bmetrics\b/i],
      ["Conditional Forms", /conditional form|visibility condition/i],
    ]) {
      if (!pattern.test(editorDoc))
        add(
          "MISSING_EDITOR_WORKFLOW",
          `No ${name} workflow appears in the editor guide.`,
          "docs/EDITOR_GUIDE.md",
        );
    }
  }

  return { root, minoFile, findings, warnings: findings.length };
}

const args = parseArgs(process.argv.slice(2));
const result = audit(resolve(args.root));
console.log("Proti v0.8.0 — documentation drift audit (read-only)");
console.log(`Web Mino dependency: ${result.minoFile ?? "not determined"}`);
console.log(`Warnings: ${result.warnings}`);
for (const item of result.findings)
  console.log(`- ${item.code} [${item.file}]: ${item.message}`);
if (args.jsonOut) {
  writeFileSync(args.jsonOut, JSON.stringify(result, null, 2) + "\n");
  console.log(`Saved ${args.jsonOut}`);
}
if (args.strict && result.warnings) process.exitCode = 1;
