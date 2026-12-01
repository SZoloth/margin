import { describe, it, expect } from "vitest";
import { stackSidenotes } from "../sidenote-layout";

describe("stackSidenotes", () => {
  it("keeps notes at their marks when there is room", () => {
    expect(stackSidenotes([{ top: 0, height: 20 }, { top: 100, height: 20 }], 12)).toEqual([0, 100]);
  });

  it("pushes a note below the one above when they would overlap", () => {
    expect(stackSidenotes([{ top: 0, height: 40 }, { top: 10, height: 20 }, { top: 30, height: 20 }], 12)).toEqual([
      0, 52, 84,
    ]);
  });

  it("stacks in document order whatever order the marks arrive in", () => {
    expect(stackSidenotes([{ top: 50, height: 20 }, { top: 0, height: 60 }], 10)).toEqual([70, 0]);
  });

  it("handles no notes", () => {
    expect(stackSidenotes([], 12)).toEqual([]);
  });
});
