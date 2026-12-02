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
    /(font-size|--text-[\w-]+):\s*\d+\.\d+px|fontSize:\s*(\d+\.\d+[,\s}]|["']\d+\.\d+px)|text-\[(length:)?\d+\.\d+px\]/i;

  it("catches each way a half-pixel size gets written", () => {
    for (const line of ["font-size: 12.5px;", "--text-ui: 12.5px;", "fontSize: 11.5,", 'fontSize: "12.5px",', "text-[length:11.5px]"]) {
      expect(fractional.test(line), line).toBe(true);
    }
    for (const line of ["font-size: 0.75rem;", "font-size: 12px;", "fontSize: 13,", "--text-ui: 13px;"]) {
      expect(fractional.test(line), line).toBe(false);
    }
  });

  it("has no fractional font sizes", () => {
    const offenders = sources(root).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (fractional.test(line) ? [`${relative(root, file)}:${i + 1}`] : [])),
    );
    expect(offenders).toEqual([]);
  });
});
