// Format (ticket 36): pure, conservative Markdown reformat, like IntelliJ's Reformat on a markdown scratch. Aligns GFM
// tables, trims trailing whitespace (a hard line break, followed by text, stays two spaces), collapses blank lines, ends with one newline.
// Never touches the frontmatter, fenced or indented code, nor HTML blocks. Idempotent. The remark tree only locates
// those regions (by line); the rewrite works on the source lines, so nothing else in the text is re-serialised.

import type { Parent, Root, Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { parseDocument } from "./document.ts";
import { alignTable } from "./tables.ts";

const parser = unified().use(remarkParse).use(remarkGfm);

/** Reformats `text`. The line ending (CRLF if the text has any, else LF) is kept; empty or blank text gives "". */
export function formatMarkdown(text: string): string {
  if (text.trim() === "") return "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const source = text.replace(/\r\n/g, "\n");
  const { bodyStart } = parseDocument(source, "");
  const front = source.slice(0, bodyStart);
  const body = source.slice(bodyStart);

  const lines = body.split("\n");
  const { verbatim, tables } = regionsOf(body);
  const out: string[] = front === "" ? [] : front.replace(/\n$/, "").split("\n");
  let previousBlank = front === "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const table = tables.get(i);
    if (table) {
      out.push(...alignTable(lines.slice(i, table.end + 1), table.column));
      i = table.end;
      previousBlank = false;
    } else if (verbatim.has(i)) {
      out.push(line);
      previousBlank = false;
    } else if (line.trim() === "") {
      if (!previousBlank) out.push("");
      previousBlank = true;
    } else {
      // Two spaces break a line only when text follows on the next line, and never on a heading.
      const next = lines[i + 1];
      const breaks = /\S {2,}$/.test(line) && !/^\s{0,3}#/.test(line) && next !== undefined && next.trim() !== "";
      out.push(breaks ? line.trimEnd() + "  " : line.trimEnd());
      previousBlank = false;
    }
  }
  while (out.length > 0 && out[out.length - 1]!.trim() === "") out.pop();
  return out.join("\n").replace(/\n/g, eol) + eol;
}

interface TableRegion {
  /** The 0-based index of the table's last line. */
  end: number;
  /** The 0-based column where the table starts on its first line (after any quote or list prefix). */
  column: number;
}

/** The 0-based lines of `body` to leave as they are (code, block HTML), and the tables by their first line. */
function regionsOf(body: string): { verbatim: Set<number>; tables: Map<number, TableRegion> } {
  const verbatim = new Set<number>();
  const tables = new Map<number, TableRegion>();
  const visit = (node: Root | Parent["children"][number], parent: Parent | null): void => {
    const position = node.position;
    if (position && (node.type === "code" || (node.type === "html" && parent && !isPhrasing(parent)))) {
      for (let line = position.start.line; line <= position.end.line; line++) verbatim.add(line - 1);
    } else if (position && node.type === "table") {
      tables.set(position.start.line - 1, { end: position.end.line - 1, column: position.start.column - 1 });
    }
    if ("children" in node && node.type !== "table") for (const child of node.children) visit(child, node);
  };
  visit(parser.parse(body), null);
  return { verbatim, tables };
}

/** Inline containers: an html node under one is inline HTML, which does not make its line verbatim. */
function isPhrasing(parent: Parent): boolean {
  return !["root", "blockquote", "listItem", "footnoteDefinition"].includes(parent.type);
}
