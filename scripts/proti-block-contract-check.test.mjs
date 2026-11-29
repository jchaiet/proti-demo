import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { auditBlockContracts } from "./proti-block-contract-check.mjs";

const sourceRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const cli = join(sourceRoot, "scripts/proti-block-contract-check.mjs");
const sources = [
  "studio/schemaTypes/index.ts",
  "studio/schemaTypes/blocks",
  "studio/schemaTypes/documents/pageType.ts",
  "studio/schemaTypes/documents/blogType.ts",
  "studio/schemaTypes/documents/modalType.ts",
  "studio/schemaTypes/documents/singletonType.ts",
  "web/src/components/BlockRenderer/index.tsx",
  "web/src/cms/types/block.ts",
  "web/src/cms/types/blocks",
  "web/src/cms/mappers/blocks",
  "web/src/sanity/fragments/blocks",
  "web/src/sanity/queries/page.ts",
  "web/src/sanity/queries/blog.ts",
  "web/src/sanity/queries/modal.ts",
];

function withFixture(callback) {
  const root = mkdtempSync(join(tmpdir(), "proti-block-contracts-"));
  try {
    for (const relative of sources) {
      const dest = join(root, relative);
      mkdirSync(dirname(dest), { recursive: true });
      cpSync(join(sourceRoot, relative), dest, { recursive: true });
    }
    const change = (relative, update) => {
      const file = join(root, relative);
      writeFileSync(file, update(readFileSync(file, "utf8")));
    };
    callback(root, change);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function hasIssue(root, code, type) {
  return auditBlockContracts(root).findings.some(
    (issue) => issue.code === code && (!type || issue.message.includes(type)),
  );
}

test("current block contracts are complete and pass the offline CLI", () => {
  withFixture((root) => {
    const checked = auditBlockContracts(root);
    assert.ok(checked.checkedBlocks.includes("noticeBlock"));
    assert.ok(checked.checkedBlocks.includes("metricsBlock"));
    assert.ok(checked.checkedBlocks.includes("singletonReferenceBlock"));
    assert.equal(
      checked.findings.length,
      0,
      JSON.stringify(checked.findings, null, 2),
    );
    const cliResult = spawnSync(process.execPath, [cli, "--root", root], {
      encoding: "utf8",
    });
    assert.equal(cliResult.status, 0, cliResult.stderr);
    assert.match(cliResult.stdout, /wiring is consistent/);
  });
});

test("a newly authored block missing its Studio registry is detected", () => {
  withFixture((root) => {
    const file = join(root, "studio/schemaTypes/blocks/exampleBlockType.ts");
    writeFileSync(
      file,
      "export const exampleBlockType = {name: 'exampleBlock'};",
    );
    assert.ok(hasIssue(root, "STUDIO_REGISTRY", "exampleBlock"));
    assert.ok(hasIssue(root, "MISSING_RENDERER", "exampleBlock"));
  });
});

test("missing renderer switch cases are detected", () => {
  withFixture((root, change) => {
    change("web/src/components/BlockRenderer/index.tsx", (s) =>
      s.replace('case "noticeBlock": {', 'case "deletedBlock": {'),
    );
    assert.ok(hasIssue(root, "MISSING_RENDERER", "noticeBlock"));
  });
});

test("missing CMS type union member and mapper export are detected", () => {
  withFixture((root, change) => {
    change("web/src/cms/types/block.ts", (s) =>
      s.replace(/\| CmsMetricsBlock\s*\n/, "\n"),
    );
    change("web/src/cms/mappers/blocks/index.ts", (s) =>
      s.replace(/export \{ mapMetricsBlock \} from [^\n]+\n/, ""),
    );
    assert.ok(hasIssue(root, "MISSING_CMS_UNION", "metricsBlock"));
    assert.ok(hasIssue(root, "MISSING_MAPPER_EXPORT", "metricsBlock"));
  });
});

test("an imported mapper that is never called is detected", () => {
  withFixture((root, change) => {
    change("web/src/components/BlockRenderer/index.tsx", (s) =>
      s.replace("mapMetricsBlock(block)", "unusedMetricsMapper(block)"),
    );
    assert.ok(hasIssue(root, "MISSING_MAPPER_USE", "metricsBlock"));
  });
});

test("missing fragment barrel exports are detected", () => {
  withFixture((root, change) => {
    change("web/src/sanity/fragments/blocks/index.ts", (s) =>
      s.replace(/export \{ METRICS_BLOCK_FRAGMENT \} from [^\n]+\n/, ""),
    );
    assert.ok(hasIssue(root, "MISSING_FRAGMENT_EXPORT", "metricsBlock"));
  });
});

test("missing document projections are detected without requiring every block in every document", () => {
  withFixture((root, change) => {
    change("web/src/sanity/queries/blog.ts", (s) =>
      s.replace(/\$\{NOTICE_BLOCK_FRAGMENT\}/g, ""),
    );
    assert.ok(hasIssue(root, "MISSING_PROJECTION", "noticeBlock"));
    assert.equal(hasIssue(root, "MISSING_PROJECTION", "heroBlock"), false);
  });
});

test("missing shared Singleton projections are detected", () => {
  withFixture((root, change) => {
    change("web/src/sanity/fragments/blocks/singleton.ts", (s) =>
      s.replace(/\$\{METRICS_BLOCK_FRAGMENT\}/g, ""),
    );
    assert.ok(hasIssue(root, "MISSING_PROJECTION", "metricsBlock"));
  });
});

test("invalid Studio allowed blocks cannot silently bypass the contract", () => {
  withFixture((root, change) => {
    change("studio/schemaTypes/documents/pageType.ts", (s) =>
      s.replace(
        "defineArrayMember({type: 'metricsBlock'})",
        "defineArrayMember({type: 'unregisteredBlock'})",
      ),
    );
    assert.ok(hasIssue(root, "UNKNOWN_DOCUMENT_BLOCK", "unregisteredBlock"));
    assert.ok(hasIssue(root, "MISSING_FRAGMENT", "unregisteredBlock"));
  });
});

test("unknown options fail without modifying the workspace", () => {
  const result = spawnSync(process.execPath, [cli, "--wrong"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Unknown argument/);
});
