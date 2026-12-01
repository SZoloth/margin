import { describe, it, expect } from "vitest";
import { marginShortcutFor } from "../margin-shortcuts";

function press(init: KeyboardEventInit, target: HTMLElement = document.body) {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, "target", { value: target });
  return marginShortcutFor(e);
}

describe("marginShortcutFor", () => {
  it("maps each margin shortcut", () => {
    expect(press({ metaKey: true, ctrlKey: true, code: "KeyM", key: "m" })).toBe("cycle-mode");
    expect(press({ metaKey: true, code: "Quote", key: "'" })).toBe("next-catch");
    expect(press({ metaKey: true, shiftKey: true, code: "Quote", key: '"' })).toBe("prev-catch");
    expect(press({ metaKey: true, code: "Enter", key: "Enter" })).toBe("accept-catch");
    expect(press({ metaKey: true, altKey: true, code: "Enter", key: "Enter" })).toBe("accept-all");
    expect(press({ metaKey: true, code: "Slash", key: "/" })).toBe("shortcut-sheet");
  });

  it("never claims a bare letter or a key the app already uses", () => {
    expect(press({ code: "KeyM", key: "m" })).toBeNull();
    expect(press({ code: "Quote", key: "'" })).toBeNull();
    expect(press({ code: "Enter", key: "Enter" })).toBeNull();
    // ⌘⇧M is Writing rules, ⌘⌥M is the note key, ⌘H and ⌘N belong to macOS.
    expect(press({ metaKey: true, shiftKey: true, code: "KeyM", key: "M" })).toBeNull();
    expect(press({ metaKey: true, altKey: true, code: "KeyM", key: "m" })).toBeNull();
    expect(press({ metaKey: true, code: "KeyH", key: "h" })).toBeNull();
    expect(press({ metaKey: true, code: "KeyN", key: "n" })).toBeNull();
    expect(press({ metaKey: true, shiftKey: true, code: "Enter", key: "Enter" })).toBeNull();
  });

  it("stays quiet in an input, textarea or note composer", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const composer = document.createElement("div");
    composer.setAttribute("contenteditable", "true");
    for (const el of [input, textarea, composer]) {
      document.body.append(el);
      expect(press({ metaKey: true, code: "Enter", key: "Enter" }, el)).toBeNull();
      expect(press({ metaKey: true, code: "Quote", key: "'" }, el)).toBeNull();
      el.remove();
    }
  });

  it("works while typing in the document", () => {
    const pm = document.createElement("div");
    pm.className = "ProseMirror";
    pm.setAttribute("contenteditable", "true");
    const p = document.createElement("p");
    pm.append(p);
    document.body.append(pm);
    expect(press({ metaKey: true, code: "Quote", key: "'" }, p)).toBe("next-catch");
    pm.remove();
  });

  it("leaves a key press that something already handled", () => {
    const e = new KeyboardEvent("keydown", { metaKey: true, code: "Enter", key: "Enter", cancelable: true });
    e.preventDefault();
    expect(marginShortcutFor(e)).toBeNull();
  });

  it("does nothing while another dialog owns focus, but ⌘/ still closes the sheet", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const button = document.createElement("button");
    dialog.append(button);
    expect(press({ metaKey: true, altKey: true, key: "Enter", code: "Enter" }, button)).toBeNull();
    dialog.className = "shortcut-sheet";
    expect(press({ metaKey: true, key: "/", code: "Slash" }, dialog)).toBe("shortcut-sheet");
  });
});
