import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { COMMANDS, COMMAND_GROUPS, keysLabel } from "@/lib/commands";

const GROUPS = COMMAND_GROUPS.map((title) => ({
  title,
  shortcuts: COMMANDS.filter((c) => c.group === title && c.keys),
}));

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
        <p className="shortcut-sheet-note">Every command is also in ⌘K.</p>
        {GROUPS.map((group) => (
          <section key={group.title} className="shortcut-sheet-group" aria-label={group.title}>
            <h3 className="shortcut-sheet-heading">{group.title}</h3>
            <dl className="shortcut-sheet-list">
              {group.shortcuts.map((s) => (
                <div key={s.id} className="shortcut-sheet-row">
                  <dt>{s.label}</dt>
                  <dd>
                    <kbd>{keysLabel(s.keys!)}</kbd>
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
