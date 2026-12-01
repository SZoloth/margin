export type MarginEntryKind = "note" | "must-fix" | "should-fix" | "nice-to-fix";

/** Lower keeps its place longer when a room runs out: Sam's notes, then hard catches, then soft ones. */
export const PRIORITY: Record<MarginEntryKind, number> = {
  note: 0,
  "must-fix": 1,
  "should-fix": 2,
  "nice-to-fix": 3,
};

/** Height of the "+N more" chip. */
export const FOLD_CHIP_HEIGHT = 22;

export interface MarginEntry {
  id: string;
  kind: MarginEntryKind;
  /** Top of the marked passage's first line. */
  anchorTop: number;
  /** Height of the entry as it rests (notes clamped to three lines). */
  height: number;
  /** The top-level block the passage sits in. */
  roomKey: string;
}

export interface Room {
  key: string;
  /** Lowest line the room's entries may reach: min(next marked passage's top - 4, own block bottom + 72). */
  bottom: number;
}

export interface MarginFold {
  roomKey: string;
  top: number;
  /** Entries the room cannot show at rest. */
  hidden: number;
  /** True when the room is expanded and the chip reads "Show less". */
  open: boolean;
}

export interface MarginLayout {
  placed: { id: string; top: number }[];
  folds: MarginFold[];
}

/**
 * Places margin entries beside their passages without overlap. Within a
 * room, entries are kept by priority until the stack in reading order (each
 * at max(anchorTop, floor)) no longer fits above the room's bottom, and a
 * "+N more" chip takes the space of what folded. At least one entry always
 * shows. An expanded room shows everything and gets a "Show less" chip.
 * Shown entries keep reading order, and each room starts below the one above.
 */
export function placeMargin(
  entries: MarginEntry[],
  rooms: Room[],
  expanded: ReadonlySet<string>,
  gap: number,
): MarginLayout {
  const bottoms = new Map(rooms.map((r) => [r.key, r.bottom]));
  const order = new Map(entries.map((e, i) => [e.id, i]));
  const reading = (a: MarginEntry, b: MarginEntry) => a.anchorTop - b.anchorTop || order.get(a.id)! - order.get(b.id)!;

  const byRoom = new Map<string, MarginEntry[]>();
  for (const e of entries) {
    const list = byRoom.get(e.roomKey);
    if (list) list.push(e);
    else byRoom.set(e.roomKey, [e]);
  }
  const groups = [...byRoom.entries()]
    .map(([key, list]) => ({ key, list: list.sort(reading) }))
    .sort((a, b) => a.list[0]!.anchorTop - b.list[0]!.anchorTop);

  const placed: MarginLayout["placed"] = [];
  const folds: MarginFold[] = [];
  const reserve = FOLD_CHIP_HEIGHT + gap;
  let floor = -Infinity;

  for (const { key, list } of groups) {
    const bottom = bottoms.get(key) ?? Infinity;
    const stackEnd = (set: MarginEntry[]) => {
      let f = floor;
      for (const e of set) f = Math.max(e.anchorTop, f) + e.height + gap;
      return f - gap;
    };

    const ranked = [...list].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || reading(a, b));
    let keep = ranked;
    while (keep.length > 1) {
      const folding = keep.length < list.length;
      if (stackEnd([...keep].sort(reading)) + (folding ? reserve : 0) <= bottom) break;
      keep = keep.slice(0, -1);
    }

    const folded = list.length - keep.length;
    const open = folded > 0 && expanded.has(key);
    const shown = open ? list : [...keep].sort(reading);
    for (const e of shown) {
      const top = Math.max(e.anchorTop, floor);
      placed.push({ id: e.id, top });
      floor = top + e.height + gap;
    }
    if (folded > 0) {
      folds.push({ roomKey: key, top: floor, hidden: folded, open });
      floor += reserve;
    }
  }

  return { placed, folds };
}
