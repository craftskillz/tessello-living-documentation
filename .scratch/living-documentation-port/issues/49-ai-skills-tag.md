# 49: The AI skills of a Project, as a tag under its name

**What to build:** When the Project folder holds AI skills (Agent Skills: a `<name>/SKILL.md` in a harness's skills folder at the Project root), a clickable **AI skills · N** tag shows under the Project's name in the sidebar. A click opens a popup listing every skill: its name, its description, the harnesses that read it, where it came from, and its SKILL.md on demand.

**Blocked by:** none

**Status:** done (473417d)

- [x] `src/lib/skills.ts`: one table of the skills folders and the harnesses that read each one (the only place to change when a convention changes):
  - `.claude/skills`: Claude Code, Cursor, OpenCode, GitHub Copilot
  - `.agents/skills`: Codex, Gemini CLI, Cursor, OpenCode, GitHub Copilot
  - `.codex/skills`: Codex, Cursor
  - `.github/skills`: GitHub Copilot
  - `.cursor/skills`: Cursor
  - `.gemini/skills`: Gemini CLI
  - `.opencode/skills`: OpenCode
- [x] A skill is a folder directly in one of these folders, holding a `SKILL.md` (no deeper search). Its name and description come from the SKILL.md frontmatter (`name`, `description`). Without a `name`, the folder's name is used; without a description, the skill is listed with none. Bad YAML still lists the skill under its folder's name.
- [x] The same folder name in several skills folders (copies or symlinks, as `npx skills` installs them) is **one** skill. Its harnesses are the union of those folders' harnesses, and every location is kept. Its name, description and text come from the first folder in table order.
- [x] Origin: when `skills-lock.json` at the Project root names the skill, its `source` (e.g. `mattpocock/skills`). An unreadable or malformed lock file is ignored.
- [x] Read only through the Project folder grant: no Repository grant, nothing above the Project folder. An unreadable file skips that skill, never fails the list.
- [x] Sidebar: the tag sits under the Project's name (`ProjectSwitcher`), shows only when there is at least one skill, and reads `AI skills · N`. Skills are read when the Project opens and again when `check()` reports the Tree changed.
- [x] Popup (`src/view/SkillsDialog.svelte`, modal `dialog`, `ld-form`, per `docs/ui.md`):
  - Title with the count. A search field matches name and description, ignoring case and accents. Harness filters show only the harnesses present, all on by default, and a skill shows when one of its harnesses is on.
  - One row per skill, sorted by name: name, harness badges, description, origin (`from mattpocock/skills`), and location(s) in mono.
  - A click on a skill shows its SKILL.md body rendered read-only, with a Back button.
  - Escape, Close or a click outside closes it.
- [x] Texts in English and French
- [x] Glossary: **AI skill** (and **Harness**); spec: `docs/spec/ai-skills.md` with the rules above
- [x] Unit tests (`test/skills.test.ts`, Test Host): every folder of the table; merged copies; name/description fallbacks; bad YAML; lock file origin; a malformed lock file; a folder with no skills folder gives none; a `SKILL.md` too deep is not a skill
- [x] Browser tests (`e2e/skills.test.ts`): no tag without skills; tag and count; popup lists, searches, filters by harness, opens a SKILL.md and goes back; Escape closes; the page address unchanged
- [x] Typecheck, unit and browser suites green
- [x] Tried in the local Host, on this repository (whose `.claude/skills/` are symlinks to `.agents/skills/`): check whether the Host lists symlinked folders; if not, say so in Comments

## Settled

- With the User, 2026-11-29: skills are looked for in the Project folder only (their Projects hold the skills at the folder's root); a popup, not a generated Document; the popup searches, filters by harness, shows the origin from `skills-lock.json` and reads a skill's SKILL.md.
- A skill's harnesses are every harness that reads the folder it lives in, not only the folder's namesake (Cursor and OpenCode also read `.claude/skills`; most harnesses read `.agents/skills`). The table was collected from secondary sources, 2026-11-29; vendor docs disagree in places (Copilot's path in particular), so it is kept in one place to change.

## Comments

- 2026-11-29, built: `src/lib/skills.ts` (`findSkills`, `SKILLS_FOLDERS`, `touchesSkills`), reached through `Project.skills()`; the tag lives in `View.svelte`'s `nav-head` right under the Project switcher (`ProjectSwitcher` unchanged); the popup is `src/view/SkillsDialog.svelte`.
- Differs from the first draft: the skills are read again on a Tree change **and** when the lock file or any file in a skills folder changes (editing a SKILL.md's description shows without a restart). A skill whose first copy cannot be read takes the next copy's text and keeps every location.
- The harness filters are hidden when a single Harness is present (spec rule 8 says so now).
- Clicks inside a rendered SKILL.md are inert, external links included (as in the Template library).
- French wording ("Compétences IA") to review.
- `npx svelte-check` reports a type error on the `ProjectSwitcher` snippet prop and `.css` imports in `main.ts`; not part of the checks (`tsc`, esbuild), not looked into.
- Left to try in the local Host: whether the Host lists symlinked folders (this repository's `.claude/skills/*` link to `.agents/skills/*`). If they are skipped, those skills show only their `.agents` Harnesses.
- 2026-11-29: tried by the User in the local Host, works as expected.
