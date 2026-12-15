// Local development only. Run `pnpm proti:forms:webhook` from the root.
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const MAX_BODY = 128 * 1024;

/** Start a loopback-only receiver. Port 0 is for isolated automated tests.
 * @param {{secret: string, port?: number, log?: (message: string) => void}} options
 */
export async function startTestWebhook({
  secret,
  port = 4000,
  log = console.log,
}) {
  const key = secret.trim();
  if (!key) throw new Error("FORM_WEBHOOK_SECRET is missing.");
  let fail = false;
  const server = createServer(async (req, res) => {
    const reply = (status, body, close = false) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...(close ? { Connection: "close" } : {}),
      });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST" || req.url !== "/webhook") {
      return reply(404, { error: "Not found" }, true);
    }
    if (Number(req.headers["content-length"]) > MAX_BODY) {
      return reply(413, { error: "Request too large" }, true);
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY)
          return reply(413, { error: "Request too large" }, true);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      const expected = createHmac("sha256", key).update(raw).digest();
      const signature = req.headers["x-proti-signature"];
      const supplied =
        typeof signature === "string" &&
        /^sha256=[a-f0-9]{64}$/i.test(signature)
          ? Buffer.from(signature.slice(7), "hex")
          : null;
      if (!supplied || !timingSafeEqual(supplied, expected)) {
        log("Rejected: invalid webhook signature.");
        return reply(401, { error: "Invalid signature" });
      }
      const payload = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(raw),
      );
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return reply(400, { error: "Invalid payload" });
      }
      const id =
        typeof payload.submissionId === "string" &&
        /^[a-f0-9]{32}$/i.test(payload.submissionId)
          ? payload.submissionId
          : "(absent or invalid)";
      // Never log submitted answers, arbitrary IDs, signatures or secrets.
      const status = fail ? 500 : 200;
      log(`Signature valid | submissionId: ${id} | returning ${status}`);
      return fail
        ? reply(500, { error: "Simulated failure" })
        : reply(200, { success: true });
    } catch {
      if (!res.headersSent && !res.destroyed)
        reply(400, { error: "Invalid request" }, true);
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.setTimeout(15_000, (socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(undefined);
    });
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Unexpected receiver address.");
  return {
    url: `http://127.0.0.1:${address.port}/webhook`,
    /** @param {boolean} value */
    setFailure(value) {
      fail = value;
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve(undefined)));
        server.closeAllConnections();
      });
    },
  };
}

async function main() {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL === "1") {
    console.error(
      "The local test webhook must not run in production or on Vercel.",
    );
    process.exitCode = 1;
    return;
  }
  const secret = process.env.FORM_WEBHOOK_SECRET?.trim();
  if (!secret) {
    console.error(
      "FORM_WEBHOOK_SECRET is missing. Configure web/.env.local first.",
    );
    process.exitCode = 1;
    return;
  }
  try {
    const receiver = await startTestWebhook({ secret });
    console.log(`Local test webhook: ${receiver.url}`);
    console.log(
      "Type fail or ok and press Enter to switch delivery behavior. Ctrl+C to stop.",
    );
    if (process.stdin.isTTY) {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      rl.on("line", (line) => {
        const command = line.trim().toLowerCase();
        if (command === "fail" || command === "ok") {
          receiver.setFailure(command === "fail");
          console.log(
            `Mode: ${command === "fail" ? "simulated failure (500)" : "success (200)"}`,
          );
        } else console.log("Enter fail or ok.");
      });
      rl.on("SIGINT", () => process.exit(0));
    }
  } catch (error) {
    console.error(
      `Unable to start receiver: ${error?.code ?? "unknown error"}`,
    );
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
