/**
 * Every var(--token) in src/ must name a custom property defined in src/.
 * Fallbacks hid missing tokens: --color-surface never existed, so Thinking
 * Pack controls painted no fill, and --color-positive survived on a hex fallback.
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

const RUNTIME_VARS = new Set(["--tail-x", "--font-family"]);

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

function definedVars(files: string[]): Set<string> {
  const defined = new Set<string>();
  for (const file of files) {
    if (!file.endsWith(".css")) continue;
    for (const match of fs.readFileSync(file, "utf8").matchAll(/(--[\w-]+)\s*:/g)) {
      defined.add(match[1]!);
    }
  }
  return defined;
}

function isAllowed(token: string, defined: Set<string>): boolean {
  if (defined.has(token) || RUNTIME_VARS.has(token)) return true;
  if (token.startsWith("--tw-") || token.startsWith("--spacing") || token.startsWith("--reader-")) {
    return true;
  }
  return false;
}

describe("CSS variables", () => {
  it("flags a var() whose token is not defined", () => {
    const defined = new Set(["--color-page"]);
    expect(isAllowed("--color-page", defined)).toBe(true);
    expect(isAllowed("--color-surface", defined)).toBe(false);
    expect(isAllowed("--reader-font-size", defined)).toBe(true);
    expect(isAllowed("--tail-x", defined)).toBe(true);
  });

  it("references only defined tokens", () => {
    const files = collect(SRC_ROOT);
    const defined = definedVars(files);
    const offenders: string[] = [];

    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      text.split("\n").forEach((line, i) => {
        if (/var\(--[\w-]*\$\{/.test(line)) return;
        for (const match of line.matchAll(/var\((--[\w-]+)/g)) {
          const token = match[1]!;
          if (!isAllowed(token, defined)) {
            offenders.push(`${path.relative(SRC_ROOT, file)}:${i + 1} ${token}`);
          }
        }
      });
    }

    expect(offenders).toEqual([]);
  });
});
