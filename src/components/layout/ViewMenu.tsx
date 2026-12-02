import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HugeiconsIcon } from "@hugeicons/react";
import { Menu01Icon } from "@hugeicons/core-free-icons";
import type { Settings } from "@/hooks/useSettings";
import type { MarginMode } from "@/lib/margin-mode";
import { commandById, keysLabel } from "@/lib/commands";
import { MarginModeControl } from "@/components/editor/MarginModeControl";
import { ReaderSettings } from "@/components/editor/ReaderSettings";

interface ViewMenuProps {
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  marginMode: MarginMode;
  onMarginModeChange: (mode: MarginMode) => void;
  /** Absent when there is no text to learn from. */
  onLearn?: () => void;
  onShowShortcuts: () => void;
}

const MODE_LABEL: Record<MarginMode, string> = { all: "All", notes: "Notes", off: "Off" };

/** What the reader looks like: the margin, the text, and the way to the shortcuts. */
export function ViewMenu({ settings, setSetting, marginMode, onMarginModeChange, onLearn, onShowShortcuts }: ViewMenuProps) {
  // One panel at a time: the menu, or the text settings it opens.
  const [panel, setPanel] = useState<"menu" | "text" | null>(null);
  const open = panel === "menu";
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus = false) => {
    setPanel(null);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setPlace({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) });
  }, [open]);

  useEffect(() => {
    if (open && place) menuRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], [role="menuitem"]')?.focus();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    // Capture: Tauri stops a press on a titlebar drag region before it bubbles, and that press must still close the menu.
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onEscape);
    };
  }, [open, close]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") {
      e.preventDefault();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const stops = [...(menuRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === "Home" ? 0 : e.key === "End" ? stops.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + stops.length) % stops.length;
      stops[next]?.focus();
    }
  };

  const item = (label: string, keys: readonly string[] | undefined, onSelect: () => void, disabled = false) => (
    <button type="button" role="menuitem" className="popover-item" disabled={disabled} onClick={() => { close(); onSelect(); }}>
      <span className="popover-item-name">{label}</span>
      {keys && <kbd>{keysLabel(keys)}</kbd>}
    </button>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="titlebar-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="View"
        title={`View (${keysLabel(commandById("shortcuts").keys!)} lists every shortcut)`}
        onClick={() => setPanel((p) => (p ? null : "menu"))}
      >
        <HugeiconsIcon icon={Menu01Icon} size={15} color="currentColor" strokeWidth={1.6} aria-hidden="true" />
        {marginMode !== "all" && <span>{MODE_LABEL[marginMode]}</span>}
      </button>

      {open &&
        place &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="View"
            className="titlebar-popover view-popover"
            style={{ top: place.top, right: place.right }}
            onKeyDown={onKeyDown}
          >
            <div className="popover-label">Margin</div>
            <div role="none" onClick={() => close()}>
              <MarginModeControl mode={marginMode} onChange={onMarginModeChange} />
            </div>
            <div className="popover-sep" />
            {item("Text size and font…", undefined, () => setPanel("text"))}
            {item("Learn from this document", commandById("learn").keys, () => onLearn?.(), !onLearn)}
            <div className="popover-sep" />
            {item("Shortcuts", commandById("shortcuts").keys, onShowShortcuts)}
          </div>,
          document.body,
        )}

      <ReaderSettings
        settings={settings}
        setSetting={setSetting}
        isOpen={panel === "text"}
        onClose={() => setPanel(null)}
        anchorRef={buttonRef}
      />
    </>
  );
}
