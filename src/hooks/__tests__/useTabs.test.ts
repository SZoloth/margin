import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useTabs } from "../useTabs";
import type { SnapshotData } from "../useTabs";
import type { Document } from "@/types/document";
import type { PersistedTab } from "@/types/tab";

// Mock tauri-commands
const mockGetOpenTabs = vi.fn();
const mockSaveOpenTabs = vi.fn();
const mockGetRecentDocuments = vi.fn();
const mockReadFile = vi.fn();
vi.mock("@/lib/tauri-commands", () => ({
  getOpenTabs: (...args: unknown[]) => mockGetOpenTabs(...args),
  saveOpenTabs: (...args: unknown[]) => mockSaveOpenTabs(...args),
  getRecentDocuments: (...args: unknown[]) => mockGetRecentDocuments(...args),
  readFile: (...args: unknown[]) => mockReadFile(...args),
}));

// Mock @tauri-apps/plugin-fs — stat resolves by default (file exists)
const mockStat = vi.fn().mockResolvedValue({ mtime: new Date() });
vi.mock("@tauri-apps/plugin-fs", () => ({
  stat: (...args: unknown[]) => mockStat(...args),
}));

// Deterministic UUIDs
let uuidCounter = 0;
vi.stubGlobal("crypto", { randomUUID: () => `uuid-${++uuidCounter}` });

// Helpers
function makeDoc(id: string, title = "Doc"): Document {
  return {
    id,
    source: "file",
    file_path: `/tmp/${id}.md`,
    keep_local_id: null,
    title,
    author: null,
    url: null,
    word_count: 100,
    last_opened_at: Date.now(),
    created_at: Date.now(),
  };
}

function makePersistedTab(
  id: string,
  docId: string,
  order: number,
  active = false,
): PersistedTab {
  return {
    id,
    document_id: docId,
    tab_order: order,
    is_active: active,
    created_at: Date.now(),
  };
}

function makeSnapshotFn(): () => SnapshotData {
  return () => ({
    document: null,
    content: "",
    filePath: null,
    isDirty: false,
    highlights: [],
    marginNotes: [],
    annotationsLoaded: false,
    scrollPosition: 0,
  });
}

/** Flush all pending microtasks so async mount effects complete */
async function flushMount() {
  // Advance fake timers to resolve the setTimeout(0) inside act,
  // then flush the microtask queue for async effects.
  await act(async () => {
    vi.advanceTimersByTime(0);
    await vi.runAllTimersAsync();
  });
}

describe("useTabs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    uuidCounter = 0;
    mockGetOpenTabs.mockResolvedValue([]);
    mockSaveOpenTabs.mockResolvedValue(undefined);
    mockGetRecentDocuments.mockResolvedValue([]);
    mockReadFile.mockResolvedValue("");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ── Restore on mount ───────────────────────────────────────────

  describe("restore on mount", () => {
    it("restores persisted tabs with correct active tab", async () => {
      const docA = makeDoc("a", "Alpha");
      const docB = makeDoc("b", "Beta");
      mockGetOpenTabs.mockResolvedValue([
        makePersistedTab("t1", "a", 0, false),
        makePersistedTab("t2", "b", 1, true),
      ]);
      mockGetRecentDocuments.mockResolvedValue([docA, docB]);

      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      expect(result.current.tabs).toHaveLength(2);
      expect(result.current.tabs[0]!.id).toBe("t1");
      expect(result.current.tabs[1]!.id).toBe("t2");
      expect(result.current.activeTabId).toBe("t2");
      expect(result.current.isReady).toBe(true);
    });

    it("skips missing docs during restore", async () => {
      const docA = makeDoc("a", "Alpha");
      mockGetOpenTabs.mockResolvedValue([
        makePersistedTab("t1", "a", 0, true),
        makePersistedTab("t2", "missing", 1, false),
      ]);
      mockGetRecentDocuments.mockResolvedValue([docA]);

      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      expect(result.current.tabs).toHaveLength(1);
      expect(result.current.tabs[0]!.documentId).toBe("a");
      expect(result.current.isReady).toBe(true);
    });

    it("empty persisted tabs sets isReady immediately", async () => {
      mockGetOpenTabs.mockResolvedValue([]);

      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      expect(result.current.isReady).toBe(true);
      expect(result.current.tabs).toHaveLength(0);
    });

    it("preloads active tab content for file-source docs", async () => {
      const docA = makeDoc("a", "Alpha");
      mockGetOpenTabs.mockResolvedValue([
        makePersistedTab("t1", "a", 0, true),
      ]);
      mockGetRecentDocuments.mockResolvedValue([docA]);
      mockReadFile.mockResolvedValue("# Hello World");

      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const cached = result.current.getCachedTab("t1");
      expect(cached).toBeDefined();
      expect(cached!.content).toBe("# Hello World");
      expect(cached!.document).toEqual(docA);
    });
  });

  // ── Tab operations ─────────────────────────────────────────────

  describe("openTab", () => {
    it("creates a new tab", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const doc = makeDoc("a", "Alpha");
      act(() => {
        result.current.openTab(doc, "content", "/tmp/a.md");
      });

      expect(result.current.tabs).toHaveLength(1);
      expect(result.current.tabs[0]!.documentId).toBe("a");
      expect(result.current.activeTabId).toBe("uuid-1");
    });

    it("deduplicates existing tab (switches + updates cache)", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const doc = makeDoc("a", "Alpha");
      act(() => {
        result.current.openTab(doc, "v1", "/tmp/a.md");
      });
      const tabId = result.current.tabs[0]!.id;

      act(() => {
        result.current.openTab(doc, "v2", "/tmp/a.md");
      });

      expect(result.current.tabs).toHaveLength(1);
      expect(result.current.activeTabId).toBe(tabId);
      expect(result.current.getCachedTab(tabId)!.content).toBe("v2");
    });
  });

  describe("openInActiveTab", () => {
    it("replaces active tab content", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const docA = makeDoc("a", "Alpha");
      const docB = makeDoc("b", "Beta");

      act(() => {
        result.current.openTab(docA, "contentA", "/tmp/a.md");
      });
      const tabId = result.current.tabs[0]!.id;

      act(() => {
        result.current.openInActiveTab(docB, "contentB", "/tmp/b.md");
      });

      expect(result.current.tabs).toHaveLength(1);
      expect(result.current.tabs[0]!.documentId).toBe("b");
      expect(result.current.tabs[0]!.title).toBe("Beta");
      expect(result.current.activeTabId).toBe(tabId);
    });

    it("deduplicates (switches to existing tab)", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const docA = makeDoc("a", "Alpha");
      const docB = makeDoc("b", "Beta");

      act(() => {
        result.current.openTab(docA, "a", null);
      });
      act(() => {
        result.current.openTab(docB, "b", null);
      });

      // Switch to A
      act(() => {
        result.current.switchTab(result.current.tabs[0]!.id);
      });
      expect(result.current.activeTabId).toBe(result.current.tabs[0]!.id);

      // openInActiveTab with B's doc — should switch to B's existing tab
      act(() => {
        result.current.openInActiveTab(docB, "b-updated", null);
      });

      expect(result.current.tabs).toHaveLength(2);
      expect(result.current.activeTabId).toBe(result.current.tabs[1]!.id);
    });
  });

  describe("switchTab", () => {
    it("snapshots current tab before switching", async () => {
      let snapshotCalls = 0;
      const snapshotFn = () => {
        snapshotCalls++;
        return {
          document: null,
          content: "",
          filePath: null,
          isDirty: false,
          highlights: [],
          marginNotes: [],
          annotationsLoaded: false,
          scrollPosition: 0,
        };
      };

      const { result } = renderHook(() => useTabs({ snapshotFn }));
      await flushMount();

      const docA = makeDoc("a");
      const docB = makeDoc("b");
      act(() => result.current.openTab(docA, "a", null));
      act(() => result.current.openTab(docB, "b", null));

      snapshotCalls = 0;
      act(() => {
        result.current.switchTab(result.current.tabs[0]!.id);
      });

      expect(snapshotCalls).toBe(1);
    });

    it("no-ops on same tab", async () => {
      let snapshotCalls = 0;
      const snapshotFn = () => {
        snapshotCalls++;
        return {
          document: null,
          content: "",
          filePath: null,
          isDirty: false,
          highlights: [],
          marginNotes: [],
          annotationsLoaded: false,
          scrollPosition: 0,
        };
      };

      const { result } = renderHook(() => useTabs({ snapshotFn }));
      await flushMount();

      const doc = makeDoc("a");
      act(() => result.current.openTab(doc, "a", null));

      snapshotCalls = 0;
      act(() => {
        result.current.switchTab(result.current.activeTabId!);
      });

      expect(snapshotCalls).toBe(0);
    });
  });

  // ── Close tab ──────────────────────────────────────────────────

  describe("closeTab", () => {
    it("clean tab closes immediately", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const doc = makeDoc("a");
      act(() => result.current.openTab(doc, "a", null));

      act(() => {
        result.current.closeTab(result.current.tabs[0]!.id);
      });

      expect(result.current.tabs).toHaveLength(0);
      expect(result.current.activeTabId).toBeNull();
    });

    it("dirty tab sets pendingCloseTabId", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const doc = makeDoc("a");
      act(() => result.current.openTab(doc, "a", null));
      const tabId = result.current.tabs[0]!.id;

      act(() => result.current.updateActiveTabDirty(true));
      act(() => result.current.closeTab(tabId));

      expect(result.current.pendingCloseTabId).toBe(tabId);
      expect(result.current.tabs).toHaveLength(1);
    });
  });

  describe("snapshotActive", () => {
    it("never files the reader's document under a tab that owns a different one", async () => {
      let live: SnapshotData = { ...makeSnapshotFn()(), document: makeDoc("a", "A"), content: "text of A" };
      const { result } = renderHook(() => useTabs({ snapshotFn: () => live }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      const [, tabB] = result.current.tabs;
      // B is active but has not loaded: the reader still shows A.
      act(() => result.current.snapshotActive());
      expect(result.current.getCachedTab(tabB!.id)!.content).toBe("b");

      live = { ...live, document: makeDoc("b", "B"), content: "text of B" };
      act(() => result.current.snapshotActive());
      expect(result.current.getCachedTab(tabB!.id)!.content).toBe("text of B");
    });
  });

  describe("snapshotActive on a tab still waiting to load", () => {
    it("an empty editor does not blank it or clear its unloaded flag", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.addToQueue(makeDoc("x", "X")));
      const x = result.current.tabs.find((t) => t.documentId === "x")!;
      act(() => result.current.switchTab(x.id));
      act(() => result.current.snapshotActive());
      expect(result.current.getCachedTab(x.id)).toMatchObject({ unloaded: true, content: "" });
    });
  });

  describe("snapshotActive on a tab restored from the last session", () => {
    it("an empty reader does not file an empty cache under a tab that never loaded", async () => {
      mockGetOpenTabs.mockResolvedValue([
        makePersistedTab("t1", "a", 0, true),
        makePersistedTab("t2", "b", 1, false),
      ]);
      mockGetRecentDocuments.mockResolvedValue([makeDoc("a", "Alpha"), makeDoc("b", "Beta")]);
      mockReadFile.mockResolvedValue("text");
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();
      // t2 was never opened, so it has no cache. Go to it while the reader is still empty.
      act(() => result.current.switchTab("t2"));
      act(() => result.current.snapshotActive());
      expect(result.current.getCachedTab("t2")).toBeUndefined();
    });
  });

  describe("addToQueue", () => {
    it("lines a document up last in Up next, without opening it or reading its text", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();
      for (const id of ["a", "b", "c", "d"]) act(() => result.current.openTab(makeDoc(id, id.toUpperCase()), id, null));
      const [tabA, tabB, tabC, tabD] = result.current.tabs;
      act(() => result.current.switchTab(tabC!.id));

      act(() => result.current.addToQueue(makeDoc("x", "X")));

      const tabs = result.current.tabs;
      expect(result.current.activeTabId).toBe(tabC!.id);
      expect(tabs.map((t) => t.order)).toEqual([0, 1, 2, 3, 4]);
      const x = tabs.find((t) => t.documentId === "x")!;
      expect(result.current.getCachedTab(x.id)).toMatchObject({ unloaded: true, content: "" });
      // From C, Up next reads D A B X: the new document comes last.
      const ids = tabs.map((t) => t.id);
      const from = ids.indexOf(tabC!.id);
      const upNext = [...ids.slice(from + 1), ...ids.slice(0, from)];
      expect(upNext).toEqual([tabD!.id, tabA!.id, tabB!.id, x.id]);
    });

    it("appends when nothing is open, and leaves a document that is already queued alone", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();
      act(() => result.current.addToQueue(makeDoc("x", "X")));
      act(() => result.current.addToQueue(makeDoc("x", "X")));
      expect(result.current.tabs).toHaveLength(1);
      expect(result.current.tabs[0]!.source).toBe("file");
    });
  });

  describe("forceCloseTab", () => {
    it("removes tab + cache, selects adjacent", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const docA = makeDoc("a");
      const docB = makeDoc("b");
      const docC = makeDoc("c");
      act(() => result.current.openTab(docA, "a", null));
      act(() => result.current.openTab(docB, "b", null));
      act(() => result.current.openTab(docC, "c", null));

      // Switch to B
      const bId = result.current.tabs[1]!.id;
      act(() => result.current.switchTab(bId));

      act(() => result.current.forceCloseTab(bId));

      expect(result.current.tabs).toHaveLength(2);
      expect(result.current.tabs.find((t) => t.id === bId)).toBeUndefined();
      expect(result.current.getCachedTab(bId)).toBeUndefined();
      // Should select adjacent tab (C, which is now at index 1)
      expect(result.current.activeTabId).not.toBeNull();
    });

    it("done opens the next document in the queue", async () => {
      const onCurrentDone = vi.fn();
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn(), onCurrentDone }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      act(() => result.current.openTab(makeDoc("c", "C"), "c", null));
      const [tabA, tabB, tabC] = result.current.tabs;

      act(() => result.current.switchTab(tabB!.id));
      act(() => result.current.forceCloseTab(tabB!.id));

      expect(result.current.activeTabId).toBe(tabC!.id);
      expect(onCurrentDone).toHaveBeenLastCalledWith(expect.objectContaining({ id: tabC!.id }));
      expect(result.current.tabs.map((t) => t.id)).toEqual([tabA!.id, tabC!.id]);
    });

    it("done on the last tab wraps round to the first", async () => {
      const onCurrentDone = vi.fn();
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn(), onCurrentDone }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      const [tabA, tabB] = result.current.tabs;
      expect(result.current.activeTabId).toBe(tabB!.id);

      act(() => result.current.forceCloseTab(tabB!.id));

      expect(result.current.activeTabId).toBe(tabA!.id);
      expect(onCurrentDone).toHaveBeenLastCalledWith(expect.objectContaining({ id: tabA!.id }));
    });

    it("done on the only tab reports an empty queue", async () => {
      const onCurrentDone = vi.fn();
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn(), onCurrentDone }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));

      act(() => result.current.forceCloseTab(result.current.tabs[0]!.id));

      expect(onCurrentDone).toHaveBeenLastCalledWith(null);
    });

    it("removing a document that is not current leaves the current one and stays quiet", async () => {
      const onCurrentDone = vi.fn();
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn(), onCurrentDone }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      const [tabA, tabB] = result.current.tabs;

      act(() => result.current.forceCloseTab(tabA!.id));

      expect(result.current.activeTabId).toBe(tabB!.id);
      expect(onCurrentDone).not.toHaveBeenCalled();
    });

    it("handles last tab (activeTabId becomes null)", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const doc = makeDoc("a");
      act(() => result.current.openTab(doc, "a", null));
      const tabId = result.current.tabs[0]!.id;

      act(() => result.current.forceCloseTab(tabId));

      expect(result.current.tabs).toHaveLength(0);
      expect(result.current.activeTabId).toBeNull();
    });

    it("fires onLastTabClosed when the final tab closes", async () => {
      const onLastTabClosed = vi.fn();
      const { result } = renderHook(() =>
        useTabs({ snapshotFn: makeSnapshotFn(), onLastTabClosed }),
      );
      await flushMount();

      const doc = makeDoc("a");
      act(() => result.current.openTab(doc, "a", null));

      act(() => result.current.closeTab(result.current.tabs[0]!.id));

      expect(onLastTabClosed).toHaveBeenCalledTimes(1);
    });

    it("does not fire onLastTabClosed while other tabs remain", async () => {
      const onLastTabClosed = vi.fn();
      const { result } = renderHook(() =>
        useTabs({ snapshotFn: makeSnapshotFn(), onLastTabClosed }),
      );
      await flushMount();

      act(() => result.current.openTab(makeDoc("a"), "a", null));
      act(() => result.current.openTab(makeDoc("b"), "b", null));

      act(() => result.current.closeTab(result.current.tabs[0]!.id));

      expect(result.current.tabs).toHaveLength(1);
      expect(onLastTabClosed).not.toHaveBeenCalled();
    });
  });

  describe("cancelCloseTab", () => {
    it("clears pendingCloseTabId", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      const doc = makeDoc("a");
      act(() => result.current.openTab(doc, "a", null));
      act(() => result.current.updateActiveTabDirty(true));
      act(() => result.current.closeTab(result.current.tabs[0]!.id));

      expect(result.current.pendingCloseTabId).not.toBeNull();

      act(() => result.current.cancelCloseTab());
      expect(result.current.pendingCloseTabId).toBeNull();
    });
  });

  // ── Reorder ────────────────────────────────────────────────────

  describe("reorderTabs", () => {
    it("moves tab and reassigns sequential order values", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      act(() => result.current.openTab(makeDoc("c", "C"), "c", null));

      // Move first to last
      act(() => result.current.reorderTabs(0, 2));

      expect(result.current.tabs[0]!.title).toBe("B");
      expect(result.current.tabs[1]!.title).toBe("C");
      expect(result.current.tabs[2]!.title).toBe("A");
      expect(result.current.tabs.map((t) => t.order)).toEqual([0, 1, 2]);
    });
  });

  // ── Update helpers ─────────────────────────────────────────────

  describe("updateActiveTabDirty", () => {
    it("updates isDirty on active tab", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a"), "a", null));
      expect(result.current.tabs[0]!.isDirty).toBe(false);

      act(() => result.current.updateActiveTabDirty(true));
      expect(result.current.tabs[0]!.isDirty).toBe(true);
    });

    it("no-ops when no active tab", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      // No tabs open — should not throw
      act(() => result.current.updateActiveTabDirty(true));
      expect(result.current.tabs).toHaveLength(0);
    });
  });

  describe("updateActiveTabTitle", () => {
    it("updates title on active tab", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a", "Old"), "a", null));
      act(() => result.current.updateActiveTabTitle("New Title"));

      expect(result.current.tabs[0]!.title).toBe("New Title");
    });
  });

  // ── Persist debounce ───────────────────────────────────────────

  describe("persist debounce", () => {
    it("saveOpenTabs called after 500ms, rapid ops coalesce", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a"), "a", null));
      act(() => result.current.openTab(makeDoc("b"), "b", null));
      act(() => result.current.openTab(makeDoc("c"), "c", null));

      expect(mockSaveOpenTabs).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(500);
      });

      expect(mockSaveOpenTabs).toHaveBeenCalledTimes(1);
    });
  });

  // ── Keyboard shortcuts ─────────────────────────────────────────

  describe("keyboard shortcuts", () => {
    it("Cmd+W closes active tab", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a"), "a", null));
      expect(result.current.tabs).toHaveLength(1);

      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "w", metaKey: true }),
        );
      });

      expect(result.current.tabs).toHaveLength(0);
    });

    it("Cmd+1 is the current document and Cmd+2 the first up next", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      act(() => result.current.openTab(makeDoc("c", "C"), "c", null));
      const [tabA, tabB, tabC] = result.current.tabs;
      act(() => result.current.switchTab(tabB!.id));
      const press = (key: string) =>
        act(() => {
          window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: true }));
        });

      press("2");
      expect(result.current.activeTabId).toBe(tabC!.id);
      press("2");
      expect(result.current.activeTabId).toBe(tabA!.id);
      press("1");
      expect(result.current.activeTabId).toBe(tabA!.id);
      press("9");
      expect(result.current.activeTabId).toBe(tabA!.id);
    });

    it("Ctrl+Tab cycles forward (wraps)", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      act(() => result.current.openTab(makeDoc("c", "C"), "c", null));

      // Active is C (last opened). Switch to A first.
      act(() => result.current.switchTab(result.current.tabs[0]!.id));
      const [tabA, tabB, tabC] = result.current.tabs;

      expect(result.current.activeTabId).toBe(tabA!.id);

      // Ctrl+Tab → B
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true }),
        );
      });
      expect(result.current.activeTabId).toBe(tabB!.id);

      // Ctrl+Tab → C
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true }),
        );
      });
      expect(result.current.activeTabId).toBe(tabC!.id);

      // Ctrl+Tab → wraps to A
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true }),
        );
      });
      expect(result.current.activeTabId).toBe(tabA!.id);
    });

    it("Ctrl+Shift+Tab cycles backward", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();

      act(() => result.current.openTab(makeDoc("a", "A"), "a", null));
      act(() => result.current.openTab(makeDoc("b", "B"), "b", null));
      act(() => result.current.openTab(makeDoc("c", "C"), "c", null));

      // Start at A
      act(() => result.current.switchTab(result.current.tabs[0]!.id));
      const [tabA, _tabB, tabC] = result.current.tabs;

      expect(result.current.activeTabId).toBe(tabA!.id);

      // Ctrl+Shift+Tab → wraps to C
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            ctrlKey: true,
            shiftKey: true,
          }),
        );
      });
      expect(result.current.activeTabId).toBe(tabC!.id);
    });
  });

  // ── Tab-switch annotation isolation ───────────────────────────

  describe("tab-switch annotation isolation", () => {
    it("tab switch preserves per-tab cached data", async () => {
      // snapshotFn simulates what the editor would return for the active tab.
      // When switching away from tab B, the snapshot must return B's data so
      // the cache is preserved correctly.
      let currentContent = "";
      const snapshotFn = (): SnapshotData => ({
        document: null,
        content: currentContent,
        filePath: null,
        isDirty: false,
        highlights: [],
        marginNotes: [],
        annotationsLoaded: false,
        scrollPosition: 0,
      });

      const { result } = renderHook(() => useTabs({ snapshotFn }));
      await flushMount();

      const docA = makeDoc("a", "Alpha");
      const docB = makeDoc("b", "Beta");

      act(() => {
        result.current.openTab(docA, "Content A", "/tmp/a.md");
      });
      const tabAId = result.current.tabs[0]!.id;

      act(() => {
        result.current.openTab(docB, "Content B", "/tmp/b.md");
      });
      const tabBId = result.current.tabs[1]!.id;

      // Simulate the editor currently showing tab B's content
      currentContent = "Content B";

      // Switch back to tab A — snapshotActive captures B's state
      act(() => {
        result.current.switchTab(tabAId);
      });

      expect(result.current.getCachedTab(tabAId)!.content).toBe("Content A");
      expect(result.current.getCachedTab(tabBId)!.content).toBe("Content B");
    });

    it("snapshot captures state before switch", async () => {
      let snapshotCalls = 0;
      const snapshotFn = () => {
        snapshotCalls++;
        return {
          document: null,
          content: "snapshotted-content",
          filePath: null,
          isDirty: false,
          highlights: [{ id: "h1", document_id: "doc1", color: "yellow", text_content: "test", from_pos: 0, to_pos: 4, prefix_context: null, suffix_context: null, created_at: 1000, updated_at: 1000, exported_at: null }],
          marginNotes: [],
          annotationsLoaded: true,
          scrollPosition: 42,
        };
      };

      const { result } = renderHook(() => useTabs({ snapshotFn }));
      await flushMount();

      const docA = makeDoc("a", "Alpha");
      const docB = makeDoc("b", "Beta");
      act(() => result.current.openTab(docA, "a", null));
      act(() => result.current.openTab(docB, "b", null));

      snapshotCalls = 0;

      // Switch from tab B to tab A
      act(() => {
        result.current.switchTab(result.current.tabs[0]!.id);
      });

      expect(snapshotCalls).toBe(1);
    });
  });

  // ── Unsaved drafts survive tab moves ──────────────────────────

  describe("unsaved drafts", () => {
    function dirtySnapshot(content: string): () => SnapshotData {
      return () => ({
        document: null,
        content,
        filePath: null,
        isDirty: true,
        highlights: [],
        marginNotes: [],
        annotationsLoaded: false,
        scrollPosition: 0,
      });
    }

    it("a tab's cache keeps its dirty flag when you switch away", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: dirtySnapshot("edited A") }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a"), "A", "/tmp/a.md"));
      act(() => result.current.openTab(makeDoc("b"), "B", "/tmp/b.md"));
      const [tabA, tabB] = result.current.tabs;
      act(() => result.current.switchTab(tabA!.id));
      expect(result.current.getCachedTab(tabB!.id)!.isDirty).toBe(true);
      expect(result.current.getCachedTab(tabB!.id)!.content).toBe("edited A");
    });

    it("reopening a document whose tab holds an unsaved draft keeps the draft", async () => {
      let snapshot = { content: "", isDirty: false };
      const snapshotFn = (): SnapshotData => ({
        document: null,
        content: snapshot.content,
        filePath: "/tmp/a.md",
        isDirty: snapshot.isDirty,
        highlights: [],
        marginNotes: [],
        annotationsLoaded: false,
        scrollPosition: 0,
      });
      const { result } = renderHook(() => useTabs({ snapshotFn }));
      await flushMount();
      const docA = makeDoc("a");
      act(() => result.current.openTab(docA, "disk A", "/tmp/a.md"));
      const tabA = result.current.tabs[0]!;
      act(() => result.current.updateActiveTabDirty(true));
      snapshot = { content: "draft A", isDirty: true };
      act(() => result.current.snapshotActive());
      act(() => result.current.openTab(makeDoc("b"), "B", "/tmp/b.md"));

      act(() => result.current.openTab(docA, "disk A", "/tmp/a.md"));

      expect(result.current.activeTabId).toBe(tabA.id);
      expect(result.current.getCachedTab(tabA.id)!.content).toBe("draft A");
      expect(result.current.getCachedTab(tabA.id)!.isDirty).toBe(true);
      expect(result.current.tabs.find((t) => t.id === tabA.id)!.isDirty).toBe(true);
    });

    it("opening in the current tab leaves a dirty tab alone and opens a new one", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: dirtySnapshot("draft A") }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a"), "A", "/tmp/a.md"));
      const tabA = result.current.tabs[0]!;
      act(() => result.current.updateActiveTabDirty(true));
      act(() => result.current.snapshotActive());

      act(() => result.current.openInActiveTab(makeDoc("b"), "B", "/tmp/b.md"));

      expect(result.current.tabs).toHaveLength(2);
      expect(result.current.tabs[0]!.documentId).toBe("a");
      expect(result.current.activeTabId).not.toBe(tabA.id);
      expect(result.current.getCachedTab(tabA.id)!.content).toBe("draft A");
    });

    it("finds the tab already holding a document, by id or file path", async () => {
      const { result } = renderHook(() => useTabs({ snapshotFn: makeSnapshotFn() }));
      await flushMount();
      act(() => result.current.openTab(makeDoc("a"), "A", "/tmp/a.md"));
      act(() => result.current.openTab(makeDoc("b"), "B", "/tmp/b.md"));
      const [tabA, tabB] = result.current.tabs;
      expect(result.current.findTabFor({ documentId: "a" })).toBe(tabA!.id);
      expect(result.current.findTabFor({ filePath: "/tmp/b.md" })).toBe(tabB!.id);
      expect(result.current.findTabFor({ filePath: "/tmp/c.md" })).toBeNull();
    });
  });
});

