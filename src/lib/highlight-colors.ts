export const HIGHLIGHT_COLORS = [
  { name: "yellow", css: "var(--color-highlight-yellow)" },
  { name: "green", css: "var(--color-highlight-green)" },
  { name: "blue", css: "var(--color-highlight-blue)" },
  { name: "pink", css: "var(--color-highlight-pink)" },
  { name: "orange", css: "var(--color-highlight-orange)" },
] as const;

export type HighlightColorName = (typeof HIGHLIGHT_COLORS)[number]["name"];

const HIGHLIGHT_DOT_COLORS: Record<HighlightColorName, string> = {
  yellow: "var(--color-highlight-yellow-dot)",
  green: "var(--color-highlight-green-dot)",
  blue: "var(--color-highlight-blue-dot)",
  pink: "var(--color-highlight-pink-dot)",
  orange: "var(--color-highlight-orange-dot)",
};

export function highlightDotColor(name: string): string {
  return HIGHLIGHT_DOT_COLORS[name as HighlightColorName] ?? `var(--color-highlight-${name})`;
}
