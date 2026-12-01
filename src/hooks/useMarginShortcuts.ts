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
    // A held key repeats. Once a press was handled, its repeats are swallowed until the key comes up,
    // so holding ⌘⏎ past the last catch doesn't turn into hard breaks.
    const held = new Set<string>();
    function onKeyDown(e: KeyboardEvent) {
      if (e.repeat && held.has(e.code)) {
        e.preventDefault();
        return;
      }
      const shortcut = marginShortcutFor(e);
      if (shortcut && handler.current(shortcut)) {
        e.preventDefault();
        held.add(e.code);
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      held.delete(e.code);
    }
    const release = () => held.clear();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", release);
    };
  }, [enabled]);
}
