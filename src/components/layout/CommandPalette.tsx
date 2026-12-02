import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Document } from "@/types/document";
import type { Tab, TabId } from "@/types/tab";
import { useAnimatedPresence } from "@/hooks/useAnimatedPresence";
import { reportError } from "@/lib/error-bus";
import { openFileDialog } from "@/lib/tauri-commands";
import { paletteCommands, type Command, type CommandContext } from "@/lib/commands";
import type { MarginMode } from "@/lib/margin-mode";
import { queueView, swapInQueue } from "@/lib/queue";
import { readableTitle } from "@/lib/readable-title";

interface FileResult {
  path: string;
  filename: string;
  snippet?: string | null;
}

interface FtsResult {
  documentId: string;
  title: string;
  snippet: string;
  rank: number;
  /** On-disk path for file-sourced documents; null for keep-local docs. */
  filePath?: string | null;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  /** Where the selection starts: the first Up next row (the title button), the first recent file or Browse files (Open, ⌘O), or the top row. */
  landOn?: "queue" | "files";
  tabs: Tab[];
  activeTabId: TabId | null;
  recentDocs: Document[];
  onSelectTab: (id: TabId) => void;
  onRemoveTab: (id: TabId) => void;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
  onSelectRecentDoc: (doc: Document) => void;
  onOpenFilePath: (path: string) => void;
  onAddToQueue: (path: string) => void;
  marginMode: MarginMode;
  onSetMarginMode: (mode: MarginMode) => void;
  onExport?: () => void;
  onOpenSettings: () => void;
  onOpenRules?: () => void;
  onDone?: () => void;
  onOpenFind?: () => void;
  onLearn?: () => void;
  onShowShortcuts?: () => void;
}

type Row =
  | { kind: "now"; key: string; tab: Tab }
  | { kind: "queue"; key: string; tab: Tab }
  | { kind: "action"; key: string; command: Command }
  | { kind: "recent"; key: string; doc: Document }
  | { kind: "match"; key: string; result: FtsResult }
  | { kind: "file"; key: string; file: FileResult };

interface Section {
  label: string;
  rows: Row[];
  /** Shown under the label when there are no rows. */
  empty?: string;
}

// FTS snippets arrive with <mark> tags around matches — everything else is
// raw document text and must be escaped before it becomes HTML.
export function renderSnippet(snippet: string): string {
  const escaped = snippet
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
  return escaped
    .replaceAll("&lt;mark&gt;", "<mark>")
    .replaceAll("&lt;/mark&gt;", "</mark>");
}

function fuzzyMatch(query: string, text: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

/** 0 starts with the query, 1 contains it, 2 matches letter by letter, null no match. */
function matchRank(query: string, ...texts: string[]): number | null {
  if (!query) return 0;
  const q = query.toLowerCase();
  let best: number | null = null;
  for (const text of texts) {
    const t = text.toLowerCase();
    const rank = t.startsWith(q) ? 0 : t.includes(q) ? 1 : fuzzyMatch(q, t) ? 2 : null;
    if (rank !== null && (best === null || rank < best)) best = rank;
  }
  return best;
}

function ranked<T>(items: T[], rankOf: (item: T) => number | null): T[] {
  return items
    .map((item, order) => ({ item, order, rank: rankOf(item) }))
    .filter((x): x is { item: T; order: number; rank: number } => x.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((x) => x.item);
}

const homeShort = (path: string) => path.replace(/^\/Users\/[^/]+/, "~");

// One quiet run of glyphs ("⌘⇧L"), the way macOS menus show keys, not a box per key.
function Keys({ keys }: { keys: readonly string[] }) {
  return (
    <kbd
      style={{
        flexShrink: 0,
        fontFamily: "var(--font-sans)",
        fontSize: "var(--text-sm)",
        letterSpacing: "0.04em",
        color: "var(--color-text-secondary)",
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {keys.join("")}
    </kbd>
  );
}

const sectionLabel: React.CSSProperties = {
  padding: "10px 14px 4px",
  fontSize: "var(--text-sm)",
  fontWeight: 600,
  color: "var(--color-text-tertiary)",
  fontFamily: "var(--font-sans)",
};

const truncate: React.CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  maxWidth: "100%",
};

interface OptionProps {
  id: string;
  selected: boolean;
  onClick: () => void;
  onHover: () => void;
  title: string;
  note?: string;
  detail?: React.ReactNode;
  keys?: readonly string[];
}

// A pointer that has not moved must not take the selection from the keys: the
// browser repeats mousemove when rows shift under it.
const lastPointer = { current: { x: -1, y: -1 } };

function Option({ id, selected, onClick, onHover, title, note, detail, keys }: OptionProps) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={onClick}
      onMouseMove={(e) => {
        const last = lastPointer.current;
        if (last.x === e.clientX && last.y === e.clientY) return;
        lastPointer.current = { x: e.clientX, y: e.clientY };
        onHover();
      }}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        width: "100%",
        minHeight: 36,
        padding: detail ? "7px 14px" : "0 14px",
        border: "none",
        background: selected ? "var(--hover-bg)" : "transparent",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, minWidth: 0, flex: 1 }}>
        <span
          style={{
            ...truncate,
            fontSize: "var(--text-ui)",
            color: "var(--color-text-primary)",
            fontFamily: "var(--font-sans)",
            fontWeight: 500,
          }}
        >
          {title}
          {note && <span style={{ fontWeight: 400, color: "var(--color-text-tertiary)" }}> · {note}</span>}
        </span>
        {detail}
      </span>
      {keys && keys.length > 0 && <Keys keys={keys} />}
    </button>
  );
}

const detailStyle = (mono: boolean, italic = false): React.CSSProperties => ({
  ...truncate,
  fontSize: 11,
  color: "var(--color-text-secondary)",
  fontFamily: mono ? "var(--font-mono)" : "var(--font-sans)",
  fontStyle: italic ? "italic" : undefined,
});

function Hint({ keys, label }: { keys: string; label: string }) {
  return (
    <span>
      <kbd style={{ fontFamily: "inherit", color: "var(--color-text-secondary)", marginRight: 3 }}>{keys}</kbd>
      {label}
    </span>
  );
}

/** The file a row can add to the queue without opening it, if it has one. */
function queueablePath(row: Row | undefined): string | null {
  switch (row?.kind) {
    case "recent":
      return row.doc.file_path ?? null;
    case "match":
      return row.result.filePath ?? null;
    case "file":
      return row.file.path;
    default:
      return null;
  }
}

function footerFor(row: Row | undefined, searching: boolean): React.ReactNode {
  switch (row?.kind) {
    case "queue":
      return (
        <>
          <Hint keys="↵" label="open" />
          {!searching && <Hint keys="⌥↑↓" label="reorder" />}
          <Hint keys="⌘⌫" label="remove" />
        </>
      );
    case "now":
      return <Hint keys="↵" label="keep reading" />;
    case "action":
      return <Hint keys="↵" label="run" />;
    case "recent":
    case "match":
    case "file":
      return (
        <>
          <Hint keys="↵" label="open" />
          {queueablePath(row) && <Hint keys="⌘↵" label="add to queue" />}
        </>
      );
    default:
      return <Hint keys="esc" label="close" />;
  }
}

export function CommandPalette({
  isOpen,
  onClose,
  landOn,
  tabs,
  activeTabId,
  recentDocs,
  onSelectTab,
  onRemoveTab,
  onReorderTabs,
  onSelectRecentDoc,
  onOpenFilePath,
  onAddToQueue,
  marginMode,
  onSetMarginMode,
  onExport,
  onOpenSettings,
  onOpenRules,
  onDone,
  onOpenFind,
  onLearn,
  onShowShortcuts,
}: CommandPaletteProps) {
  const presence = useAnimatedPresence(isOpen, 150);
  const [query, setQuery] = useState("");
  const [ftsResults, setFtsResults] = useState<FtsResult[]>([]);
  const [fileResults, setFileResults] = useState<FileResult[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ftsIdRef = useRef(0);
  const needle = query.trim();

  const { current, upNext } = useMemo(() => queueView(tabs, activeTabId), [tabs, activeTabId]);
  const tabById = useMemo(() => new Map(tabs.map((t) => [t.id, t])), [tabs]);
  const hintFor = (id: TabId): string[] | undefined => {
    const n = (current ? [current, ...upNext] : upNext).indexOf(id) + 1;
    return n >= 1 && n <= 9 ? ["⌘", String(n)] : undefined;
  };

  const browseFiles = useCallback(() => {
    onClose();
    openFileDialog()
      .then((path) => { if (path) onOpenFilePath(path); })
      .catch((err) => reportError("Could not open the file picker", err));
  }, [onClose, onOpenFilePath]);

  const ctx: CommandContext = {
    marginMode,
    setMarginMode: onSetMarginMode,
    browseFiles,
    doneNext: onDone,
    openFind: onOpenFind,
    learn: onLearn,
    exportAnnotations: onExport,
    openRules: onOpenRules,
    openSettings: onOpenSettings,
    showShortcuts: onShowShortcuts,
  };

  const tabRank = (tab: Tab) => matchRank(needle, readableTitle(tab.title, tab.source), tab.title);
  const queuedDocIds = new Set(tabs.map((t) => t.documentId));
  // Two files can read the same ("draft-1.md", "draft_1.md"); say which is which.
  const titleCounts = new Map<string, number>();
  for (const t of tabs) {
    const key = readableTitle(t.title, t.source).toLowerCase();
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  const whichOne = (t: Tab): React.ReactNode => {
    if ((titleCounts.get(readableTitle(t.title, t.source).toLowerCase()) ?? 0) < 2) return undefined;
    const path = t.filePath ?? recentDocs.find((d) => d.id === t.documentId)?.file_path;
    return <span style={detailStyle(true)}>{path ? homeShort(path) : t.title}</span>;
  };
  const nowTab = current ? tabById.get(current) : undefined;

  const sections: Section[] = [];
  const nowRows = nowTab && tabRank(nowTab) !== null ? [{ kind: "now" as const, key: `now:${nowTab.id}`, tab: nowTab }] : [];
  if (nowRows.length) sections.push({ label: "Now reading", rows: nowRows });
  const queueRows = ranked(
    upNext.map((id) => tabById.get(id)).filter((t): t is Tab => !!t),
    tabRank,
  ).map((tab) => ({ kind: "queue" as const, key: `queue:${tab.id}`, tab }));
  if (queueRows.length || (nowTab && !needle)) {
    sections.push({ label: "Up next", rows: queueRows, empty: "Nothing queued. Open a file with ⌘O and it lines up here." });
  }
  const actionRows = ranked(paletteCommands(ctx), (c) => matchRank(needle, c.label)).map((command) => ({
    kind: "action" as const,
    key: `action:${command.id}`,
    command,
  }));
  if (actionRows.length) sections.push({ label: "Actions", rows: actionRows });
  const recentRows = ranked(
    recentDocs.filter((d) => !queuedDocIds.has(d.id)),
    (d) => matchRank(needle, d.title ?? "", d.file_path ?? ""),
  )
    .slice(0, 6)
    .map((doc) => ({ kind: "recent" as const, key: `recent:${doc.id}`, doc }));
  if (recentRows.length) sections.push({ label: "Recent files", rows: recentRows });
  if (ftsResults.length) {
    sections.push({
      label: "Matches",
      rows: ftsResults.map((result) => ({ kind: "match" as const, key: `match:${result.documentId}`, result })),
    });
  }
  if (fileResults.length) {
    sections.push({
      label: "Files",
      rows: fileResults.map((file) => ({ kind: "file" as const, key: `file:${file.path}`, file })),
    });
  }

  const rows = sections.flatMap((s) => s.rows);
  // Open and ⌘O are for opening a file: start on the first recent file (not an article), or on Browse files when there are none.
  // Derived, so a recent list that arrives after the palette opened still counts.
  const filesKey = landOn === "files" && !needle ? (recentRows.find((r) => r.doc.source === "file")?.key ?? "action:browse-files") : null;
  // A selected row that vanished (a refreshed recent list) falls back to the landing row, not the top.
  const wanted = selectedKey !== null && rows.some((r) => r.key === selectedKey) ? selectedKey : filesKey;
  const selectedIndex = Math.max(0, rows.findIndex((r) => r.key === wanted));
  const selectedRow: Row | undefined = rows[selectedIndex];

  // FTS5 search — fires immediately on keystroke (~1-5ms local SQLite)
  useEffect(() => {
    const thisId = ++ftsIdRef.current;
    if (!needle) {
      setFtsResults([]);
      return;
    }
    // Results from the previous query must not stay selectable while this one runs.
    setFtsResults([]);
    invoke<FtsResult[]>("search_documents", { query: needle, limit: 6 })
      .then((results) => {
        if (ftsIdRef.current !== thisId) return;
        // Deduplicate against recent docs by document ID
        const recentIds = new Set(recentDocs.map((d) => d.id));
        setFtsResults(results.filter((r) => !recentIds.has(r.documentId)));
      })
      .catch(() => {
        if (ftsIdRef.current === thisId) setFtsResults([]);
      });
  }, [needle, recentDocs]);

  // mdfind search — debounced 200ms, secondary tier for unindexed files
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (!needle) {
      setFileResults([]);
      return;
    }
    let stale = false;
    setFileResults([]);
    searchTimerRef.current = setTimeout(() => {
      invoke<FileResult[]>("search_files_on_disk", { query: query, limit: 8 })
        .then((results) => {
          if (stale) return;
          const recentPaths = new Set(recentDocs.map((d) => d.file_path).filter(Boolean));
          setFileResults(results.filter((r) => !recentPaths.has(r.path)));
        })
        .catch(() => {
          if (!stale) setFileResults([]);
        });
    }, 200);
    return () => {
      stale = true;
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [needle, query, recentDocs]);

  // Typing starts over from the top row
  useEffect(() => {
    setSelectedKey(null);
  }, [query]);

  // Open fresh: clear the query, and land on Up next when the title button opened it
  const tabsRef = useRef({ current, upNext });
  tabsRef.current = { current, upNext };
  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setFtsResults([]);
      setFileResults([]);
      return;
    }
    const { current: now, upNext: next } = tabsRef.current;
    const first = next[0];
    // An Open request always starts clean, even from a palette that already had a query typed.
    if (landOn === "files") setQuery("");
    setSelectedKey(landOn === "queue" ? (first ? `queue:${first}` : now ? `now:${now}` : null) : null);
    // Double rAF to ensure animated presence has rendered the input
    requestAnimationFrame(() => {
      requestAnimationFrame(() => inputRef.current?.focus());
    });
  }, [isOpen, landOn]);

  // Once a recent file is the landing row, keep it there: a refresh that reorders recents must not move what Enter opens.
  useEffect(() => {
    if (selectedKey === null && filesKey?.startsWith("recent:")) setSelectedKey(filesKey);
  }, [selectedKey, filesKey]);

  // The tab shortcuts (⌘W, ⌘1–9, ⌃Tab) act on the document behind, whether typed or sent
  // by the File menu; the palette gets out of their way.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const done = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "w";
      const jump = e.metaKey && /^[1-9]$/.test(e.key);
      const cycle = e.ctrlKey && e.key === "Tab";
      if (done || jump || cycle) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  // The input mounts a beat after isOpen flips; take focus as soon as it is there.
  useEffect(() => {
    if (isOpen && presence.isMounted) inputRef.current?.focus();
  }, [isOpen, presence.isMounted]);

  useEffect(() => {
    if (!selectedRow) return;
    listRef.current?.querySelector(`[data-row-key="${CSS.escape(selectedRow.key)}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [selectedRow?.key, presence.isMounted]); // eslint-disable-line react-hooks/exhaustive-deps

  const activate = (row: Row | undefined, addToQueue: boolean) => {
      if (!row) return;
      switch (row.kind) {
        case "now":
          onClose();
          onSelectTab(row.tab.id);
          return;
        case "queue":
          onClose();
          onSelectTab(row.tab.id);
          return;
        case "action":
          onClose();
          row.command.run?.(ctx);
          return;
        case "recent":
          onClose();
          if (addToQueue && row.doc.file_path) onAddToQueue(row.doc.file_path);
          else onSelectRecentDoc(row.doc);
          return;
        case "match": {
          const matching = recentDocs.find((d) => d.id === row.result.documentId);
          const path = row.result.filePath ?? null;
          if (addToQueue && path) {
            onClose();
            onAddToQueue(path);
          } else if (matching) {
            onClose();
            onSelectRecentDoc(matching);
          } else if (path) {
            onClose();
            onOpenFilePath(path);
          } else {
            // Indexed document with no file path (e.g. keep-local) — fail visible
            // instead of a dead click.
            onClose();
            reportError(`Couldn't open "${row.result.title}" — no file on disk`);
          }
          return;
        }
        case "file":
          onClose();
          if (addToQueue) onAddToQueue(row.file.path);
          else onOpenFilePath(row.file.path);
          return;
      }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "Tab" && !e.ctrlKey) {
      e.preventDefault();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.altKey) {
      e.preventDefault();
      // Search reorders rows by relevance, so a move would act on a different place than it shows.
      if (selectedRow?.kind !== "queue" || needle) return;
      const moves = swapInQueue(tabs, activeTabId, selectedRow.tab.id, e.key === "ArrowUp" ? -1 : 1);
      moves?.forEach(([from, to]) => onReorderTabs(from, to));
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(selectedIndex + (e.key === "ArrowDown" ? 1 : -1), rows.length - 1))];
      if (next) setSelectedKey(next.key);
    } else if (mod && e.key === "Backspace") {
      e.preventDefault();
      if (selectedRow?.kind !== "queue") return;
      const neighbour = rows[selectedIndex + 1] ?? rows[selectedIndex - 1];
      setSelectedKey(neighbour?.key ?? null);
      onRemoveTab(selectedRow.tab.id);
    } else if (e.key === "Enter") {
      e.preventDefault();
      // ⌘↵ only ever adds a file to the queue; on any other row it does nothing.
      if (!mod) activate(selectedRow, false);
      else if (queueablePath(selectedRow)) activate(selectedRow, true);
    }
  };

  if (!presence.isMounted) return null;

  const optionId = (row: Row) => `cp-row-${rows.indexOf(row)}`;

  const renderRow = (row: Row) => {
    const common = {
      id: optionId(row),
      selected: row.key === selectedRow?.key,
      onClick: () => activate(row, false),
      onHover: () => row.key !== selectedKey && setSelectedKey(row.key),
    };
    switch (row.kind) {
      case "now":
      case "queue":
        return (
          <Option
            key={row.key}
            {...common}
            title={readableTitle(row.tab.title, row.tab.source)}
            note={row.tab.isDirty ? "unsaved" : undefined}
            detail={whichOne(row.tab)}
            keys={hintFor(row.tab.id)}
          />
        );
      case "action":
        return <Option key={row.key} {...common} title={row.command.label} keys={row.command.keys} />;
      case "recent":
        return (
          <Option
            key={row.key}
            {...common}
            title={row.doc.title ?? "Untitled"}
            detail={row.doc.file_path ? <span style={detailStyle(true)}>{homeShort(row.doc.file_path)}</span> : undefined}
          />
        );
      case "match":
        return (
          <Option
            key={row.key}
            {...common}
            title={row.result.title}
            detail={<span style={detailStyle(false)} dangerouslySetInnerHTML={{ __html: renderSnippet(row.result.snippet) }} />}
          />
        );
      case "file":
        return (
          <Option
            key={row.key}
            {...common}
            title={row.file.filename}
            detail={
              <>
                <span style={detailStyle(true)}>{homeShort(row.file.path)}</span>
                {row.file.snippet && <span style={detailStyle(false, true)}>{row.file.snippet}</span>}
              </>
            }
          />
        );
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 500,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: "13vh",
        backgroundColor: presence.isVisible ? "var(--color-overlay)" : "rgba(0,0,0,0)",
        transition: presence.isVisible
          ? "background-color 150ms var(--ease-entrance)"
          : "background-color 120ms var(--ease-exit)",
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Command palette"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{
          width: 600,
          maxWidth: "calc(100vw - 32px)",
          backgroundColor: "var(--color-page)",
          borderRadius: 12,
          border: "1px solid var(--color-border)",
          boxShadow: "var(--shadow-lg)",
          overflow: "hidden",
          opacity: presence.isVisible ? 1 : 0,
          transform: presence.isVisible ? "translateY(0) scale(1)" : "translateY(-8px) scale(0.97)",
          transition: presence.isVisible
            ? "opacity 150ms var(--ease-entrance), transform 150ms var(--ease-entrance)"
            : "opacity 120ms var(--ease-exit), transform 120ms var(--ease-exit)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "12px 16px",
            borderBottom: "1px solid var(--color-border)",
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="6.5" cy="6.5" r="4.5" stroke="var(--color-text-secondary)" strokeWidth="1.5" />
            <path d="M10 10L13.5 13.5" stroke="var(--color-text-secondary)" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="cp-listbox"
            aria-activedescendant={selectedRow ? optionId(selectedRow) : undefined}
            aria-label="Search the queue, files and actions"
            placeholder="Search your queue, files and actions…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              flex: 1,
              border: "none",
              outline: "none",
              background: "transparent",
              fontSize: 15,
              color: "var(--color-text-primary)",
              fontFamily: "var(--font-sans)",
            }}
            autoComplete="off"
            spellCheck={false}
          />
          <Keys keys={["esc"]} />
        </div>

        <div
          ref={listRef}
          id="cp-listbox"
          role="listbox"
          aria-label="Queue, actions and files"
          className="cp-list"
          style={{ minHeight: 200, maxHeight: 420, overflowY: "auto", overscrollBehavior: "contain", paddingBottom: 4 }}
        >
          {sections.map((section) => (
            <div key={section.label} role="group" aria-label={section.label}>
              <div style={sectionLabel}>{section.label}</div>
              {section.rows.length === 0 && section.empty && (
                <div
                  style={{
                    padding: "4px 14px 8px",
                    fontSize: "var(--text-ui)",
                    color: "var(--color-text-tertiary)",
                    fontFamily: "var(--font-sans)",
                  }}
                >
                  {section.empty}
                </div>
              )}
              {section.rows.map((row) => (
                <div key={row.key} data-row-key={row.key}>
                  {renderRow(row)}
                </div>
              ))}
            </div>
          ))}
          {rows.length === 0 && needle && (
            <div
              style={{
                padding: "32px 16px",
                textAlign: "center",
                color: "var(--color-text-tertiary)",
                fontSize: "var(--text-ui)",
                fontFamily: "var(--font-sans)",
              }}
            >
              Nothing matches “{needle}”.
            </div>
          )}
        </div>

        <div
          style={{
            padding: "8px 14px",
            borderTop: "1px solid var(--color-border)",
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: "var(--text-sm)",
            color: "var(--color-text-tertiary)",
            fontFamily: "var(--font-sans)",
          }}
        >
          {footerFor(selectedRow, !!needle)}
        </div>
      </div>
    </div>
  );
}
