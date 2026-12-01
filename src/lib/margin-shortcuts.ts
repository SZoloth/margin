export type MarginShortcut =
  | "cycle-mode"
  | "next-catch"
  | "prev-catch"
  | "accept-catch"
  | "accept-all"
  | "shortcut-sheet";

type KeyEventLike = Pick<
  KeyboardEvent,
  "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "code" | "key" | "defaultPrevented" | "target"
>;

/** An input, textarea or note composer owns the keyboard. The document itself does not. */
function isTypingElsewhere(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest(".ProseMirror")) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable ||
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

/** A dialog that owns focus (unsaved changes, a note card) keeps the editor's shortcuts from acting behind it. The shortcut sheet is the exception: ⌘/ closes it. */
function isInOtherDialog(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const dialog = target.closest('[role="dialog"], [role="alertdialog"]');
  return dialog !== null && !dialog.classList.contains("shortcut-sheet");
}

/**
 * Which margin shortcut a key press is, if any. Every one carries a modifier
 * so bare letters always type, and none fires while typing in an input,
 * textarea or the note composer (where ⌘⏎ already saves the note).
 */
export function marginShortcutFor(e: KeyEventLike): MarginShortcut | null {
  if (e.defaultPrevented || isTypingElsewhere(e.target) || isInOtherDialog(e.target)) return null;
  if (e.ctrlKey && e.metaKey) {
    return !e.altKey && !e.shiftKey && e.code === "KeyM" ? "cycle-mode" : null;
  }
  if (!(e.metaKey || e.ctrlKey)) return null;
  if (e.code === "Quote" && !e.altKey) return e.shiftKey ? "prev-catch" : "next-catch";
  if (e.key === "Enter" && !e.shiftKey) return e.altKey ? "accept-all" : "accept-catch";
  if (e.code === "Slash" && !e.altKey && !e.shiftKey) return "shortcut-sheet";
  return null;
}
