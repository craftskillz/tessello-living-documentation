// The section editor's Markdown and preview scroll together: the pane scrolled last leads, the other follows
// (see src/lib/scrollSync.ts). A re-render or an Image that loads keeps the follower in place.

import { type Anchor, anchors, follow, reversed } from "../lib/scrollSync.ts";

export interface Panes {
  /** The element that scrolls the Markdown, and the height of an offset of its text there. */
  editor: HTMLElement;
  lineTop: (offset: number) => number;
  /** The element that scrolls the preview, and the rendered article inside it (its blocks carry `data-src`). */
  preview: HTMLElement;
  article: HTMLElement;
}

const end = (scroller: HTMLElement) => scroller.scrollHeight - scroller.clientHeight;
const shown = (scroller: HTMLElement) => scroller.clientHeight > 0;

/** Keeps the two panes in step until the returned function is called. */
export function syncScroll(panes: Panes): () => void {
  const { editor, preview, article } = panes;
  let leader: HTMLElement = editor;
  /** The scroll position this module just gave a pane: its scroll event is not the reader's. */
  const given = new Map<HTMLElement, number>();
  let frame = 0;

  function matched(): Anchor[] {
    const top = preview.getBoundingClientRect().top - preview.scrollTop;
    const blocks: Anchor[] = [];
    for (const block of article.querySelectorAll<HTMLElement>("[data-src]")) {
      if (block.getClientRects().length === 0) continue;
      const from = parseInt(block.dataset.src!, 10);
      if (Number.isNaN(from)) continue;
      blocks.push([panes.lineTop(from), block.getBoundingClientRect().top - top]);
    }
    return anchors(blocks, [end(editor), end(preview)]);
  }

  function align() {
    frame = 0;
    if (!shown(editor) || !shown(preview)) return;
    const follower = leader === editor ? preview : editor;
    const map = leader === editor ? matched() : reversed(matched());
    const wanted = Math.round(follow(map, leader.scrollTop));
    if (Math.abs(follower.scrollTop - wanted) < 1) return;
    follower.scrollTop = wanted;
    given.set(follower, follower.scrollTop);
  }
  const soon = () => {
    if (!frame) frame = requestAnimationFrame(align);
  };

  const scrolled = (pane: HTMLElement) => () => {
    const mine = given.get(pane);
    given.delete(pane);
    if (mine !== undefined && Math.abs(pane.scrollTop - mine) < 2) return;
    leader = pane;
    soon();
  };
  const onEditor = scrolled(editor);
  const onPreview = scrolled(preview);
  // Typing leads from the Markdown: the preview follows, the caret is never scrolled away.
  const typing = () => (leader = editor);
  editor.addEventListener("scroll", onEditor, { passive: true });
  preview.addEventListener("scroll", onPreview, { passive: true });
  editor.addEventListener("keydown", typing);
  // Typing re-renders the preview, an Image loads, a pane is shown again: the leader keeps its place, the other follows.
  const resized = new ResizeObserver(soon);
  for (const each of [editor, preview, article, editor.firstElementChild]) if (each) resized.observe(each);
  const rendered = new MutationObserver(soon);
  rendered.observe(article, { childList: true });
  soon();

  return () => {
    cancelAnimationFrame(frame);
    resized.disconnect();
    rendered.disconnect();
    editor.removeEventListener("scroll", onEditor);
    preview.removeEventListener("scroll", onPreview);
    editor.removeEventListener("keydown", typing);
  };
}
