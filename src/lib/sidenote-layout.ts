/**
 * Places sidenotes beside their passages without overlap. Notes keep
 * document order; each sits at its mark's top unless the note above would
 * overlap it, in which case it starts `gap` px below that note.
 */
export function stackSidenotes(
  items: { top: number; height: number }[],
  gap: number,
): number[] {
  const order = items.map((_, i) => i).sort((a, b) => items[a]!.top - items[b]!.top);
  const tops = new Array<number>(items.length);
  let floor = -Infinity;
  for (const i of order) {
    const top = Math.max(items[i]!.top, floor);
    tops[i] = top;
    floor = top + items[i]!.height + gap;
  }
  return tops;
}
