/** What the right margin shows: notes and catches, notes only, or nothing. */
export type MarginMode = "all" | "notes" | "off";

export const MARGIN_MODES: readonly MarginMode[] = ["all", "notes", "off"];

export function isMarginMode(value: unknown): value is MarginMode {
  return MARGIN_MODES.includes(value as MarginMode);
}

export function nextMarginMode(mode: MarginMode): MarginMode {
  return MARGIN_MODES[(MARGIN_MODES.indexOf(mode) + 1) % MARGIN_MODES.length]!;
}
