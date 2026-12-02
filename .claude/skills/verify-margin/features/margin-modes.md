# Margin modes and the shortcut sheet

The right margin has three modes (ADR-014): All shows notes and rule catches, Notes shows only highlights that carry a note, Off shows nothing and dims the rule underlines. The text never moves between modes. ⌃⌘M cycles them, and a three-segment control in the View menu sets one directly, and so do the "Margin: …" commands in ⌘K. The mode persists with the other reader settings. ⌘/ opens a sheet of every reader shortcut.

## Sub-features

- All shows the note and the catches; Notes shows only the note; Off shows no entries, no chip and no dots.
- The first paragraph's box is identical in all three modes.
- The All, Notes and Off segments sit at the top of the View menu and set the mode; ⌃⌘M cycles All, Notes, Off.
- ⌘/ toggles the sheet, and Escape closes it.

## How to get to it (user POV)

Open the View menu (the icon at the right of the titlebar) and pick a segment. Or press ⌃⌘M anywhere in the reader.

## Driving it with drive.mjs

`node .claude/skills/verify-margin/scripts/drive.mjs margin-modes --theme both`

Replaces the draft with the dense paragraph, adds a note, then presses ⌃⌘M twice (All, Notes, Off), checking the entries and the paragraph's bounding box in each. Opens the View menu and clicks the All segment, then opens and closes the sheet. Proof: screenshots `all`, `notes`, `off`, `view-menu`, `shortcut-sheet`.

## Gotchas

- The segments live inside the View menu, so the journey opens it (button named "View") before clicking one. The menu closes after a pick.
- The journey uses `Meta` for ⌘ on macOS and `Control` elsewhere, but ⌃⌘M is `Control+Meta` on both.
