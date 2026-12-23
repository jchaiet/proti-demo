import { describe, expect, it } from "vitest";

import { parsePositiveInt, searchParamRecordToUrlSearchParams } from "./params";

describe("searchParamRecordToUrlSearchParams", () => {
  it("preserves repeated parameters", () => {
    const params = searchParamRecordToUrlSearchParams({
      q: "nutrition",
      taxonomy: ["food", "health"],
      page: "2",
    });

    expect(params.get("q")).toBe("nutrition");
    expect(params.getAll("taxonomy")).toEqual(["food", "health"]);
    expect(params.get("page")).toBe("2");
  });

  it("supports missing records and preserves empty scalar values", () => {
    expect(searchParamRecordToUrlSearchParams().toString()).toBe("");

    const params = searchParamRecordToUrlSearchParams({
      q: "",
      missing: undefined,
      taxonomy: [],
    });

    expect(params.get("q")).toBe("");
    expect(params.has("missing")).toBe(false);
    expect(params.has("taxonomy")).toBe(false);
  });
});

describe("parsePositiveInt", () => {
  it.each([null, "", "0", "-2", "invalid"])(
    "uses the supplied fallback for %s",
    (value) => {
      expect(parsePositiveInt(value, 12)).toBe(12);
    },
  );

  it("preserves the existing base-10 parseInt behavior", () => {
    expect(parsePositiveInt("2", 1)).toBe(2);
    expect(parsePositiveInt(" 12items", 1)).toBe(12);
    expect(parsePositiveInt("3.5", 1)).toBe(3);
  });
});
