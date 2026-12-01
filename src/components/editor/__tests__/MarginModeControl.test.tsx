import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MarginModeControl } from "../MarginModeControl";
import { ShortcutSheet } from "../ShortcutSheet";

describe("MarginModeControl", () => {
  it("shows the current mode and reports a change", () => {
    const onChange = vi.fn();
    render(<MarginModeControl mode="notes" onChange={onChange} />);
    expect(screen.getByRole("radio", { name: "Notes" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "All" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("radio", { name: "Off" }));
    expect(onChange).toHaveBeenCalledWith("off");
  });
});

describe("ShortcutSheet", () => {
  it("lists the margin shortcuts and closes on Escape", () => {
    const onClose = vi.fn();
    render(<ShortcutSheet onClose={onClose} />);
    const sheet = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    for (const keys of ["⌘'", "⌘⇧'", "⌘⌥⏎", "⌃⌘M", "⌘⇧H", "⌘⌥M"]) {
      expect(sheet.textContent).toContain(keys);
    }
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
