export interface CatchRange {
  from: number;
  to: number;
}

/**
 * The catch keyboard navigation moves to. Wraps around at either end. With
 * nothing focused it starts from the caret: forward picks the first catch at
 * or after it, backward the last one that ends before it.
 */
export function nextCatch(catches: readonly CatchRange[], current: CatchRange | null, dir: 1 | -1, caret: number): CatchRange | null {
  if (catches.length === 0) return null;
  // Two rules on one passage are one stop.
  const sorted = [...catches]
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .filter((c, i, all) => i === 0 || c.from !== all[i - 1]!.from || c.to !== all[i - 1]!.to);
  const at = current ? sorted.findIndex((c) => c.from === current.from && c.to === current.to) : -1;
  if (at >= 0) return sorted[(at + dir + sorted.length) % sorted.length]!;
  if (current) {
    // The focused catch is gone (accepted or edited): step from where it was.
    const after = sorted.findIndex((c) => c.from >= current.from);
    if (dir === 1) return sorted[after >= 0 ? after : 0]!;
    return sorted[(after >= 0 ? after : sorted.length) - 1] ?? sorted[sorted.length - 1]!;
  }
  if (dir === 1) return sorted.find((c) => c.from >= caret) ?? sorted[0]!;
  return [...sorted].reverse().find((c) => c.to <= caret) ?? sorted[sorted.length - 1]!;
}
