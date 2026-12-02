import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const css = readFileSync(join(__dirname, "../../styles/annotations.css"), "utf8");
const rule = (selector: string) => css.match(new RegExp(`\\n${selector.replace(".", "\\.")} \\{([^}]*)\\}`))?.[1] ?? "";

describe("annotation minimap", () => {
  // The rail lies over the reader's scrollbar and, in narrow layouts, the margin dots. Regression:
  // the whole rail took clicks, so dragging the scrollbar or pressing a dot under it did nothing.
  it("lets presses between its ticks reach what's underneath", () => {
    expect(rule(".minimap-rail")).toMatch(/pointer-events:\s*none/);
    expect(rule(".minimap-tick")).toMatch(/pointer-events:\s*auto/);
  });
});
