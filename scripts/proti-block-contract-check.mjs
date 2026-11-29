#!/usr/bin/env node
/**
 * Read-only cross-package block wiring audit. Checks registrations and entry
 * points, not the semantics or complete field coverage of GROQ projections.
 * No Sanity connection, TypeScript compiler, or dependencies are required.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DOCUMENT_SOURCES = Object.freeze({
  page: [
    "studio/schemaTypes/documents/pageType.ts",
    "web/src/sanity/queries/page.ts",
  ],
  blog: [
    "studio/schemaTypes/documents/blogType.ts",
    "web/src/sanity/queries/blog.ts",
  ],
  modal: [
    "studio/schemaTypes/documents/modalType.ts",
    "web/src/sanity/queries/modal.ts",
  ],
  singleton: [
    "studio/schemaTypes/documents/singletonType.ts",
    "web/src/sanity/fragments/blocks/singleton.ts",
  ],
});

function matches(source, expression) {
  return [...source.matchAll(expression)].map((match) => match[1]);
}

function regexEscape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsIdentifier(source, name) {
  return new RegExp(`\\b${regexEscape(name)}\\b`).test(source);
}

export function auditBlockContracts(root) {
  const findings = [];
  const add = (code, file, message) => findings.push({ code, file, message });
  const read = (file) => {
    const full = join(root, file);
    if (!existsSync(full)) {
      add("MISSING_FILE", file, `Required file is missing: ${file}`);
      return "";
    }
    return readFileSync(full, "utf8");
  };

  const registry = read("studio/schemaTypes/index.ts");
  const renderPath = "web/src/components/BlockRenderer/index.tsx";
  const renderer = read(renderPath);
  const blockTypesPath = "web/src/cms/types/block.ts";
  const blockTypes = read(blockTypesPath);
  const reusableUnion =
    blockTypes.match(/type\s+CmsReusableBlockData\s*=\s*([\s\S]*?);/)?.[1] ??
    "";
  const typeExportsPath = "web/src/cms/types/blocks/index.ts";
  const typeExports = read(typeExportsPath);
  const mapperExportsPath = "web/src/cms/mappers/blocks/index.ts";
  const mapperExports = read(mapperExportsPath);
  const fragmentExportsPath = "web/src/sanity/fragments/blocks/index.ts";
  const fragmentExports = read(fragmentExportsPath);
  const fragmentDir = join(root, "web/src/sanity/fragments/blocks");
  const schemaDir = join(root, "studio/schemaTypes/blocks");

  const fragments = new Map();
  if (existsSync(fragmentDir)) {
    for (const filename of readdirSync(fragmentDir).filter(
      (f) => f.endsWith(".ts") && f !== "index.ts" && !f.endsWith(".test.ts"),
    )) {
      const file = `web/src/sanity/fragments/blocks/${filename}`;
      const source = read(file);
      // One GROQ block discriminator per block fragment; nested card types
      // inside a fragment do not become top-level block contracts.
      const type = source.match(/_type\s*==\s*["']([A-Za-z]\w*Block)["']/)?.[1];
      const name = source.match(
        /export\s+const\s+([A-Z][A-Z_]+_BLOCK_FRAGMENT)\s*=/,
      )?.[1];
      if (type && name) fragments.set(type, { name, file });
    }
  }

  const schemas = new Map();
  if (existsSync(schemaDir)) {
    for (const filename of readdirSync(schemaDir).filter((f) =>
      /^[a-zA-Z]+BlockType\.ts$/.test(f),
    )) {
      const file = `studio/schemaTypes/blocks/${filename}`;
      const source = read(file);
      const type = source.match(/\bname\s*:\s*['"]([A-Za-z]\w*Block)['"]/)?.[1];
      const symbol = filename.replace(/\.ts$/, "");
      if (!type) {
        add("SCHEMA_NAME", file, `Cannot find a block type name in ${file}.`);
        continue;
      }
      schemas.set(type, { symbol, file });
      if (
        !containsIdentifier(registry, symbol) ||
        !new RegExp(`\\b${regexEscape(symbol)}\\s*,`).test(
          registry.split(/export\s+const\s+schemaTypes\s*=/)[1] ?? "",
        )
      ) {
        add(
          "STUDIO_REGISTRY",
          "studio/schemaTypes/index.ts",
          `${type}: import and register ${symbol} in schemaTypes.`,
        );
      }
    }
  }

  const docTypes = new Map();
  for (const [document, [studioPath, projectionPath]] of Object.entries(
    DOCUMENT_SOURCES,
  )) {
    const source = read(studioPath);
    const allowed = new Set(
      matches(
        source,
        /defineArrayMember\s*\(\s*\{\s*type\s*:\s*['"]([A-Za-z]\w*Block)['"]/g,
      ),
    );
    const projection = read(projectionPath);
    docTypes.set(document, allowed);
    for (const type of allowed) {
      if (!schemas.has(type)) {
        add(
          "UNKNOWN_DOCUMENT_BLOCK",
          studioPath,
          `${document} allows ${type}, but no Studio block schema exists.`,
        );
      }
      const fragment = fragments.get(type);
      if (!fragment) {
        add(
          "MISSING_FRAGMENT",
          projectionPath,
          `${document} allows ${type}, but no matching GROQ block fragment exists.`,
        );
      } else if (!projection.includes("${" + fragment.name + "}")) {
        add(
          "MISSING_PROJECTION",
          projectionPath,
          `${document} allows ${type}, but ${fragment.name} is not projected.`,
        );
      }
    }
  }

  const mapperPaths = new Map();
  for (const match of mapperExports.matchAll(
    /export\s*\{\s*(map[A-Za-z]+Block)\s*\}\s*from\s*['"]\.\/([^'"]+)['"]/g,
  )) {
    mapperPaths.set(match[1], match[2]);
  }

  for (const type of schemas.keys()) {
    const className = type[0].toUpperCase() + type.slice(1); // heroBlock -> HeroBlock
    const cmsName = `Cms${className}`;
    const isReference = type === "singletonReferenceBlock";
    const mapName = `map${className}`;
    const schemaPath = schemas.get(type).file;
    if (
      !new RegExp(`case\\s*["']${regexEscape(type)}["']\\s*:`).test(renderer)
    ) {
      add(
        "MISSING_RENDERER",
        renderPath,
        `${type} is not handled in BlockRenderer.`,
      );
    }
    if (
      !containsIdentifier(isReference ? blockTypes : reusableUnion, cmsName)
    ) {
      add(
        "MISSING_CMS_UNION",
        blockTypesPath,
        `${type}: add ${cmsName} to the CmsBlock type union.`,
      );
    }
    if (!isReference && !containsIdentifier(typeExports, cmsName)) {
      add(
        "MISSING_CMS_EXPORT",
        typeExportsPath,
        `${type}: export ${cmsName} from CMS block types.`,
      );
    }
    if (!isReference) {
      const mapperFile = mapperPaths.get(mapName);
      if (!mapperFile) {
        add(
          "MISSING_MAPPER_EXPORT",
          mapperExportsPath,
          `${type}: export ${mapName} from the block mapper barrel.`,
        );
      } else {
        const candidates = [
          `web/src/cms/mappers/blocks/${mapperFile}.ts`,
          `web/src/cms/mappers/blocks/${mapperFile}.tsx`,
        ];
        const candidate = candidates.find((file) =>
          existsSync(join(root, file)),
        );
        if (!candidate)
          add(
            "MISSING_MAPPER_FILE",
            mapperExportsPath,
            `${mapName}: referenced mapper source is missing (${mapperFile}).`,
          );
        else if (!containsIdentifier(read(candidate), mapName))
          add(
            "MISSING_MAPPER_FUNCTION",
            candidate,
            `${mapName} is not declared in the mapper source.`,
          );
      }
      if (!new RegExp(`\\b${regexEscape(mapName)}\\s*\\(`).test(renderer)) {
        add(
          "MISSING_MAPPER_USE",
          renderPath,
          `${type}: BlockRenderer does not invoke ${mapName}.`,
        );
      }
    }
    const fragment = fragments.get(type);
    if (!fragment) {
      add(
        "MISSING_FRAGMENT",
        schemaPath,
        `${type}: add its GROQ block fragment.`,
      );
    } else if (!containsIdentifier(fragmentExports, fragment.name)) {
      add(
        "MISSING_FRAGMENT_EXPORT",
        fragmentExportsPath,
        `${type}: export ${fragment.name}.`,
      );
    }
    if (isReference && docTypes.get("singleton")?.has(type)) {
      add(
        "RECURSIVE_SINGLETON",
        "studio/schemaTypes/documents/singletonType.ts",
        "Singletons must not include singletonReferenceBlock (recursive references).",
      );
    }
  }

  for (const type of fragments.keys()) {
    if (!schemas.has(type)) {
      add(
        "ORPHAN_FRAGMENT",
        fragments.get(type).file,
        `${type} is projected but has no Studio schema.`,
      );
    }
  }

  findings.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.code.localeCompare(b.code) ||
      a.message.localeCompare(b.message),
  );
  return { checkedBlocks: [...schemas.keys()].sort(), findings };
}

function cli(argv) {
  let root = ROOT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root" && argv[i + 1]) root = resolve(argv[++i]);
    else if (argv[i] === "--help") {
      console.log(
        "Usage: node scripts/proti-block-contract-check.mjs [--root PATH]\nChecks Studio block registrations, CMS types/mappers/renderers and GROQ block projections offline.",
      );
      return 0;
    } else {
      console.error(`Unknown argument: ${argv[i]}`);
      return 2;
    }
  }
  const { checkedBlocks, findings } = auditBlockContracts(root);
  console.log(
    `Proti block contracts: ${checkedBlocks.length} Studio block types checked`,
  );
  for (const { code, file, message } of findings)
    console.error(`✗ ${code} [${file}]: ${message}`);
  if (findings.length) {
    console.error(`${findings.length} block contract issue(s) found.`);
    return 1;
  }
  console.log("✓ Studio → Web block wiring is consistent.");
  return 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = cli(process.argv.slice(2));
}
