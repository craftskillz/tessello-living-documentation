# Tag markers are written `<# … #>`, the directives of the write-with-me skill

ADR 0012 made annotations the tasks the User leaves for agents and planned to retire Tag markers. One use remains that annotations do not cover: the `write-with-me` skill, with which the User drafts an article by leaving short directives in the text itself (`complete`, `rewrite-section`, `add footnote`…), read in the source by the agent while it writes. Annotations stay the only task channel of the `living-documentation` skill; Tag markers become the directives of `write-with-me`, and nothing else.

The old syntax, a lone unclosed tag of a non-HTML name (`<add-footnote>`), was ambiguous: a generic type written in prose (`List<T>`) became a pill, the rule depended on whether the same name was closed elsewhere in the Document, and both skills had to explain it. So **a Tag marker is now written `<# text #>`**: `<#`, a text on one line, `#>`. CommonMark never reads `<#` as HTML, so a marker is plain text in the Markdown tree, found in text nodes only, never by accident. The pill shows the text (cut at 20 characters), the title the marker as written.

## Considered Options

- **Keep the lone-tag syntax**: rejected. Its ambiguity is the reason the two skills contradicted each other.
- **Retire Tag markers, as ADR 0012 planned**: rejected. The User wants directives that live in the draft while writing with an agent, apart from the annotations of the reading view.
- **Read both syntaxes for a while**: rejected by the User; no migration. A lone tag left in a Document is now raw HTML, which the reading view leaves out.

## Consequences

- A marker split by inline formatting (`<# see *this* #>`) or written over two lines is not a marker: its text is plain text.
- `\<# … #>` and code show the characters themselves; HTML blocks never hold markers.
- The `tagSuggestions` key of `.living-doc.json` keeps its name and now holds texts; existing names are valid texts.
- The `living-documentation` skill no longer mentions Tag markers; its annotations script still renders a marker as its pill label to anchor annotations on the reading view's text.
