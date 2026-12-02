import type { Tab, TabId } from "@/types/tab";

/** The open tabs read as a reading queue: what is open now, and what comes next. */
export interface QueueView {
  current: TabId | null;
  /** The queue read on from the current document, wrapping round. */
  upNext: TabId[];
}

export function queueView(tabs: readonly Pick<Tab, "id">[], activeId: TabId | null): QueueView {
  const at = tabs.findIndex((t) => t.id === activeId);
  if (at === -1) return { current: null, upNext: tabs.map((t) => t.id) };
  const ids = tabs.map((t) => t.id);
  return { current: activeId, upNext: [...ids.slice(at + 1), ...ids.slice(0, at)] };
}

/** The document that opens when the current one is done: the next in line, wrapping round. */
export function nextAfterDone(tabs: readonly Pick<Tab, "id">[], activeId: TabId | null): TabId | null {
  const { current, upNext } = queueView(tabs, activeId);
  return current ? (upNext[0] ?? null) : null;
}

/** ⌘1 is the current document, ⌘2 the first in Up next, and so on. */
export function tabForShortcut(tabs: readonly Pick<Tab, "id">[], activeId: TabId | null, digit: number): TabId | null {
  const { current, upNext } = queueView(tabs, activeId);
  return [...(current ? [current] : []), ...upNext][digit - 1] ?? null;
}

/**
 * The reorder moves that swap an Up next item with its neighbour in the queue
 * order (-1 up, 1 down), as `reorderTabs(from, to)` calls. Null at either end
 * of Up next, and for the current document, which has no place to move to.
 * Swapping array slots keeps the order right when the neighbour is across the wrap.
 */
export function swapInQueue(
  tabs: readonly Pick<Tab, "id">[],
  activeId: TabId | null,
  id: TabId,
  direction: -1 | 1,
): [from: number, to: number][] | null {
  const { upNext } = queueView(tabs, activeId);
  const at = upNext.indexOf(id);
  const neighbour = upNext[at + direction];
  if (at === -1 || neighbour === undefined) return null;
  const a = tabs.findIndex((t) => t.id === id);
  const b = tabs.findIndex((t) => t.id === neighbour);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return ([[lo, hi], [hi - 1, lo]] as [number, number][]).filter(([from, to]) => from !== to);
}
