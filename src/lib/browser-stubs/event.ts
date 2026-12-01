/**
 * Browser mock for @tauri-apps/api/event
 *
 * Handlers are kept so dev tooling can simulate backend events, e.g.
 * `window.__marginEmit("file-changed", { path })` to trigger diff review.
 */

type Handler = (event: { event: string; payload: unknown }) => void;

const handlers = new Map<string, Set<Handler>>();

export function listen(
  event: string,
  handler: (...args: unknown[]) => void,
): Promise<() => void> {
  const set = handlers.get(event) ?? new Set<Handler>();
  set.add(handler as Handler);
  handlers.set(event, set);
  return Promise.resolve(() => {
    set.delete(handler as Handler);
  });
}

export function emit(event?: string, payload?: unknown): Promise<void> {
  if (event) handlers.get(event)?.forEach((h) => h({ event, payload }));
  return Promise.resolve();
}

if (typeof window !== "undefined") {
  (window as unknown as { __marginEmit: typeof emit }).__marginEmit = emit;
}
