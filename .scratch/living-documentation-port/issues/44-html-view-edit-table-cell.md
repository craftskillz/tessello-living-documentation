# 44: Editing one table cell in place in the HTML view

**What to build:** In the HTML view, a double-click on a table cell edits that cell in place, like a paragraph (html-generation rule 8), instead of opening the whole table as Markdown in a field. Leaving the cell (or Enter) reads it back as Markdown, writes it over the cell's source only, then realigns the table when it was aligned before the edit. Escape cancels. A cell that does not read back as Markdown falls back on today's Markdown field for the whole table.

**Blocked by:** none

**Status:** ready-for-human (built; to try in the local Host, then done)

- [x] `src/lib/render.ts`: each `td` and `th` carries the `data-src` range of its content in the Document's text (remark's cell positions, as `drawChecks` already uses them)
- [x] `src/lib/htmlEdits.ts`: a cell read back as Markdown with the inline rules of `blockToMarkdown` (strong, em, code, links, images, Tag markers, footnotes); a `<br>` read back as `<br>` (ticket 39), whatever the soft-breaks setting; a `|` typed in the text written `\|` (not inside inline code, where GFM still needs it escaped: check the rule and test it)
- [x] `src/lib/htmlEdits.ts`: the edit writes the cell's new content between its two `|`, keeping one space on each side; an empty text empties the cell (the row and the table stay)
- [x] Realignment: when the table's lines were already aligned (what `formatMarkdown`'s `alignTable` would give for them), the edit rewrites the whole table aligned, in one version-checked write; otherwise only the cell changes. `alignTable` and `splitRow` exported from `src/lib/format.ts` (or a small table module) rather than duplicated
- [x] `src/view/htmlEditing.ts` and `HtmlView.svelte`: the double-click on a cell starts an inline edit of the cell; Shift+Enter inserts `<br>` (a table row stays one line); pasted text loses its line endings; the separator row and the table frame are not editable
- [x] The check box column of a `table-checkboxes` table: a click still ticks; the first cell of a body row is not edited in place
- [x] Coloured tables (`colorPalette`, ticket 33) and aligned columns (`:---:`) keep their look after the edit
- [x] Rule 8 of `docs/spec/html-generation.md`: tables are edited cell by cell; the whole table's Markdown field only as the fallback
- [x] Unit tests (`test/htmlEdits.test.ts`, `test/format.test.ts` if the alignment moves) and browser tests (`e2e/html-view.test.ts`: a cell edited and the table realigned, a `|` typed, Shift+Enter, Escape, the fallback, the page address unchanged)
- [x] Typecheck, unit and browser suites green
- [ ] Tried in the local Host

## Settled

- With the User, 2026-11-28: a double-click on a cell edits that cell; leaving it writes it back as Markdown; the table is realigned after the edit.

## Comments

- A table inside a Card block or a column layout becomes reachable with ticket 43; this ticket works on any table the page already lets you edit, and on those once 43 is done.

- 2026-11-28, built: `alignTable` (with `splitRow` and the width helpers, kept private) moved to `src/lib/tables.ts`, which also gives `cellContentRange` (a cell's `data-src` is its trimmed content; collapsed right after the `|` for an empty cell). `cellToMarkdown` and `cellEdit` in `htmlEdits.ts`; `cellEdit` trims what was typed, writes an empty cell as `|  |` (one space against each pipe), and a side without a pipe gets no space.
- Every `|` typed is written `\|`, inside inline code too: GFM splits the row before reading the code span, so an unescaped one there would split the cell (checked with remark).
- A double-click on the table's frame (outside any cell) still opens the whole table's field; on a check box cell it does nothing (no field either), ready for ticket 45. The header cell of the check box column stays editable.
- Not covered by a browser test: a coloured table after the edit (the page is drawn again from the source, so nothing in the edit touches it) and a paste into a cell (same handler as paragraphs). To look at in the Host.
- The `align` attribute of a `:---:` column survives the edit, but the template's CSS shows it left-aligned (computed `text-align: left`) — that was so before this ticket; to raise with the User if it matters.
- A `\` typed right before a `|` is not doubled (`\|` typed is written `\\|`): edge case left as is.

- 2026-11-28, after the User's first try: a `<br>` (in a cell, or a soft break in a paragraph) showed a blank line while edited, because the renderer's line ending after it counted as a second break under `pre-wrap`. Only the display: what was written stayed right. `startInlineEdit` now drops that line ending from the page when the edit opens (`dropLineEndingsAfterBreaks`), as reading back already did. Applies to paragraphs too.
