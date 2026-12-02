import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { useTabLoader, type TabRead } from "../useTabLoader";
import type { Document } from "@/types/document";
import type { Tab, TabCache, TabId } from "@/types/tab";

const doc = (id: string): Document => ({
  id: `doc-${id}`,
  source: "file",
  file_path: `/notes/${id}.md`,
  keep_local_id: null,
  title: `${id}.md`,
  author: null,
  url: null,
  word_count: 1,
  last_opened_at: 0,
  created_at: 0,
});

const tab = (id: string): Tab => ({
  id,
  documentId: `doc-${id}`,
  title: `${id}.md`,
  source: "file",
  isDirty: false,
  order: 0,
});

const cached = (id: string, over: Partial<TabCache> = {}): TabCache => ({
  document: doc(id),
  content: `text of ${id}`,
  filePath: `/notes/${id}.md`,
  isDirty: false,
  highlights: [],
  marginNotes: [],
  annotationsLoaded: true,
  scrollPosition: 0,
  ...over,
});

const read = (id: string, content: string): TabRead => ({ doc: doc(id), content, filePath: `/notes/${id}.md`, listedAs: `doc-${id}` });

interface Deferred {
  resolve: (r: TabRead) => void;
  reject: (e: unknown) => void;
  promise: Promise<TabRead>;
}
const deferred = (): Deferred => {
  let resolve!: Deferred["resolve"];
  let reject!: Deferred["reject"];
  const promise = new Promise<TabRead>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { resolve, reject, promise };
};

/** The tab list and the activation effect App wires around the loader, with file reads the test settles by hand. */
function setup(opts: { tabs: string[]; loaded: string[]; active: string; from: string | null }) {
  // `from` is the tab the reader shows when the test starts; it comes up through the loader like any other switch.
  const reads: Record<string, Deferred[]> = {};
  const show = vi.fn<(r: TabRead) => void>();
  const showNothing = vi.fn();
  const onUnreadable = vi.fn<(t: Tab, e: unknown) => void>();
  const switched: TabId[] = [];

  const hook = renderHook(() => {
    const [tabs] = useState(() => opts.tabs.map(tab));
    const [active, setActive] = useState<TabId | null>(null);
    const caches = useRef(new Map(opts.loaded.map((id) => [id, cached(id)])));
    const prev = useRef<TabId | null>(null);

    const loader = useTabLoader({
      tabs,
      activeTabId: active,
      getCachedTab: (id) => caches.current.get(id),
      switchTab: (id) => {
        switched.push(id);
        setActive(id);
      },
      read: (t) => {
        const d = deferred();
        (reads[t.id] ??= []).push(d);
        return d.promise;
      },
      show,
      showNothing,
      onUnreadable,
    });

    useEffect(() => {
      if (!active || active === prev.current) return;
      prev.current = active;
      loader.activate(active);
    }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

    return { loader, tabs, active, go: (id: TabId) => setActive(id) };
  });

  if (opts.from && opts.tabs.includes(opts.from)) {
    act(() => hook.result.current.go(opts.from!));
    act(() => hook.result.current.go(opts.active));
  } else {
    act(() => hook.result.current.go(opts.active));
  }

  return { ...hook, reads, show, showNothing, onUnreadable, switched };
}

const settle = () => act(async () => { await Promise.resolve(); });

describe("useTabLoader", () => {
  it("locks the reader while a tab loads and unlocks it when the text arrives", async () => {
    const t = setup({ tabs: ["a", "b"], loaded: ["a"], active: "b", from: "a" });
    expect(t.result.current.loader.loadingTabId).toBe("b");
    await act(async () => t.reads.b![0]!.resolve(read("b", "fresh")));
    expect(t.show).toHaveBeenCalledWith(read("b", "fresh"));
    expect(t.result.current.loader.loadingTabId).toBeNull();
  });

  it("ignores an older read of a tab that was opened again", async () => {
    const t = setup({ tabs: ["a", "b"], loaded: ["a"], active: "b", from: "a" });
    act(() => t.result.current.go("a"));
    act(() => t.result.current.go("b"));
    expect(t.reads.b).toHaveLength(2);

    await act(async () => t.reads.b![1]!.resolve(read("b", "second read")));
    await act(async () => t.reads.b![0]!.resolve(read("b", "first read")));

    expect(t.show).toHaveBeenCalledTimes(1);
    expect(t.show).toHaveBeenCalledWith(read("b", "second read"));
  });

  it("does not let an older read finish a newer load", async () => {
    const t = setup({ tabs: ["a", "b"], loaded: ["a"], active: "b", from: "a" });
    act(() => t.result.current.go("a"));
    act(() => t.result.current.go("b"));
    await act(async () => t.reads.b![0]!.resolve(read("b", "first read")));
    expect(t.show).not.toHaveBeenCalled();
    expect(t.result.current.loader.loadingTabId).toBe("b");
  });

  it("ignores the failure of an older read", async () => {
    const t = setup({ tabs: ["a", "b"], loaded: ["a"], active: "b", from: "a" });
    act(() => t.result.current.go("a"));
    act(() => t.result.current.go("b"));
    await act(async () => t.reads.b![0]!.reject(new Error("gone")));
    await settle();
    expect(t.onUnreadable).not.toHaveBeenCalled();
    expect(t.switched).toEqual([]);
    expect(t.result.current.loader.loadingTabId).toBe("b");
  });

  it("goes back to a loaded tab when the read fails, not to one that never loaded", async () => {
    // Done on the tab the reader showed: b and c were restored from the last session and have no cache.
    const t = setup({ tabs: ["x", "b", "c"], loaded: ["x"], active: "b", from: "gone" });
    await act(async () => t.reads.b![0]!.reject(new Error("unreadable")));
    expect(t.switched).toEqual(["x"]);
    expect(t.reads.c).toBeUndefined();
  });

  it("returns to the tab the reader still shows when it is loaded", async () => {
    const t = setup({ tabs: ["a", "b", "z"], loaded: ["a", "z"], active: "b", from: "a" });
    await act(async () => t.reads.b![0]!.reject(new Error("unreadable")));
    expect(t.switched).toEqual(["a"]);
  });

  it("tries each of two unreadable tabs once, then empties the reader and keeps both in the queue", async () => {
    const t = setup({ tabs: ["b", "c"], loaded: [], active: "b", from: "gone" });
    await act(async () => t.reads.b![0]!.reject(new Error("b unreadable")));
    expect(t.switched).toEqual(["c"]);
    expect(t.reads.c).toHaveLength(1);

    await act(async () => t.reads.c![0]!.reject(new Error("c unreadable")));
    await settle();

    expect(t.reads.b).toHaveLength(1);
    expect(t.reads.c).toHaveLength(1);
    expect(t.onUnreadable).toHaveBeenCalledTimes(2);
    expect(t.showNothing).toHaveBeenCalled();
    // A read that fails is not a reason to drop the document from the queue: the file may only be offline.
    expect(t.result.current.tabs.map((x) => x.id)).toEqual(["b", "c"]);
    expect(t.result.current.loader.loadingTabId).toBeNull();
  });

  it("reads a tab again when the user comes back to it after every tab failed", async () => {
    const t = setup({ tabs: ["b", "c"], loaded: [], active: "b", from: "gone" });
    await act(async () => t.reads.b![0]!.reject(new Error("b unreadable")));
    await act(async () => t.reads.c![0]!.reject(new Error("c unreadable")));
    act(() => t.result.current.go("b"));
    expect(t.reads.b).toHaveLength(2);
    expect(t.result.current.loader.loadingTabId).toBe("b");
  });

  it("opens the next tab that reads after one that does not", async () => {
    const t = setup({ tabs: ["b", "c"], loaded: [], active: "b", from: "gone" });
    await act(async () => t.reads.b![0]!.reject(new Error("b unreadable")));
    await act(async () => t.reads.c![0]!.resolve(read("c", "c text")));
    expect(t.show).toHaveBeenCalledWith(read("c", "c text"));
    expect(t.result.current.loader.loadingTabId).toBeNull();
    expect(t.result.current.tabs.map((x) => x.id)).toEqual(["b", "c"]);
  });

  it("tries a tab again when the reader goes back to it later", async () => {
    const t = setup({ tabs: ["a", "b", "c"], loaded: ["a"], active: "b", from: "a" });
    await act(async () => t.reads.b![0]!.reject(new Error("unreadable")));
    expect(t.switched).toEqual(["a"]);
    act(() => t.result.current.go("b"));
    expect(t.reads.b).toHaveLength(2);
  });

  it("goes back to the tab still on screen when the user moved on before the first read finished", async () => {
    // a is on screen; b and c are asked for in quick succession; z is also loaded and next in line after c.
    const t = setup({ tabs: ["a", "b", "c", "z"], loaded: ["a", "z"], active: "b", from: "a" });
    act(() => t.result.current.go("c"));
    await act(async () => t.reads.c![0]!.reject(new Error("unreadable")));
    expect(t.switched).toEqual(["a"]);
  });

  it("lets go of a read when its tab is the last one and it closes", async () => {
    const t = setup({ tabs: ["b"], loaded: [], active: "b", from: null });
    expect(t.result.current.loader.loadingTabId).toBe("b");
    act(() => t.result.current.loader.cancel());
    expect(t.result.current.loader.loadingTabId).toBeNull();
    expect(t.result.current.loader.isLoading()).toBe(false);
    await act(async () => t.reads.b![0]!.resolve(read("b", "late")));
    expect(t.show).not.toHaveBeenCalled();
  });

  it("retries the one tab that failed, once the source is back", async () => {
    const t = setup({ tabs: ["b"], loaded: [], active: "b", from: null });
    await act(async () => t.reads.b![0]!.reject(new Error("offline")));
    expect(t.result.current.loader.loadingTabId).toBeNull();

    let started = false;
    act(() => { started = t.result.current.loader.retry("b"); });
    expect(started).toBe(true);
    expect(t.reads.b).toHaveLength(2);
    expect(t.result.current.loader.loadingTabId).toBe("b");

    await act(async () => t.reads.b![1]!.resolve(read("b", "back online")));
    expect(t.show).toHaveBeenCalledWith(read("b", "back online"));
    expect(t.result.current.loader.loadingTabId).toBeNull();
  });

  it("has nothing to retry on a tab that is loading or loaded", async () => {
    const t = setup({ tabs: ["a", "b"], loaded: ["a"], active: "b", from: "a" });
    expect(t.result.current.loader.retry("b")).toBe(false);
    expect(t.result.current.loader.retry("a")).toBe(false);
    expect(t.reads.b).toHaveLength(1);
  });

  it("ignores a read for a tab that is no longer the open one, before its switch has been handled", async () => {
    const reads: Deferred[] = [];
    const show = vi.fn();
    const onUnreadable = vi.fn();
    const base = {
      tabs: [tab("b"), tab("c")],
      getCachedTab: () => undefined,
      switchTab: vi.fn(),
      read: () => {
        const d = deferred();
        reads.push(d);
        return d.promise;
      },
      show,
      showNothing: vi.fn(),
      onUnreadable,
    };
    const { result, rerender } = renderHook((props: { activeTabId: TabId | null }) => useTabLoader({ ...base, ...props }), {
      initialProps: { activeTabId: "b" as TabId | null },
    });
    act(() => { result.current.activate("b"); });
    // The queue moved on to c, and the activation for c has not run yet.
    rerender({ activeTabId: "c" });
    await act(async () => reads[0]!.resolve(read("b", "stale")));
    expect(show).not.toHaveBeenCalled();
    expect(result.current.loadingTabId).toBe("b");

    act(() => { result.current.activate("c"); });
    rerender({ activeTabId: "b" });
    await act(async () => reads[1]!.reject(new Error("unreadable")));
    expect(onUnreadable).not.toHaveBeenCalled();
    expect(base.switchTab).not.toHaveBeenCalled();
  });
});
