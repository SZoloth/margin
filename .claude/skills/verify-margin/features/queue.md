# Titlebar, queue and the ⌘K palette

Margin shows one document at a time. The open documents are a reading queue: the one in front of you, then Up next, read on from it and wrapping round. A single always-visible titlebar (38px) holds the traffic lights, the document's readable title with a "N up next" count, a + button, and a View menu. The queue lives in the ⌘K palette, which is also where every command and the file search live. One registry, `src/lib/commands.ts`, supplies the palette's Actions, the ⌘/ shortcut sheet and the tooltips.

## Sub-features

- The title drops a leading date, the extension and the dashes ("2026-11-11-launch-timeline.md" reads "Launch timeline"). An article keeps its own title.
- ⌘K (or a click on the title) opens the palette: Now reading, Up next with ⌘2–9 hints, Actions with their keys, Recent files. Typing filters all of them together; file search (index and mdfind) stays. Opening from the title selects the first Up next row. ⌘O and the + button select the first recent file, or Browse files when there are none.
- In Up next, ⌥↑↓ reorders the selected row and ⌘⌫ removes it. On a file, ⌘↵ adds it to the queue without opening it. The footer names the keys for the selected row.
- ⌘W is "done, next": the current document closes and the next in Up next opens, wrapping round, with a toast ("Done. Now reading …" or "Queue empty"). A document with unsaved edits asks first. ⌃Tab and ⌃⇧Tab walk the queue; ⌘1 is the current document, ⌘2 the first in Up next.
- The View menu holds the Margin All/Notes/Off control, "Text size and font…", "Learn from this document" and "Shortcuts", each with its key.
- External-edit review (Accept all, Review, Revert all) sits in the titlebar while edits wait.

## How to get to it (user POV)

Look at the top of the window: the title, then ⌘K. Press ⌘/ for every key.

## Driving it with drive.mjs

`node .claude/skills/verify-margin/scripts/drive.mjs queue --theme both`

Starts from the first-run draft (the first document in the queue), presses ⌘O and checks the palette starts on a recent file or Browse files, opens Teardown, Priya reply and UI audit by typing part of each name into ⌘K, adds Holiday sale plan with ⌘↵ (it must come last in Up next and not open), and checks the title, the "N up next" badge, a 38px titlebar and that the first paragraph sits below it. Opens ⌘K and checks Now reading, Up next (with ⌘ hints) and Actions, reorders with ⌥↓, filters for "notes" and runs "Margin: Notes" (checks `data-margin-mode`). Presses ⌘W through the queue (wrapping to the head), checks the toasts and that the badge goes when one document is left, then opens the palette from the title and checks focus returns to it on Escape. Opens the View menu and the ⌘/ sheet (Queue group). Proof: screenshots `titlebar`, `palette-open-file`, `palette`, `palette-reordered`, `palette-filtered`, `done-next`, `palette-empty-queue`, `view-menu`, `shortcut-sheet`, `queue-empty`.

## Gotchas

- The browser stubs open a second document through the palette's file search: `search_files_on_disk` returns four fixture files (`src/lib/browser-stubs/core.ts`, `FIXTURE_FILES`) and `read_file` returns each one's own text.
- The stub build's first-run draft is already a tab, so the queue starts with one document.
- The palette fades out over 150ms; the journey waits 350ms before screenshots that follow it.
- The native ⌘W belongs to the File menu's "Done, Next" item, which re-sends ⌘W to the page. The journey cannot see that; check it in the real app.
