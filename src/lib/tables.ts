// Tables (tickets 36, 44): pure helpers on a table's source lines, shared by the reformat and by editing a cell in the HTML view.

/** The `lines` of one table (header, delimiter, rows) with every column padded to its width. `column` is where the first line's table text starts. */
export function alignTable(lines: string[], column: number): string[] {
  const prefixes = lines.map((line, i) => (i === 0 ? line.slice(0, column) : prefixOf(line, column)));
  const rows = lines.map((line, i) => splitRow(line.slice(prefixes[i]!.length)));
  const header = rows[0]!;
  const count = header.length;
  const aligns = Array.from({ length: count }, (_, c) => {
    const cell = rows[1]![c] ?? "";
    return cell.startsWith(":") ? (cell.endsWith(":") ? "center" : "left") : cell.endsWith(":") ? "right" : "none";
  });
  const widths = aligns.map((align, c) => {
    const minimum = align === "center" ? 5 : align === "none" ? 3 : 4;
    let width = minimum;
    rows.forEach((row, r) => {
      if (r !== 1) width = Math.max(width, displayWidth(row[c] ?? ""));
    });
    return width;
  });
  return rows.map((row, r) => {
    const cells = widths.map((width, c) => {
      const align = aligns[c]!;
      if (r === 1) {
        const left = align === "left" || align === "center" ? ":" : "";
        const right = align === "right" || align === "center" ? ":" : "";
        return left + "-".repeat(width - left.length - right.length) + right;
      }
      const cell = row[c] ?? "";
      const pad = width - displayWidth(cell);
      if (align === "right") return " ".repeat(pad) + cell;
      if (align === "center") return " ".repeat(pad >> 1) + cell + " ".repeat(pad - (pad >> 1));
      return cell + " ".repeat(pad);
    });
    cells.push(...row.slice(count)); // extra cells: GFM ignores them, but their text is kept
    return prefixes[r]! + "| " + cells.join(" | ") + " |";
  });
}

/** The quote and indentation characters before a table line's text: `column` characters when they are all prefix, else the leading run. */
function prefixOf(line: string, column: number): string {
  const guess = line.slice(0, column);
  return /^[\s>]*$/.test(guess) ? guess : /^[\s>]*/.exec(line)![0];
}

/** The trimmed cells of a table row, split on pipes that are not escaped (a code span does not protect a pipe, as in GFM); the outer pipes are dropped. */
function splitRow(row: string): string[] {
  const text = row.trim();
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\\" && i + 1 < text.length) current += char + text[++i];
    else if (char === "|") {
      cells.push(current);
      current = "";
    } else current += char;
  }
  cells.push(current);
  if (text.startsWith("|")) cells.shift();
  if (cells.length > 1 && cells[cells.length - 1]!.trim() === "" && text.endsWith("|")) cells.pop();
  return cells.map((cell) => cell.trim());
}

/** Terminal columns of `text`: wide (East Asian, fullwidth) and emoji characters count 2, combining marks and joiners 0. */
function displayWidth(text: string): number {
  let width = 0;
  let joined = false;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (joined) joined = false; // the character after a zero-width joiner is part of the same glyph
    else if (code === 0x200d) joined = true;
    else if (/^\p{M}$/u.test(char) || code === 0x200b || (code >= 0x1f3fb && code <= 0x1f3ff)) continue;
    else width += isWide(code, char) ? 2 : 1;
    if (code === 0x200d) joined = true;
  }
  return width;
}

function isWide(code: number, char: string): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd) ||
    /^\p{Emoji_Presentation}$/u.test(char)
  );
}

/**
 * Where a table cell's content stands inside `slice`, the source remark gives the cell (its leading pipe, the content,
 * the spaces, and for the last cell the closing pipe): offsets in `slice`. An empty cell gets a collapsed range right
 * after its leading pipe, or at its start when it has none.
 */
export function cellContentRange(slice: string): { from: number; to: number } {
  let from = slice.startsWith("|") ? 1 : 0;
  let to = slice.length;
  if (to > from && slice[to - 1] === "|") {
    let slashes = 0;
    while (slice[to - 2 - slashes] === "\\") slashes++;
    if (slashes % 2 === 0) to--;
  }
  while (from < to && /\s/.test(slice[from]!)) from++;
  while (to > from && /\s/.test(slice[to - 1]!)) to--;
  if (from === to) from = to = slice.startsWith("|") ? 1 : 0;
  return { from, to };
}
