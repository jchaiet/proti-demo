// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PreparedSearchCache } from "./search-prepared-cache";

describe("prepared Search index retention", () => {
  const limits = { maxBytes: 10, maxEntries: 2, retentionMs: 60 };

  it("uses revision equality rather than source object identity, including empty indexes", () => {
    const cache = new PreparedSearchCache<readonly string[]>(limits);
    cache.write("site/en/public", "a,b,c", [], 1);
    expect(cache.read("site/en/public", "a,b,c")).toEqual([]);
    expect(cache.read("site/en/public", "a,b,d")).toBeUndefined();
    expect(cache.read("site/en/public", "a,b,c")).toBeUndefined();
  });

  it("evicts the least recently used scope when the entry count is exceeded", () => {
    const cache = new PreparedSearchCache<string>(limits);
    cache.write("a", "r", "A", 1);
    cache.write("b", "r", "B", 1);
    expect(cache.read("a", "r")).toBe("A");
    cache.write("c", "r", "C", 1);
    expect(cache.read("b", "r")).toBeUndefined();
    expect(cache.read("a", "r")).toBe("A");
    expect(cache.read("c", "r")).toBe("C");
  });

  it("evicts by total estimated bytes and rejects an oversize replacement", () => {
    const cache = new PreparedSearchCache<string>(limits);
    cache.write("a", "r", "A", 6);
    cache.write("b", "r", "B", 5);
    expect(cache.read("a", "r")).toBeUndefined();
    expect(cache.read("b", "r")).toBe("B");
    cache.write("b", "r2", "large", 11);
    expect(cache.read("b", "r")).toBeUndefined();
    expect(cache.read("b", "r2")).toBeUndefined();
    cache.write("c", "r", "C", 10);
    expect(cache.read("c", "r")).toBe("C");
  });

  it("does not extend retention on hits and can rebuild from the same source snapshot", () => {
    let now = 0;
    const cache = new PreparedSearchCache<string>(limits, () => now);
    cache.write("a", "r", "A", 1);
    now = 59;
    expect(cache.read("a", "r")).toBe("A");
    now = 60;
    expect(cache.read("a", "r")).toBeUndefined();
    cache.write("a", "r", "A", 1);
    expect(cache.read("a", "r")).toBe("A");
  });
});
