# Cross-cutting rules

Rules every feature of the Module follows.

## Storage and Projects

See ADR 0001–0003. Documents are raw Markdown files in Project folders reached through Folder grants; the on-disk format stays compatible with the original. The list of Projects, the last Active Project and the User's view preferences live in the Module's Host storage, shared by every browser opening the same Modules folder; Folder grants are each browser's own, so a Project keeps one grant per browser and shows as **connected in another browser** where it has none, with **Choose its folder** (ADR 0013; a folder of another name than the Project's asks to confirm). The Repository grant works the same way.

## Language

- Every text follows the Host locale (`en`, `fr`), with the locale's plural rules. No string is fixed in one language: screens, notifications, default snippet texts, skeleton texts, tooltips.
- Dates and times follow the Host locale and the reader's time zone.

## Failures

- **No failure is silent.** Every failed action shows a translated message that says what failed and what to do. Raw server, Host or parser error text is never shown as the message (it may appear as a detail).
- When a feature round meets a "silent failure" question of the atlas, the answer is "defect; this rule applies"; it is asked only when the right message is not obvious.

## Agent edits

- While the View is visible it checks whether the Project's file list or the open Document changed (version stamps), every `checkIntervalSeconds` seconds, and re-reads both when it becomes visible again. One check runs at a time.
- **Check interval** (Project setting `checkIntervalSeconds` in `.living-doc.json`, decided 2026-12-19; Project settings › shared settings › **Check for outside changes every (seconds)**): default 5; 0 turns the periodic check off and keeps the one made when the View becomes visible again; a positive value below 1 is kept as 1, above 86400 (a day) as 86400; a value that is not a number from 0 up, or a malformed file, gives 5; an emptied field gives 5 back. Each check lists the whole Project folder through the Host, excluded entries included (`tessello` `folder-drive.ts`), so a large folder (`~/.claude/projects`, 1 200 entries) wants a longer interval or 0. A change of the key on disk is picked up at the next check and reschedules it. The original ignores the key.
- **Refresh** (the Tree's tools, after Show hidden items): a check now, whatever the interval; disabled while it runs.
- The Tree updates silently. The open Document reloads in place when it is not being edited; while it is being edited, the change is treated as a conflict at once (Compare, Keep mine, Take theirs; below), without waiting for the next save to be refused.
- A save over a file changed since it was read is refused; the editor offers Compare, Keep mine and Take theirs ([reading and editing](documents-reading-and-editing.md) rule 3).

## Navigation

- The View has no address of its own: in the Host it is an `about:srcdoc` page, which cannot change its URL, and a link with an address would leave it (found 2026-11-23, replacing the hash routing first planned). Opening a Document is the View's own state; a reload reopens the last Document opened in the Project. The Widget opens a Document through the View's params, `project` and `doc` (CONVENTION.md §6.3).
- Opening a Project shows, in order: the deep-linked Document, else the last Document open in that Project, else the top favorite, else the first Document.

## Widget

The Active Project's name and its favorites; a click opens the View on that Document. An Unavailable Project shows **Reconnect**.

## Out of v1

Import and export (opening a folder is the import), printing, MCP, the original's Extra Files and linked files, a frontmatter field form.
