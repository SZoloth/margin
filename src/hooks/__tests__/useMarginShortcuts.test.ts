import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import { useMarginShortcuts } from "../useMarginShortcuts";

afterEach(cleanup);

function press(opts: KeyboardEventInit) {
  const e = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", metaKey: true, bubbles: true, cancelable: true, ...opts });
  window.dispatchEvent(e);
  return e;
}

describe("useMarginShortcuts", () => {
  it("swallows the repeats of a handled ⌘⏎ until the key comes up", () => {
    let catches = 1;
    const onShortcut = vi.fn(() => catches-- > 0);
    renderHook(() => useMarginShortcuts(onShortcut));
    expect(press({}).defaultPrevented).toBe(true);
    expect(press({ repeat: true }).defaultPrevented).toBe(true);
    expect(onShortcut).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter" }));
    // A fresh press with nothing left to accept goes on to the editor.
    expect(press({}).defaultPrevented).toBe(false);
  });

  it("keeps swallowing repeats when another modifier is tapped mid-hold", () => {
    let catches = 1;
    renderHook(() => useMarginShortcuts(() => catches-- > 0));
    press({});
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", code: "ControlLeft" }));
    expect(press({ repeat: true }).defaultPrevented).toBe(true);
  });

  it("keeps swallowing Enter repeats after ⌘ comes up first", () => {
    let catches = 1;
    renderHook(() => useMarginShortcuts(() => catches-- > 0));
    press({});
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", code: "MetaLeft" }));
    expect(press({ repeat: true, metaKey: false }).defaultPrevented).toBe(true);
  });
});
