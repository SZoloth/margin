import { useState, useEffect, useCallback, useRef } from "react";
import { useAnimatedPresence } from "@/hooks/useAnimatedPresence";
import { useChrome } from "@/hooks/useChrome";
import { ChromeBar } from "@/components/layout/ChromeBar";
import { CommandPalette } from "@/components/layout/CommandPalette";
import type { Document } from "@/types/document";
import type { Tab } from "@/types/tab";
import type { Editor } from "@tiptap/core";
import { FindBar } from "@/components/editor/FindBar";
import { startWindowDrag } from "@/lib/tauri-commands";

interface AppShellProps {
  children: React.ReactNode;
  onOpenSettings: () => void;
  onOpenRules?: () => void;
  currentDoc: Document | null;
  recentDocs: Document[];
  onSelectRecentDoc: (doc: Document, newTab: boolean) => void;
  onOpenFilePath: (path: string, newTab: boolean) => void;
  onExport?: () => void;
  // Tab props
  tabs: Tab[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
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
  /** Pinned to the right end of the chrome tab row (e.g. reader dials). */
  readerControls?: React.ReactNode;
  /** Keep the chrome bar open, e.g. while external edits wait for review. */
  pinChrome?: boolean;
}

// Height of ChromeBar (28px title row + 42px tab row).
const CHROME_HEIGHT = 70;

export function AppShell({
  children,
  onOpenSettings,
  onOpenRules,
  currentDoc,
  recentDocs,
  onSelectRecentDoc,
  onOpenFilePath,
  onExport,
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  editor,
  findBarOpen,
  onCloseFindBar,
  onOpenFind,
  onLearn,
  welcomeBar,
  hasSampleContent,
  tocElement,
  marginIndicators,
  readerControls,
  pinChrome = false,
}: AppShellProps) {
  const chrome = useChrome();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [openForNewTab, setOpenForNewTab] = useState(false);

  // Auto-reveal chrome on mount, hide after 1500ms
  useEffect(() => {
    chrome.showChrome(1500);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-reveal chrome when a new tab is created (tabs.length increases)
  const prevTabCountRef = useRef(tabs.length);
  useEffect(() => {
    const prev = prevTabCountRef.current;
    prevTabCountRef.current = tabs.length;
    if (tabs.length > prev) {
      chrome.showChrome(1500);
    }
  }, [tabs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cmd+K and Cmd+O to open palette; margin:open-command-palette event as fallback
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      // Cmd+O is intercepted here; useTabs also dispatches margin:open-command-palette for it
      // but we suppress the native file dialog path by handling it in the palette
    };
    const handleOpenPalette = () => setPaletteOpen(true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("margin:open-command-palette", handleOpenPalette);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("margin:open-command-palette", handleOpenPalette);
    };
  }, []);

  // Cmd+O (via useTabs) opens the palette instead of native file picker
  useEffect(() => {
    const handler = () => setPaletteOpen(true);
    window.addEventListener("margin:open-file-for-tab", handler);
    return () => window.removeEventListener("margin:open-file-for-tab", handler);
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

  const handleClosePalette = useCallback(() => { setPaletteOpen(false); setOpenForNewTab(false); }, []);

  return (
    <div
      className="flex flex-col h-dvh overflow-hidden"
      style={{ backgroundColor: "var(--color-page)", position: "relative" }}
    >
      {/* Invisible hover hotzone — 24px — triggers chrome reveal + drag */}
      <div
        data-tauri-drag-region
        onMouseEnter={chrome.handleHotzoneEnter}
        onMouseLeave={chrome.handleChromeLeave}
        onMouseDown={(e) => { if (e.button === 0) startWindowDrag(); }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 24,
          zIndex: chrome.chromeVisible ? 0 : 10,
          pointerEvents: chrome.chromeVisible ? "none" : "auto",
        }}
      />

      {/* Auto-collapsing chrome bar — overlays the reader, no reflow */}
      <ChromeBar
        isVisible={chrome.chromeVisible || pinChrome}
        tabs={tabs}
        activeTabId={activeTabId}
        onSelectTab={onSelectTab}
        onCloseTab={onCloseTab}
        onReorderTabs={onReorderTabs}
        onNewTab={() => { setOpenForNewTab(true); setPaletteOpen(true); }}
        onMouseEnter={chrome.handleChromeEnter}
        onMouseLeave={chrome.handleChromeLeave}
        trailing={readerControls}
      />

      <FindBar editor={editor} isOpen={findBarOpen} onClose={onCloseFindBar} top={pinChrome ? CHROME_HEIGHT + 12 : 16} />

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

        <div
          className="h-full overflow-y-auto"
          data-scroll-container
          // A pinned chrome bar would cover the document's first lines and
          // any heading scrolled to the top, so reserve its height.
          style={pinChrome ? { paddingTop: CHROME_HEIGHT, scrollPaddingTop: CHROME_HEIGHT + 8 } : undefined}
        >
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

      {/* Command palette */}
      <CommandPalette
        isOpen={paletteOpen}
        onClose={handleClosePalette}
        openForNewTab={openForNewTab}
        recentDocs={recentDocs}
        onSelectRecentDoc={onSelectRecentDoc}
        onOpenFilePath={onOpenFilePath}
        onExport={onExport}
        onOpenSettings={onOpenSettings}
        onOpenRules={onOpenRules}
        onCloseTab={tabs.length > 0 && activeTabId ? () => onCloseTab(activeTabId) : undefined}
        onOpenFind={onOpenFind}
        onLearn={onLearn}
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
