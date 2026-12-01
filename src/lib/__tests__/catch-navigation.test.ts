import { describe, it, expect } from "vitest";
import { nextCatch } from "../catch-navigation";

const A = { from: 5, to: 10 };
const B = { from: 20, to: 25 };
const C = { from: 40, to: 45 };

describe("nextCatch", () => {
  it("returns null when there is nothing to step to", () => {
    expect(nextCatch([], null, 1, 0)).toBeNull();
  });

  it("starts from the caret when nothing is focused", () => {
    expect(nextCatch([C, A, B], null, 1, 12)).toEqual(B);
    expect(nextCatch([C, A, B], null, -1, 30)).toEqual(B);
  });

  it("wraps around at either end", () => {
    expect(nextCatch([A, B, C], C, 1, 0)).toEqual(A);
    expect(nextCatch([A, B, C], A, -1, 0)).toEqual(C);
    expect(nextCatch([A, B, C], null, 1, 100)).toEqual(A);
    expect(nextCatch([A, B, C], null, -1, 0)).toEqual(C);
  });

  it("steps in reading order whatever order the catches arrive in", () => {
    expect(nextCatch([C, A, B], A, 1, 0)).toEqual(B);
    expect(nextCatch([C, A, B], B, 1, 0)).toEqual(C);
    expect(nextCatch([C, A, B], B, -1, 0)).toEqual(A);
  });

  it("steps from where an accepted catch used to be", () => {
    expect(nextCatch([A, C], B, 1, 0)).toEqual(C);
    expect(nextCatch([A, C], B, -1, 0)).toEqual(A);
    expect(nextCatch([A], B, 1, 0)).toEqual(A);
  });

  it("treats two rules on one passage as one stop", () => {
    expect(nextCatch([A, A, B], A, 1, 0)).toEqual(B);
    expect(nextCatch([A, B, B, C], B, 1, 0)).toEqual(C);
  });
});
