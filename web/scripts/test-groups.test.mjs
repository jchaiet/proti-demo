import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getTestTargets, runTestGroup } from "./test-groups.mjs";

const webRoot = fileURLToPath(new URL("../", import.meta.url));
const webScripts = JSON.parse(
  readFileSync(path.join(webRoot, "package.json"), "utf8"),
).scripts;

test("focused aliases delegate to nonempty, unique, existing Web targets", () => {
  for (const name of [
    "routing",
    "search",
    "document-list",
    "seo",
    "seo-output",
    "revalidation",
    "api-boundaries",
    "security",
    "abuse",
    "cache",
  ]) {
    assert.equal(
      webScripts[`test:${name}`],
      `node scripts/test-groups.mjs ${name}`,
    );
    const targets = getTestTargets(name);
    assert.ok(targets.length > 0);
    assert.equal(new Set(targets).size, targets.length);
    for (const target of targets) {
      const resolved = path.resolve(webRoot, target);
      assert.ok(resolved.startsWith(path.join(webRoot, "src") + path.sep));
      assert.ok(existsSync(resolved), `Missing target: ${target}`);
      assert.ok(
        statSync(resolved).isDirectory() || /\.test\.tsx?$/.test(target),
      );
    }
  }
});

test("security retains the boundary and abuse suites; cache retains revalidation", () => {
  for (const group of ["api-boundaries", "abuse"]) {
    for (const target of getTestTargets(group)) {
      assert.ok(
        getTestTargets("security").includes(target),
        `Missing security target: ${target}`,
      );
    }
  }
  for (const target of getTestTargets("revalidation")) {
    assert.ok(
      getTestTargets("cache").includes(target),
      `Missing cache target: ${target}`,
    );
  }
});

test("prepared cache characterization is part of Search and cache regression", () => {
  for (const group of ["search", "cache"]) {
    for (const file of [
      "search-prepared-cache",
      "search-prepared-oversize",
      "search-prepared-scale",
    ]) {
      assert.ok(
        getTestTargets(group).includes(`src/cms/resolvers/${file}.test.ts`),
      );
    }
  }
  for (const file of ["search-dataset-scale", "search-scale"]) {
    assert.ok(
      getTestTargets("search").includes(`src/cms/resolvers/${file}.test.ts`),
    );
  }
});

test("Node tooling aliases discover all top-level unit test files", () => {
  const rootScripts = JSON.parse(
    readFileSync(path.join(webRoot, "../package.json"), "utf8"),
  ).scripts;
  assert.equal(rootScripts["test:proti"], 'node --test "scripts/*.test.mjs"');
  assert.equal(
    webScripts["test:performance:unit"],
    'node --test "scripts/*.test.mjs"',
  );
});

test("runner forwards flags directly to Vitest and preserves child failure status", () => {
  const code = runTestGroup(["seo-output", "--reporter=dot"], {
    spawn(command, args, options) {
      assert.equal(command, process.execPath);
      assert.equal(
        args[0],
        path.join(webRoot, "node_modules/vitest/vitest.mjs"),
      );
      assert.deepEqual(args.slice(1), [
        "run",
        ...getTestTargets("seo-output"),
        "--reporter=dot",
      ]);
      assert.deepEqual(options, { cwd: webRoot, stdio: "inherit" });
      return { status: 7 };
    },
  });
  assert.equal(code, 7);
});

test("unknown groups cannot run the entire suite; spawn errors and signals fail", () => {
  const failSpawn = () => assert.fail("must not spawn");
  assert.equal(
    runTestGroup(["__proto__"], { spawn: failSpawn, error() {} }),
    2,
  );
  assert.equal(runTestGroup([], { spawn: failSpawn, error() {} }), 2);
  assert.equal(
    runTestGroup(["search"], {
      spawn: () => ({ error: new Error("failed") }),
      error() {},
    }),
    1,
  );
  assert.equal(
    runTestGroup(["search"], {
      spawn: () => ({ status: null, signal: "SIGTERM" }),
      error() {},
    }),
    1,
  );
});
