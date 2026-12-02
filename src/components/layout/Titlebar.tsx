import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, ArrowDown01Icon } from "@hugeicons/core-free-icons";
import type { Tab, TabId } from "@/types/tab";
import { startWindowDrag } from "@/lib/tauri-commands";
import { tooltip } from "@/lib/commands";
import { readableTitle } from "@/lib/readable-title";

interface TitlebarProps {
  tabs: Tab[];
  activeTabId: TabId | null;
  paletteOpen: boolean;
  titleRef: React.RefObject<HTMLButtonElement | null>;
  onOpenQueue: () => void;
  onOpenFile: () => void;
  /** External-edit review actions, shown while edits wait. */
  review?: React.ReactNode;
  viewMenu: React.ReactNode;
}

/** The one row above the reader: the document's title opens the queue, the controls sit at the right. */
export function Titlebar({ tabs, activeTabId, paletteOpen, titleRef, onOpenQueue, onOpenFile, review, viewMenu }: TitlebarProps) {
  const active = tabs.find((t) => t.id === activeTabId);
  const upNext = Math.max(0, tabs.length - 1);

  return (
    <div
      className="titlebar"
      data-tauri-drag-region
      // Empty titlebar space moves the window, as in any Mac app. Elements marked data-tauri-drag-region
      // are handled by Tauri itself (drag, and double-click to zoom); this covers the unmarked rest.
      onMouseDown={(e) => {
        const target = e.target as HTMLElement;
        const onControl = target.closest("button, input, a, [role='menu'], [role='dialog'], [role='menuitem']");
        if (e.button === 0 && !onControl && !target.hasAttribute("data-tauri-drag-region")) startWindowDrag();
      }}
    >
      <div className="titlebar-side titlebar-side--start" data-tauri-drag-region />
      <div className="titlebar-center" data-tauri-drag-region>
        {active ? (
          <button
            ref={titleRef}
            type="button"
            className="queue-title"
            aria-haspopup="dialog"
            aria-expanded={paletteOpen}
            title={tooltip("queue")}
            onClick={onOpenQueue}
          >
            <span className="queue-title-text">{readableTitle(active.title, active.source)}</span>
            {active.isDirty && <span className="queue-title-dirty" role="img" aria-label="Unsaved changes" />}
            {upNext > 0 && <span className="queue-title-count">{upNext} up next</span>}
            <HugeiconsIcon icon={ArrowDown01Icon} size={11} color="currentColor" strokeWidth={2} className="queue-title-chevron" aria-hidden="true" />
          </button>
        ) : (
          <span className="titlebar-static-title" data-tauri-drag-region>Margin</span>
        )}
      </div>
      <div className="titlebar-side titlebar-side--end" data-tauri-drag-region>
        {review}
        <button
          type="button"
          className="titlebar-btn titlebar-btn--icon"
          aria-label="Open a file"
          title={tooltip("open-file", "Open a file")}
          onClick={onOpenFile}
        >
          <HugeiconsIcon icon={Add01Icon} size={15} color="currentColor" strokeWidth={1.6} aria-hidden="true" />
        </button>
        {viewMenu}
      </div>
    </div>
  );
}
