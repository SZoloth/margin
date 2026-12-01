import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

interface Shortcut {
  label: string;
  keys: string;
}

const GROUPS: { title: string; shortcuts: Shortcut[] }[] = [
  {
    title: "Marking",
    shortcuts: [
      { label: "Highlight selection", keys: "⌘⇧H" },
      { label: "Add a note to the selection", keys: "⌘⌥M" },
      { label: "Save the note", keys: "⌘⏎" },
      { label: "Next highlight colour (card open)", keys: "⌘." },
    ],
  },
  {
    title: "Catches and margin",
    shortcuts: [
      { label: "Next catch", keys: "⌘'" },
      { label: "Previous catch", keys: "⌘⇧'" },
      { label: "Accept the focused catch", keys: "⌘⏎" },
      { label: "Accept every catch that has a replacement", keys: "⌘⌥⏎" },
      { label: "Margin: All, Notes, Off", keys: "⌃⌘M" },
    ],
  },
  {
    title: "Document",
    shortcuts: [
      { label: "Commands and files", keys: "⌘K" },
      { label: "Open a file or tab", keys: "⌘O" },
      { label: "Find", keys: "⌘F" },
      { label: "Save", keys: "⌘S" },
      { label: "Learn this text", keys: "⌘⇧L" },
      { label: "Export annotations", keys: "⌘⇧E" },
      { label: "Writing rules", keys: "⌘⇧M" },
      { label: "Close tab", keys: "⌘W" },
      { label: "Jump to tab 1 to 9", keys: "⌘1–9" },
      { label: "Next or previous tab", keys: "⌃Tab · ⌃⇧Tab" },
      { label: "Keyboard shortcuts", keys: "⌘/" },
    ],
  },
];

export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && !(e.metaKey && e.code === "Slash")) {
        // The sheet is modal: tab and window commands behind it wait until it closes. ⌘/ still closes it.
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === "Tab") {
        // Nothing in the sheet takes focus, so Tab stays on it instead of reaching the controls behind.
        e.preventDefault();
        ref.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [onClose]);

  return createPortal(
    <div className="shortcut-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="shortcut-sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1}>
        <h2 className="shortcut-sheet-title">Keyboard shortcuts</h2>
        <p className="shortcut-sheet-note">Every shortcut uses a modifier, so letters always type.</p>
        {GROUPS.map((group) => (
          <section key={group.title} className="shortcut-sheet-group" aria-label={group.title}>
            <h3 className="shortcut-sheet-heading">{group.title}</h3>
            <dl className="shortcut-sheet-list">
              {group.shortcuts.map((s) => (
                <div key={s.label} className="shortcut-sheet-row">
                  <dt>{s.label}</dt>
                  <dd>
                    <kbd>{s.keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>,
    document.body,
  );
}
