import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Use the real policy implementation with fresh counters for each test.
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, limitApiRequest: vi.fn(actual.createApiRateLimiter()) };
});
import {
  API_RATE_POLICIES,
  createApiRateLimiter,
  limitApiRequest,
} from "@/lib/security/rate-limit";

const {
  fetchMock,
  withConfig,
  getDocument,
  createIfNotExists,
  commit,
  patch,
  setIfMissing,
  inc,
  ifRevisionId,
  set,
} = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  withConfig: vi.fn(),
  getDocument: vi.fn(),
  createIfNotExists: vi.fn(),
  commit: vi.fn(),
  patch: vi.fn(),
  setIfMissing: vi.fn(),
  inc: vi.fn(),
  ifRevisionId: vi.fn(),
  set: vi.fn(),
}));

vi.mock("@/sanity/client", () => ({
  sanityClient: {
    withConfig: withConfig.mockImplementation(() => ({
      fetch: fetchMock,
      getDocument,
      createIfNotExists,
      patch,
    })),
  },
}));

import { GET, POST } from "./route";
import { POLL_COOKIE_NAME } from "@/lib/polls/visitor";

const data = {
  siteId: "site-123",
  locale: "en-us",
  pollKey: "helpful",
  optionId: "yes",
};
const secret = "a-test-server-secret-longer-than-thirty-two-characters";

function post(
  value: unknown = data,
  cookie = "",
  origin = "https://example.com",
) {
  return new Request("https://example.com/api/poll/vote", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(value),
  });
}

function get(cookie = "", value = data) {
  const params = new URLSearchParams(value);
  return new Request(`https://example.com/api/poll/vote?${params}`, {
    headers: cookie ? { cookie } : {},
  });
}

function responseCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie.startsWith(`${POLL_COOKIE_NAME}=`)).toBe(true);
  return cookie;
}

function diagnosticRecords(spy: {
  mock: { calls: unknown[][] };
}): Record<string, unknown>[] {
  return spy.mock.calls.map(
    ([message]) => JSON.parse(String(message)) as Record<string, unknown>,
  );
}

describe("Poll mutation and hydration", () => {
  beforeEach(() => {
    vi.mocked(limitApiRequest).mockImplementation(createApiRateLimiter());
    vi.stubEnv("POLL_VISITOR_SECRET", secret);
    vi.stubEnv("SANITY_API_WRITE_TOKEN", "test-write-token");
    vi.stubEnv("SANITY_API_READ_TOKEN", "test-viewer-token");
    vi.stubEnv("SANITY_API_SEED_TOKEN", "test-seed-token");
    withConfig.mockClear();
    vi.stubEnv("POLL_ALLOWED_ORIGINS", "https://example.com");
    fetchMock.mockReset().mockResolvedValue(true);
    getDocument.mockReset().mockResolvedValue({ votes: { yes: 4, no: 2 } });
    createIfNotExists.mockReset().mockResolvedValue({});
    commit.mockReset().mockResolvedValue({ votes: { yes: 5, no: 2 } });
    patch.mockReset().mockReturnValue({ setIfMissing, inc, ifRevisionId });
    ifRevisionId.mockReset().mockReturnValue({ set });
    set.mockReset().mockReturnValue({ setIfMissing });
    setIfMissing.mockReset().mockReturnValue({ inc });
    inc.mockReset().mockReturnValue({ commit });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses only the deployed write token for published Poll reads and mutations", async () => {
    expect((await GET(get())).status).toBe(200);
    expect((await POST(post())).status).toBe(200);
    expect(withConfig).toHaveBeenCalledTimes(2);
    for (const call of withConfig.mock.calls) {
      expect(call).toEqual([
        {
          token: "test-write-token",
          perspective: "published",
          useCdn: false,
        },
      ]);
    }
  });

  it("never falls back to a Viewer or provisioning credential for Polls", async () => {
    vi.stubEnv("SANITY_API_WRITE_TOKEN", "");
    expect((await GET(get())).status).toBe(503);
    expect((await POST(post())).status).toBe(503);
    expect(withConfig).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("returns a vote tally and sets the cookie only after a confirmed increment", async () => {
    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      votes: { yes: 5, no: 2 },
      alreadyVoted: false,
    });
    expect(responseCookie(response)).toContain(`${POLL_COOKIE_NAME}=`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(setIfMissing).toHaveBeenCalledWith({ "votes['yes']": 0 });
    expect(inc).toHaveBeenCalledWith({ "votes['yes']": 1 });
    expect(commit).toHaveBeenCalledWith({ returnDocuments: true });
  });

  it("restores already-voted and tally after refresh, without another mutation", async () => {
    const first = await POST(post());
    const cookie = responseCookie(first);
    const hydrated = await GET(get(cookie));
    expect(hydrated.status).toBe(200);
    expect(await hydrated.json()).toEqual({
      votes: { yes: 4, no: 2 },
      alreadyVoted: true,
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("allows new browsers to read totals without marking them as voted", async () => {
    const response = await GET(get());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      votes: { yes: 4, no: 2 },
      alreadyVoted: false,
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it("returns the current totals on repeat vote and doesn't increment again", async () => {
    const first = await POST(post());
    const response = await POST(post(data, responseCookie(first)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      votes: { yes: 4, no: 2 },
      alreadyVoted: true,
    });
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("does not silently turn missing Sanity totals into zero after a prior vote", async () => {
    const first = await POST(post());
    const cookie = responseCookie(first);
    getDocument.mockResolvedValue(null);
    const refreshed = await GET(get(cookie));
    const repeated = await POST(post(data, cookie));
    expect(refreshed.status).toBe(503);
    expect(repeated.status).toBe(503);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("rejects empty/corrupt result totals if a prior cookie exists", async () => {
    const first = await POST(post());
    const cookie = responseCookie(first);
    getDocument.mockResolvedValue({ votes: {} });
    expect((await GET(get(cookie))).status).toBe(503);
    expect((await POST(post(data, cookie))).status).toBe(503);
  });

  it("does not issue a cookie if the mutation response has no incremented count", async () => {
    commit.mockResolvedValue({ votes: {} });
    const response = await POST(post());
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("accepts digit-prefixed option IDs through JSONMatch bracket paths", async () => {
    commit.mockResolvedValue({ votes: { "123option": 1 } });
    const response = await POST(post({ ...data, optionId: "123option" }));
    expect(response.status).toBe(200);
    expect(inc).toHaveBeenCalledWith({ "votes['123option']": 1 });
  });

  it("supports a brand-new poll with no stored result and no cookie", async () => {
    getDocument.mockResolvedValue(null);
    const response = await GET(get());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ votes: {}, alreadyVoted: false });
  });

  it("rejects invalid/unpublished polls and malformed requests", async () => {
    fetchMock.mockResolvedValueOnce(false);
    expect((await GET(get())).status).toBe(404);
    fetchMock.mockResolvedValueOnce(false);
    expect((await POST(post())).status).toBe(404);
    expect(
      (await GET(new Request("https://example.com/api/poll/vote?siteId=x")))
        .status,
    ).toBe(400);
    expect((await POST(post(data, "", "https://evil.test"))).status).toBe(403);
    expect((await POST(post({ ...data, optionId: "not.valid" }))).status).toBe(
      400,
    );
    expect(commit).not.toHaveBeenCalled();
  });

  it("continues requiring the signing secret and write token, without Redis", async () => {
    expect((await POST(post())).status).toBe(200);
    vi.stubEnv("POLL_VISITOR_SECRET", "short");
    expect((await GET(get())).status).toBe(503);
    vi.stubEnv("POLL_VISITOR_SECRET", secret);
    vi.stubEnv("SANITY_API_WRITE_TOKEN", "");
    expect((await POST(post())).status).toBe(503);
  });

  it("logs fixed request diagnostic codes without poll identifiers", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    expect(
      (await GET(new Request("https://example.com/api/poll/vote?siteId=x")))
        .status,
    ).toBe(400);
    expect(
      (await POST(post(data, "", "https://not-allowed.test"))).status,
    ).toBe(403);
    expect(
      (
        await POST(
          new Request("https://example.com/api/poll/vote", {
            method: "POST",
            headers: {
              origin: "https://example.com",
              "content-type": "text/plain",
            },
            body: "not-json",
          }),
        )
      ).status,
    ).toBe(415);
    expect((await POST(post({ ...data, optionId: "not.valid" }))).status).toBe(
      400,
    );
    expect((await POST(post({ ...data, extra: "x" }))).status).toBe(400);
    expect(
      (await POST(post({ ...data, oversized: "x".repeat(3000) }))).status,
    ).toBe(413);

    const records = diagnosticRecords(info);
    expect(records).toEqual([
      {
        source: "proti.polls",
        event: "status_query_rejected",
        stage: "request",
        status: 400,
      },
      {
        source: "proti.polls",
        event: "origin_rejected",
        stage: "request",
        status: 403,
      },
      {
        source: "proti.polls",
        event: "content_type_rejected",
        stage: "request",
        status: 415,
      },
      {
        source: "proti.polls",
        event: "vote_data_rejected",
        stage: "request",
        status: 400,
      },
      {
        source: "proti.polls",
        event: "vote_data_rejected",
        stage: "request",
        status: 400,
      },
      {
        source: "proti.polls",
        event: "body_too_large",
        stage: "request",
        status: 413,
      },
    ]);
    expect(JSON.stringify(records)).not.toContain(data.siteId);
    expect(JSON.stringify(records)).not.toContain(data.pollKey);
  });

  it("distinguishes missing configuration and missing published polls", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    vi.stubEnv("POLL_VISITOR_SECRET", "short");
    expect((await GET(get())).status).toBe(503);
    expect((await POST(post())).status).toBe(503);
    vi.stubEnv("POLL_VISITOR_SECRET", secret);

    fetchMock.mockResolvedValue(false);
    expect((await GET(get())).status).toBe(404);
    expect((await POST(post())).status).toBe(404);

    expect(diagnosticRecords(warning)).toEqual([
      {
        source: "proti.polls",
        event: "configuration_unavailable",
        stage: "configuration",
        status: 503,
      },
      {
        source: "proti.polls",
        event: "configuration_unavailable",
        stage: "configuration",
        status: 503,
      },
    ]);
    expect(diagnosticRecords(info)).toEqual([
      {
        source: "proti.polls",
        event: "published_poll_missing",
        stage: "lookup",
        status: 404,
      },
      {
        source: "proti.polls",
        event: "published_poll_missing",
        stage: "lookup",
        status: 404,
      },
    ]);
    expect(commit).not.toHaveBeenCalled();
  });

  it("distinguishes Sanity lookup and result-read failures without logging secrets", async () => {
    const failureDetails = `private-${secret}-https://sanity.example/?token=abc`;
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    fetchMock.mockRejectedValueOnce(new Error(failureDetails));
    expect((await GET(get())).status).toBe(503);

    getDocument.mockRejectedValueOnce(new Error(failureDetails));
    expect((await GET(get())).status).toBe(503);

    fetchMock.mockRejectedValueOnce(new Error(failureDetails));
    expect((await POST(post())).status).toBe(503);

    const records = diagnosticRecords(error);
    expect(records).toEqual([
      {
        source: "proti.polls",
        event: "published_poll_lookup_failed",
        stage: "lookup",
        status: 503,
      },
      {
        source: "proti.polls",
        event: "results_read_failed",
        stage: "results",
        status: 503,
      },
      {
        source: "proti.polls",
        event: "published_poll_lookup_failed",
        stage: "lookup",
        status: 503,
      },
    ]);
    expect(JSON.stringify(records)).not.toContain(failureDetails);
    expect(JSON.stringify(records)).not.toContain(secret);
    expect(JSON.stringify(records)).not.toContain(data.pollKey);
  });

  it("logs repeated votes without another increment or visitor information", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const first = await POST(post());
    const cookie = responseCookie(first);

    const duplicate = await POST(post(data, cookie));
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toEqual({
      votes: { yes: 4, no: 2 },
      alreadyVoted: true,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(duplicate.headers.get("set-cookie")).toBeNull();
    const records = diagnosticRecords(info);
    expect(records).toEqual([
      {
        source: "proti.polls",
        event: "duplicate_vote",
        stage: "results",
        status: 200,
      },
    ]);
    expect(JSON.stringify(records)).not.toContain(cookie);
  });

  it("logs missing results after a signed vote without falsely reporting zeros", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const first = await POST(post());
    const cookie = responseCookie(first);

    getDocument.mockResolvedValue(null);
    const status = await GET(get(cookie));
    const repeat = await POST(post(data, cookie));
    expect(status.status).toBe(503);
    expect(repeat.status).toBe(503);
    expect(diagnosticRecords(warning)).toEqual([
      {
        source: "proti.polls",
        event: "results_unavailable",
        stage: "results",
        status: 503,
      },
      {
        source: "proti.polls",
        event: "results_unavailable",
        stage: "results",
        status: 503,
      },
    ]);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("distinguishes unconfirmed increments from Sanity mutation failures", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    commit.mockResolvedValueOnce({ votes: {} });
    const unconfirmed = await POST(post());
    expect(unconfirmed.status).toBe(503);
    expect(unconfirmed.headers.get("set-cookie")).toBeNull();

    const privateError = new Error(`private-cookie-${secret}`);
    commit.mockRejectedValueOnce(privateError);
    const failed = await POST(post());
    expect(failed.status).toBe(503);
    expect(failed.headers.get("set-cookie")).toBeNull();

    expect(diagnosticRecords(warning)).toEqual([
      {
        source: "proti.polls",
        event: "mutation_unconfirmed",
        stage: "mutation",
        status: 503,
      },
    ]);
    expect(diagnosticRecords(error)).toEqual([
      {
        source: "proti.polls",
        event: "mutation_failed",
        stage: "mutation",
        status: 503,
      },
    ]);
    expect(JSON.stringify(diagnosticRecords(error))).not.toContain(secret);
  });

  const attemptId = "0123456789abcdef0123456789abcdef";
  const attempt = { ...data, attemptId };
  const result = (
    rev = "rev-1",
    votes = { yes: 4, no: 2 },
    receipts?: string[],
  ) => ({
    _type: "pollResult",
    _rev: rev,
    votes,
    ...(receipts ? { recentVoteReceipts: receipts } : {}),
  });

  it("records a scoped receipt and the increment in the same revision-checked patch", async () => {
    getDocument.mockResolvedValue(result());
    commit.mockImplementation(async () =>
      result(
        "rev-2",
        { yes: 5, no: 2 },
        set.mock.calls[0][0].recentVoteReceipts,
      ),
    );
    const response = await POST(post(attempt));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      votes: { yes: 5, no: 2 },
      alreadyVoted: false,
    });
    expect(responseCookie(response)).toBeTruthy();
    expect(ifRevisionId).toHaveBeenCalledWith("rev-1");
    expect(inc).toHaveBeenCalledWith({ "votes['yes']": 1 });
    expect(createIfNotExists).not.toHaveBeenCalled();
    expect(set.mock.calls[0][0].recentVoteReceipts).toEqual([
      expect.stringMatching(/^[a-f0-9]{64}$/),
    ]);
    expect(JSON.stringify(set.mock.calls)).not.toContain(attemptId);
    expect(fetchMock.mock.calls[0][1]).toEqual(data);
  });

  it("recovers an accepted attempt after a lost response, even if the retry changes option", async () => {
    let current = result();
    getDocument.mockImplementation(async () => current);
    commit.mockImplementationOnce(async () => {
      current = result(
        "rev-2",
        { yes: 5, no: 2 },
        set.mock.calls[0][0].recentVoteReceipts,
      );
      throw new Error("response lost");
    });
    const first = await POST(post(attempt));
    expect(first.status).toBe(503);
    expect(first.headers.get("set-cookie")).toBeNull();
    const retry = await POST(post({ ...attempt, optionId: "no" }));
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({
      votes: { yes: 5, no: 2 },
      alreadyVoted: true,
    });
    expect(responseCookie(retry)).toBeTruthy();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("recovers the same receipt after a different server commits during a revision conflict", async () => {
    let current = result();
    getDocument.mockImplementation(async () => current);
    commit.mockImplementationOnce(async () => {
      current = result(
        "rev-2",
        { yes: 5, no: 2 },
        set.mock.calls[0][0].recentVoteReceipts,
      );
      throw { statusCode: 409 };
    });
    const response = await POST(post(attempt));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      votes: { yes: 5, no: 2 },
      alreadyVoted: true,
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("re-reads on a competing distinct vote and preserves both increments", async () => {
    const otherReceipt = "f".repeat(64);
    let current = result();
    getDocument.mockImplementation(async () => current);
    commit
      .mockImplementationOnce(async () => {
        current = result("rev-2", { yes: 4, no: 3 }, [otherReceipt]);
        throw { statusCode: 409 };
      })
      .mockImplementationOnce(async () =>
        result(
          "rev-3",
          { yes: 5, no: 3 },
          set.mock.calls[1][0].recentVoteReceipts,
        ),
      );
    const response = await POST(post(attempt));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      votes: { yes: 5, no: 3 },
      alreadyVoted: false,
    });
    expect(ifRevisionId.mock.calls).toEqual([["rev-1"], ["rev-2"]]);
    expect(set.mock.calls[1][0].recentVoteReceipts).toEqual([
      otherReceipt,
      expect.any(String),
    ]);
  });

  it("bounds conflict retries and does not issue a cookie on failure", async () => {
    getDocument.mockResolvedValue(result());
    commit.mockRejectedValue({ statusCode: 409 });
    const response = await POST(post(attempt));
    expect(response.status).toBe(409);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(commit).toHaveBeenCalledTimes(3);
  });

  it("rejects overlapping copies of an attempt before a second lookup, then releases the guard", async () => {
    let release!: (value: boolean) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    const first = POST(post(attempt));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect((await POST(post(attempt))).status).toBe(409);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release(false);
    expect((await first).status).toBe(404);
    getDocument.mockResolvedValue(result());
    commit.mockImplementation(async () =>
      result(
        "rev-2",
        { yes: 5, no: 2 },
        set.mock.calls[0][0].recentVoteReceipts,
      ),
    );
    expect((await POST(post(attempt))).status).toBe(200);
  });

  it("initializes a new result before applying the revision-checked patch", async () => {
    getDocument
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(result("rev-1", { yes: 0, no: 0 }));
    commit.mockImplementation(async () =>
      result(
        "rev-2",
        { yes: 1, no: 0 },
        set.mock.calls[0][0].recentVoteReceipts,
      ),
    );
    expect((await POST(post(attempt))).status).toBe(200);
    expect(createIfNotExists).toHaveBeenCalledTimes(1);
    expect(ifRevisionId).toHaveBeenCalledWith("rev-1");
  });

  it("does not accept a mutation response that omits the stored receipt", async () => {
    getDocument.mockResolvedValue(result());
    commit.mockResolvedValue(result("rev-2", { yes: 5, no: 2 }));
    const response = await POST(post(attempt));
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("does not change older signed cookies or expose receipts in status results", async () => {
    const old = await POST(post());
    const cookie = responseCookie(old);
    getDocument.mockResolvedValue(
      result("rev-2", { yes: 5, no: 2 }, ["f".repeat(64)]),
    );
    const response = await POST(post(attempt, cookie));
    expect(await response.json()).toEqual({
      votes: { yes: 5, no: 2 },
      alreadyVoted: true,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(ifRevisionId).not.toHaveBeenCalled();
    expect(await (await GET(get(cookie))).json()).toEqual({
      votes: { yes: 5, no: 2 },
      alreadyVoted: true,
    });
  });

  it("rejects excessive votes and status requests before Sanity; their budgets are independent", async () => {
    vi.stubEnv("VERCEL", "1");
    const vote = post();
    const status = get();
    for (const req of [vote, status])
      req.headers.set("x-vercel-forwarded-for", "192.0.2.1");
    for (let i = 0; i < API_RATE_POLICIES.pollVote.perClient; i++)
      expect(limitApiRequest("pollVote", vote)).toBeNull();
    const rejected = await POST(vote);
    expect(rejected.status).toBe(429);
    expect(rejected.headers.get("retry-after")).toBeTruthy();
    expect(vote.bodyUsed).toBe(false);
    expect(rejected.headers.get("set-cookie")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect((await GET(status)).status).toBe(200);
    fetchMock.mockClear();
    getDocument.mockClear();
    for (let i = 1; i < API_RATE_POLICIES.pollStatus.perClient; i++)
      expect(limitApiRequest("pollStatus", status)).toBeNull();
    expect((await GET(status)).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getDocument).not.toHaveBeenCalled();
  });
});
