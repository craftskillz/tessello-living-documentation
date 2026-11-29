# AI skills

New in the port (not in the original). Ticket 49. Vocabulary: **AI skill**, **Harness** ([GLOSSARY.md](../../GLOSSARY.md)).

1. **Where.** Only in the Project folder, read through its Folder grant: never the Repository grant, never above the Project folder. Skills installed in a User's home folder (`~/.claude/skills`…) are out of reach and not listed.
2. **Skills folders.** A Harness reads the skills folders below at the Project root. A skill's Harnesses are every Harness that reads a folder it lives in. The table lives in `src/lib/skills.ts` (`SKILLS_FOLDERS`), the only place to change it:

   | Folder | Harnesses |
   |---|---|
   | `.claude/skills` | Claude Code, Cursor, OpenCode, GitHub Copilot |
   | `.agents/skills` | Codex, Gemini CLI, Cursor, OpenCode, GitHub Copilot |
   | `.codex/skills` | Codex, Cursor |
   | `.github/skills` | GitHub Copilot |
   | `.cursor/skills` | Cursor |
   | `.gemini/skills` | Gemini CLI |
   | `.opencode/skills` | OpenCode |

3. **A skill** is a folder directly inside a skills folder holding a `SKILL.md`; a `SKILL.md` deeper is not one. Its name and description come from the `SKILL.md` frontmatter (`name`, `description`); without a `name`, the folder's name; without a description, none. Bad YAML still lists the skill under its folder's name.
4. **One skill, several folders.** The same folder name in several skills folders (copies, or symlinks as `npx skills` installs them) is one skill: the union of their Harnesses, every location kept; name, description and text from the first copy in the table's order that can be read.
5. **Origin.** When `skills-lock.json` at the Project root names the skill, its `source` is shown (`from mattpocock/skills`). A lock file that cannot be read is ignored.
6. **Failures.** A `SKILL.md` that cannot be read leaves its skill out; the list never fails as a whole.
7. **The tag.** Under the Project's name in the sidebar, **AI skills · N**, shown only when the Project has at least one skill. Read when the Project opens and again when a check sees the Tree changed, the lock file changed or a file in a skills folder changed.
8. **The popup.** A click on the tag opens a modal: its title with the count; a search on name and description, case and accents ignored; a filter per Harness present, all on at first, a skill shown when one of its Harnesses is on (no filters when a single Harness is present: they would hide nothing useful); one row per skill sorted by name with its name, Harness badges, description, origin and locations. A click on a skill shows its `SKILL.md` without frontmatter, rendered read-only, and **Back**. Escape, **Close** or a click outside closes it. Nothing is ever written.
