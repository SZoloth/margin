import { useEffect, useRef } from "react";
import { marginShortcutFor, type MarginShortcut } from "@/lib/margin-shortcuts";

/**
 * Binds the margin shortcuts (⌃⌘M, ⌘' and ⌘⇧', ⌘⏎, ⌘⌥⏎, ⌘/) to one handler.
 * A shortcut is swallowed only when the handler returns true, so ⌘⏎ with no
 * catch focused still reaches whatever else listens for it. The listener runs
 * in the capture phase: the editor binds ⌘⏎ to a hard break, and a focused
 * catch has to win that race. A prevented event never reaches ProseMirror.
 */
export function useMarginShortcuts(onShortcut: (shortcut: MarginShortcut) => boolean, enabled = true) {
  const handler = useRef(onShortcut);
  handler.current = onShortcut;

  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(e: KeyboardEvent) {
      const shortcut = marginShortcutFor(e);
      if (shortcut && handler.current(shortcut)) e.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled]);
}
