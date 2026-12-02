import { describe, it, expect, vi } from "vitest";
import { COMMANDS, commandById, paletteCommands, tooltip, type CommandContext } from "../commands";
import { marginShortcutFor, type MarginShortcut } from "../margin-shortcuts";

const MODIFIERS: Record<string, keyof KeyboardEventInit> = {
  "⌘": "metaKey",
  "⌃": "ctrlKey",
  "⌥": "altKey",
  "⇧": "shiftKey",
};
const KEYS: Record<string, { code: string; key: string }> = {
  "'": { code: "Quote", key: "'" },
  "⏎": { code: "Enter", key: "Enter" },
  "/": { code: "Slash", key: "/" },
  M: { code: "KeyM", key: "m" },
};

/** The key press a registry entry's keys describe. */
function pressFor(keys: string[]): KeyboardEventInit {
  const init: KeyboardEventInit = { bubbles: true, cancelable: true };
  for (const k of keys) {
    const modifier = MODIFIERS[k];
    if (modifier) (init as Record<string, boolean>)[modifier] = true;
    else Object.assign(init, KEYS[k] ?? { code: k, key: k });
  }
  return init;
}

const MARGIN_SHORTCUTS: MarginShortcut[] = ["cycle-mode", "next-catch", "prev-catch", "accept-catch", "accept-all", "shortcut-sheet"];

describe("command registry", () => {
  it("has a unique id for every command", () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has an entry for every margin shortcut, and the handler answers to its keys", () => {
    for (const shortcut of MARGIN_SHORTCUTS) {
      const entries = COMMANDS.filter((c) => c.shortcut === shortcut);
      expect(entries, shortcut).toHaveLength(1);
      const keys = entries[0]!.keys;
      expect(keys, shortcut).toBeDefined();
      const e = new KeyboardEvent("keydown", pressFor(keys!));
      Object.defineProperty(e, "target", { value: document.body });
      expect(marginShortcutFor(e), `${shortcut} ${keys!.join("")}`).toBe(shortcut);
    }
  });

  it("lists the tab and queue keys the hooks handle", () => {
    const expected: Record<string, string[]> = {
      queue: ["⌘", "K"],
      "open-file": ["⌘", "O"],
      "done-next": ["⌘", "W"],
      "next-in-queue": ["⌃", "Tab"],
      "prev-in-queue": ["⌃", "⇧", "Tab"],
      "go-to-queued": ["⌘", "1–9"],
      "reorder-queue": ["⌥", "↑↓"],
      "remove-from-queue": ["⌘", "⌫"],
    };
    for (const [id, keys] of Object.entries(expected)) expect(commandById(id).keys, id).toEqual(keys);
  });

  it("gives a tooltip the command's keys", () => {
    expect(tooltip("open-file", "Open a file")).toBe("Open a file ⌘O");
    expect(tooltip("queue")).toBe("Queue and commands ⌘K");
    expect(tooltip("browse-files")).toBe("Browse files…");
  });
});

describe("palette commands", () => {
  const ctx = (over: Partial<CommandContext> = {}): CommandContext => ({
    marginMode: "all",
    setMarginMode: vi.fn(),
    browseFiles: vi.fn(),
    openSettings: vi.fn(),
    ...over,
  });
  const ids = (c: CommandContext) => paletteCommands(c).map((x) => x.id);

  it("hides a command the app cannot run", () => {
    expect(ids(ctx())).not.toContain("learn");
    expect(ids(ctx({ learn: vi.fn() }))).toContain("learn");
    expect(ids(ctx())).not.toContain("done-next");
    expect(ids(ctx({ doneNext: vi.fn() }))).toContain("done-next");
  });

  it("never lists a key that only works in place", () => {
    expect(ids(ctx())).not.toContain("highlight");
    expect(ids(ctx())).not.toContain("next-catch");
  });

  it("offers the two margin modes you are not in", () => {
    const all = ids(ctx({ marginMode: "all" }));
    expect(all).toContain("margin-notes");
    expect(all).toContain("margin-off");
    expect(all).not.toContain("margin-all");
  });

  it("runs a margin mode command against the context", () => {
    const setMarginMode = vi.fn();
    const c = ctx({ setMarginMode });
    commandById("margin-notes").run!(c);
    expect(setMarginMode).toHaveBeenCalledWith("notes");
    commandById("cycle-margin").run!(c);
    expect(setMarginMode).toHaveBeenLastCalledWith("notes");
  });
});
