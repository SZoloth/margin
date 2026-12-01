import { describe, it, expect } from "vitest";
import { FOLD_CHIP_HEIGHT, placeMargin, type MarginEntry, type MarginEntryKind } from "../sidenote-layout";

const GAP = 6;

function entry(id: string, kind: MarginEntryKind, anchorTop: number, roomKey = "a", height = 20): MarginEntry {
  return { id, kind, anchorTop, height, roomKey };
}

function tops(layout: ReturnType<typeof placeMargin>) {
  return Object.fromEntries(layout.placed.map((p) => [p.id, p.top]));
}

/** Every shown entry and chip as a [top, bottom] span, in placement order. */
function spans(layout: ReturnType<typeof placeMargin>, entries: MarginEntry[]) {
  const height = new Map(entries.map((e) => [e.id, e.height]));
  return [
    ...layout.placed.map((p) => [p.top, p.top + height.get(p.id)!] as const),
    ...layout.folds.map((f) => [f.top, f.top + FOLD_CHIP_HEIGHT] as const),
  ].sort((a, b) => a[0] - b[0]);
}

function expectNoOverlap(layout: ReturnType<typeof placeMargin>, entries: MarginEntry[]) {
  const s = spans(layout, entries);
  for (let i = 1; i < s.length; i++) expect(s[i]![0]).toBeGreaterThanOrEqual(s[i - 1]![1]);
}

describe("placeMargin", () => {
  it("keeps entries level with their passages when there is room", () => {
    const entries = [entry("n1", "note", 0), entry("n2", "note", 100, "b")];
    const layout = placeMargin(entries, [{ key: "a", bottom: 90 }, { key: "b", bottom: 190 }], new Set(), GAP);
    expect(tops(layout)).toEqual({ n1: 0, n2: 100 });
    expect(layout.folds).toEqual([]);
  });

  it("never overlaps: an entry that would collide starts below the one above", () => {
    const entries = [
      entry("a", "note", 0, "a", 40),
      entry("b", "must-fix", 10, "a"),
      entry("c", "should-fix", 30, "a"),
      entry("d", "note", 40, "b"),
    ];
    const layout = placeMargin(entries, [{ key: "a", bottom: 500 }, { key: "b", bottom: 500 }], new Set(), GAP);
    expect(tops(layout)).toEqual({ a: 0, b: 46, c: 72, d: 98 });
    expectNoOverlap(layout, entries);
  });

  it("keeps reading order whatever order the entries arrive in", () => {
    const entries = [entry("late", "note", 60), entry("early", "must-fix", 0), entry("mid", "should-fix", 30)];
    const layout = placeMargin(entries, [{ key: "a", bottom: 500 }], new Set(), GAP);
    expect(layout.placed.map((p) => p.id)).toEqual(["early", "mid", "late"]);
  });

  it("folds the lowest priority first and keeps a note when catches fold", () => {
    // Room fits two 20px entries and the chip, not three.
    const entries = [
      entry("nice", "nice-to-fix", 0),
      entry("note", "note", 10),
      entry("must", "must-fix", 20),
      entry("should", "should-fix", 30),
    ];
    const layout = placeMargin(entries, [{ key: "a", bottom: 90 }], new Set(), GAP);
    const shown = layout.placed.map((p) => p.id);
    expect(shown).toEqual(["note", "must"]);
    expect(layout.folds).toEqual([{ roomKey: "a", top: expect.any(Number), hidden: 2, open: false }]);
    expectNoOverlap(layout, entries);
    expect(layout.folds[0]!.top).toBeLessThanOrEqual(90 - FOLD_CHIP_HEIGHT);
  });

  it("shows everything in an expanded room and adds a Show less chip", () => {
    const entries = [
      entry("nice", "nice-to-fix", 0),
      entry("note", "note", 10),
      entry("must", "must-fix", 20),
      entry("should", "should-fix", 30),
    ];
    const rooms = [{ key: "a", bottom: 90 }];
    const layout = placeMargin(entries, rooms, new Set(["a"]), GAP);
    expect(layout.placed.map((p) => p.id)).toEqual(["nice", "note", "must", "should"]);
    expect(layout.folds).toEqual([{ roomKey: "a", top: expect.any(Number), hidden: 2, open: true }]);
    expectNoOverlap(layout, entries);
  });

  it("keeps entries that fit exactly: the gap after the last one is not part of the stack", () => {
    const entries = [entry("a", "note", 0), entry("b", "must-fix", 0)];
    const layout = placeMargin(entries, [{ key: "a", bottom: 20 + GAP + 20 }], new Set(), GAP);
    expect(layout.placed.map((p) => p.id)).toEqual(["a", "b"]);
    expect(layout.folds).toEqual([]);
  });

  it("pushes the next room down past an expanded one", () => {
    const entries = [
      entry("a1", "note", 0),
      entry("a2", "must-fix", 5),
      entry("a3", "should-fix", 10),
      entry("b1", "note", 50, "b"),
    ];
    const rooms = [{ key: "a", bottom: 40 }, { key: "b", bottom: 300 }];
    const collapsed = placeMargin(entries, rooms, new Set(), GAP);
    const expanded = placeMargin(entries, rooms, new Set(["a"]), GAP);
    expect(tops(expanded).b1).toBeGreaterThan(tops(collapsed).b1!);
    expectNoOverlap(expanded, entries);
  });

  it("always shows at least one entry, even where nothing fits", () => {
    const entries = [entry("only-note", "note", 0, "a", 200), entry("catch", "must-fix", 10, "a", 200)];
    const layout = placeMargin(entries, [{ key: "a", bottom: 20 }], new Set(), GAP);
    expect(layout.placed.map((p) => p.id)).toEqual(["only-note"]);
    expect(layout.folds[0]).toMatchObject({ hidden: 1, open: false });
  });

  it("adds no chip when an expanded room would not fold anyway", () => {
    const layout = placeMargin([entry("n", "note", 0)], [{ key: "a", bottom: 500 }], new Set(["a"]), GAP);
    expect(layout.folds).toEqual([]);
  });

  it("treats a room with no stated bottom as unbounded", () => {
    const entries = [entry("a", "note", 0), entry("b", "must-fix", 5), entry("c", "should-fix", 10)];
    const layout = placeMargin(entries, [], new Set(), GAP);
    expect(layout.placed).toHaveLength(3);
    expect(layout.folds).toEqual([]);
  });

  it("handles no entries", () => {
    expect(placeMargin([], [], new Set(), GAP)).toEqual({ placed: [], folds: [] });
  });
});
