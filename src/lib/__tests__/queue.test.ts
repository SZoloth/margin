import { describe, it, expect } from "vitest";
import { nextAfterDone, queueView, swapInQueue, tabForShortcut } from "../queue";

const tabs = ["a", "b", "c", "d"].map((id) => ({ id }));

describe("queueView", () => {
  it("reads on from the current document", () => {
    expect(queueView(tabs, "b")).toEqual({ current: "b", upNext: ["c", "d", "a"] });
  });

  it("starts at the head of the queue", () => {
    expect(queueView(tabs, "a")).toEqual({ current: "a", upNext: ["b", "c", "d"] });
  });

  it("wraps round from the last document", () => {
    expect(queueView(tabs, "d")).toEqual({ current: "d", upNext: ["a", "b", "c"] });
  });

  it("has nothing up next for a single tab", () => {
    expect(queueView([{ id: "a" }], "a")).toEqual({ current: "a", upNext: [] });
  });

  it("has no current document when nothing is active", () => {
    expect(queueView(tabs, null)).toEqual({ current: null, upNext: ["a", "b", "c", "d"] });
    expect(queueView(tabs, "gone").current).toBeNull();
  });

  it("is empty for no tabs", () => {
    expect(queueView([], null)).toEqual({ current: null, upNext: [] });
  });
});

describe("nextAfterDone", () => {
  it("is the item after the current one", () => {
    expect(nextAfterDone(tabs, "b")).toBe("c");
  });

  it("wraps round from the last tab to the first", () => {
    expect(nextAfterDone(tabs, "d")).toBe("a");
  });

  it("is nothing when the only tab is done", () => {
    expect(nextAfterDone([{ id: "a" }], "a")).toBeNull();
  });

  it("is nothing when no tab is active", () => {
    expect(nextAfterDone(tabs, null)).toBeNull();
    expect(nextAfterDone([], null)).toBeNull();
  });
});

describe("tabForShortcut", () => {
  it("maps 1 to the current document and 2 to the first up next", () => {
    expect(tabForShortcut(tabs, "c", 1)).toBe("c");
    expect(tabForShortcut(tabs, "c", 2)).toBe("d");
    expect(tabForShortcut(tabs, "c", 3)).toBe("a");
    expect(tabForShortcut(tabs, "c", 4)).toBe("b");
  });

  it("is nothing past the end of the queue", () => {
    expect(tabForShortcut(tabs, "c", 5)).toBeNull();
    expect(tabForShortcut([], null, 1)).toBeNull();
  });
});

describe("swapInQueue", () => {
  // Applies the moves the way reorderTabs does: remove, then insert.
  const apply = (moves: [number, number][] | null) => {
    const ids = tabs.map((t) => t.id);
    for (const [from, to] of moves ?? []) ids.splice(to, 0, ids.splice(from, 1)[0]!);
    return ids;
  };

  it("moves an item down by swapping it with the next one", () => {
    // current a, up next b c d: b down gives c b d
    const ids = apply(swapInQueue(tabs, "a", "b", 1));
    expect(queueView(ids.map((id) => ({ id })), "a").upNext).toEqual(["c", "b", "d"]);
  });

  it("moves an item up", () => {
    const ids = apply(swapInQueue(tabs, "a", "d", -1));
    expect(queueView(ids.map((id) => ({ id })), "a").upNext).toEqual(["b", "d", "c"]);
  });

  it("swaps across the wrap and keeps the current document in place in the cycle", () => {
    // current c, up next d a b: a up gives a d b
    const ids = apply(swapInQueue(tabs, "c", "a", -1));
    expect(queueView(ids.map((id) => ({ id })), "c").upNext).toEqual(["a", "d", "b"]);
  });

  it("does not move past either end of Up next", () => {
    expect(swapInQueue(tabs, "a", "b", -1)).toBeNull();
    expect(swapInQueue(tabs, "a", "d", 1)).toBeNull();
  });

  it("does not move the current document or an unknown one", () => {
    expect(swapInQueue(tabs, "a", "a", 1)).toBeNull();
    expect(swapInQueue(tabs, "a", "zzz", 1)).toBeNull();
  });
});
