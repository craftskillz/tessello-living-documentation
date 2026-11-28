// Editing in the HTML page and in the reading view (spec html-generation rules 8-9), the DOM part: which block is
// under the pointer, the in-place edit of a paragraph or heading, the Markdown field for the other blocks. The HTML
// page lives in a shadow root: the selection comes from it. What is written, and where, is decided by the caller
// (`htmlEdits.ts`, `blockEditing.ts`). Only the containers of the blocks differ between the views.

import type { TextRange } from "../lib/edits.ts";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const INLINE_BLOCKS = new Set(["p", "h2", "h3", "h4"]);
const SOURCE_BLOCKS = new Set(["pre", "ul", "ol", "blockquote", "table"]);
// Their lines mean something only as written: wrapping would hide their shape.
const UNWRAPPED_SOURCE_BLOCKS = new Set(["pre", "table"]);
// One Markdown element each: their content is not text to type into.
const ATOMIC_ELEMENTS = "img, mark:not(.ld-annotation), sup";
const HEADING_MARKER = /^#+ *$/;
const NO_BREAK_SPACE = " ";
const SOURCE_INDENT = "  ";
const SOURCE_FIELD_LAYOUT = [
  "display: block", "box-sizing: border-box", "width: 100%", "margin: 1rem 0", "padding: .75rem",
  "border-radius: 6px", "outline: none", "resize: none", "overflow-y: hidden",
  "font: .9rem/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
];
/** The HTML page: fixed light colours, the field sits in the template's page (a shadow root), not under the View's theme. */
const SOURCE_FIELD_COLOURS = {
  page: ["border: 2px solid #2563eb", "background: #fff", "color: #111827"],
  /** The reading view: the View's theme variables, light or dark. */
  view: ["border: 2px solid var(--accent)", "background: var(--panel)", "color: var(--ink)"],
};
/** Where the field is drawn: the template's page, or the View itself. */
export type EditTheme = keyof typeof SOURCE_FIELD_COLOURS;

interface BlockBase {
  block: HTMLElement;
  /** The block's `data-src` range in the Document's text. */
  range: TextRange;
}

/** In the page for a paragraph or heading, as Markdown in a field for what has no plain text form, or one table cell in place. */
export type EditableBlock =
  | (BlockBase & { mode: "inline" | "source" })
  /** `table` is the cell's table with its range: its lines are the field's fallback. */
  | (BlockBase & { mode: "cell"; table: { element: HTMLElement; range: TextRange } });

/** What `commit` answers: "saved" closes the edit (the page is drawn again), "unchanged" restores the block, the others leave the edit open. */
export type CommitResult = "saved" | "unchanged" | "stay";

export interface EditHandlers {
  /** An empty text removes the block. */
  onCommit: (markdown: string) => Promise<CommitResult>;
  /** The edit ended: restored, or saved. */
  onClose: () => void;
}

export interface InlineHandlers extends EditHandlers {
  /** The block's current Markdown, null when it no longer converts. */
  read: () => string | null;
  /** The edit stays open: what was typed is not lost. */
  onUnconvertible: () => void;
  /** The Project's setting: with it, a line ending alone is a line break, without it the break needs two spaces. */
  softBreaks: boolean;
}

/** The range of a `data-src="from-to"` attribute. */
export function rangeOf(element: Element | null): TextRange | null {
  const match = /^(\d+)-(\d+)$/.exec(element?.getAttribute("data-src") ?? "");
  return match ? { from: Number(match[1]), to: Number(match[2]) } : null;
}

/** The data-src ranges of `element` and its ancestors up to, not including, `root`, innermost first. */
export function rangesFrom(root: Element, element: Element): TextRange[] {
  const ranges: TextRange[] = [];
  for (let each: Element | null = element; each && each !== root; each = each.parentElement) {
    const range = rangeOf(each);
    if (range) ranges.push(range);
  }
  return ranges;
}

/**
 * The block holding `target`: the child of one of the `containers` (a selector: the lead, a section, a Card block's body,
 * a column of a column layout, the article), the innermost one when they nest; a table's wrapper stands for the table.
 * A Card block's title and the frames themselves come back as their `div`, which is no block to edit.
 */
export function blockAt(target: EventTarget | null, containers: string): HTMLElement | null {
  let node = target as Element | null;
  if (node?.nodeType !== ELEMENT_NODE) return null;
  while (node && !(node.parentElement?.matches(containers) ?? false)) node = node.parentElement;
  if (!node) return null;
  if (node.matches("div.overflow-x-auto")) return node.querySelector<HTMLElement>(":scope > table");
  return node as HTMLElement;
}

export function editableBlockAt(target: EventTarget | null, containers: string): EditableBlock | null {
  const block = blockAt(target, containers);
  if (!block) return null;
  if (block.localName === "table") {
    const cell = (target as Element).closest<HTMLElement>("td, th");
    const table = rangeOf(block);
    // The check-box column is ticked, not edited; the frame (no cell) keeps the whole table's field.
    if (cell && block.contains(cell)) {
      if (cell.matches(".ld-check-cell")) return null;
      const range = rangeOf(cell);
      return range && table ? { block: cell, range, mode: "cell", table: { element: block, range: table } } : null;
    }
  }
  const mode = INLINE_BLOCKS.has(block.localName) ? "inline" : SOURCE_BLOCKS.has(block.localName) ? "source" : null;
  const range = rangeOf(block);
  return mode && range ? { block, range, mode } : null;
}

/** The selection of the page: a shadow root has its own in Chromium. */
export function selectionOf(root: Node): Selection | null {
  return (root as unknown as { getSelection?: () => Selection | null }).getSelection?.() ?? document.getSelection();
}

export function hasSelectedText(root: Node): boolean {
  const selection = selectionOf(root);
  return !!selection && !selection.isCollapsed && selection.toString().trim() !== "";
}

interface Session {
  /** Null when the edit cannot be read as Markdown. */
  read: () => string | null;
  unchanged: (edited: string) => boolean;
  restore: () => void;
  onShiftEnter: (event: KeyboardEvent) => void;
  onUnconvertible?: () => void;
}

/** Same keys and same saving for both modes: Enter or leaving saves, Shift+Enter is a line, Escape cancels. */
function wire(field: HTMLElement, session: Session, handlers: EditHandlers): AbortSignal {
  const controller = new AbortController();
  const { signal } = controller;
  let committing = false;

  function finish() {
    controller.abort();
    session.restore();
    handlers.onClose();
  }

  async function commit() {
    if (committing) return;
    const edited = session.read();
    if (edited === null) {
      session.onUnconvertible?.();
      return;
    }
    if (session.unchanged(edited)) {
      finish();
      return;
    }
    committing = true;
    const result = await handlers.onCommit(edited);
    committing = false;
    if (result === "unchanged") finish();
    else if (result === "saved") {
      // The page is drawn again: it takes this edit with it.
      controller.abort();
      handlers.onClose();
    }
  }

  field.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!committing) finish();
    } else if (event.key === "Enter" && event.shiftKey && !event.metaKey && !event.ctrlKey) {
      session.onShiftEnter(event);
    } else if (event.key === "Enter") {
      event.preventDefault();
      void commit();
    }
  }, { signal });
  // Focus moving to something inside the block (a link of the text) is not leaving it.
  field.addEventListener("blur", (event) => {
    if (!field.contains(event.relatedTarget as Node | null)) void commit();
  }, { signal });
  return signal;
}

/**
 * The renderer writes a line ending after each `<br>`: read as text it is nothing, but under `pre-wrap` it is a second
 * line break, a blank line the User never wrote. Reading back already drops it, so the page drops it too.
 */
function dropLineEndingsAfterBreaks(block: HTMLElement): void {
  block.querySelectorAll("br").forEach((br) => {
    const next = br.nextSibling;
    if (next?.nodeType !== TEXT_NODE || !/^\r?\n/.test(next.nodeValue ?? "")) return;
    next.nodeValue = next.nodeValue!.replace(/^\r?\n/, "");
    if (next.nodeValue === "") next.remove();
  });
}

export function startInlineEdit(block: HTMLElement, handlers: InlineHandlers): void {
  const root = block.getRootNode();
  const originalHtml = block.innerHTML;
  const baseline = handlers.read();

  const signal = wire(block, {
    // Browsers type spaces at the end of a text as no-break spaces: only those of the source are kept.
    read: () => {
      const markdown = handlers.read();
      if (markdown === null) return null;
      const text = (baseline?.includes(NO_BREAK_SPACE) ? markdown : markdown.replaceAll(NO_BREAK_SPACE, " ")).trim();
      return HEADING_MARKER.test(text) ? "" : text;
    },
    unchanged: (edited) => edited === baseline?.trim(),
    restore: () => {
      block.innerHTML = originalHtml;
      block.removeAttribute("contenteditable");
      block.style.removeProperty("white-space");
    },
    onShiftEnter: (event) => {
      event.preventDefault();
      // A Markdown heading holds one line; without soft breaks, a hard break needs its two spaces to show.
      if (block.localName === "td" || block.localName === "th") {
        // A table row stays one line: the break reads back as <br>.
        document.execCommand("insertLineBreak");
      } else if (block.localName === "p") {
        if (!handlers.softBreaks) document.execCommand("insertText", false, "  ");
        document.execCommand("insertLineBreak");
      }
    },
    onUnconvertible: handlers.onUnconvertible,
  }, handlers);

  // A block stays one Markdown block: no blank line and no formatting from outside.
  block.addEventListener("paste", (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain").replace(/\s*[\r\n]+\s*/g, " ") ?? "";
    document.execCommand("insertText", false, text);
  }, { signal });
  block.addEventListener("drop", (event) => event.preventDefault(), { signal });

  // The double click selected the word under the pointer: focusing must not lose it.
  const selection = selectionOf(root);
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  block.querySelectorAll(ATOMIC_ELEMENTS).forEach((element) => element.setAttribute("contenteditable", "false"));
  dropLineEndingsAfterBreaks(block);
  block.style.setProperty("white-space", "pre-wrap");
  block.setAttribute("contenteditable", "plaintext-only");
  block.focus({ preventScroll: true });
  if (range) {
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

/** Shows the block's own lines in a field in its place: nothing is converted, so nothing can differ. */
export function startSourceEdit(block: HTMLElement, source: string, label: string, handlers: EditHandlers, theme: EditTheme = "page"): void {
  const field = document.createElement("textarea");
  // A field reads its line endings as \n whatever the file uses.
  const baseline = source.replace(/\r\n/g, "\n").trimEnd();
  field.value = source;
  field.spellcheck = false;
  field.setAttribute("aria-label", label);
  field.style.cssText = [...SOURCE_FIELD_LAYOUT, ...SOURCE_FIELD_COLOURS[theme]].join("; ");
  if (UNWRAPPED_SOURCE_BLOCKS.has(block.localName)) field.wrap = "off";

  function fit() {
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }

  const signal = wire(field, {
    read: () => (field.value.trim() ? field.value.trimEnd() : ""),
    unchanged: (edited) => edited === baseline,
    restore: () => {
      field.remove();
      block.style.removeProperty("display");
    },
    onShiftEnter: () => {},
  }, handlers);

  field.addEventListener("input", fit, { signal });
  // Leaving the field saves: Tab stays in it, to indent a list or some code.
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    event.preventDefault();
    if (!event.shiftKey) document.execCommand("insertText", false, SOURCE_INDENT);
  }, { signal });

  block.style.setProperty("display", "none");
  block.after(field);
  fit();
  field.focus({ preventScroll: true });
  field.setSelectionRange(0, 0);
}
