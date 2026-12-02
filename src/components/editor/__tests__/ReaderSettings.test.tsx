import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { createRef } from "react";
import { ReaderSettings } from "../ReaderSettings";
import { DEFAULT_SETTINGS } from "@/hooks/useSettings";

// The popover mounts via useAnimatedPresence which needs two rAF ticks —
// fake timers let runAllTimers() fire them synchronously (same pattern as
// ExportAnnotationsPopover.test.tsx).
async function renderOpen(setSetting = vi.fn(), onClose = vi.fn()) {
  const anchorRef = createRef<HTMLButtonElement>();
  const utils = render(
    <>
      <button ref={anchorRef} type="button">View</button>
      <ReaderSettings settings={DEFAULT_SETTINGS} setSetting={setSetting} isOpen onClose={onClose} anchorRef={anchorRef} />
    </>,
  );
  await act(async () => {
    vi.runAllTimers();
  });
  return { setSetting, onClose, anchorRef, ...utils };
}

describe("ReaderSettings", () => {
  it("applies settings changes via setSetting", async () => {
    vi.useFakeTimers();
    try {
      const { setSetting } = await renderOpen();
      expect(screen.getByRole("dialog", { name: "Reading settings" })).toBeTruthy();

      await act(async () => {
        screen.getByRole("radio", { name: "Large" }).click();
      });
      expect(setSetting).toHaveBeenCalledWith("fontSize", "large");

      await act(async () => {
        screen.getByRole("radio", { name: "Wide" }).click();
      });
      expect(setSetting).toHaveBeenCalledWith("readerWidth", "wide");
    } finally {
      vi.useRealTimers();
    }
  });

  it("turns the AI tells lens off and on", async () => {
    vi.useFakeTimers();
    try {
      const { setSetting } = await renderOpen();

      const toggle = screen.getByRole("switch", { name: "AI tells" });
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      await act(async () => {
        toggle.click();
      });
      expect(setSetting).toHaveBeenCalledWith("aiTells", false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks to close on Escape and returns focus to its anchor", async () => {
    vi.useFakeTimers();
    try {
      const { onClose, anchorRef } = await renderOpen();

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(anchorRef.current);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks to close on a click outside, but not on its anchor", async () => {
    vi.useFakeTimers();
    try {
      const { onClose, anchorRef } = await renderOpen();

      await act(async () => {
        anchorRef.current!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      });
      expect(onClose).not.toHaveBeenCalled();

      await act(async () => {
        document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
