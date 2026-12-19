/**
 * Margin dots and minimap ticks need opaque colour. The wash tokens are
 * translucent, so the opaque values were copied as hex into MarginIndicators
 * and MinimapRail. They live once, as --color-highlight-*-dot in globals.css.
 *
 * @vitest-environment node
 */
/// <reference types="node" />
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");
const TOKENS_FILE = path.join(SRC_ROOT, "styles", "globals.css");
const DOT_HEX = ["#c9b463", "#8da8c4", "#8bb07a", "#c48da8", "#c4a07a"];
const COLORS = ["yellow", "green", "blue", "pink", "orange"] as const;

function collect(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__tests__" && entry.name !== "node_modules") out.push(...collect(full));
    } else if (/\.(css|tsx?)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("highlight dot colors", () => {
  it("defines an opaque dot token for every highlight color", () => {
    const css = fs.readFileSync(TOKENS_FILE, "utf8");
    for (const color of COLORS) {
      expect(css).toMatch(new RegExp(`--color-highlight-${color}-dot:\\s*#[0-9a-fA-F]{6}`));
    }
  });

  it("keeps the opaque dot hex out of components", () => {
    const offenders: string[] = [];
    for (const file of collect(SRC_ROOT)) {
      if (file === TOKENS_FILE) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const hex of DOT_HEX) {
        if (text.toLowerCase().includes(hex)) {
          offenders.push(`${path.relative(SRC_ROOT, file)} ${hex}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("paints margin dots and minimap ticks from the shared helper", () => {
    for (const file of ["components/editor/MarginIndicators.tsx", "components/editor/MinimapRail.tsx"]) {
      const text = fs.readFileSync(path.join(SRC_ROOT, file), "utf8");
      expect(text).toMatch(/highlightDotColor/);
      expect(text).not.toMatch(/DOT_COLORS/);
    }
  });
});
