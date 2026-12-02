import { useState, useCallback, useRef, useEffect } from "react";
import type { Tab, TabCache, PersistedTab } from "@/types/tab";
import type { Document } from "@/types/document";
import type { Highlight, MarginNote } from "@/types/annotations";
import { getOpenTabs, saveOpenTabs, getRecentDocuments, readFile } from "@/lib/tauri-commands";
import { stat } from "@tauri-apps/plugin-fs";
import { nextAfterDone, tabForShortcut } from "@/lib/queue";

export interface SnapshotData {
  document: Document | null;
  content: string;
  filePath: string | null;
  isDirty: boolean;
  highlights: Highlight[];
  marginNotes: MarginNote[];
  annotationsLoaded: boolean;
  scrollPosition: number;
}

export interface UseTabsReturn {
  tabs: Tab[];
  activeTabId: string | null;
  pendingCloseTabId: string | null;
  openTab: (doc: Document, content: string, filePath: string | null) => void;
  openInActiveTab: (doc: Document, content: string, filePath: string | null) => void;
  /**
   * Line a document up last in Up next without opening it. Its text is not cached
   * (`unloaded`), so it is read from disk when it comes up. A document already open stays where it is.
   */
  addToQueue: (doc: Document) => void;
  switchTab: (id: string) => void;
  closeTab: (id: string) => void;
  forceCloseTab: (id: string) => void;
  cancelCloseTab: () => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  getCachedTab: (id: string) => TabCache | undefined;
  /** The open tab holding this document or file, if any. */
  findTabFor: (q: { documentId?: string; filePath?: string }) => string | null;
  snapshotActive: () => void;
  updateActiveTabDirty: (isDirty: boolean) => void;
  updateActiveTabTitle: (title: string) => void;
  isReady: boolean;
}

export interface UseTabsOptions {
  snapshotFn: () => SnapshotData;
  onFileMissing?: (names: string[]) => void;
  /** Fired when a close leaves zero tabs — the app should clear the editor surface. */
  onLastTabClosed?: () => void;
  /** Fired when the current document is closed. `next` is what opens in its place, null when the queue is empty. */
  onCurrentDone?: (next: Tab | null) => void;
}

export function useTabs({ snapshotFn, onFileMissing, onLastTabClosed, onCurrentDone }: UseTabsOptions): UseTabsReturn {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const tabCaches = useRef<Map<string, TabCache>>(new Map());
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotFnRef = useRef(snapshotFn);
  snapshotFnRef.current = snapshotFn;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const onLastTabClosedRef = useRef(onLastTabClosed);
  onLastTabClosedRef.current = onLastTabClosed;
  const onCurrentDoneRef = useRef(onCurrentDone);
  onCurrentDoneRef.current = onCurrentDone;

  // Persist tabs to SQLite (debounced)
  const persistTabs = useCallback((currentTabs: Tab[], currentActiveId: string | null) => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      const persisted: PersistedTab[] = currentTabs
        .filter((t) => t.documentId !== null)
        .map((t) => ({
          id: t.id,
          document_id: t.documentId!,
          tab_order: t.order,
          is_active: t.id === currentActiveId,
          created_at: Date.now(),
        }));
      saveOpenTabs(persisted).catch(console.error);
    }, 500);
  }, []);

  // Load persisted tabs on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const persisted = await getOpenTabs();
        if (cancelled || persisted.length === 0) {
          setIsReady(true);
          return;
        }

        // Load document records to reconstruct tabs
        const recentDocs = await getRecentDocuments(100);
        const docMap = new Map(recentDocs.map((d) => [d.id, d]));

        // Check file existence in parallel (non-file and active tabs skip stat)
        const candidates = persisted
          .map((pt) => ({ pt, doc: docMap.get(pt.document_id) }))
          .filter((c): c is { pt: PersistedTab; doc: Document } => !!c.doc);

        const existsResults = await Promise.all(
          candidates.map(async ({ pt, doc }) => {
            // Skip stat for the active tab — readFile below is the authoritative check
            if (doc.source === "file" && doc.file_path && !pt.is_active) {
              try {
                await stat(doc.file_path);
              } catch {
                return { pt, doc, missing: true };
              }
            }
            return { pt, doc, missing: false };
          }),
        );

        const restoredTabs: Tab[] = [];
        let activeId: string | null = null;
        const missingFiles: string[] = [];

        for (const { pt, doc, missing } of existsResults) {
          if (missing) {
            const name = doc.file_path?.split("/").pop() ?? doc.title ?? "Untitled";
            missingFiles.push(name);
            continue;
          }

          const tab: Tab = {
            id: pt.id,
            documentId: pt.document_id,
            title: doc.title ?? "Untitled",
            source: doc.source,
            filePath: doc.file_path ?? null,
            isDirty: false,
            order: pt.tab_order,
          };
          restoredTabs.push(tab);
          if (pt.is_active) activeId = pt.id;
        }

        if (restoredTabs.length > 0) {
          if (!activeId) activeId = restoredTabs[0]!.id;
          setTabs(restoredTabs);
          setActiveTabId(activeId);

          // Pre-load the active tab's content (also serves as existence check)
          const activeTab = restoredTabs.find((t) => t.id === activeId);
          if (activeTab?.documentId) {
            const doc = docMap.get(activeTab.documentId);
            if (doc) {
              let content = "";
              if (doc.source === "file" && doc.file_path) {
                try {
                  content = await readFile(doc.file_path);
                } catch {
                  // File deleted — remove active tab and pick a new one
                  const name = doc.file_path.split("/").pop() ?? doc.title ?? "Untitled";
                  missingFiles.push(name);
                  const idx = restoredTabs.indexOf(activeTab);
                  if (idx !== -1) restoredTabs.splice(idx, 1);
                  activeId = restoredTabs[0]?.id ?? null;
                  setTabs([...restoredTabs]);
                  setActiveTabId(activeId);
                  // Skip caching since the file is gone
                  if (missingFiles.length > 0) onFileMissing?.(missingFiles);
                  if (!cancelled) setIsReady(true);
                  return;
                }
              }
              tabCaches.current.set(activeTab.id, {
                document: doc,
                content,
                filePath: doc.file_path ?? null,
                isDirty: false,
                highlights: [],
                marginNotes: [],
                annotationsLoaded: false,
                scrollPosition: 0,
              });
            }
          }
        }
        if (missingFiles.length > 0) {
          onFileMissing?.(missingFiles);
        }
      } catch (err) {
        console.error("Failed to restore tabs:", err);
      }
      if (!cancelled) setIsReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  const snapshotActive = useCallback(() => {
    const currentId = activeTabIdRef.current;
    if (!currentId) return;
    const data = snapshotFnRef.current();
    // A tab that has not loaded yet still shows the previous document, or nothing. Never file that under it.
    const owner = tabsRef.current.find((t) => t.id === currentId);
    const cache = tabCaches.current.get(currentId);
    const notLoaded = !cache || cache.unloaded === true;
    if (data.document ? owner?.documentId && data.document.id !== owner.documentId : notLoaded && owner?.documentId) return;
    tabCaches.current.set(currentId, {
      document: data.document,
      content: data.content,
      filePath: data.filePath,
      isDirty: data.isDirty,
      highlights: data.highlights,
      marginNotes: data.marginNotes,
      annotationsLoaded: data.annotationsLoaded,
      scrollPosition: data.scrollPosition,
    });
  }, []);

  // A tab whose cache carries unsaved edits. The active tab's live edits are
  // in the editor, not the cache, so it never counts here.
  const holdsDraft = (tab: Tab) =>
    tab.id !== activeTabIdRef.current &&
    (tab.isDirty || tabCaches.current.get(tab.id)?.isDirty === true);

  const findTabFor = useCallback(
    ({ documentId, filePath }: { documentId?: string; filePath?: string }): string | null => {
      const match = tabs.find(
        (t) =>
          (documentId !== undefined && t.documentId === documentId) ||
          (filePath !== undefined && tabCaches.current.get(t.id)?.filePath === filePath),
      );
      return match?.id ?? null;
    },
    [tabs],
  );

  const openTab = useCallback((doc: Document, content: string, filePath: string | null) => {
    // Check for existing tab with same document
    setTabs((prev) => {
      const existing = prev.find((t) => t.documentId === doc.id);
      if (existing && holdsDraft(existing)) {
        setActiveTabId(existing.id);
        persistTabs(prev, existing.id);
        return prev;
      }
      if (existing) {
        setActiveTabId(existing.id);
        // Update cache with fresh content
        tabCaches.current.set(existing.id, {
          document: doc,
          content,
          filePath,
          isDirty: false,
          highlights: [],
          marginNotes: [],
          annotationsLoaded: false,
          scrollPosition: 0,
        });
        persistTabs(prev, existing.id);
        // A fresh load from disk is clean; the active tab keeps its live flag.
        const isDirty = existing.id === activeTabIdRef.current ? existing.isDirty : false;
        return prev.map((t) => t.id === existing.id ? { ...t, title: doc.title ?? "Untitled", isDirty } : t);
      }

      const newTab: Tab = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        title: doc.title ?? "Untitled",
        source: doc.source,
        filePath: doc.file_path ?? null,
        isDirty: false,
        order: prev.length,
      };

      tabCaches.current.set(newTab.id, {
        document: doc,
        content,
        filePath,
        isDirty: false,
        highlights: [],
        marginNotes: [],
        annotationsLoaded: false,
        scrollPosition: 0,
      });

      const next = [...prev, newTab];
      setActiveTabId(newTab.id);
      persistTabs(next, newTab.id);
      return next;
    });
  }, [persistTabs]);

  const openInActiveTab = useCallback((doc: Document, content: string, filePath: string | null) => {
    setTabs((prev) => {
      const currentActiveId = activeTabIdRef.current;
      // Dedup: if doc is already open, just switch to it
      const existing = prev.find((t) => t.documentId === doc.id);
      if (existing && holdsDraft(existing)) {
        setActiveTabId(existing.id);
        persistTabs(prev, existing.id);
        return prev;
      }
      if (existing) {
        setActiveTabId(existing.id);
        tabCaches.current.set(existing.id, {
          document: doc,
          content,
          filePath,
          isDirty: false,
          highlights: [],
          marginNotes: [],
          annotationsLoaded: false,
          scrollPosition: 0,
        });
        persistTabs(prev, existing.id);
        // A fresh load from disk is clean; the active tab keeps its live flag.
        const isDirty = existing.id === activeTabIdRef.current ? existing.isDirty : false;
        return prev.map((t) => t.id === existing.id ? { ...t, title: doc.title ?? "Untitled", isDirty } : t);
      }

      // Replace the active tab's content, unless it holds unsaved edits:
      // then the document opens in a new tab and the draft stays put.
      if (currentActiveId) {
        const activeIdx = prev.findIndex((t) => t.id === currentActiveId);
        const active = prev[activeIdx];
        if (active && !active.isDirty) {
          tabCaches.current.set(currentActiveId, {
            document: doc,
            content,
            filePath,
            isDirty: false,
            highlights: [],
            marginNotes: [],
            annotationsLoaded: false,
            scrollPosition: 0,
          });
          const next = prev.map((t) => t.id === currentActiveId
            ? { ...t, documentId: doc.id, title: doc.title ?? "Untitled", source: doc.source, filePath: doc.file_path ?? null, isDirty: false }
            : t);
          persistTabs(next, currentActiveId);
          return next;
        }
      }

      // No active tab — create one
      const newTab: Tab = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        title: doc.title ?? "Untitled",
        source: doc.source,
        filePath: doc.file_path ?? null,
        isDirty: false,
        order: prev.length,
      };
      tabCaches.current.set(newTab.id, {
        document: doc,
        content,
        filePath,
        isDirty: false,
        highlights: [],
        marginNotes: [],
        annotationsLoaded: false,
        scrollPosition: 0,
      });
      const next = [...prev, newTab];
      setActiveTabId(newTab.id);
      persistTabs(next, newTab.id);
      return next;
    });
  }, [persistTabs]);

  const addToQueue = useCallback((doc: Document) => {
    setTabs((prev) => {
      if (prev.some((t) => t.documentId === doc.id)) return prev;
      const newTab: Tab = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        title: doc.title ?? "Untitled",
        source: doc.source,
        filePath: doc.file_path ?? null,
        isDirty: false,
        order: 0,
      };
      tabCaches.current.set(newTab.id, {
        document: doc,
        content: "",
        filePath: doc.file_path,
        isDirty: false,
        highlights: [],
        marginNotes: [],
        annotationsLoaded: false,
        scrollPosition: 0,
        unloaded: true,
      });
      // Last in Up next is just before the current document in the stored order.
      const at = prev.findIndex((t) => t.id === activeTabIdRef.current);
      const next = [...prev];
      next.splice(at === -1 ? next.length : at, 0, newTab);
      const ordered = next.map((t, i) => ({ ...t, order: i }));
      persistTabs(ordered, activeTabIdRef.current);
      return ordered;
    });
  }, [persistTabs]);

  const switchTab = useCallback((id: string) => {
    if (id === activeTabIdRef.current) return;
    snapshotActive();
    setActiveTabId(id);
  }, [snapshotActive]);

  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(null);

  const forceCloseTab = useCallback((id: string) => {
    setPendingCloseTabId(null);
    tabCaches.current.delete(id);
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id).map((t, i) => ({ ...t, order: i }));

      if (id === activeTabId) {
        // Done means the next document in the queue, wrapping round.
        const nextId = nextAfterDone(prev, id);
        setActiveTabId(nextId);
        persistTabs(next, nextId);
        onCurrentDoneRef.current?.(next.find((t) => t.id === nextId) ?? null);
      } else {
        persistTabs(next, activeTabId);
      }

      if (next.length === 0) {
        // No tabs remain — nothing will repopulate the editor, so the caller
        // must clear the document surface or the closed doc renders as a zombie.
        onLastTabClosedRef.current?.();
      }

      return next;
    });
  }, [activeTabId, persistTabs]);

  const closeTab = useCallback((id: string) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return;

    if (tab.isDirty) {
      setPendingCloseTabId(id);
      return;
    }

    forceCloseTab(id);
  }, [tabs, forceCloseTab]);

  const cancelCloseTab = useCallback(() => {
    setPendingCloseTabId(null);
  }, []);

  const reorderTabs = useCallback((fromIndex: number, toIndex: number) => {
    setTabs((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved!);
      const reordered = next.map((t, i) => ({ ...t, order: i }));
      persistTabs(reordered, activeTabId);
      return reordered;
    });
  }, [activeTabId, persistTabs]);

  const getCachedTab = useCallback((id: string) => {
    return tabCaches.current.get(id);
  }, []);

  const updateActiveTabDirty = useCallback((isDirty: boolean) => {
    if (!activeTabId) return;
    setTabs((prev) => prev.map((t) => t.id === activeTabId ? { ...t, isDirty } : t));
  }, [activeTabId]);

  const updateActiveTabTitle = useCallback((title: string) => {
    if (!activeTabId) return;
    setTabs((prev) => prev.map((t) => t.id === activeTabId ? { ...t, title } : t));
  }, [activeTabId]);

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const isMod = e.metaKey || e.ctrlKey;

      // Cmd+O — open command palette (palette handles file/tab opening)
      if (isMod && e.key === "o" && !e.shiftKey) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("margin:open-command-palette"));
      }

      // Cmd+W: this document is done, the next one in the queue opens
      if (isMod && e.key === "w" && !e.shiftKey) {
        e.preventDefault();
        if (activeTabId) {
          closeTab(activeTabId);
        }
      }

      // Cmd+1-9: 1 is the current document, 2 the first in Up next
      if (isMod && !e.shiftKey && e.key >= "1" && e.key <= "9") {
        e.preventDefault();
        const target = tabForShortcut(tabs, activeTabId, parseInt(e.key, 10));
        if (target) switchTab(target);
      }

      // Ctrl+Tab / Ctrl+Shift+Tab walk the queue order
      if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        if (tabs.length <= 1 || !activeTabId) return;
        const currentIdx = tabs.findIndex((t) => t.id === activeTabId);
        const nextIdx = e.shiftKey
          ? (currentIdx - 1 + tabs.length) % tabs.length
          : (currentIdx + 1) % tabs.length;
        switchTab(tabs[nextIdx]!.id);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [tabs, activeTabId, switchTab, closeTab]);

  return {
    tabs,
    activeTabId,
    pendingCloseTabId,
    openTab,
    openInActiveTab,
    addToQueue,
    switchTab,
    closeTab,
    forceCloseTab,
    cancelCloseTab,
    reorderTabs,
    getCachedTab,
    findTabFor,
    snapshotActive,
    updateActiveTabDirty,
    updateActiveTabTitle,
    isReady,
  };
}
