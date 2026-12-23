import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startTestWebhook } from "./proti-test-webhook.mjs";

const secret = "synthetic-receiver-secret";
const id = "0123456789abcdef0123456789abcdef";
const body = JSON.stringify({
  submissionId: id,
  fields: { email: "private-marker@example.invalid" },
});
const sign = (raw) =>
  `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
async function fixture(t) {
  const logs = [];
  const receiver = await startTestWebhook({
    secret,
    port: 0,
    log: (message) => logs.push(message),
  });
  t.after(() => receiver.close());
  assert.match(receiver.url, /^http:\/\/127\.0\.0\.1:\d+\/webhook$/);
  return { ...receiver, logs };
}
function post(url, raw = body, signature = sign(raw)) {
  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Proti-Signature": signature,
    },
    body: raw,
    signal: AbortSignal.timeout(3000),
    redirect: "error",
  });
}

test("local receiver verifies exact signed bytes and never logs answers or secrets", async (t) => {
  const { url, logs } = await fixture(t);
  const response = await post(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { success: true });
  assert.deepEqual(logs, [
    `Signature valid | submissionId: ${id} | returning 200`,
  ]);
  assert.ok(!logs.join().includes(secret));
  assert.ok(!logs.join().includes("private-marker"));
});

test("failure mode and recovery preserve correlation, not durable deduplication", async (t) => {
  const receiver = await fixture(t);
  receiver.setFailure(true);
  for (let i = 0; i < 2; i++)
    assert.equal((await post(receiver.url)).status, 500);
  receiver.setFailure(false);
  assert.equal((await post(receiver.url)).status, 200);
  assert.equal(receiver.logs.length, 3);
  assert.ok(receiver.logs.every((line) => line.includes(id)));
});

test("missing, malformed and tampered signatures fail authentication", async (t) => {
  const { url, logs } = await fixture(t);
  assert.equal((await fetch(url, { method: "POST", body })).status, 401);
  assert.equal((await post(url, body, "sha256=short")).status, 401);
  assert.equal((await post(url, `${body} `, sign(body))).status, 401);
  assert.ok(
    logs.every((line) => line === "Rejected: invalid webhook signature."),
  );
});

test("legacy submissions work and arbitrary IDs are not printed", async (t) => {
  const { url, logs } = await fixture(t);
  assert.equal((await post(url, JSON.stringify({ fields: {} }))).status, 200);
  assert.equal(
    (await post(url, JSON.stringify({ submissionId: "untrusted text" })))
      .status,
    200,
  );
  assert.ok(logs.every((line) => line.includes("(absent or invalid)")));
});

test("invalid signed JSON and non-object payloads fail without logging values", async (t) => {
  const { url, logs } = await fixture(t);
  for (const raw of ["{bad", "null", "[]", '"string"'])
    assert.equal((await post(url, raw)).status, 400);
  assert.deepEqual(logs, []);
});

test("receiver rejects other paths, methods and oversized bodies", async (t) => {
  const { url, logs } = await fixture(t);
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await post(`${url}/other`)).status, 404);
  assert.equal((await post(url, "x".repeat(128 * 1024 + 1))).status, 413);
  assert.deepEqual(logs, []);
});

test("CLI refuses missing credentials and production execution without printing them", async () => {
  const script = fileURLToPath(
    new URL("./proti-test-webhook.mjs", import.meta.url),
  );
  for (const env of [
    { NODE_ENV: "development", VERCEL: "", FORM_WEBHOOK_SECRET: "" },
    { NODE_ENV: "production", VERCEL: "", FORM_WEBHOOK_SECRET: secret },
    { NODE_ENV: "development", VERCEL: "1", FORM_WEBHOOK_SECRET: secret },
  ]) {
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, ...env },
      encoding: "utf8",
      timeout: 3000,
    });
    assert.equal(result.status, 1);
    assert.ok(!`${result.stdout}${result.stderr}`.includes(secret));
  }
  await assert.rejects(startTestWebhook({ secret: " ", port: 0 }), /missing/);
});
