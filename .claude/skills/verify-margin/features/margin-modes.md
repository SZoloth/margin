# Margin modes and the shortcut sheet

The right margin has three modes (ADR-014): All shows notes and rule catches, Notes shows only highlights that carry a note, Off shows nothing and dims the rule underlines. The text never moves between modes. ⌃⌘M cycles them, and a small three-segment control in the reader chrome sets one directly. The mode persists with the other reader settings. ⌘/ opens a sheet of every reader shortcut.

## Sub-features

- All shows the note and the catches; Notes shows only the note; Off shows no entries, no chip and no dots.
- The first paragraph's box is identical in all three modes.
- The All, Notes and Off segments sit in the chrome's trailing area and set the mode; ⌃⌘M cycles All, Notes, Off.
- ⌘/ toggles the sheet, and Escape closes it.

## How to get to it (user POV)

Move the pointer to the top edge to show the toolbar, then pick a segment beside Aa. Or press ⌃⌘M anywhere in the reader.

## Driving it with drive.mjs

`node .claude/skills/verify-margin/scripts/drive.mjs margin-modes --theme both`

Replaces the draft with the dense paragraph, adds a note, then presses ⌃⌘M twice (All, Notes, Off), checking the entries and the paragraph's bounding box in each. Clicks the All segment, opens and closes the sheet. Proof: screenshots `all`, `notes`, `off`, `shortcut-sheet`.

## Gotchas

- The toolbar hides until the pointer reaches the top edge; the journey moves the mouse to y=4 before clicking a segment.
- The journey uses `Meta` for ⌘ on macOS and `Control` elsewhere, but ⌃⌘M is `Control+Meta` on both.
