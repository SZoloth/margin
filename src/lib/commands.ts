import { MARGIN_MODES, nextMarginMode, type MarginMode } from "@/lib/margin-mode";
import type { MarginShortcut } from "@/lib/margin-shortcuts";

export type CommandGroup = "Marking" | "Catches and margin" | "Document" | "Queue";

/** What a command can reach. A callback the app does not provide hides the commands that need it. */
export interface CommandContext {
  marginMode: MarginMode;
  setMarginMode: (mode: MarginMode) => void;
  browseFiles: () => void;
  doneNext?: () => void;
  openFind?: () => void;
  learn?: () => void;
  exportAnnotations?: () => void;
  openRules?: () => void;
  openSettings: () => void;
  showShortcuts?: () => void;
}

export interface Command {
  id: string;
  label: string;
  group: CommandGroup;
  /** One entry per key, so a badge can draw each: ["⌘", "⇧", "L"]. */
  keys?: string[];
  /** The margin shortcut this entry documents, so a test can hold its keys to the handler. */
  shortcut?: MarginShortcut;
  when?: (ctx: CommandContext) => boolean;
  /** Absent for a key that only works in place (it needs a selection or an open card). */
  run?: (ctx: CommandContext) => void;
}

const margin = (mode: MarginMode, label: string): Command => ({
  id: `margin-${mode}`,
  label: `Margin: ${label}`,
  group: "Catches and margin",
  when: (ctx) => ctx.marginMode !== mode,
  run: (ctx) => ctx.setMarginMode(mode),
});

/** Every command and key in Margin. The palette, the shortcut sheet and the tooltips all read this list. */
export const COMMANDS: readonly Command[] = [
  { id: "highlight", label: "Highlight selection", group: "Marking", keys: ["⌘", "⇧", "H"] },
  { id: "note", label: "Add a note to the selection", group: "Marking", keys: ["⌘", "⌥", "M"] },
  { id: "save-note", label: "Save the note", group: "Marking", keys: ["⌘", "⏎"] },
  { id: "cycle-color", label: "Next highlight colour (card open)", group: "Marking", keys: ["⌘", "."] },

  { id: "next-catch", label: "Next catch", group: "Catches and margin", keys: ["⌘", "'"], shortcut: "next-catch" },
  { id: "prev-catch", label: "Previous catch", group: "Catches and margin", keys: ["⌘", "⇧", "'"], shortcut: "prev-catch" },
  { id: "accept-catch", label: "Accept the focused catch", group: "Catches and margin", keys: ["⌘", "⏎"], shortcut: "accept-catch" },
  {
    id: "accept-all",
    label: "Accept every catch that has a replacement",
    group: "Catches and margin",
    keys: ["⌘", "⌥", "⏎"],
    shortcut: "accept-all",
  },
  {
    id: "cycle-margin",
    label: "Cycle the margin mode",
    group: "Catches and margin",
    keys: ["⌃", "⌘", "M"],
    shortcut: "cycle-mode",
    run: (ctx) => ctx.setMarginMode(nextMarginMode(ctx.marginMode)),
  },
  ...MARGIN_MODES.map((mode) => margin(mode, { all: "All", notes: "Notes", off: "Off" }[mode])),

  { id: "open-file", label: "Open a file", group: "Document", keys: ["⌘", "O"] },
  { id: "browse-files", label: "Browse files…", group: "Document", run: (ctx) => ctx.browseFiles() },
  { id: "find", label: "Find in document", group: "Document", keys: ["⌘", "F"], when: (ctx) => !!ctx.openFind, run: (ctx) => ctx.openFind?.() },
  { id: "save", label: "Save", group: "Document", keys: ["⌘", "S"] },
  { id: "learn", label: "Learn this text", group: "Document", keys: ["⌘", "⇧", "L"], when: (ctx) => !!ctx.learn, run: (ctx) => ctx.learn?.() },
  {
    id: "export",
    label: "Export annotations",
    group: "Document",
    keys: ["⌘", "⇧", "E"],
    when: (ctx) => !!ctx.exportAnnotations,
    run: (ctx) => ctx.exportAnnotations?.(),
  },
  { id: "rules", label: "Writing rules", group: "Document", keys: ["⌘", "⇧", "M"], when: (ctx) => !!ctx.openRules, run: (ctx) => ctx.openRules?.() },
  { id: "settings", label: "Settings", group: "Document", keys: ["⌘", ","], run: (ctx) => ctx.openSettings() },
  {
    id: "shortcuts",
    label: "Keyboard shortcuts",
    group: "Document",
    keys: ["⌘", "/"],
    shortcut: "shortcut-sheet",
    when: (ctx) => !!ctx.showShortcuts,
    run: (ctx) => ctx.showShortcuts?.(),
  },

  { id: "queue", label: "Queue and commands", group: "Queue", keys: ["⌘", "K"] },
  { id: "done-next", label: "Done, next", group: "Queue", keys: ["⌘", "W"], when: (ctx) => !!ctx.doneNext, run: (ctx) => ctx.doneNext?.() },
  { id: "next-in-queue", label: "Next in the queue", group: "Queue", keys: ["⌃", "Tab"] },
  { id: "prev-in-queue", label: "Previous in the queue", group: "Queue", keys: ["⌃", "⇧", "Tab"] },
  { id: "go-to-queued", label: "Jump to a document in the queue", group: "Queue", keys: ["⌘", "1–9"] },
  { id: "add-to-queue", label: "Add the selected file to the queue (in ⌘K)", group: "Queue", keys: ["⌘", "⏎"] },
  { id: "reorder-queue", label: "Reorder in the queue", group: "Queue", keys: ["⌥", "↑↓"] },
  { id: "remove-from-queue", label: "Remove from the queue", group: "Queue", keys: ["⌘", "⌫"] },
];

export const COMMAND_GROUPS: readonly CommandGroup[] = ["Marking", "Catches and margin", "Document", "Queue"];

export function commandById(id: string): Command {
  const command = COMMANDS.find((c) => c.id === id);
  if (!command) throw new Error(`Unknown command: ${id}`);
  return command;
}

export function keysLabel(keys: readonly string[]): string {
  return keys.join("");
}

/** A tooltip that teaches the key: "Open a file ⌘O". */
export function tooltip(id: string, label: string = commandById(id).label): string {
  const keys = commandById(id).keys;
  return keys ? `${label} ${keysLabel(keys)}` : label;
}

/** The commands the palette lists: those with something to run and a reason to show. */
export function paletteCommands(ctx: CommandContext): Command[] {
  return COMMANDS.filter((c) => c.run && (c.when?.(ctx) ?? true));
}
