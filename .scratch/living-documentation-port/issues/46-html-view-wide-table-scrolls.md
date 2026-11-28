# 46: A table wider than the page scrolls sideways, never cut off

**What to build:** In the HTML view (and the downloaded HTML), a Markdown table wider than the page has its last columns cut off, with no way to see them, as soon as it carries `<!-- table-rounded -->`. Probable cause, in the Article template: `src/lib/htmlTemplates/article.ts` makes the table its own scroller (`table { display: block; overflow-x: auto; width: 100% }`), and `table.table-rounded { overflow: hidden }` in `src/lib/htmlTemplates/shared.ts` (needed to clip the rounded corners) wins over it: no scroll bar, the overflow is clipped. A wide table must keep its natural column widths and scroll sideways inside the page, with its rounded frame, border, fill and colour presets intact. Nothing in it is ever hidden.

**Blocked by:** none

**Status:** ready-for-human (built; to try in the local Host, then done)

- [x] The wrapper the renderer already puts around every table (`div.overflow-x-auto`) is the one scroller, in every template: the table itself is not made a block scroller (so `overflow: hidden` of `table-rounded` only clips its corners)
- [x] Article and Interview sheet templates: a table wider than the page scrolls sideways; a narrow table looks as today (full width where the template wants it, same spacing)
- [x] Every table preset keeps its look in a scrolling table: `table-rounded` (frame and corners at both ends of the scroll), `table-border-*`, `table-fill-*`, `table-color-*`, `table-checkboxes`, the Project's `colorPalette`
- [x] Interview sheet's small-screen layout (tables shown as blocks, `article.ts`/`interviewSheet.ts` media query) unchanged
- [x] **Download HTML**: the standalone file behaves the same (it uses the same CSS)
- [x] The reading view checked for the same fault (`src/lib/document.css`, `table-rounded`): fixed the same way if it has it, else noted here
- [x] Editing a cell (ticket 44) and the whole-table field still work in a scrolled table (a double-click on a cell past the right edge)
- [x] Browser tests (`e2e/html-view.test.ts`): the User's example below (9 columns, `table-fill: striped`, `table-border: soft-bordered`, `table-rounded`, `table-color: success`) in a narrow page: the wrapper scrolls (`scrollWidth > clientWidth`), the last header cell can be scrolled into view and is not clipped by the table; same without `table-rounded`; a narrow table has no scroll; the page address unchanged
- [x] Typecheck, unit and browser suites green
- [ ] Tried in the local Host, on the User's Document

## Settled

- With the User, 2026-11-28: a table too wide for the page scrolls sideways at its natural column widths (no squeezing the columns to fit).

## Example (from the User)

```markdown
<!-- table-fill: striped -->
<!-- table-border: soft-bordered -->
<!-- table-rounded -->
<!-- table-color: success -->
| #   | Thème                         | Prérequis                                                                                        | Tâches de préparation                                                            | Préparation Amont | Format proposé                                                                                                                                        | Journées de coaching | Questions Arolla | Demande d'aide Capitalisation Arolla <br> (Non bloquant) |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------------- | -------------------------------------------------------- |
| 1   | Vibe coding pour les managers | 1 à 3 sujets de projets <br> Intallation NodeJS <br> Installation Claude Code CLI ou Copilot CLI | Récupérer 2 ou 3 sujets proposé par les managers pour le vibe coding + Prérequis | 0.5 J             | Presentation Skill Superpowers destinée au profils produits de type Managers <br> Atelier de Vibe Coding de l'un des sujets proposés avec Superpowers | 1 J                  |                  |                                                          |
```

(The User's table has 6 body rows with longer text in the last two columns; any content as wide does.)

## Comments

- Seen while doing ticket 44: in the Article template, `th, td { text-align: left }` overrides the `align` of a `:---:` or `---:` column, so aligned columns all show left. Not this ticket; to raise with the User.
- 2026-11-28, built: only the Article template had the fault. Its `table` is no longer a block scroller (`display: block; overflow-x: auto` and the print `display: table` override removed); the vertical margin moved to `div.overflow-x-auto` so a narrow table keeps its spacing. Interview sheet was already right (tested at 1000 px: under 860 px its small-screen layout shows tables as blocks, unchanged). Spacing checked by behaviour only, not compared by screenshot: to look at in the Host.
- Reading view: checked in the browser, no fault (`.document table` stays `display: table`, the wrapper scrolls, `table-rounded` only clips its corners). Nothing changed there.
- **To decide with the User:** with the Article table now full width, there is no mouse position left outside its cells, so a double-click on "the table's frame" no longer opens the whole table's field (html-generation rule 8). It never could in Interview sheet. The fallback (a cell that does not read back as its source) still opens it. The browser test for the frame now dispatches the double-click on the wrapper. Ticket 47's right-click → Table form may make this moot.
