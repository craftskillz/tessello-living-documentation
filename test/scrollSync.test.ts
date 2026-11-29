// The section editor's Markdown and preview scroll together.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { anchors, follow, reversed } from "../src/lib/scrollSync.ts";

describe("scrolling the Markdown and its preview together", () => {
  test("the tops and the ends match, whatever the blocks", () => {
    const matched = anchors([], [100, 300]);
    assert.equal(follow(matched, 0), 0);
    assert.equal(follow(matched, 100), 300);
    assert.equal(follow(matched, 50), 150);
  });

  test("a block's start in the Markdown brings its rendering to the top of the preview", () => {
    const matched = anchors([[10, 40], [20, 200]], [100, 300]);
    assert.equal(follow(matched, 10), 40);
    assert.equal(follow(matched, 20), 200);
    // Halfway between two blocks is halfway between their renderings.
    assert.equal(follow(matched, 15), 120);
    assert.equal(follow(matched, 60), 250);
  });

  test("the preview leads the other way round", () => {
    const matched = reversed(anchors([[10, 40], [20, 200]], [100, 300]));
    assert.equal(follow(matched, 120), 15);
    assert.equal(follow(matched, 300), 100);
  });

  test("a block out of order, or past the end of a pane's scroll, is left out", () => {
    assert.deepEqual(anchors([[10, 40], [12, 30], [8, 50], [90, 310]], [100, 300]), [[0, 0], [10, 40], [100, 300]]);
  });

  test("a pane that does not scroll keeps the other at its top", () => {
    const matched = anchors([[10, 40]], [0, 300]);
    assert.equal(follow(matched, 0), 0);
    assert.equal(follow(reversed(matched), 150), 0);
  });

  test("beyond the ends stays at the ends", () => {
    const matched = anchors([], [100, 300]);
    assert.equal(follow(matched, -5), 0);
    assert.equal(follow(matched, 500), 300);
  });
});
