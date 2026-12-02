import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { createRef } from "react";
import { Titlebar } from "../Titlebar";
import type { Tab } from "@/types/tab";

vi.mock("@/lib/tauri-commands", () => ({ startWindowDrag: vi.fn() }));

afterEach(cleanup);

const tab = (id: string, title: string, over: Partial<Tab> = {}): Tab => ({
  id,
  documentId: id,
  title,
  source: "file",
  isDirty: false,
  order: 0,
  ...over,
});

function setup(tabs: Tab[], activeTabId: string | null, over: Partial<React.ComponentProps<typeof Titlebar>> = {}) {
  const props = {
    tabs,
    activeTabId,
    paletteOpen: false,
    titleRef: createRef<HTMLButtonElement>(),
    onOpenQueue: vi.fn(),
    onOpenFile: vi.fn(),
    viewMenu: <button type="button">View</button>,
    ...over,
  };
  render(<Titlebar {...props} />);
  return props;
}

describe("Titlebar", () => {
  it("shows the readable title with a count of what is up next", () => {
    setup([tab("a", "2026-11-11-LISTING.md"), tab("b", "TEARDOWN.md"), tab("c", "UI-audit.md")], "a");
    const title = screen.getByRole("button", { name: /Listing/ });
    expect(title.textContent).toContain("2 up next");
    expect(title.getAttribute("title")).toBe("Queue and commands ⌘K");
  });

  it("shows no count for a single document", () => {
    setup([tab("a", "LISTING.md")], "a");
    expect(screen.queryByText(/up next/)).toBeNull();
  });

  it("opens the queue when the title is clicked", () => {
    const { onOpenQueue } = setup([tab("a", "LISTING.md")], "a");
    fireEvent.click(screen.getByRole("button", { name: /Listing/ }));
    expect(onOpenQueue).toHaveBeenCalledTimes(1);
  });

  it("marks an unsaved document", () => {
    setup([tab("a", "LISTING.md", { isDirty: true })], "a");
    expect(screen.getByRole("img", { name: "Unsaved changes" })).toBeTruthy();
  });

  it("keeps an article's own title", () => {
    setup([tab("a", "State-of-the-Art_AI", { source: "keep-local" })], "a");
    expect(screen.getByRole("button", { name: /State-of-the-Art_AI/ })).toBeTruthy();
  });

  it("falls back to the app name when nothing is open", () => {
    setup([], null);
    expect(screen.getByText("Margin")).toBeTruthy();
    expect(screen.queryByTitle(/Queue and commands/)).toBeNull();
  });

  it("opens a file from the plus button, with its key in the tooltip", () => {
    const { onOpenFile } = setup([], null);
    const plus = screen.getByRole("button", { name: "Open a file" });
    expect(plus.getAttribute("title")).toBe("Open a file ⌘O");
    fireEvent.click(plus);
    expect(onOpenFile).toHaveBeenCalledTimes(1);
  });

  it("gives the external-edit review actions a place in the row", () => {
    setup([tab("a", "LISTING.md")], "a", { review: <button type="button">Accept all</button> });
    expect(screen.getByRole("button", { name: "Accept all" })).toBeTruthy();
  });
});
