# 43: Editing inside a Card block and a column layout in the HTML view

**What to build:** In the HTML view, double-clicking a block inside a Card block (ticket 40) or inside a column of a layout does nothing today: `topLevelBlock()` in `src/view/htmlEditing.ts` stops at the child of the lead or of a section, which is the `div.ld-card` or `div.ld-columns`, and a `div` is neither an inline block nor a source block. The blocks inside them must be edited like the same blocks anywhere else in the page (html-generation rule 8): paragraphs and headings 2–4 in place, code, lists, quotes and tables as Markdown in a field. The Card's and the layout's comments (`<!-- card … -->`, `<!-- /card -->`, `<!-- layout-columns … -->`, `<!-- column -->`, `<!-- /layout-columns -->`) are never touched.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] `src/view/htmlEditing.ts`: the block under the pointer is the child of the lead, of a section, of a `.ld-card-body` or of a `.ld-column`; nested Cards and a layout inside a Card resolve to the innermost one; a table's wrapper still stands for its table
- [ ] The blocks inside a Card's body and a column carry their own `data-src` (check `src/lib/render.ts`, add it where missing)
- [ ] The Card's title (`.ld-card-title`, written in the directive) is not editable here, nor the Card's or the layout's frame itself
- [ ] Removing the last block of a Card or of a column (empty text) leaves the comments and the blank lines around them well-formed
- [ ] Right-click still opens the section editor on the section that holds the Card or the layout (rule 9)
- [ ] Rule 8 of `docs/spec/html-generation.md` names the blocks inside Card blocks and column layouts
- [ ] Unit tests (`test/htmlEdits.test.ts` for the writes) and browser tests (`e2e/html-view.test.ts`: a paragraph in a Card edited in place, a list in a column edited as Markdown, a nested Card, the page address unchanged)
- [ ] Typecheck, unit and browser suites green
- [ ] Tried in the local Host

## Settled

- With the User, 2026-11-28: option 1, the blocks inside the Card are edited one by one as everywhere else, not the whole Card at once in a Markdown field. Column layouts get the same treatment.

## Comments

- Collapsible sections (`details`) and coloured sections (`.ld-colored-section`) are containers too: to check whether their inner blocks have the same limit, and to raise with the User if so (out of this ticket).
