// The double click on a block, for both views: a paragraph or heading in place, a table cell in place, the other
// blocks (and a cell that does not read back) as Markdown in a field. What is shown differs per view (the
// containers, the theme); the commit and the fallbacks are the same, so they live here once.

import type { TextEdit, TextRange } from "../lib/edits.ts";
import { blockEdit, blockLines, blockToMarkdown, cellEdit, cellToMarkdown, sameIgnoringWhitespace } from "../lib/htmlEdits.ts";
import { t } from "../lib/i18n.ts";
import type { DocumentText } from "../lib/project.ts";
import { editableBlockAt, startInlineEdit, startSourceEdit, type CommitResult, type EditTheme } from "./inlineEditing.ts";

export interface BlockEditorOptions {
  /** Selector of the elements whose children are blocks (passed to `editableBlockAt`). */
  containers: string;
  theme: EditTheme;
  softBreaks: () => boolean;
  /** Writes `edit` over `base`; a conflict or failure leaves the file alone. */
  write: (base: DocumentText, edit: TextEdit) => Promise<"saved" | "conflict" | "failed">;
  /** The section around an offset, for a paragraph or heading that does not read back as its source. */
  sectionAt: (text: string, offset: number) => TextRange | null;
  onsection: (range: TextRange) => void;
  /** Null: no message; else the conflict or the unconvertible message. */
  onstatus: (message: string | null) => void;
  /** An edit opened on `block` (a cell's table for a cell; still on screen), or closed (`block` null). */
  onopen: (open: boolean, block: HTMLElement | null) => void;
}

export function createBlockEditor(options: BlockEditorOptions) {
  const { containers, theme, write: writeText, sectionAt, onsection, onstatus, onopen } = options;
  let open = false;

  const setOpen = (value: boolean, block: HTMLElement | null = null) => {
    open = value;
    onopen(value, block);
  };
  const closed = () => {
    setOpen(false);
    onstatus(null);
  };

  /** Writes `change` (null: nothing to write); what the edit does next depends on the answer. */
  async function write(base: DocumentText, change: TextEdit | null): Promise<CommitResult> {
    if (!change) return "unchanged";
    const result = await writeText(base, change);
    onstatus(result === "conflict" ? t("htmlConflict") : null);
    return result === "saved" ? "saved" : "stay";
  }

  const commit = (base: DocumentText, range: TextRange, markdown: string) => write(base, blockEdit(base.text, range, markdown));
  const unconvertible = () => onstatus(t("htmlUnconvertible"));

  /** A cell in place; one that does not read back as its source opens the whole table's field, the safe way. */
  function editCell(cell: HTMLElement, range: TextRange, table: { element: HTMLElement; range: TextRange }, base: DocumentText) {
    const markdown = cellToMarkdown(cell);
    setOpen(true, table.element);
    if (markdown !== null && sameIgnoringWhitespace(markdown, base.text.slice(range.from, range.to))) {
      startInlineEdit(cell, {
        onCommit: (typed) => write(base, cellEdit(base.text, table.range, range, typed)),
        onClose: closed,
        read: () => cellToMarkdown(cell),
        softBreaks: options.softBreaks(),
        onUnconvertible: unconvertible,
      });
      return;
    }
    const lines = blockLines(base.text, table.range);
    startSourceEdit(table.element, base.text.slice(lines.from, lines.to), t("htmlSourceLabel"), { onCommit: (typed) => commit(base, table.range, typed), onClose: closed }, theme);
  }

  /** A paragraph or heading in place, the other blocks as Markdown in a field. Nothing while an edit is open. */
  function edit(target: EventTarget | null, base: DocumentText) {
    if (open) return;
    const found = editableBlockAt(target, containers);
    if (!found) return;
    if (found.mode === "cell") {
      editCell(found.block, found.range, found.table, base);
      return;
    }
    const { block, range, mode } = found;
    const lines = blockLines(base.text, range);
    const handlers = { onCommit: (markdown: string) => commit(base, range, markdown), onClose: closed };
    if (mode === "source") {
      setOpen(true, block);
      startSourceEdit(block, base.text.slice(lines.from, lines.to), t("htmlSourceLabel"), handlers, theme);
      return;
    }
    const softBreaks = options.softBreaks();
    const read = () => blockToMarkdown(block, { softBreaks });
    const markdown = read();
    if (markdown === null || !sameIgnoringWhitespace(markdown, base.text.slice(lines.from, lines.to))) {
      // What is shown is not what the source says (an escape, an entity): only the section editor is safe.
      const section = sectionAt(base.text, range.from);
      if (section) onsection(section);
      return;
    }
    setOpen(true, block);
    startInlineEdit(block, { ...handlers, read, softBreaks, onUnconvertible: unconvertible });
  }

  return { edit, get open() { return open; } };
}
