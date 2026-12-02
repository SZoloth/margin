import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";

const root = join(__dirname, "../..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.(css|tsx?)$/.test(name) ? [path] : [];
  });
}

describe("type scale", () => {
  // Half-pixel sizes (11.5px, 12.5px, 13.5px) crept in one component at a time until the
  // chrome used eleven sizes. UI text sits on the scale in globals.css: 12, 13 (--text-ui), 14.
  const fractional =
    /(font-size|--text-[\w-]+):\s*\d*\.\d+px|fontSize:\s*(\d*\.\d+(?=[,\s}]|$)|["']\d*\.\d+px)|text-\[(length:)?\d*\.\d+px\]/gim;

  it("catches each way a half-pixel size gets written", () => {
    for (const line of ["font-size: 12.5px;", "--text-ui: 12.5px;", "fontSize: 11.5,", "fontSize: 12.5", "fontSize:\n  12.5,", "font-size: .5px;", 'fontSize: "12.5px",', "text-[length:11.5px]"]) {
      expect(line.match(fractional), line).not.toBeNull();
    }
    for (const line of ["font-size: 0.75rem;", "font-size: 12px;", "fontSize: 13,", "--text-ui: 13px;"]) {
      expect(line.match(fractional), line).toBeNull();
    }
  });

  it("has no fractional font sizes", () => {
    // Match the whole file, so a value on the line after "fontSize:" is caught too.
    const offenders = sources(root).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(fractional)].map((m) => `${relative(root, file)}:${text.slice(0, m.index).split("\n").length}`);
    });
    expect(offenders).toEqual([]);
  });
});
