import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";

const root = join(__dirname, "../..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("outside-press listeners", () => {
  // Tauri's drag script stops a mousedown on a titlebar drag region at the document, before it
  // bubbles to window. A popover that closes on an outside press must listen in the capture phase,
  // or pressing the titlebar leaves it open. A line scan: it catches the usual one-line listener, not a
  // call split across lines; the ViewMenu test checks the behavior itself.
  it("listen for mousedown on window in the capture phase", () => {
    const offenders = sources(root).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, i) => ({ line, at: `${relative(root, file)}:${i + 1}` }))
        .filter(({ line }) => /window\.(add|remove)EventListener\("mousedown",[^)]*\)/.test(line) && !/,\s*(true|\{\s*capture:\s*true\s*\})\s*\)/.test(line))
        .map(({ at }) => at),
    );
    expect(offenders).toEqual([]);
  });
});
