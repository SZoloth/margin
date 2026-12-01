import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ShortcutSheet } from "../ShortcutSheet";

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
});
