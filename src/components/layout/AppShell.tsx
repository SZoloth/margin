import { useState, useEffect, useCallback, useRef } from "react";
import { useAnimatedPresence } from "@/hooks/useAnimatedPresence";
import { Titlebar } from "@/components/layout/Titlebar";
import { CommandPalette } from "@/components/layout/CommandPalette";
import type { Document } from "@/types/document";
import type { Tab, TabId } from "@/types/tab";
import type { MarginMode } from "@/lib/margin-mode";
import type { Editor } from "@tiptap/core";
import { FindBar } from "@/components/editor/FindBar";

interface AppShellProps {
  children: React.ReactNode;
  onOpenSettings: () => void;
  onOpenRules?: () => void;
  currentDoc: Document | null;
  recentDocs: Document[];
  onSelectRecentDoc: (doc: Document) => void;
  onOpenFilePath: (path: string) => void;
  onAddToQueue: (path: string) => void;
  onExport?: () => void;
  // The open tabs are the queue
  tabs: Tab[];
  activeTabId: TabId | null;
  onSelectTab: (id: TabId) => void;
  /** Take a document out of the queue. */
  onCloseTab: (id: TabId) => void;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
  marginMode: MarginMode;
  onSetMarginMode: (mode: MarginMode) => void;
  onShowShortcuts: () => void;
  // Find bar
  editor: Editor | null;
  findBarOpen: boolean;
  onCloseFindBar: () => void;
  onOpenFind?: () => void;
  onLearn?: () => void;
  // Onboarding
  welcomeBar?: React.ReactNode;
  hasSampleContent?: boolean;
  // Reader layout
  tocElement?: React.ReactNode;
  marginIndicators?: React.ReactNode;
  /** The View menu, at the right end of the titlebar. */
  viewMenu: React.ReactNode;
  /** External-edit review actions, shown in the titlebar while edits wait. */
  reviewBar?: React.ReactNode;
}

// Titlebar height; --titlebar-height in titlebar.css is the same number, and the traffic lights'
// trafficLightPosition.y in tauri.conf.json centers them in it.
export const TITLEBAR_HEIGHT = 46;

export function AppShell({
  children,
  onOpenSettings,
  onOpenRules,
  currentDoc,
  recentDocs,
  onSelectRecentDoc,
  onOpenFilePath,
  onAddToQueue,
  onExport,
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  marginMode,
  onSetMarginMode,
  onShowShortcuts,
  editor,
  findBarOpen,
  onCloseFindBar,
  onOpenFind,
  onLearn,
  welcomeBar,
  hasSampleContent,
  tocElement,
  marginIndicators,
  viewMenu,
  reviewBar,
}: AppShellProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [landOn, setLandOn] = useState<"queue" | "files" | undefined>(undefined);
  const titleRef = useRef<HTMLButtonElement>(null);
  const openedFromTitleRef = useRef(false);

  const openPalette = useCallback((start?: "queue" | "files") => {
    openedFromTitleRef.current = start === "queue";
    setLandOn(start);
    setPaletteOpen(true);
  }, []);

  // Cmd+K toggles the palette; Cmd+O (via useTabs, or the menu) opens it too
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") {
        e.preventDefault();
        openedFromTitleRef.current = false;
        setLandOn(undefined);
        setPaletteOpen((v) => !v);
      }
    };
    const handleOpenPalette = () => openPalette("files");
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("margin:open-command-palette", handleOpenPalette);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("margin:open-command-palette", handleOpenPalette);
    };
  }, []);

  const hasContent = currentDoc !== null || !!hasSampleContent;
  const emptyState = useAnimatedPresence(!hasContent, 300);
  const [contentEntranceDone, setContentEntranceDone] = useState(false);

  useEffect(() => {
    if (hasContent) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setContentEntranceDone(true));
      });
    } else {
      setContentEntranceDone(false);
    }
  }, [hasContent]);

  // Tab crossfade
  const [tabFadeVisible, setTabFadeVisible] = useState(true);
  const prevTabIdRef = useRef(activeTabId);
  const tabFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (activeTabId && activeTabId !== prevTabIdRef.current) {
      prevTabIdRef.current = activeTabId;
      if (tabFadeTimerRef.current) clearTimeout(tabFadeTimerRef.current);
      setTabFadeVisible(false);
      tabFadeTimerRef.current = setTimeout(() => setTabFadeVisible(true), 80);
    }
    return () => {
      if (tabFadeTimerRef.current) clearTimeout(tabFadeTimerRef.current);
    };
  }, [activeTabId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClosePalette = useCallback(() => {
    setPaletteOpen(false);
    if (openedFromTitleRef.current) requestAnimationFrame(() => titleRef.current?.focus());
    openedFromTitleRef.current = false;
  }, []);

  return (
    <div
      className="flex flex-col h-dvh overflow-hidden"
      style={{ backgroundColor: "var(--color-page)", position: "relative" }}
    >
      <Titlebar
        tabs={tabs}
        activeTabId={activeTabId}
        paletteOpen={paletteOpen}
        titleRef={titleRef}
        onOpenQueue={() => openPalette("queue")}
        onOpenFile={() => openPalette("files")}
        review={reviewBar}
        viewMenu={viewMenu}
      />

      <FindBar editor={editor} isOpen={findBarOpen} onClose={onCloseFindBar} top={TITLEBAR_HEIGHT + 12} />

      {welcomeBar}

      {/* Scrollable reader area */}
      <div className="flex-1 min-h-0" style={{ position: "relative" }}>
        {emptyState.isMounted && (
          <div
            className={!hasContent ? "empty-state-entrance" : undefined}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--color-text-secondary)",
              position: "absolute",
              inset: 0,
              zIndex: 1,
              opacity: emptyState.isVisible ? 1 : 0,
              transition: emptyState.isVisible ? "none" : "opacity 300ms var(--ease-exit)",
              pointerEvents: emptyState.isVisible ? "auto" : "none",
            }}
          >
            <div className="text-center" style={{ maxWidth: 480 }}>
              <p
                style={{
                  fontFamily: "var(--font-serif)",
                  fontStyle: "italic",
                  fontSize: "var(--text-2xl)",
                  letterSpacing: "-0.01em",
                  lineHeight: 1.45,
                  color: "var(--color-text-primary)",
                }}
              >
                &ldquo;With me poetry has not been a purpose, but a passion.&rdquo;
              </p>
              <p
                className="mt-1"
                style={{
                  fontSize: "var(--text-sm)",
                  letterSpacing: "0.02em",
                  textTransform: "uppercase",
                  color: "var(--color-text-tertiary)",
                }}
              >
                Edgar Allan Poe
              </p>
              <div
                style={{
                  width: 40,
                  height: 1,
                  background: "var(--color-border)",
                  margin: "32px auto",
                }}
              />
              <p
                style={{
                  fontFamily: "var(--font-sans)",
                  fontSize: "var(--text-lg)",
                  color: "var(--color-text-secondary)",
                }}
              >
                Open a file with ⌘O to start reading.
              </p>
            </div>
          </div>
        )}

        <div className="h-full overflow-y-auto" data-scroll-container>
          {hasContent && (
            <div
              className="reader-grid"
              style={{
                opacity: (contentEntranceDone && tabFadeVisible) ? 1 : 0,
                transition: tabFadeVisible
                  ? "opacity 200ms var(--ease-entrance)"
                  : "opacity 80ms var(--ease-exit)",
              }}
            >
              <div className="toc-column">{tocElement}</div>
              <div className="reader-content-column">{children}</div>
              <div className="margin-column">{marginIndicators}</div>
            </div>
          )}
          {!hasContent && children}
        </div>
      </div>

      {/* Command palette: the queue, every command, and file search */}
      <CommandPalette
        isOpen={paletteOpen}
        onClose={handleClosePalette}
        landOn={landOn}
        tabs={tabs}
        activeTabId={activeTabId}
        recentDocs={recentDocs}
        onSelectTab={onSelectTab}
        onRemoveTab={onCloseTab}
        onReorderTabs={onReorderTabs}
        onSelectRecentDoc={onSelectRecentDoc}
        onOpenFilePath={onOpenFilePath}
        onAddToQueue={onAddToQueue}
        marginMode={marginMode}
        onSetMarginMode={onSetMarginMode}
        onExport={onExport}
        onOpenSettings={onOpenSettings}
        onOpenRules={onOpenRules}
        onDone={tabs.length > 0 && activeTabId ? () => onCloseTab(activeTabId) : undefined}
        onOpenFind={onOpenFind}
        onLearn={onLearn}
        onShowShortcuts={onShowShortcuts}
      />

      {/* Dev mode indicator */}
      {import.meta.env.DEV && (
        <div
          style={{
            position: "fixed",
            bottom: 10,
            right: 10,
            fontSize: "var(--text-xs)",
            fontWeight: 700,
            fontFamily: "var(--font-mono)",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "#FF5722", /* ds-lint-disable */
            backgroundColor: "rgba(255, 87, 34, 0.08)",
            border: "1px solid rgba(255, 87, 34, 0.25)",
            borderRadius: 4,
            padding: "2px 6px",
            pointerEvents: "none",
            userSelect: "none",
            zIndex: 9999,
          }}
        >
          dev
        </div>
      )}
    </div>
  );
}
