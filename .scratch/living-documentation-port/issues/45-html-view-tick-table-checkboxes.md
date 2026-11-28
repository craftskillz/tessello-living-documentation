# 45: Ticking a table's check boxes in the HTML view

**What to build:** The check boxes of a `table-checkboxes` table (documents-snippets rule 11) are drawn in the HTML view but not clickable. A click in the HTML view ticks or unticks the box at once, hatches and fades the row (the existing `tr.ld-checked` style), and writes that cell to the Document, exactly as in the reading view. The downloaded HTML keeps them not clickable.

**Blocked by:** none

**Status:** ready-for-human (built; to try in the local Host, then done)

- [x] `src/view/HtmlView.svelte`: a click on `input[data-table-check]` does what `checkBox()` does in `View.svelte`: the row's `ld-checked` toggled at once, `toggleCheck` (`src/lib/markerWrites.ts`) with its version check; a refused or failed write puts the box and the row back; while one tick is being written the others wait; nothing while the Document is read-only
- [x] The shared part of the two handlers moved to one place rather than copied (a small helper in `src/view/`)
- [x] The page keeps its scroll position while it is drawn again after the write, as after an edit in the page
- [x] A click on a box never starts an edit of its cell (ticket 44) nor of the table's Markdown field
- [x] **Download HTML**: the boxes stay drawn, not clickable (`disabled` in the standalone file)
- [x] Rule 11 of `docs/spec/documents-snippets.md` (and rule 8 of `docs/spec/html-generation.md` if it lists what the page lets you change): the HTML view ticks, the downloaded HTML does not
- [x] Browser tests (`e2e/html-view.test.ts`): a box ticked, the row faded, `[x]` in the file; unticked back to `[ ]`; a refused write puts the box back; the page address unchanged
- [x] Typecheck, unit and browser suites green
- [ ] Tried in the local Host

## Settled

- With the User, 2026-11-28: the boxes are ticked in the HTML view too, and a ticked row is greyed as in the reading view. This changes the 2026-11-28 decision of rule 11 ("not clickable") for the HTML view only.

## Comments

- 2026-11-28, built: the shared part is `src/view/tableTicks.ts` (`createTableTicks().tick(event, box, allowed, write)`): the row follows the box, one tick at a time, a rejected write puts the box and row back. The reading view keeps its `keepInPlace`; the HTML view relies on its redraw keeping `scrollTop`. `writeMarker` in `View.svelte` now returns whether it wrote, so the box comes back while the message is still reported.
- `htmlPage.ts` keeps `data-table-check` in the View's page; only the standalone file gets `disabled` boxes.
- The refused-write browser test writes a changed file to disk and clicks before the 5-second disk check redraws the page: reliable in practice, but timing-based.
