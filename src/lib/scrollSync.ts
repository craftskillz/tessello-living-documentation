// Where one of two side-by-side panes should scroll to follow the other: the section editor's Markdown and its preview.
// Each rendered block marks where it starts in the Markdown (`data-src`); its height in both panes is an anchor, and a
// scroll position between two anchors is placed at the same fraction between their matches in the other pane.

/** The same place in both panes: its height in the pane that leads and in the pane that follows. */
export type Anchor = [leading: number, following: number];

/**
 * The anchors the scroll positions are matched by, from the blocks' heights in both panes (in source order). Both
 * panes' tops match, and so do their ends (`ends`: the largest scroll position of each). A block that would not keep
 * both heights increasing (a nested block, a block past the end of a pane's scroll) is left out.
 */
export function anchors(blocks: Anchor[], ends: Anchor): Anchor[] {
  const kept: Anchor[] = [[0, 0]];
  for (const [leading, following] of blocks) {
    const [lastLeading, lastFollowing] = kept[kept.length - 1]!;
    if (leading <= lastLeading || following <= lastFollowing) continue;
    if (leading >= ends[0] || following >= ends[1]) continue;
    kept.push([leading, following]);
  }
  kept.push([Math.max(ends[0], 0), Math.max(ends[1], 0)]);
  return kept;
}

/** The following pane's scroll position for the leading pane's `scroll`, between the two anchors around it. */
export function follow(matched: Anchor[], scroll: number): number {
  for (let i = 1; i < matched.length; i++) {
    const [fromLeading, fromFollowing] = matched[i - 1]!;
    const [toLeading, toFollowing] = matched[i]!;
    if (scroll > toLeading && i < matched.length - 1) continue;
    if (toLeading <= fromLeading) return fromFollowing;
    const fraction = Math.min(Math.max((scroll - fromLeading) / (toLeading - fromLeading), 0), 1);
    return fromFollowing + fraction * (toFollowing - fromFollowing);
  }
  return 0;
}

/** The anchors the other way round: the following pane leads. */
export const reversed = (matched: Anchor[]): Anchor[] => matched.map(([leading, following]) => [following, leading]);
