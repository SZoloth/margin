import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { ViewMenu } from "../ViewMenu";
import { DEFAULT_SETTINGS } from "@/hooks/useSettings";

afterEach(cleanup);

function setup(over: Partial<React.ComponentProps<typeof ViewMenu>> = {}) {
  const props = {
    settings: DEFAULT_SETTINGS,
    setSetting: vi.fn(),
    marginMode: "all" as const,
    onMarginModeChange: vi.fn(),
    onLearn: vi.fn(),
    onShowShortcuts: vi.fn(),
    ...over,
  };
  render(<ViewMenu {...props} />);
  return props;
}

const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "View" }));

describe("ViewMenu", () => {
  it("opens a menu with the margin control, text settings, Learn and Shortcuts, each with its key", () => {
    setup();
    openMenu();
    const menu = screen.getByRole("menu", { name: "View" });
    expect(menu.querySelectorAll('[role="radio"]')).toHaveLength(3);
    expect(screen.getByRole("menuitem", { name: /Text size and font/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Learn from this document/ }).textContent).toContain("⌘⇧L");
    expect(screen.getByRole("menuitem", { name: /Shortcuts/ }).textContent).toContain("⌘/");
  });

  it("names the margin mode on the button unless it is All", () => {
    setup({ marginMode: "notes" });
    expect(screen.getByRole("button", { name: "View" }).textContent).toBe("Notes");
  });

  it("sets the margin mode and closes", () => {
    const { onMarginModeChange } = setup();
    openMenu();
    fireEvent.click(screen.getByRole("radio", { name: "Off" }));
    expect(onMarginModeChange).toHaveBeenCalledWith("off");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens the reader's text settings", async () => {
    setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Text size and font/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(await screen.findByRole("dialog", { name: "Reading settings" })).toBeTruthy();
  });

  it("runs Learn and Shortcuts", () => {
    const { onLearn, onShowShortcuts } = setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Learn from this document/ }));
    expect(onLearn).toHaveBeenCalled();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Shortcuts/ }));
    expect(onShowShortcuts).toHaveBeenCalled();
  });

  it("disables Learn when there is no text", () => {
    setup({ onLearn: undefined });
    openMenu();
    expect((screen.getByRole("menuitem", { name: /Learn from this document/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("closes on Escape and returns focus to the button", async () => {
    setup();
    openMenu();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "View" }));
  });

  it("keeps to one panel: clicking View while the text settings are open closes them", async () => {
    setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Text size and font/ }));
    await screen.findByRole("dialog", { name: "Reading settings" });
    openMenu();
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reading settings" })).toBeNull());
  });

  it("moves focus into the text settings when they open", async () => {
    setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Text size and font/ }));
    const dialog = await screen.findByRole("dialog", { name: "Reading settings" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it("closes when the titlebar's drag region swallows the press", () => {
    setup();
    openMenu();
    const region = document.createElement("div");
    region.setAttribute("data-tauri-drag-region", "");
    document.body.append(region);
    // Tauri's drag script stops the press at the document, before it bubbles to window.
    const stop = (e: Event) => { if ((e.target as Element).hasAttribute?.("data-tauri-drag-region")) e.stopPropagation(); };
    document.addEventListener("mousedown", stop);
    fireEvent.mouseDown(region);
    document.removeEventListener("mousedown", stop);
    region.remove();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
