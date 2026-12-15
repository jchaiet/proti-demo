import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headersGet: vi.fn(),
  buildRobotsConfig: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: mocks.headersGet,
  }),
}));

vi.mock("@/cms/resolvers/search-engine", () => ({
  buildRobotsConfig: mocks.buildRobotsConfig,
}));

import robots from "./robots";

beforeEach(() => {
  mocks.headersGet.mockReset();
  mocks.buildRobotsConfig.mockReset();
  mocks.buildRobotsConfig.mockResolvedValue({
    rules: {
      userAgent: "*",
      allow: "/",
    },
  });
});

it("ignores forwarded host values and uses the normalized Host", async () => {
  mocks.headersGet.mockImplementation((name: string) => {
    if (name === "x-forwarded-host") {
      return "other.example.com, internal.example.com";
    }

    if (name === "host") {
      return "EXAMPLE.COM.:443";
    }

    return null;
  });

  await robots();

  expect(mocks.buildRobotsConfig).toHaveBeenCalledWith("example.com:443");
});

it("uses the Host header when no forwarded value is supplied", async () => {
  mocks.headersGet.mockImplementation((name: string) =>
    name === "host" ? "example.com" : null,
  );

  await robots();

  expect(mocks.buildRobotsConfig).toHaveBeenCalledWith("example.com");
});

it.each([null, "example.com/path", "example.com, other.test"])(
  "passes an empty host for invalid or missing Host (%s)",
  async (host) => {
    mocks.headersGet.mockImplementation((name: string) =>
      name === "host" ? host : "example.com",
    );
    await robots();
    expect(mocks.buildRobotsConfig).toHaveBeenCalledWith("");
  },
);
