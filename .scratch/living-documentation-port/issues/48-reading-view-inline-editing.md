# 48: Editing in place in the reading view, as in the HTML view

**What to build:** The reading view gets the HTML view's double-click editing (html-generation rule 8, tickets 26 and 44): a double-click on a paragraph or a heading 2–4 edits its text in place; on a code block, a list or a quote opens its Markdown in a field in its place; on a table cell edits that cell in place (the table realigned when it was aligned; a cell that does not read back as its source falls back on the whole table's field). Same keys (Enter or leaving saves, Shift+Enter a line, Escape cancels), same version-checked writes, same fallback to the section editor for a paragraph or heading whose text does not read back as its source. The right-click menu of the reading view (section, Edit/Delete the component, Insert after) is unchanged: it is how a component's form opens. A double-click on a table cell no longer opens the Table form.

**Blocked by:** none (ticket 43, editing inside Cards and columns, then applies to both views if done first; else blocks inside them stay out of reach here too)

**Status:** ready-for-human (1b671a3; awaiting the Host trial)

- [x] Reuse, not copy: `src/lib/htmlEdits.ts` and `src/lib/tables.ts` as they are; `src/view/htmlEditing.ts` (`startInlineEdit`, `startSourceEdit`, `editableBlockAt`) used by both views. Only the search for the block under the pointer differs: in the reading view a block is a child of the `article.document` (or of a list item's, quote's… container already handled by `topLevelBlock`'s rules), not of `.ld-lead`/`section.ld-section`; give `topLevelBlock` the container selector (or the root) rather than a second copy. The module's name (`htmlEditing`) may change to fit both (`inlineEditing`)
- [x] The commit and fallback logic of `HtmlView.svelte` (`edit`, `editCell`, `write`, `commit`) moved where both views use it (a small helper in `src/view/`, or a Svelte action), not duplicated in `View.svelte`
- [x] `src/view/ArticleTools.svelte`: the double-click that opens the Table form on a cell is removed; the right-click menu keeps **Edit table** (and every other entry)
- [x] While an edit is open, the reading view is not drawn again (an agent's change waits until the edit closes, as `editOpen`/`paused` in `HtmlView.svelte`); after a save it is drawn again at the same scroll position
- [x] While an edit is open: a click on a link does not follow it; a check box (`table-checkboxes`) does not tick; Tag markers' Shift + right-click, the right-click menu and the image enlarge do nothing; the Listen highlight and the annotation highlights do not end up in the written Markdown (check how they are drawn: a `<mark>` or element inside a paragraph makes it read back as null → the section editor fallback; prefer the CSS Highlight API or skip them in the read-back)
- [x] Annotations: with the marker active, a selection made with the mouse (drag, triple-click) still opens the annotation popup; the selection of a **double-click** (`mouseup` with `event.detail === 2`) is ignored by the marker, so the double-click edits. Annotating a single word is then done by dragging over it
- [x] Nothing editable when the Document is read-only, while the editor (CodeMirror) or the section editor is open, or in the editor's preview
- [x] The source field and the in-place edit follow the View's theme in the reading view (the HTML view keeps its fixed light colours: the page is light there); the inline edit's outline visible in light and dark
- [x] Check box cells: the first cell of a body row is not edited in place (a click ticks, as today)
- [x] Spec: `docs/spec/documents-reading-and-editing.md` gets the double-click editing rule (by reference to html-generation rule 8, with the reading view's differences: right-click menu unchanged, theme, annotations marker); `docs/spec/documents-snippets.md` no longer says a double-click on a cell opens the Table form; the annotations spec mentions that a double-click is not taken by the marker
- [x] Browser tests (a new `e2e/reading-editing.test.ts` or the reading view's file): a paragraph edited in place and saved; a heading renamed with Enter (the table of contents follows); a list as Markdown in a field; a cell edited and the table realigned; a cell with escaped text → the whole table's field; Escape writes nothing; a conflict keeps the edit open with the message; an agent edit during an edit waits; a link click during an edit does nothing; marker active: a drag-selection opens the annotation popup, a double-click edits and opens no popup; read-only Document: nothing; dark theme: the field readable; the page address unchanged
- [x] Typecheck, unit and browser suites green
- [ ] Tried in the local Host

## Settled

- With the User, 2026-11-28: the reading view edits in place like the HTML view. A double-click on a table cell edits the cell; the component's properties (Table form and the others) open from the right-click menu, which stays as it is.
- Annotations keep working as today. The marker ignores the selection of a double-click (simple: `event.detail === 2` on `mouseup`); had that been complex or unnatural, the marker would have had priority and had to be turned off to edit.

## Comments

- 2026-11-28, built: `src/view/htmlEditing.ts` renamed `inlineEditing.ts` (`blockAt`/`editableBlockAt` take the containers' selector; `startSourceEdit` takes a `"page" | "view"` theme). The commit and fallback logic moved from `HtmlView.svelte` to `src/view/blockEditing.ts` (`createBlockEditor`), used by both views; its `onopen` gives the edited block (a cell's table), so the reading view measures it before a field hides it and keeps it in place after the save.
- The reading view renders with `sourceTargets: true` (the `data-md` of links and images, as the HTML view): without it a paragraph holding a link did not read back and went to the section editor. Tag markers' click locator uses the same options.
- Annotation highlights (`mark.ld-annotation`) are read through on read-back (`blockToMarkdown`) and stay editable; Listen's highlight is a CSS Highlight plus a class on the block, so it never reaches the Markdown.
- The conflict and unconvertible messages show in the failure toast (the reading view has no status line); the edit stays open.
- A real mouse click on a check box during an edit first blurs the field, which saves and closes the edit; the click then ticks. "Does not tick during an edit" only holds for a click that does not move the focus (keyboard, script).
- Not guarded: an annotations file changed on disk during an edit redraws the highlights, inside the edited block too (they read back as their text, so nothing wrong is written).
- The scroll test passes without images above the block too; the case that needs `keepInPlace` (images or diagrams above, drawn again) is to look at in the Host.
