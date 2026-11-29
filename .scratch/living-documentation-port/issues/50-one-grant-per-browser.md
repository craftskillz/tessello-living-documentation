# 50: A Project opens in another browser or Chrome profile

**What to build:** The Module's storage is shared through the Modules folder, but Folder grants belong to each browser (ADR 0013). Today, a second Chrome profile on the same Modules folder lists every Project as unavailable, and Reconnect fails with "Something went wrong… This folder is not granted to the Module". After this ticket, a Project connected in another browser shows here as connected **elsewhere**. **Choose its folder** opens the picker, and the Project opens with its favorites, label filter, last Document and settings intact, in both browsers. The same goes for its Repository grant.

**Blocked by:** none

**Status:** built (74a4c02), to try in the local Host

- [x] `src/lib/projects.ts`, storage (additive, ADR 0003/0013): a stored Project gains `grants: string[]` (every grant id of its folder, in any browser), and its `repository` gains `grants: string[]`. When absent, they are read as `[id]` and `[repository.id]`. `project.id` never changes and keeps keying favorites, label filters, `lastOpened`, `active` and the `sync` entry (the CLI reads only `id` and `repository`: no CLI change, which is checked in `../tessello/packages/cli/src/living-documentation-sync.ts`).
- [x] The folder of a Project in this browser is its first grant id that `module.folders.list()` lists as granted, else the first it lists. Every place that builds a `Folder` from `project.id` (`folderOf`, `open`, `startDocument`, `connectRepository`'s `mustContain` and "repository is the Project folder" test, `releaseUnused`) uses it.
- [x] `ListedProject.state`: `available`; `unavailable` (a grant listed here, `prompt`: Reconnect allows it again, as today); `elsewhere` (no grant of it listed here). Same for `repository()`'s state.
- [x] Reconnect of an `elsewhere` Project, called straight from the click (nothing awaited before the picker, as `connectFolder`):
  - `folders.request({ mustNotOverlap: <the other Projects' folders here> })`;
  - the new id is added to `grants` (overlapping → `FolderRefused("overlapping")`, as connecting; cancel → nothing).
  - A folder whose name differs from the Project's folder name is granted, then the View asks to confirm ("This folder is called X; the Project's folder is called Y. Use it?"). On No, the grant is released and nothing is kept.
- [x] Repository of an `elsewhere` repository: `folders.request({ mustContain: <the Project's folder here> })`, the id added to `repository.grants`.
- [x] Remove: releases every grant of the Project and of its repository that is listed here (the others stay with their browsers) and forgets them all. Disconnect repository: the same for the repository's.
- [x] `releaseUnused` checks every Project's `grants` and `repository.grants`, not only `id`.
- [x] View: the unavailable screen and the Project switcher say "Connected in another browser" for `elsewhere`, with **Choose its folder**. Widget: for `elsewhere`, a line that sends to the View (the Widget does not open the picker).
- [x] Texts in English and French
- [x] Glossary: **Folder grant** and **Unavailable Project** mention the grant per browser; a new **Elsewhere** state (or wording settled with the User). Spec `docs/spec/cross-cutting.md` (or the Projects page): the rule.
- [x] Unit tests (`test/projects.test.ts`, Test Host):
  - a storage written in one Test Host, read in a second Test Host sharing the storage but not the grants: the Project is `elsewhere`;
  - Choose its folder adds a grant, and the Project opens with its favorites and label filter;
  - back in the first host it is still `available`, with its first grant;
  - an old storage without `grants` reads as before;
  - remove releases only this browser's grants;
  - the repository is the same;
  - overlapping is refused;
  - a different folder name is kept only after the View's confirmation (test that `projects` reports the name, and that the release on No works).
- [x] Browser tests: a View on a second Test Host with the first one's storage shows the Project elsewhere; Choose its folder opens it with its favorites; the page address unchanged.
- [x] Typecheck, unit and browser suites green
- [ ] Tried in the local Host with two Chrome profiles on one Modules folder (tessello.pages.dev, profile 1 and profile 2)

## Settled

- With the User, 2026-11-29: the Module keeps one grant per browser for each Project (ADR 0013) rather than finding Projects again by their folder's name. Found on tessello.pages.dev with two Chrome profiles: every Module reconnected in profile 2 except Living Documentation.

## Comments

- 2026-11-29, built. `src/lib/projects.ts`:
  - `GrantState` (`available`, `unavailable`, `elsewhere`).
  - `ReconnectResult` (`available`, `notAvailable`, `differentName` with `keep()`/`drop()`), returned by `reconnect` and by the new `reconnectRepository`.
  - The grants this browser holds are cached (`here`) from `folders.list()`, read by `list()`, `active()`, `repository()`, `startDocument()`, and after connecting, disconnecting or removing. `open()` and `favorites()` use the cache without asking the Host again: `favorites()` runs at every change of the Project, and an extra Host call there made a favorites e2e test race.
- Differs from the first draft:
  - The folder here is the first grant listed **as granted**, else the first listed (ADR and checklist updated).
  - `connectRepository` given a folder already among the repository's grants keeps the repository's id.
  - Before any `list()`/`active()`, a Project is taken as granted by its first grant.
- View:
  - The unavailable screen and the switcher show "connected in another browser", with **Choose its folder**.
  - A folder of another name asks to confirm, in `src/view/DifferentNameDialog.svelte`.
  - An overlap refusal on Reconnect shows its message.
  - Project settings: the repository shows "(in another browser)", with **Choose it**.
- Widget: for `elsewhere`, the line is a button opening the View; it never opens the picker.
- Not tested in the browser: the grant released on Cancel (the Test Host cannot list grants); covered by the unit tests.
- Left over (review, judgement calls):
  - `reconnect` and `reconnectRepository` share their shape and could share a helper.
  - The View's `confirming` state carries a `repository` flag rather than a callback.
  - If `keep()` runs after the Project was removed meanwhile, it does nothing and the View tries to open a Project that is gone.
- Reconnecting a Project here does not reconnect its repository: Project settings shows it elsewhere until **Choose it**.
