# Stepping through and accepting catches from the keyboard

⌘' and ⌘⇧' step focus through the rule catches. The focused catch gets a ring on its text and on its margin entry, and its room unfolds if it was folded. ⌘⏎ accepts the focused catch through the same apply path as the rule card's Replace button, then focuses the next catch. ⌘⌥⏎ accepts every catch that has a replacement in one undo step. AI tells carry advice, not replacement text, so neither accepts them.

## Sub-features

- ⌘' focuses a catch: `data-focus` on the underline, `data-focused` on its margin entry.
- ⌘⏎ replaces the focused text and moves the focus on to the next catch.
- ⌘⌥⏎ replaces every remaining catch that has a replacement.
- Typing while a rule card is open closes the card and clears its open mark.
- With the margin on Notes or Off, stepping switches it back to All, so a focused catch always has its entry.
- Shortcuts do nothing inside an input, a textarea or the note composer, where ⌘⏎ keeps its own meaning.

## How to get to it (user POV)

Click into the text and press ⌘'. With nothing focused, ⌘⏎ keeps its usual behaviour.

## Driving it with drive.mjs

`node .claude/skills/verify-margin/scripts/drive.mjs catch-shortcuts --theme both`

Writes "We should leverage the plan before we leverage the budget.", presses ⌘', checks the first "leverage" and its entry are ringed, presses ⌘⏎ and checks the text now reads "use the plan before we leverage", and that the second catch took the focus, then presses ⌘⌥⏎ and checks no "leverage" is left. Proof: screenshots `focused` and `accepted`.

## Gotchas

- The rescan runs 600 ms after an edit; the journey waits 900 ms after typing before the first shortcut.
