// Tag markers (docs/spec/documents-tag-markers.md, ADR 0014): `<# some text #>` written in a Document, a directive left
// for an agent, shown as a yellow pill. Pure: this module says what a marker is and how its pill reads; render.ts finds
// them in the Document.

/** A marker as written: `<#`, its text on one line, `#>`. Group 1 is the text with the spaces around it. */
export const MARKER_SOURCE = "<#([^\\n]*?)#>";

/** The text of a marker match, trimmed; empty when the marker says nothing (`<##>`, `<#  #>`), which is no marker. */
export const markerText = (inner: string): string => inner.trim();

const PILL_LENGTH = 20;

/** The text as written, cut to 20 characters (at most 19 and an ellipsis when longer, no space before the ellipsis). */
export const pillLabel = (text: string): string => (text.length > PILL_LENGTH ? `${text.slice(0, PILL_LENGTH - 1).trimEnd()}…` : text);

/** One line of text without `<#` or `#>`, its runs of spaces collapsed; null when nothing is left or it cannot be a marker. */
function cleanText(typed: string): string | null {
  let text = typed.trim();
  if (text.startsWith("<#") && text.endsWith("#>") && text.length >= 4) text = text.slice(2, -2);
  text = text.replace(/[ \t]+/g, " ").trim();
  if (text === "" || /[\r\n]/.test(text) || text.includes("<#") || text.includes("#>")) return null;
  return text;
}

/** What the User typed in the Insert popup: the marker to write and its text, or null when it cannot be one. */
export function parseMarkerInput(input: string): { tag: string; text: string } | null {
  const text = cleanText(input);
  return text === null ? null : { tag: `<# ${text} #>`, text };
}

/**
 * The Project's suggested marker texts, as typed: `<# #>` off, spaces collapsed, duplicates out (first kept, case
 * ignored). A text with a semicolon is invalid: it separates the suggestions in the settings field.
 */
export function normalizeSuggestions(list: string[]): { texts: string[]; invalid: string[] } {
  const texts: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (item.trim() === "") continue;
    const text = cleanText(item);
    if (text === null || text.includes(";")) invalid.push(item.trim());
    else if (!seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase());
      texts.push(text);
    }
  }
  return { texts, invalid };
}

/** The items of the settings field: separated by semicolons or line breaks. */
export const splitSuggestions = (text: string): string[] => text.split(/[;\r\n]+/).filter((item) => item.trim() !== "");

/** How the settings field shows the suggestions. */
export const joinSuggestions = (texts: string[]): string => texts.join("; ");
