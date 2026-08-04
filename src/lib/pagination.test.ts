import { describe, it, expect } from "vitest";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  parsePagination,
  paginatedResponse,
  pageSizeOrDefault,
} from "./pagination";

describe("parsePagination", () => {
  it("returns null when searchParams is null or undefined", () => {
    expect(parsePagination(null)).toBeNull();
    expect(parsePagination(undefined)).toBeNull();
  });

  it("returns null when no limit param is present (legacy array shape)", () => {
    expect(parsePagination(new URLSearchParams("offset=10"))).toBeNull();
  });

  it("returns null for an empty limit", () => {
    expect(parsePagination(new URLSearchParams("limit="))).toBeNull();
  });

  it("parses limit and offset", () => {
    const params = parsePagination(new URLSearchParams("limit=25&offset=10"));
    expect(params).toEqual({ limit: 25, offset: 10 });
  });

  it("defaults offset to 0 when absent", () => {
    const params = parsePagination(new URLSearchParams("limit=25"));
    expect(params).toEqual({ limit: 25, offset: 0 });
  });

  it("clamps limit to the max page size", () => {
    const params = parsePagination(new URLSearchParams(`limit=${MAX_PAGE_SIZE + 1000}`));
    expect(params!.limit).toBe(MAX_PAGE_SIZE);
  });

  it("clamps limit to a minimum of 1", () => {
    const params = parsePagination(new URLSearchParams("limit=0"));
    expect(params!.limit).toBe(1);
  });

  it("falls back to the default page size for a non-numeric limit", () => {
    const params = parsePagination(new URLSearchParams("limit=abc"));
    expect(params!.limit).toBe(DEFAULT_PAGE_SIZE);
  });

  it("clamps negative offsets to 0", () => {
    const params = parsePagination(new URLSearchParams("limit=5&offset=-3"));
    expect(params!.offset).toBe(0);
  });

  it("falls back offset to 0 for a non-numeric value", () => {
    const params = parsePagination(new URLSearchParams("limit=5&offset=x"));
    expect(params!.offset).toBe(0);
  });
});

describe("paginatedResponse", () => {
  it("sets hasMore true when more rows remain", () => {
    const res = paginatedResponse([1, 2, 3], 10, { limit: 3, offset: 0 });
    expect(res).toEqual({
      items: [1, 2, 3],
      total: 10,
      limit: 3,
      offset: 0,
      hasMore: true,
    });
  });

  it("sets hasMore false on the last page", () => {
    const res = paginatedResponse([1, 2, 3], 3, { limit: 3, offset: 0 });
    expect(res.hasMore).toBe(false);
  });
});

describe("pageSizeOrDefault", () => {
  it("returns the provided limit when present", () => {
    expect(pageSizeOrDefault(25)).toBe(25);
  });

  it("returns the max page size when null", () => {
    expect(pageSizeOrDefault(null)).toBe(MAX_PAGE_SIZE);
  });
});
