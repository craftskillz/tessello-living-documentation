# 47: Right-click in the HTML view opens the component's form, not the section editor

**What to build:** Today a right-click in the HTML view opens the section editor (source and preview side by side) on the section under the pointer (html-generation rule 9). Instead, a right-click on a component that has options opens that component's form directly, the same form the reading view reopens (documents-snippets rule 5, `snippetAt` in `src/lib/snippetBlocks.ts`, opened from `ArticleTools.svelte` through `onedit`). A right-click on a simple block (paragraph, heading, bullet or numbered list) does nothing special: the browser's menu stays, and the double-click's inline editing (rule 8) is how they are changed. The section editor is no longer opened by a right-click; it stays only as the double-click's fallback for a paragraph or heading that cannot be edited in place safely (escaped text, an entity).

**Blocked by:** none

**Status:** done (8fd6440)

- [x] `src/view/HtmlView.svelte`: the `contextmenu` handler no longer calls `onsection`. It gathers the `data-src` ranges of the target and its ancestors inside the page (innermost first, as `rangesFrom` does in `ArticleTools.svelte`: share it rather than copy it) and asks `snippetAt(base.text, ranges)`; a block found whose kind is a configurable one opens its form (a new prop, e.g. `onsnippet(base, block)`, wired in `View.svelte` to the same dialog the reading view's **Edit …** opens); nothing found → the browser's menu, nothing prevented
- [x] Configurable kinds: every kind of `EDITABLE_KINDS` except the simple ones (`heading-1`…`heading-4`, `unordered-list`, `ordered-list`): table, card, image, layout columns, collapsible, coloured section, coloured text, callout and quote, Mermaid, compare, tree, code block, separator, attachment, and the links. Defined once in `src/lib/snippets.ts` (e.g. `FORM_ON_RIGHT_CLICK`), not as a list in the View
- [x] Nesting: the innermost configurable block around the pointer wins. A simple block inside a configurable one opens the container's form (a paragraph in a Card → the Card form; a list in a layout column → the Layout form); an image in a Card → the Image form; a table in a Card → the Table form
- [x] A table's check box cell: a right-click there opens the Table form like any cell (a left click still ticks, ticket 45)
- [x] Unchanged: a right-click with text selected keeps the browser's menu (the selection read before the click); nothing while an inline edit or the Markdown field is open; the title (`h1`) and anything outside the lead and the sections keep the browser's menu
- [x] The form opens over the HTML view, which stays underneath (not redrawn while the form is open, like `paused` for the section editor); saving writes with the form's usual version check and failure rules (documents-snippets rules 3-4) and the page is drawn again at the same scroll position; Escape or Cancel returns to the HTML view untouched
- [x] The double-click fallback (`edit()` in `HtmlView.svelte`: a paragraph or heading whose text does not read back as its source) still opens the section editor on that section: the only way the HTML view opens it now
- [x] Spec: rule 9 of `docs/spec/html-generation.md` rewritten (right-click opens the form of the configurable component under the pointer, the innermost; simple blocks keep the browser's menu; the section editor only as rule 8's fallback); rule 5 of `docs/spec/documents-snippets.md` mentions the HTML view
- [x] Browser tests (`e2e/html-view.test.ts`, replacing the "right-click in the HTML view" ones): right-click on a table opens the Table form, a change saved is on disk and in the page; on a Card's text opens the Card form; on an image inside a Card opens the Image form; on a paragraph, a heading and a list: no dialog and the default not prevented; with text selected: no dialog; Escape writes nothing; the escaped-text double-click still opens the section editor; the page address unchanged
- [x] Typecheck, unit and browser suites green
- [x] Tried in the local Host

## Settled

- With the User, 2026-11-28: a right-click in the HTML view opens the configuration form of the component under the pointer, not the section editor. Simple blocks (paragraphs, headings, lists) are edited inline only.
- Configurable = every block the reading view reopens in a form, minus headings and lists (table, card, image, layout columns, collapsible, coloured section, callout/quote, Mermaid, compare, tree, code block, separator, attachment, links).
- Nested: the nearest configurable block around the pointer opens (a paragraph in a Card opens the Card form; an image in a Card, the Image form).
- The section editor stays only as the double-click fallback for text that cannot be edited in place; a right-click on a simple block keeps the browser's menu.

## Comments

- The reading view's right-click menu (section editor, Edit/Delete …, Insert after) is unchanged by this ticket.
- Deleting a component from the HTML view is not part of this ticket (the reading view's menu has **Delete …**): to raise with the User if missed.
- Inline kinds (links, coloured text) inside a paragraph: `snippetAt` must find them from the ranges given; check what the reading view does for them and do the same.
- Built 2026-11-28. `snippetAt(text, ranges, kinds?)` takes `FORM_ON_RIGHT_CLICK` to keep only the configurable kinds; `rangesFrom` moved to `src/view/htmlEditing.ts`, shared by `ArticleTools.svelte` and `HtmlView.svelte`. The form is the reading view's (`editBlock` in `View.svelte`), and `paused` also holds while it is open.
- Inline kinds: as in the reading view, only a paragraph that is exactly a link (or a coloured span) opens its form; a link or coloured text inside a longer paragraph keeps the browser's menu (confirmed by the User 2026-11-28).
- Nesting keeps `snippetAt`'s wrapper rule from the reading view: a code block or tree in a collapsible opens its own form; any other block inside a collapsible or a coloured section (a table, an image) opens the wrapper's form, whose field holds the content. Not the strict "innermost" of the ticket; same as the reading view's **Edit …**; confirmed by the User 2026-11-28.
- The form opened from the HTML view has the reading view's **Delete …** button (edit mode), so a component can be deleted from the HTML view through its form. Not asked for; kept, confirmed by the User 2026-11-28.
- Texts changed: `htmlHint` (right-click a component to change its options) and `htmlUnconvertible` (double-click again to open the section), English and French.

