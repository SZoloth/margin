import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppVersion } from "../AppVersion";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn().mockResolvedValue("1.22.1") }));

const updater = (over: Partial<Parameters<typeof AppVersion>[0]["updater"]> = {}) =>
  ({ available: false, version: null, checking: false, installing: false, error: null, install: vi.fn(), recheck: vi.fn(), ...over }) as unknown as Parameters<typeof AppVersion>[0]["updater"];

describe("AppVersion", () => {
  it("shows the version and checks for updates", async () => {
    const u = updater();
    render(<AppVersion updater={u} />);
    expect(await screen.findByText("Margin 1.22.1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(u.recheck).toHaveBeenCalled();
  });

  it("offers the update when one is waiting", async () => {
    const u = updater({ available: true, version: "1.23.0" } as never);
    render(<AppVersion updater={u} />);
    await userEvent.click(await screen.findByRole("button", { name: "Update to 1.23.0" }));
    expect(u.install).toHaveBeenCalled();
  });

  it("reads plain \"Margin\" when the version can't be read", async () => {
    const { getVersion } = await import("@tauri-apps/api/app");
    vi.mocked(getVersion).mockRejectedValueOnce(new Error("no shell"));
    render(<AppVersion updater={updater()} />);
    expect(await screen.findByText("Margin")).toBeInTheDocument();
  });

  it("says why a check failed", async () => {
    render(<AppVersion updater={updater({ error: "Couldn't reach the update server." } as never)} />);
    expect(await screen.findByText("Couldn't reach the update server.")).toBeInTheDocument();
  });
});
