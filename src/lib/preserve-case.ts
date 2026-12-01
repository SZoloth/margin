/**
 * Keep the matched text's capitalization when applying a fix:
 * "Leverage" → "Use", not "use".
 */
export function preserveCase(matched: string, replacement: string): string {
  if (!matched || !replacement) return replacement;
  // All caps needs letters: "::" is not shouting.
  if (matched.length > 1 && matched !== matched.toLowerCase() && matched === matched.toUpperCase()) {
    return replacement.toUpperCase();
  }
  const first = matched[0];
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    // Capitalize the first letter, past any padding or quote the replacement starts with.
    return replacement.replace(/\p{L}/u, (c) => c.toUpperCase());
  }
  return replacement;
}
