import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ShortcutSheet } from "../ShortcutSheet";
import { COMMANDS, keysLabel } from "@/lib/commands";

afterEach(cleanup);

describe("ShortcutSheet", () => {
  it("keeps window commands such as ⌘W from reaching the app behind it", () => {
    render(<ShortcutSheet onClose={() => {}} />);
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    const e = new KeyboardEvent("keydown", { key: "w", code: "KeyW", metaKey: true, bubbles: true, cancelable: true });
    document.querySelector<HTMLElement>(".shortcut-sheet")!.dispatchEvent(e);
    window.removeEventListener("keydown", behind);
    expect(behind).not.toHaveBeenCalled();
  });

  it("lists every keyed command from the registry, with the queue group and the pointer to ⌘K", () => {
    const { getByRole } = render(<ShortcutSheet onClose={() => {}} />);
    const sheet = getByRole("dialog", { name: "Keyboard shortcuts" });
    for (const command of COMMANDS.filter((c) => c.keys)) {
      expect(sheet.textContent, command.id).toContain(command.label);
      expect(sheet.textContent, command.id).toContain(keysLabel(command.keys!));
    }
    expect(sheet.querySelector('[aria-label="Queue"]')).not.toBeNull();
    expect(sheet.textContent).toContain("Every command is also in ⌘K.");
  });
});
