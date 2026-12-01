# Margin entries: placement, fold, expand

Notes and rule catches share the right margin (ADR-014). Each entry sits level with its line. When a paragraph has more than its room beside it can hold, entries are kept by priority (your notes, then must-fix catches, then the softer ones) and the rest fold into a "+N more" chip that opens in place.

## Sub-features

- No two entries overlap, and shown entries keep reading order.
- A note survives when catches fold.
- "+N more" expands the room to show every entry and becomes "Show less".
- Rule-catch entries read `<rule name> → <replacement>`, or `→ cut` when the rule has none.
- Hovering an entry lights its passage, and hovering a passage lights its entry.
- Below 260 px of margin the entries give way to dots, as before.

## How to get to it (user POV)

Open a window at least about 1100 px wide and read a document with marks. The margin fills as rules and notes land on the text.

## Driving it with drive.mjs

`node .claude/skills/verify-margin/scripts/drive.mjs margin-dense --theme both`

Replaces the draft with one dense paragraph (many "leverage" must-fix catches and soft AI tells), adds a note on "quarterly roadmap", then reads the margin. Proof: zero overlapping entries, a visible "+N more" chip, fewer entries shown than exist, the note still shown, then "Show less" and every entry shown after expanding, and a fold again after "Show less". Screenshots: `folded`, `expanded`.

## Gotchas

- Entries measure their resting height (notes clamp to three lines), so the check reads bounding boxes of entries that are not `visibility: hidden`. A folded entry is still in the DOM, hidden.
- The rescan runs 600 ms after the last edit; the journey waits 900 ms before reading catches.
