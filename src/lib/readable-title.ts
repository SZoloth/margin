import type { Document } from "@/types/document";

const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}[-_ ]/;
const EXTENSION = /\.(md|markdown|mdown|mkd|mdx|txt|text)$/i;

function isShouting(word: string): boolean {
  const letters = word.replace(/[^A-Za-z]/g, "");
  return letters.length > 3 && word === word.toUpperCase();
}

/**
 * A file name read as a title: no date prefix or extension, dashes and
 * underscores as spaces, SHOUTED words in lower case (UI stays UI).
 * An article keeps the title its author gave it.
 */
export function readableTitle(
  title: string | null | undefined,
  source: Document["source"] = "file",
): string {
  const raw = (title ?? "").trim();
  if (!raw) return "Untitled";
  if (source !== "file") return raw;

  const words = raw
    .replace(EXTENSION, "")
    .replace(DATE_PREFIX, "")
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => (isShouting(word) ? word.toLowerCase() : word));
  const text = words.join(" ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Untitled";
}
