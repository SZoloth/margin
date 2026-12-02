import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { CommandPalette, renderSnippet } from "../CommandPalette";
import type { Tab } from "@/types/tab";
import type { Document } from "@/types/document";

const openFileDialog = vi.fn();
vi.mock("@/lib/tauri-commands", () => ({
  openFileDialog: () => openFileDialog(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn().mockResolvedValue([]) }));

const tab = (id: string, title: string, over: Partial<Tab> = {}): Tab => ({
  id,
  documentId: `doc-${id}`,
  title,
  source: "file",
  isDirty: false,
  order: 0,
  ...over,
});

const recentDoc = (id: string, title: string): Document => ({
  id,
  source: "file",
  file_path: `/Users/reader/${title}`,
  keep_local_id: null,
  title,
  author: null,
  url: null,
  word_count: 10,
  last_opened_at: 0,
  created_at: 0,
});

function baseProps() {
  return {
    isOpen: true,
    onClose: vi.fn(),
    tabs: [] as Tab[],
    activeTabId: null,
    recentDocs: [] as Document[],
    onSelectTab: vi.fn(),
    onRemoveTab: vi.fn(),
    onReorderTabs: vi.fn(),
    onSelectRecentDoc: vi.fn(),
    onOpenFilePath: vi.fn(),
    onAddToQueue: vi.fn(),
    marginMode: "all" as const,
    onSetMarginMode: vi.fn(),
    onOpenSettings: vi.fn(),
  };
}

function setup(over: Partial<React.ComponentProps<typeof CommandPalette>> = {}) {
  const props = { ...baseProps(), ...over };
  render(<CommandPalette {...props} />);
  return props;
}

const queue = [
  tab("a", "LISTING.md"),
  tab("b", "2026-11-11-launch-timeline.md", { isDirty: true }),
  tab("c", "TEARDOWN.md"),
];
const input = () => screen.getByRole("combobox");
const press = (init: KeyboardEventInit) => fireEvent.keyDown(input(), init);
const selectedOption = () => screen.getByRole("option", { selected: true });

describe("CommandPalette browse action", () => {
  it("opens the system file picker and opens the chosen file", async () => {
    openFileDialog.mockResolvedValue("/Users/reader/Documents/notes.md");
    const { onOpenFilePath } = setup();

    fireEvent.click(await screen.findByRole("option", { name: /Browse files/ }));

    await waitFor(() => expect(onOpenFilePath).toHaveBeenCalledWith("/Users/reader/Documents/notes.md"));
  });
});

describe("CommandPalette Writing rules action", () => {
  it("opens Writing rules from the palette", async () => {
    const onOpenRules = vi.fn();
    setup({ onOpenRules });
    fireEvent.click(await screen.findByRole("option", { name: /Writing rules/ }));
    expect(onOpenRules).toHaveBeenCalled();
  });
});

describe("CommandPalette Learn action", () => {
  it("starts Learn mode from the palette", async () => {
    const onLearn = vi.fn();
    setup({ onLearn });
    fireEvent.click(await screen.findByRole("option", { name: /Learn this text/ }));
    expect(onLearn).toHaveBeenCalled();
  });
});

describe("CommandPalette queue", () => {
  it("lists Now reading, Up next and Actions in that order when the query is empty", () => {
    setup({ tabs: queue, activeTabId: "a", recentDocs: [recentDoc("r", "essay-draft.md")] });
    const groups = screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual(["Now reading", "Up next", "Actions", "Recent files"]);
    expect(within(screen.getByRole("group", { name: "Now reading" })).getByRole("option").textContent).toContain("Listing");
  });

  it("reads the queue on from the current document with readable titles, ⌘ hints and unsaved notes", () => {
    setup({ tabs: queue, activeTabId: "b" });
    const rows = within(screen.getByRole("group", { name: "Up next" })).getAllByRole("option");
    expect(rows.map((r) => r.textContent)).toEqual(["Teardown⌘2", "Listing⌘3"]);
    const now = within(screen.getByRole("group", { name: "Now reading" })).getByRole("option");
    expect(now.textContent).toBe("Launch timeline · unsaved⌘1");
  });

  it("keeps queued documents out of Recent files", () => {
    setup({ tabs: queue, activeTabId: "a", recentDocs: [recentDoc("doc-b", "launch.md"), recentDoc("r", "essay-draft.md")] });
    const recent = within(screen.getByRole("group", { name: "Recent files" })).getAllByRole("option");
    expect(recent).toHaveLength(1);
  });

  it("says so when nothing is queued", () => {
    setup({ tabs: [queue[0]!], activeTabId: "a" });
    expect(screen.getByText("Nothing queued. Open a file with ⌘O and it lines up here.")).toBeTruthy();
  });

  it("opens with Up next selected when the title button opened it", () => {
    setup({ tabs: queue, activeTabId: "a", landOn: "queue" });
    expect(selectedOption().textContent).toContain("Launch timeline");
  });

  it("opens on the first recent file when Open asked for a file", () => {
    setup({ tabs: queue, activeTabId: "a", landOn: "files", recentDocs: [recentDoc("r1", "essay-draft.md"), recentDoc("r2", "older.md")] });
    expect(selectedOption().textContent).toContain("essay-draft.md");
  });

  it("opens an empty queue on the first recent file, not on a margin mode", () => {
    const { onSelectRecentDoc } = setup({ landOn: "files", recentDocs: [recentDoc("r1", "essay-draft.md")] });
    expect(selectedOption().textContent).toContain("essay-draft.md");
    press({ key: "Enter" });
    expect(onSelectRecentDoc).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }));
  });

  it("an Open request from a palette with a query typed starts clean, on a file", () => {
    const props = { ...baseProps(), tabs: queue, activeTabId: "a", landOn: "queue" as const, recentDocs: [recentDoc("r1", "essay-draft.md")] };
    const { rerender } = render(<CommandPalette {...props} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "notes" } });
    rerender(<CommandPalette {...props} landOn="files" />);
    expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("");
    expect(selectedOption().textContent).toContain("essay-draft.md");
  });

  it("opens on Browse files when there are no recent files", () => {
    setup({ tabs: queue, activeTabId: "a", landOn: "files" });
    expect(selectedOption().textContent).toContain("Browse files");
  });

  it("skips a recent article for the first recent file", () => {
    const article = { ...recentDoc("art", "Some article"), source: "keep-local" as const, file_path: null, keep_local_id: "kl" };
    setup({ landOn: "files", recentDocs: [article, recentDoc("r1", "essay-draft.md")] });
    expect(selectedOption().textContent).toContain("essay-draft.md");
  });

  it("opens on Browse files when the only recent documents are articles", () => {
    const article = { ...recentDoc("art", "Some article"), source: "keep-local" as const, file_path: null, keep_local_id: "kl" };
    setup({ landOn: "files", recentDocs: [article] });
    expect(selectedOption().textContent).toContain("Browse files");
  });

  it("does not offer a queued document as the recent file to open", () => {
    setup({ tabs: queue, activeTabId: "a", landOn: "files", recentDocs: [recentDoc("doc-b", "launch.md")] });
    expect(selectedOption().textContent).toContain("Browse files");
  });

  it("lands on the first recent file once the list arrives after the palette opened", () => {
    const props = { tabs: [] as Tab[], activeTabId: null, landOn: "files" as const };
    const { rerender } = render(<CommandPalette {...baseProps()} {...props} />);
    expect(selectedOption().textContent).toContain("Browse files");
    rerender(<CommandPalette {...baseProps()} {...props} recentDocs={[recentDoc("r1", "late.md")]} />);
    expect(selectedOption().textContent).toContain("late.md");
  });

  it("chooses the current document on Enter in Now reading, so one that failed to open can be tried again", () => {
    const { onSelectTab, onClose } = setup({ tabs: queue, activeTabId: "a" });
    press({ key: "Enter" });
    expect(onSelectTab).toHaveBeenCalledWith("a");
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the landing file when the recent list reorders under it", () => {
    const props = { tabs: [] as Tab[], activeTabId: null, landOn: "files" as const };
    const { rerender } = render(<CommandPalette {...baseProps()} {...props} recentDocs={[recentDoc("r1", "first.md"), recentDoc("r2", "second.md")]} />);
    expect(selectedOption().textContent).toContain("first.md");
    rerender(<CommandPalette {...baseProps()} {...props} recentDocs={[recentDoc("r2", "second.md"), recentDoc("r1", "first.md")]} />);
    expect(selectedOption().textContent).toContain("first.md");
  });

  it("opens the selected queue row on Enter", () => {
    const { onSelectTab, onClose } = setup({ tabs: queue, activeTabId: "a" });
    press({ key: "ArrowDown" });
    press({ key: "Enter" });
    expect(onSelectTab).toHaveBeenCalledWith("b");
    expect(onClose).toHaveBeenCalled();
  });

  it("reorders the selected Up next row with ⌥↑↓ and removes it with ⌘⌫", () => {
    const { onReorderTabs, onRemoveTab } = setup({ tabs: queue, activeTabId: "a", landOn: "queue" });
    press({ key: "ArrowDown", altKey: true });
    expect(onReorderTabs).toHaveBeenCalledWith(1, 2);
    press({ key: "Backspace", metaKey: true });
    expect(onRemoveTab).toHaveBeenCalledWith("b");
  });

  it("will not remove or reorder the document being read", () => {
    const { onReorderTabs, onRemoveTab } = setup({ tabs: queue, activeTabId: "a" });
    press({ key: "ArrowDown", altKey: true });
    press({ key: "Backspace", metaKey: true });
    expect(onReorderTabs).not.toHaveBeenCalled();
    expect(onRemoveTab).not.toHaveBeenCalled();
  });

  it("names the keys for the kind of row selected", () => {
    setup({ tabs: queue, activeTabId: "a", landOn: "queue", recentDocs: [recentDoc("r", "essay-draft.md")] });
    const footer = () => screen.getByRole("dialog").lastElementChild!.textContent;
    expect(footer()).toBe("↵open⌥↑↓reorder⌘⌫remove");
    press({ key: "ArrowDown" });
    press({ key: "ArrowDown" });
    expect(within(screen.getByRole("group", { name: "Actions" })).getByRole("option", { selected: true })).toBeTruthy();
    expect(footer()).toBe("↵run");
    for (let i = 0; i < 20; i++) press({ key: "ArrowDown" });
    expect(selectedOption().textContent).toContain("essay-draft.md");
    expect(footer()).toBe("↵open⌘↵add to queue");
  });

  it("adds a file to the queue on ⌘↵ and opens it on ↵", () => {
    const { onAddToQueue, onSelectRecentDoc } = setup({ recentDocs: [recentDoc("r", "essay-draft.md")] });
    fireEvent.change(input(), { target: { value: "essay" } });
    press({ key: "Enter", metaKey: true });
    expect(onAddToQueue).toHaveBeenCalledWith("/Users/reader/essay-draft.md");
    expect(onSelectRecentDoc).not.toHaveBeenCalled();
    press({ key: "Enter" });
    expect(onSelectRecentDoc).toHaveBeenCalled();
  });

  it("does not reorder while a search is showing rows by relevance", () => {
    const { onReorderTabs } = setup({ tabs: queue, activeTabId: "c" });
    fireEvent.change(input(), { target: { value: "list" } });
    expect(selectedOption().textContent).toContain("Listing");
    press({ key: "ArrowDown", altKey: true });
    expect(onReorderTabs).not.toHaveBeenCalled();
  });

  it("does nothing on ⌘↵ when the selected row is not a file, and the footer does not offer it", () => {
    const doneNext = vi.fn();
    const { onAddToQueue, onClose } = setup({ tabs: queue, activeTabId: "a", onDone: doneNext });
    fireEvent.change(input(), { target: { value: "done" } });
    expect(selectedOption().textContent).toContain("Done, next");
    press({ key: "Enter", metaKey: true });
    expect(doneNext).not.toHaveBeenCalled();
    expect(onAddToQueue).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").lastElementChild!.textContent).toBe("↵run");
  });
});

describe("CommandPalette actions", () => {
  it("shows each action's keys beside it", () => {
    setup({ onLearn: vi.fn(), onDone: vi.fn(), tabs: queue, activeTabId: "a" });
    const learn = screen.getByRole("option", { name: /Learn this text/ });
    expect(learn.textContent).toBe("Learn this text⌘⇧L");
    expect(screen.getByRole("option", { name: /Done, next/ }).textContent).toBe("Done, next⌘W");
  });

  it("filters queue, actions and files together and runs the margin mode command", () => {
    const { onSetMarginMode } = setup({ tabs: queue, activeTabId: "a" });
    fireEvent.change(input(), { target: { value: "notes" } });
    expect(screen.getByRole("option", { name: /Margin: Notes/ })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Up next" })).toBeNull();
    press({ key: "Enter" });
    expect(onSetMarginMode).toHaveBeenCalledWith("notes");
  });

  it("matches a queued document by its readable title and ranks it before actions", () => {
    setup({ tabs: queue, activeTabId: "a" });
    fireEvent.change(input(), { target: { value: "teardown" } });
    const groups = screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(groups[0]).toBe("Up next");
    expect(selectedOption().textContent).toContain("Teardown");
  });

  it("closes itself before ⌘W, ⌘1–9 and ⌃Tab act on the document behind, even when the key is sent to the window", () => {
    const { onClose } = setup({ tabs: queue, activeTabId: "a" });
    press({ key: "w", metaKey: true });
    press({ key: "2", metaKey: true });
    press({ key: "Tab", ctrlKey: true });
    expect(onClose).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(window, { key: "w", metaKey: true });
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  it("tells apart same-named files from different folders using the tab's own path, with no recent history", () => {
    const same = [
      tab("a", "notes.md", { filePath: "/Users/reader/work/notes.md" }),
      tab("b", "notes.md", { filePath: "/Users/reader/home/notes.md" }),
      tab("c", "TEARDOWN.md"),
    ];
    setup({ tabs: same, activeTabId: "c", recentDocs: [] });
    const rows = within(screen.getByRole("group", { name: "Up next" })).getAllByRole("option").map((r) => r.textContent);
    expect(rows[0]).toContain("~/work/notes.md");
    expect(rows[1]).toContain("~/home/notes.md");
  });

  it("tells apart queued documents that read the same", () => {
    const same = [tab("a", "draft-1.md", { documentId: "d1" }), tab("b", "draft_1.md", { documentId: "d2" }), tab("c", "TEARDOWN.md")];
    setup({ tabs: same, activeTabId: "c", recentDocs: [recentDoc("d1", "draft-1.md"), recentDoc("d2", "draft_1.md")] });
    const rows = within(screen.getByRole("group", { name: "Up next" })).getAllByRole("option").map((r) => r.textContent);
    expect(rows).toEqual(["Draft 1~/draft-1.md⌘2", "Draft 1~/draft_1.md⌘3"]);
  });
});

describe("renderSnippet", () => {
  it("keeps FTS <mark> tags as real elements", () => {
    expect(renderSnippet("the <mark>quick</mark> fox")).toBe(
      "the <mark>quick</mark> fox",
    );
  });

  it("escapes hostile markup from document text", () => {
    const hostile = '<img src=x onerror="alert(1)"> and <script>alert(2)</script>';
    const out = renderSnippet(hostile);
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;img");
    expect(out).toContain("&lt;script&gt;");
  });

  it("escapes quotes inside attributes of document text", () => {
    const out = renderSnippet('<b class="x">bold</b>');
    expect(out).not.toContain('class="x"');
    expect(out).toContain("&lt;b");
  });

  it("a literal <mark> in source text round-trips to a benign mark tag", () => {
    // Even if the document contains a literal <mark>, the worst case is a
    // highlight span — never script execution.
    const out = renderSnippet("see <mark>this</mark> tag");
    expect(out).toBe("see <mark>this</mark> tag");
  });

  it("handles mixed hostile text with FTS marks", () => {
    const out = renderSnippet('<svg onload=x>text <mark>match</mark> <iframe src=y>');
    expect(out).not.toContain("<svg");
    expect(out).not.toContain("<iframe");
    expect(out).toContain("<mark>match</mark>");
  });
});
