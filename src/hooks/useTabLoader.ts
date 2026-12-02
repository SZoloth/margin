import { useCallback, useRef, useState } from "react";
import type { Document } from "@/types/document";
import type { Tab, TabCache, TabId } from "@/types/tab";
import { queueView } from "@/lib/queue";

/** A document read from its source and recorded, ready to show without waiting on anything else. */
export interface TabRead {
  doc: Document;
  content: string;
  filePath: string | null;
  /** The id the tab knew the document by. It differs from `doc.id` when the article was opened before under another id. */
  listedAs: string;
}

/**
 * One switch to a tab. Only the newest may touch the reader: every read checks
 * its own token before it shows content, clears the lock or reports a failure.
 */
interface Activation {
  readonly tabId: TabId;
  readonly token: number;
  /** Tabs that could not be read since the user last chose one. Each gets one try. */
  readonly tried: ReadonlySet<TabId>;
}

interface Fallback {
  readonly target: TabId;
  readonly tried: ReadonlySet<TabId>;
}

export interface TabLoaderOptions {
  tabs: readonly Tab[];
  /** The tab the queue says is open now. A read for any other tab is stale, even before its activation runs. */
  activeTabId: TabId | null;
  getCachedTab: (id: TabId) => TabCache | undefined;
  switchTab: (id: TabId) => void;
  /** Find the tab's document, read its text and record it. Rejects when any of that fails. */
  read: (tab: Tab, cache: TabCache | undefined) => Promise<TabRead>;
  /** Put a document that was read in the reader. */
  show: (read: TabRead) => void;
  /** Nothing readable is left: empty the reader. */
  showNothing: () => void;
  onUnreadable: (tab: Tab, error: unknown) => void;
}

const isLoaded = (cache: TabCache | undefined) => !!cache?.document && !cache.unloaded;

/**
 * Loads a tab's text when it comes up, for tabs restored from the last session
 * or queued without being opened. `activate` runs on every switch; `loadingTabId`
 * is set from then until the text arrives, and is what locks the reader.
 */
export function useTabLoader(options: TabLoaderOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const activation = useRef<Activation | null>(null);
  const fallback = useRef<Fallback | null>(null);
  const counter = useRef(0);
  const loadingRef = useRef<TabId | null>(null);
  /** The tab whose document the reader holds: the last one shown or restored from its cache. */
  const shown = useRef<TabId | null>(null);
  /** The active tab when every read failed: it stays in the queue, and choosing it again reads it again. */
  const failedTab = useRef<TabId | null>(null);
  const [loadingTabId, setLoadingState] = useState<TabId | null>(null);

  const setLoading = (id: TabId | null) => {
    loadingRef.current = id;
    setLoadingState(id);
  };
  const isLoading = useCallback(() => loadingRef.current !== null, []);
  const isCurrent = (a: Activation) => activation.current?.token === a.token && optionsRef.current.activeTabId === a.tabId;

  function fallBack(failed: Activation) {
    const { tabs, getCachedTab, switchTab, showNothing } = optionsRef.current;
    const tried = new Set(failed.tried).add(failed.tabId);
    const byId = new Map(tabs.map((t) => [t.id, t]));
    const candidates = queueView(tabs, failed.tabId)
      .upNext.map((id) => byId.get(id))
      .filter((t): t is Tab => !!t && !tried.has(t.id) && (isLoaded(getCachedTab(t.id)) || !!t.documentId));
    // The reader still shows the last tab that opened, so go back to it when it is still open; else any tab that has text. Never one that has not loaded.
    const next =
      candidates.find((t) => t.id === shown.current && isLoaded(getCachedTab(t.id))) ??
      candidates.find((t) => isLoaded(getCachedTab(t.id))) ??
      candidates[0];
    if (next) {
      fallback.current = { target: next.id, tried };
      switchTab(next.id);
      return;
    }
    // Every tab left has failed. Empty the reader rather than show another document under a failed tab's title, and keep the tabs:
    // a read can fail because a file or Keep Local is offline for now. Done (⌘W) drops one on purpose; switching to one tries it again.
    fallback.current = null;
    shown.current = null;
    failedTab.current = failed.tabId;
    showNothing();
    setLoading(null);
  }

  async function load(a: Activation, tab: Tab, cache: TabCache | undefined) {
    let result: TabRead;
    try {
      result = await optionsRef.current.read(tab, cache);
    } catch (error) {
      if (!isCurrent(a)) return;
      optionsRef.current.onUnreadable(tab, error);
      fallBack(a);
      return;
    }
    if (!isCurrent(a)) return;
    optionsRef.current.show(result);
    shown.current = a.tabId;
    setLoading(null);
  }

  /**
   * Call when `tabId` becomes the active tab. "cached" means the tab's cache is
   * ready to restore, "loading" that its text is being read, "empty" that it has no document.
   */
  function activate(tabId: TabId): "cached" | "loading" | "empty" {
    const chain = fallback.current?.target === tabId ? fallback.current : null;
    fallback.current = null;
    const a: Activation = {
      tabId,
      token: ++counter.current,
      tried: chain?.tried ?? new Set(),
    };
    activation.current = a;
    failedTab.current = null;
    setLoading(null);

    const { tabs, getCachedTab } = optionsRef.current;
    const cache = getCachedTab(tabId);
    if (isLoaded(cache)) {
      shown.current = tabId;
      return "cached";
    }
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab?.documentId) return "empty";

    setLoading(tabId);
    void load(a, tab, cache);
    return "loading";
  }

  /** Choosing the tab that failed to read, when nothing else could open: read it again. False for any other tab. */
  function retry(tabId: TabId): boolean {
    if (failedTab.current !== tabId) return false;
    activate(tabId);
    return true;
  }

  /** The last tab closed while its text was still being read: the read must not fill an empty reader. */
  function cancel() {
    activation.current = null;
    fallback.current = null;
    shown.current = null;
    setLoading(null);
  }

  return {
    activate,
    retry,
    cancel,
    /** The tab whose text is being read while the reader still shows another document. */
    loadingTabId,
    /** Same as `loadingTabId`, current the moment a switch starts, for handlers that must not wait for a render. */
    isLoading,
  };
}
