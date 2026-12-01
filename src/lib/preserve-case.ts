/**
 * Keep the matched text's capitalization when applying a fix:
 * "Leverage" → "Use", not "use".
 */
export function preserveCase(matched: string, replacement: string): string {
  if (!matched || !replacement) return replacement;
  if (matched.length > 1 && matched === matched.toUpperCase()) {
    return replacement.toUpperCase();
  }
  const first = matched[0];
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}
