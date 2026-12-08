// Tag markers: `<# text #>`, the directives left for an agent, and how their pill reads (ADR 0014).

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { joinSuggestions, MARKER_SOURCE, markerText, normalizeSuggestions, parseMarkerInput, pillLabel, splitSuggestions } from "../src/lib/tagMarkers.ts";

describe("syntax", () => {
  const markers = (text: string) => [...text.matchAll(new RegExp(MARKER_SOURCE, "g"))].map((m) => [m[0], markerText(m[1]!)]);

  test("<#, a text on one line, #>", () => {
    assert.deepEqual(markers("<# add footnote #> <#todo#> <#  vérifie : 40 % <b> = ?  #>"), [
      ["<# add footnote #>", "add footnote"],
      ["<#todo#>", "todo"],
      ["<#  vérifie : 40 % <b> = ?  #>", "vérifie : 40 % <b> = ?"],
    ]);
  });

  test("the first #> closes the marker; a line break ends the search", () => {
    assert.deepEqual(markers("<# a #> b #>"), [["<# a #>", "a"]]);
    assert.deepEqual(markers("<# a\nb #>"), []);
  });

  test("an empty marker has an empty text, so it is no marker", () => {
    assert.deepEqual(markers("<##> <#   #>"), [["<##>", ""], ["<#   #>", ""]]);
  });

  test("lone tags are not markers", () => {
    assert.deepEqual(markers("<add-footnote> <todo free text> <#> #>"), [["<#> #>", ">"]]);
  });
});

describe("pill label", () => {
  test("the text as written, cut at 20 characters", () => {
    assert.equal(pillLabel("Add footnote"), "Add footnote");
    assert.equal(pillLabel("a".repeat(20)), "a".repeat(20));
    assert.equal(pillLabel("complète avec un exemple"), "complète avec un ex…");
    assert.equal(pillLabel("rewrite-section in three parts"), "rewrite-section in…");
  });
});

describe("the marker typed in the Insert popup", () => {
  test("a text, wrapped or not, becomes <# text #>, its case kept and its spaces collapsed", () => {
    assert.deepEqual(parseMarkerInput("rewrite-section"), { tag: "<# rewrite-section #>", text: "rewrite-section" });
    assert.deepEqual(parseMarkerInput("  <#Complète   avec \t un exemple#>  "), { tag: "<# Complète avec un exemple #>", text: "Complète avec un exemple" });
    assert.deepEqual(parseMarkerInput("generate-image: a <b> = c"), { tag: "<# generate-image: a <b> = c #>", text: "generate-image: a <b> = c" });
  });

  test("nothing, a line break or the delimiters inside are refused", () => {
    for (const input of ["", "   ", "<##>", "<#  #>", "a\nb", "a #> b", "a <# b"]) assert.equal(parseMarkerInput(input), null, JSON.stringify(input));
  });

  test("the marker always matches the syntax", () => {
    const parsed = parseMarkerInput("some   text");
    assert.match(parsed!.tag, new RegExp(`^${MARKER_SOURCE}$`));
  });
});

describe("suggestions of the settings", () => {
  test("normalized: delimiters off, spaces collapsed, duplicates out (case ignored), order kept, invalid texts apart", () => {
    assert.deepEqual(normalizeSuggestions(["<# add footnote #>", "Vérifie  les faits", "", "  ", "ADD FOOTNOTE", "a #> b", "a; b"]), {
      texts: ["add footnote", "Vérifie les faits"],
      invalid: ["a #> b", "a; b"],
    });
  });

  test("the field text splits on semicolons and line breaks, and shows them joined by semicolons", () => {
    assert.deepEqual(splitSuggestions("complete; add footnote\n\nvérifie les faits;;"), ["complete", " add footnote", "vérifie les faits"]);
    assert.deepEqual(splitSuggestions(""), []);
    assert.equal(joinSuggestions(["complete", "add footnote"]), "complete; add footnote");
  });
});
