import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";

const script = new URL("./audit-v080-doc-drift.mjs", import.meta.url).pathname;
const makeFixture = () => {
  const root = mkdtempSync(join(tmpdir(), "proti-v080-audit-"));
  const write = (filename, text) => {
    mkdirSync(dirname(join(root, filename)), { recursive: true });
    writeFileSync(join(root, filename), text);
  };
  write(
    "web/package.json",
    JSON.stringify({ dependencies: { "mino-ui": "file:mino-ui-0.0.6.tgz" } }),
  );
  write("web/mino-ui-0.0.6.tgz", "fixture");
  write(
    "docs/COMPONENTS.md",
    "## Current block catalogue\n| Block |\n| --- |\n| Hero |\n| Notice |\n\n## Next\n",
  );
  write(
    "studio/schemaTypes/index.ts",
    "import {heroBlockType} from './blocks/heroBlockType'\nimport {noticeBlockType} from './blocks/noticeBlockType'\n",
  );
  write("docs/EDITOR_GUIDE.md", "Use Notice, Metrics, and conditional forms.");
  return {
    root,
    write,
    done: () => rmSync(root, { recursive: true, force: true }),
  };
};

const run = (root, ...flags) =>
  spawnSync(process.execPath, [script, "--root", root, ...flags], {
    encoding: "utf8",
  });

test("clean project produces no warnings", () => {
  const fx = makeFixture();
  try {
    const p = run(fx.root, "--strict");
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, /Warnings: 0/);
  } finally {
    fx.done();
  }
});

test("stale Mino reference and missing catalogue entry produce warnings", () => {
  const fx = makeFixture();
  try {
    fx.write(
      "docs/COMPONENTS.md",
      "## Current block catalogue\n| Hero |\n## Other\nmino-ui-0.0.3.tgz\n",
    );
    const p = run(fx.root, "--strict");
    assert.equal(p.status, 1, p.stdout + p.stderr);
    assert.match(p.stdout, /STALE_MINO_VERSION/);
    assert.match(p.stdout, /UNDOCUMENTED_BLOCK/);
  } finally {
    fx.done();
  }
});

test("a duplicate lockfile is detected without changing files", () => {
  const fx = makeFixture();
  try {
    fx.write("pnpm-lock.yaml", "lockfileVersion: 9.0");
    fx.write("web/pnpm-lock.yaml", "lockfileVersion: 9.0");
    const p = run(fx.root);
    assert.equal(p.status, 0);
    assert.match(p.stdout, /DUPLICATE_LOCKFILE/);
  } finally {
    fx.done();
  }
});

test("unreleased hypothetical Notice language is flagged for registered Notice", () => {
  const fx = makeFixture();
  try {
    fx.write(
      "docs/COMPONENTS.md",
      "## Current block catalogue\n| Hero |\n| Notice |\n\n## Other\nThis is not a ready-made feature in Proti\n",
    );
    const p = run(fx.root);
    assert.match(p.stdout, /SHIPPED_FEATURE_DESCRIBED_AS_PROPOSAL/);
  } finally {
    fx.done();
  }
});

test("README Mino reference and release target must agree with manifests", () => {
  const fx = makeFixture();
  try {
    fx.write("package.json", JSON.stringify({ version: "0.8.0" }));
    fx.write(
      "README.md",
      "**Release target: v0.4.0.**\nWeb uses `web/mino-ui-0.0.3.tgz`.\n",
    );
    const p = run(fx.root, "--strict");
    assert.equal(p.status, 1, p.stdout + p.stderr);
    assert.match(p.stdout, /STALE_MINO_VERSION \[README\.md\]/);
    assert.match(p.stdout, /STALE_README_RELEASE_TARGET/);
  } finally {
    fx.done();
  }
});
