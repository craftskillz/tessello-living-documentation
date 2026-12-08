// Editing in the HTML page, the pure part (spec html-generation rules 8-9): what an edited block reads back as in
// Markdown, and the edit that writes it over the block's lines.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseDocument } from "../src/lib/document.ts";
import { applyEdits, type TextRange } from "../src/lib/edits.ts";
import { blockEdit, blockLines, blockToMarkdown, cellEdit, cellToMarkdown, sameIgnoringWhitespace, type BlockNode } from "../src/lib/htmlEdits.ts";
import { renderDocumentTree } from "../src/lib/render.ts";

type Hast = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Hast[] };

/** A hast node seen as a DOM node: attribute names are mapped back to their hast property names. */
function wrap(node: Hast): BlockNode {
  if (node.type === "text") return { nodeType: 3, nodeName: "#text", nodeValue: node.value ?? "", childNodes: [] };
  const properties = node.properties ?? {};
  return {
    nodeType: 1,
    nodeName: (node.tagName ?? "div").toUpperCase(),
    nodeValue: null,
    childNodes: (node.children ?? []).map(wrap),
    getAttribute(name) {
      const key = name === "class" ? "className" : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
      const value = properties[key];
      if (value === undefined || value === null || value === false) return null;
      return Array.isArray(value) ? value.join(" ") : value === true ? "" : String(value);
    },
  };
}

/** The first block of `markdown`, as the View's page would show it. */
function firstBlock(markdown: string, softBreaks = false): BlockNode {
  const tree = renderDocumentTree(parseDocument(markdown, "doc.md"), "doc.md", {}, { softBreaks, sourceTargets: true });
  const block = tree.children.find((node) => node.type === "element");
  return wrap(block as Hast);
}

const readBack = (markdown: string, softBreaks = false) => blockToMarkdown(firstBlock(markdown, softBreaks), { softBreaks });

describe("blockToMarkdown reads back what the renderer produces", () => {
  for (const source of [
    "Plain text.",
    "Some **bold** words.",
    "Some *italic* words.",
    "Some `code` words.",
    "Some ~~struck~~ words.",
    "See [A](?doc=a) here.",
    'See [A](other.md#part "Tip") here.',
    "See [site](https://example.com/x) here.",
    "See [up](#top) here.",
    "See https://example.com/x here.",
    "Pic ![x](images/a.png) here.",
    'Pic ![x](images/a.png "t") here.',
    "Pic ![x](https://example.com/a.png) here.",
    "A <# todo #> marker.",
    "A **bold [link](?doc=a)** and *`code`*.",
    "Fact[^1] here.\n\n[^1]: note",
    "## Two *em*",
    "### Three **bold**",
    "#### Four `c`",
  ]) {
    test(JSON.stringify(source), () => {
      assert.equal(readBack(source), source.split("\n\n")[0]);
    });
  }

  test("a line ending renders as a line break: read back as a hard break, or as the newline when soft breaks are on", () => {
    assert.equal(readBack("one  \ntwo"), "one  \ntwo");
    assert.equal(readBack("one\ntwo", true), "one\ntwo");
    assert.equal(readBack("one  \ntwo", true), "one\ntwo");
    assert.equal(readBack("one\\\ntwo", false), "one  \ntwo");
  });

  test("an autolink in angle brackets reads back as the bare target", () => {
    assert.equal(readBack("<https://example.com/x>"), "https://example.com/x");
  });

  test("a link without its written target is not read back", () => {
    const link = { type: "element", tagName: "a", properties: { role: "link" }, children: [{ type: "text", value: "A" }] };
    assert.equal(blockToMarkdown(wrap({ type: "element", tagName: "p", children: [link] }), { softBreaks: false }), null);
  });

  test("not a paragraph or a heading from h2 to h4: null", () => {
    assert.equal(readBack("# Title"), null);
    assert.equal(readBack("##### Five"), null);
    assert.equal(readBack("- a\n- b"), null);
    assert.equal(readBack("> quote"), null);
    assert.equal(readBack("```\ncode\n```"), null);
    assert.equal(readBack("| a |\n| - |\n| 1 |"), null);
  });

  test("an element the renderer does not know inside the block: null", () => {
    const unknown = { type: "element", tagName: "video", children: [] };
    assert.equal(blockToMarkdown(wrap({ type: "element", tagName: "p", children: [unknown] }), { softBreaks: false }), null);
  });

  test("a span with a meaning of its own (unresolved link, missing image): null", () => {
    assert.equal(readBack("See [A](nowhere://x) here."), null);
    assert.equal(readBack("Pic ![x](nowhere://y) here."), null);
  });

  test("a bare span or font (the browser's editing leftovers) is transparent", () => {
    const span = { type: "element", tagName: "span", children: [{ type: "text", value: "in" }] };
    const font = { type: "element", tagName: "font", children: [{ type: "text", value: "side" }] };
    assert.equal(blockToMarkdown(wrap({ type: "element", tagName: "p", children: [span, font] }), { softBreaks: false }), "inside");
  });

  test("an annotation highlight is transparent: its text reads back as written", () => {
    const mark = { type: "element", tagName: "mark", properties: { className: ["ld-annotation"] }, children: [{ type: "text", value: "mid" }] };
    const other = { type: "element", tagName: "mark", children: [{ type: "text", value: "x" }] };
    const text = (value: string) => ({ type: "text", value });
    assert.equal(blockToMarkdown(wrap({ type: "element", tagName: "p", children: [text("a "), mark, text(" z")] }), { softBreaks: false }), "a mid z");
    assert.equal(blockToMarkdown(wrap({ type: "element", tagName: "p", children: [other] }), { softBreaks: false }), null);
  });

  test("escaped text reads back as written in the page, which does not match the source: the caller falls back", () => {
    const source = "Prix \\*barré\\* ici.";
    const markdown = readBack(source);
    assert.equal(markdown, "Prix *barré* ici.");
    assert.equal(sameIgnoringWhitespace(markdown!, source), false);
  });
});

describe("sameIgnoringWhitespace", () => {
  test("whitespace does not count", () => {
    assert.equal(sameIgnoringWhitespace("a  b\n c", "a b c"), true);
    assert.equal(sameIgnoringWhitespace("a b", "a c"), false);
  });
});

describe("blockLines", () => {
  // "A\n\nB\n\nC\n": B is 3-4.
  test("a range widened to its whole line", () => {
    assert.deepEqual(blockLines("A\n\nB\n\nC\n", { from: 3, to: 4 }), { from: 3, to: 4 });
    assert.deepEqual(blockLines("x Hello there y\n", { from: 2, to: 7 }), { from: 0, to: 15 });
  });

  test("a range over several lines: from the start of the first to the end of the last, without its line ending", () => {
    assert.deepEqual(blockLines("- a\n- b\n- c\n\nZ\n", { from: 6, to: 9 }), { from: 4, to: 11 });
  });

  test("CRLF: the carriage return is part of the line ending", () => {
    assert.deepEqual(blockLines("A\r\n\r\nB\r\n\r\nC\r\n", { from: 5, to: 6 }), { from: 5, to: 6 });
  });
});

describe("blockEdit", () => {
  const apply = (text: string, range: { from: number; to: number }, markdown: string) => {
    const edit = blockEdit(text, range, markdown);
    return edit === null ? null : applyEdits(text, [edit]);
  };

  test("replaces the whole lines", () => {
    assert.equal(apply("A\n\nB\n\nC\n", { from: 3, to: 4 }, "Bee"), "A\n\nBee\n\nC\n");
  });

  test("a range inside a line widens to the line", () => {
    assert.equal(apply("A\n\nsome text\n\nC\n", { from: 6, to: 9 }, "other"), "A\n\nother\n\nC\n");
  });

  test("the new Markdown's newlines follow the file: CRLF", () => {
    assert.equal(apply("A\r\n\r\nB\r\n\r\nC\r\n", { from: 5, to: 6 }, "B1\nB2"), "A\r\n\r\nB1\r\nB2\r\n\r\nC\r\n");
  });

  test("a multi-line list block is replaced by its edited lines", () => {
    assert.equal(apply("A\n\n- a\n- b\n\nC\n", { from: 3, to: 10 }, "- a\n- b\n- c"), "A\n\n- a\n- b\n- c\n\nC\n");
  });

  test("the block's last line without a line ending (end of file)", () => {
    assert.equal(apply("A\n\nB", { from: 3, to: 4 }, "Bee"), "A\n\nBee");
  });

  test("unchanged: nothing to write", () => {
    assert.equal(blockEdit("A\n\nB\n\nC\n", { from: 3, to: 4 }, "B"), null);
    assert.equal(blockEdit("A\r\n\r\nB1\r\nB2\r\n", { from: 5, to: 11 }, "B1\nB2"), null);
  });

  test("an empty or whitespace-only block removes the lines and their line ending, blank lines do not double up", () => {
    assert.equal(apply("A\n\nB\n\nC\n", { from: 3, to: 4 }, ""), "A\n\nC\n");
    assert.equal(apply("A\n\nB\n\nC\n", { from: 3, to: 4 }, "  \n "), "A\n\nC\n");
    assert.equal(apply("A\r\n\r\nB\r\n\r\nC\r\n", { from: 5, to: 6 }, ""), "A\r\n\r\nC\r\n");
  });

  test("removing the first block and the last block", () => {
    assert.equal(apply("A\n\nB\n", { from: 0, to: 1 }, ""), "B\n");
    assert.equal(apply("A\n\nB\n", { from: 3, to: 4 }, ""), "A\n");
  });

  test("fed by the data-src of a rendered block", () => {
    const text = "# T\n\nIntro\n\n- a\n- b\n\nEnd\n";
    const html = renderDocumentTree(parseDocument(text, "d.md"), "d.md", {}, { softBreaks: false });
    const list = html.children.find((node) => node.type === "element" && node.tagName === "ul");
    const [from, to] = String((list as { properties: Record<string, unknown> }).properties.dataSrc).split("-").map(Number);
    assert.equal(apply(text, { from: from!, to: to! }, "- a\n- b\n- c"), "# T\n\nIntro\n\n- a\n- b\n- c\n\nEnd\n");
  });
});

// Editing a table cell in place (ticket 44).

interface TableCell {
  node: BlockNode;
  range: TextRange;
}

const rangeOf = (node: Hast): TextRange => {
  const [from, to] = String(node.properties?.dataSrc).split("-").map(Number);
  return { from: from!, to: to! };
};

/** The first table of `text` as the page shows it: its range and its cells (th, then td) in reading order. */
function tableOf(text: string, softBreaks = false): { table: TextRange; cells: TableCell[] } {
  const tree = renderDocumentTree(parseDocument(text, "doc.md"), "doc.md", {}, { softBreaks, sourceTargets: true });
  const found = (nodes: Hast[]): Hast | undefined => {
    for (const node of nodes) {
      if (node.tagName === "table") return node;
      const inner = found(node.children ?? []);
      if (inner) return inner;
    }
    return undefined;
  };
  const table = found(tree.children as Hast[])!;
  const cells: TableCell[] = [];
  const collect = (node: Hast): void => {
    if (node.tagName === "td" || node.tagName === "th") cells.push({ node: wrap(node), range: rangeOf(node) });
    else (node.children ?? []).forEach(collect);
  };
  collect(table);
  return { table: rangeOf(table), cells };
}

const cellMarkdown = (text: string, index = 0, softBreaks = false) => cellToMarkdown(tableOf(text, softBreaks).cells[index]!.node);

describe("cellToMarkdown", () => {
  test("a plain cell and the inline Markdown of a paragraph", () => {
    assert.equal(cellMarkdown("| Plain |\n| - |\n"), "Plain");
    assert.equal(cellMarkdown("| a **b** *c* ~~d~~ `e` [f](?doc=a) |\n| - |\n"), "a **b** *c* ~~d~~ `e` [f](?doc=a)");
    assert.equal(cellMarkdown("| - |\n| - |\n| A <# todo #> note |\n", 1), "A <# todo #> note");
  });

  test("a pipe is written back escaped, in text and in inline code", () => {
    assert.equal(cellMarkdown("| x\\|y |\n| - |\n"), "x\\|y");
    assert.equal(cellMarkdown("| `p\\|q` |\n| - |\n"), "`p\\|q`");
  });

  test("a <br> of the source reads back as <br>, whatever softBreaks is", () => {
    assert.equal(cellMarkdown("| l1<br>l2 |\n| - |\n"), "l1<br>l2");
    assert.equal(cellMarkdown("| l1<br>l2 |\n| - |\n", 0, true), "l1<br>l2");
  });

  test("a newline typed in the cell reads back as <br>", () => {
    const cell: BlockNode = {
      nodeType: 1,
      nodeName: "TD",
      nodeValue: null,
      childNodes: [{ nodeType: 3, nodeName: "#text", nodeValue: "l1\nl2", childNodes: [] }],
    };
    assert.equal(cellToMarkdown(cell), "l1<br>l2");
  });

  test("the filler of an empty cell reads back as empty", () => {
    assert.equal(cellMarkdown("| a |   |\n| - | - |\n", 1), "");
  });

  test("anything but known inline Markdown gives null, and so does a block that is not a cell", () => {
    const div: BlockNode = { nodeType: 1, nodeName: "DIV", nodeValue: null, childNodes: [] };
    const cell: BlockNode = { nodeType: 1, nodeName: "TD", nodeValue: null, childNodes: [div] };
    assert.equal(cellToMarkdown(cell), null);
    assert.equal(cellToMarkdown(firstBlock("Plain")), null);
  });

  test("round trip: every cell of a rendered table reads back as its source", () => {
    const text = [
      "| H1 | **H2** | `p\\|q` |",
      "| :--- | :---: | ---: |",
      "| a\\|b | l1<br>l2 | [x](?doc=a) |",
      "|  | ![i](images/a.png) | A <# todo #> |",
      "",
    ].join("\n");
    const { cells } = tableOf(text);
    assert.equal(cells.length, 9);
    for (const { node, range } of cells) assert.equal(cellToMarkdown(node), text.slice(range.from, range.to));
  });
});

describe("cellEdit", () => {
  /** `markdown` written over the cell at `index` of the first table of `text`. */
  function edit(text: string, index: number, markdown: string): string | null {
    const { table, cells } = tableOf(text);
    const found = cellEdit(text, table, cells[index]!.range, markdown);
    return found === null ? null : applyEdits(text, [found]);
  }

  test("a table that was not aligned: only the cell's span changes", () => {
    assert.equal(edit("| a | b |\n| - | - |\n| c | d |\n", 2, "new"), "| a | b |\n| - | - |\n| new | d |\n");
    assert.equal(edit("|a|b|\n|-|-|\n|c|d|\n", 3, "D"), "|a|b|\n|-|-|\n|c| D |\n");
  });

  test("a pipe in the new Markdown stays escaped", () => {
    assert.equal(edit("| a | b |\n| - | - |\n", 0, "x\\|y"), "| x\\|y | b |\n| - | - |\n");
  });

  test("an aligned table is written aligned again, a wider value included", () => {
    const text = "| Name | Qty |\n| ---- | --- |\n| Bolt | 4   |\n";
    assert.equal(edit(text, 2, "Hex bolt"), "| Name     | Qty |\n| -------- | --- |\n| Hex bolt | 4   |\n");
    assert.equal(edit(text, 3, "7"), "| Name | Qty |\n| ---- | --- |\n| Bolt | 7   |\n");
  });

  test("a centred and a right-aligned column stay so", () => {
    const text = "|   A   |    B |\n| :---: | ---: |\n|   x   |    y |\n";
    assert.equal(edit(text, 2, "long one"), "|    A     |    B |\n| :------: | ---: |\n| long one |    y |\n");
    assert.equal(edit(text, 3, "yyyyyy"), "|   A   |      B |\n| :---: | -----: |\n|   x   | yyyyyy |\n");
  });

  test("an empty Markdown empties the cell, the row and the table stay", () => {
    assert.equal(edit("| a | b |\n| - | - |\n| c | d |\n", 2, ""), "| a | b |\n| - | - |\n|  | d |\n");
    assert.equal(edit("| a | b |\n| --- | --- |\n| c | d |\n", 1, ""), "| a |  |\n| --- | --- |\n| c | d |\n");
  });

  test("an empty cell can be filled", () => {
    assert.equal(edit("| a | b |\n| - | - |\n| c |  |\n", 3, "D"), "| a | b |\n| - | - |\n| c | D |\n");
  });

  test("a row written without outer pipes gets no space at the line's edge", () => {
    assert.equal(edit("a | b\n--- | ---\nc | d\n", 2, "new"), "a | b\n--- | ---\nnew | d\n");
    assert.equal(edit("a | b\n--- | ---\nc | d\n", 3, "new"), "a | b\n--- | ---\nc | new\n");
  });

  test("a table inside a quote keeps its prefix, aligned or not", () => {
    assert.equal(edit("> | a | b |\n> | - | - |\n> | c | d |\n", 2, "new"), "> | a | b |\n> | - | - |\n> | new | d |\n");
    assert.equal(
      edit("> | a   | b   |\n> | --- | --- |\n> | c   | d   |\n", 2, "new!"),
      "> | a    | b   |\n> | ---- | --- |\n> | new! | d   |\n",
    );
  });

  test("a table inside a list item", () => {
    assert.equal(
      edit("- | a   | b   |\n  | --- | --- |\n  | c   | d   |\n", 3, "dd"),
      "- | a   | b   |\n  | --- | --- |\n  | c   | dd  |\n",
    );
  });

  test("a file with CRLF line endings keeps them, aligned or not", () => {
    assert.equal(edit("| a | b |\r\n| - | - |\r\n| c | d |\r\n", 2, "new"), "| a | b |\r\n| - | - |\r\n| new | d |\r\n");
    assert.equal(
      edit("| a   | b   |\r\n| --- | --- |\r\n| c   | d   |\r\n", 2, "new!"),
      "| a    | b   |\r\n| ---- | --- |\r\n| new! | d   |\r\n",
    );
  });

  test("nothing changes: null", () => {
    assert.equal(edit("| a | b |\n| - | - |\n| c | d |\n", 2, "c"), null);
    assert.equal(edit("| a   | b   |\n| --- | --- |\n| c   | d   |\n", 2, "c"), null);
    assert.equal(edit("| a | b |\n| - | - |\n| c |  |\n", 3, ""), null);
  });

  test("text around the table stays untouched, the frontmatter included", () => {
    assert.equal(
      edit("---\ntitle: T\n---\nBefore\n\n| a | b |\n| - | - |\n\nAfter\n", 1, "bee"),
      "---\ntitle: T\n---\nBefore\n\n| a | bee |\n| - | - |\n\nAfter\n",
    );
  });
});

describe("blocks inside a Card block or a column layout", () => {
  const find = (node: Hast, match: (node: Hast) => boolean): Hast | undefined => {
    if (match(node)) return node;
    for (const child of node.children ?? []) {
      const found = find(child, match);
      if (found) return found;
    }
    return undefined;
  };
  const textOf = (node: Hast): string => (node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join(""));
  const hasClass = (node: Hast, name: string) => ((node.properties?.className as string[] | undefined) ?? []).includes(name);
  const columnsOf = (root: Hast): Hast[] => (hasClass(root, "ld-column") ? [root] : (root.children ?? []).flatMap(columnsOf));
  const tree = (markdown: string) => renderDocumentTree(parseDocument(markdown, "doc.md"), "doc.md", {}, { softBreaks: false, sourceTargets: true }) as unknown as Hast;
  const srcRange = (node: Hast): TextRange => {
    const [from, to] = String(node.properties?.dataSrc).split("-").map(Number);
    return { from: from!, to: to! };
  };
  /** The block whose text is `label` (a `data-src` element), written over with `markdown`. */
  const rewrite = (source: string, label: string, markdown: string): string => {
    const block = find(tree(source), (node) => node.type === "element" && node.properties?.dataSrc !== undefined && !hasClass(node, "ld-card") && !hasClass(node, "ld-columns") && textOf(node) === label);
    assert.ok(block, `no block "${label}"`);
    const edit = blockEdit(source, srcRange(block), markdown);
    return edit ? applyEdits(source, [edit]) : source;
  };

  test("a block of a Card block's body and of a column carries its own data-src, the Card block's title none", () => {
    const source = "<!-- card: Title -->\nInside\n<!-- /card -->\n\n<!-- layout-columns: 2/1 -->\n<!-- col -->\nLeft\n<!-- col -->\nRight\n<!-- /layout-columns -->\n";
    const root = tree(source);
    const inside = find(root, (node) => hasClass(node, "ld-card-body"))!;
    const para = inside.children!.find((node) => node.tagName === "p")!;
    assert.equal(source.slice(srcRange(para).from, srcRange(para).to), "Inside");
    const title = find(root, (node) => hasClass(node, "ld-card-title"))!;
    assert.equal(title.properties?.dataSrc, undefined);
    const columns = columnsOf(root);
    assert.deepEqual(columns.map((column) => source.slice(srcRange(column.children![0]!).from, srcRange(column.children![0]!).to)), ["Left", "Right"]);
  });

  test("nested Card blocks and a column layout inside a Card block: every block carries its range", () => {
    const source = "<!-- card -->\nOuter\n\n<!-- card -->\nInner\n<!-- /card -->\n\n<!-- layout-columns: 1/1 -->\n<!-- col -->\nA\n<!-- col -->\nB\n<!-- /layout-columns -->\n<!-- /card -->\n";
    const root = tree(source);
    for (const label of ["Outer", "Inner", "A", "B"]) {
      const block = find(root, (node) => node.tagName === "p" && textOf(node) === label)!;
      assert.equal(source.slice(srcRange(block).from, srcRange(block).to), label);
    }
  });

  test("a paragraph in a Card block is rewritten, the comments and the other blocks stay", () => {
    assert.equal(
      rewrite("<!-- card: T -->\n\nOne\n\nTwo\n\n<!-- /card -->\n", "One", "Uno **x**"),
      "<!-- card: T -->\n\nUno **x**\n\nTwo\n\n<!-- /card -->\n",
    );
  });

  test("a block in a nested Card block, or in a column inside a Card block, is rewritten", () => {
    const source = "<!-- card -->\n<!-- card -->\nInner\n<!-- /card -->\n<!-- layout-columns: 1/1 -->\n<!-- col -->\nA\n<!-- col -->\nB\n<!-- /layout-columns -->\n<!-- /card -->\n";
    assert.equal(rewrite(source, "Inner", "In"), source.replace("Inner", "In"));
    assert.equal(rewrite(source, "B", "- b1\n- b2"), source.replace("B\n", "- b1\n- b2\n"));
  });

  test("a block in a Card block inside a section is rewritten", () => {
    assert.equal(rewrite("## S\n\n<!-- card -->\nIn\n<!-- /card -->\n", "In", "Out"), "## S\n\n<!-- card -->\nOut\n<!-- /card -->\n");
  });

  test("removing the only block of a Card block keeps the comments, with one blank line between them as before", () => {
    const out = rewrite("Before\n\n<!-- card: T -->\n\nOnly\n\n<!-- /card -->\n\nAfter\n", "Only", "");
    assert.equal(out, "Before\n\n<!-- card: T -->\n\n<!-- /card -->\n\nAfter\n");
  });

  test("removing the only block of a Card block written without blank lines keeps the comments", () => {
    assert.equal(rewrite("<!-- card: T -->\nOnly\n<!-- /card -->\n", "Only", ""), "<!-- card: T -->\n<!-- /card -->\n");
    const html = JSON.stringify(tree("<!-- card: T -->\n<!-- /card -->\n"));
    assert.match(html, /ld-card-body/);
  });

  test("removing the last block of a Card block keeps the blocks before it", () => {
    assert.equal(rewrite("<!-- card -->\n\nOne\n\nTwo\n\n<!-- /card -->\n", "Two", ""), "<!-- card -->\n\nOne\n\n<!-- /card -->\n");
  });

  test("removing a block of a Card block inside a section", () => {
    assert.equal(rewrite("## S\n\n<!-- card -->\n\nIn\n\n<!-- /card -->\n\nAfter\n", "In", ""), "## S\n\n<!-- card -->\n\n<!-- /card -->\n\nAfter\n");
  });

  test("removing a block of a column written with blank lines keeps the column comments", () => {
    const source = "<!-- layout-columns: 2/1 -->\n\n<!-- col -->\n\nLeft\n\n<!-- col -->\n\nRight\n\n<!-- /layout-columns -->\n";
    assert.equal(rewrite(source, "Left", ""), "<!-- layout-columns: 2/1 -->\n\n<!-- col -->\n\n<!-- col -->\n\nRight\n\n<!-- /layout-columns -->\n");
    assert.equal(rewrite(source, "Right", ""), "<!-- layout-columns: 2/1 -->\n\n<!-- col -->\n\nLeft\n\n<!-- col -->\n\n<!-- /layout-columns -->\n");
  });

  test("removing a block of a column layout written without blank lines keeps the column comments", () => {
    const source = "<!-- layout-columns: 2/1 -->\n<!-- col -->\nLeft\n<!-- col -->\nRight\n<!-- /layout-columns -->\n";
    assert.equal(rewrite(source, "Left", ""), "<!-- layout-columns: 2/1 -->\n<!-- col -->\n<!-- col -->\nRight\n<!-- /layout-columns -->\n");
    assert.equal(rewrite(source, "Right", ""), "<!-- layout-columns: 2/1 -->\n<!-- col -->\nLeft\n<!-- col -->\n<!-- /layout-columns -->\n");
  });

  test("a layout whose column was emptied still renders its columns", () => {
    const out = rewrite("<!-- layout-columns: 1/1 -->\n<!-- col -->\nLeft\n<!-- col -->\nRight\n<!-- /layout-columns -->\n", "Left", "");
    const columns = columnsOf(tree(out));
    assert.deepEqual(columns.map(textOf), ["", "Right"]);
  });
});
