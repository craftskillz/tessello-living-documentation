# 44: Editing one table cell in place in the HTML view

**What to build:** In the HTML view, a double-click on a table cell edits that cell in place, like a paragraph (html-generation rule 8), instead of opening the whole table as Markdown in a field. Leaving the cell (or Enter) reads it back as Markdown, writes it over the cell's source only, then realigns the table when it was aligned before the edit. Escape cancels. A cell that does not read back as Markdown falls back on today's Markdown field for the whole table.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] `src/lib/render.ts`: each `td` and `th` carries the `data-src` range of its content in the Document's text (remark's cell positions, as `drawChecks` already uses them)
- [ ] `src/lib/htmlEdits.ts`: a cell read back as Markdown with the inline rules of `blockToMarkdown` (strong, em, code, links, images, Tag markers, footnotes); a `<br>` read back as `<br>` (ticket 39), whatever the soft-breaks setting; a `|` typed in the text written `\|` (not inside inline code, where GFM still needs it escaped: check the rule and test it)
- [ ] `src/lib/htmlEdits.ts`: the edit writes the cell's new content between its two `|`, keeping one space on each side; an empty text empties the cell (the row and the table stay)
- [ ] Realignment: when the table's lines were already aligned (what `formatMarkdown`'s `alignTable` would give for them), the edit rewrites the whole table aligned, in one version-checked write; otherwise only the cell changes. `alignTable` and `splitRow` exported from `src/lib/format.ts` (or a small table module) rather than duplicated
- [ ] `src/view/htmlEditing.ts` and `HtmlView.svelte`: the double-click on a cell starts an inline edit of the cell; Shift+Enter inserts `<br>` (a table row stays one line); pasted text loses its line endings; the separator row and the table frame are not editable
- [ ] The check box column of a `table-checkboxes` table: a click still ticks; the first cell of a body row is not edited in place
- [ ] Coloured tables (`colorPalette`, ticket 33) and aligned columns (`:---:`) keep their look after the edit
- [ ] Rule 8 of `docs/spec/html-generation.md`: tables are edited cell by cell; the whole table's Markdown field only as the fallback
- [ ] Unit tests (`test/htmlEdits.test.ts`, `test/format.test.ts` if the alignment moves) and browser tests (`e2e/html-view.test.ts`: a cell edited and the table realigned, a `|` typed, Shift+Enter, Escape, the fallback, the page address unchanged)
- [ ] Typecheck, unit and browser suites green
- [ ] Tried in the local Host

## Settled

- With the User, 2026-11-28: a double-click on a cell edits that cell; leaving it writes it back as Markdown; the table is realigned after the edit.

## Comments

- A table inside a Card block or a column layout becomes reachable with ticket 43; this ticket works on any table the page already lets you edit, and on those once 43 is done.
