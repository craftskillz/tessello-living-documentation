<script lang="ts">
  // The Active Project: its Tree, the open Document (read or edited), agent edits and conflicts (docs/spec/cross-cutting.md).
  import type { ConnectedModule, Folder } from "@tessello/sdk";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { createAutosave, type Autosave } from "../lib/autosave.ts";
  import { sideBySide } from "../lib/diff.ts";
  import { formatMarkdown } from "../lib/format.ts";
  import { applyEdits, type TextEdit, type TextRange } from "../lib/edits.ts";
  import { createBlockEditor } from "./blockEditing.ts";
  import { replaceSection, sectionAt } from "../lib/sections.ts";
  import { parseDocument, setField, setType } from "../lib/document.ts";
  import { htmlTemplateOf, type HtmlTemplateId } from "../lib/htmlTemplates.ts";
  import DifferentNameDialog from "./DifferentNameDialog.svelte";
  import HtmlTemplateDialog from "./HtmlTemplateDialog.svelte";
  import SkillsDialog from "./SkillsDialog.svelte";
  import { type Skill, touchesSkills } from "../lib/skills.ts";
  import HtmlView from "./HtmlView.svelte";
  import DocumentMeta from "./DocumentMeta.svelte";
  import { decorateCollapsible } from "./collapsible.ts";
  import { drawDiagrams } from "./mermaid.ts";
  import Annotations from "./Annotations.svelte";
  import { addAnnotation, ANNOTATIONS_FILE, editAnnotation, removeAnnotation, replyToAnnotation, setAnnotationStatus, type MarkerState, NEXT_MARKER, readAnnotations } from "../lib/annotations.ts";
  import { loadImages } from "../lib/images.ts";
  import { pastedLink, cleanFileName, freeName, imageExtension, isImage, splitName, timestampName } from "../lib/pasted.ts";
  import { currentLocale, t, tn, type MessageKey } from "../lib/i18n.ts";
  import { hasVersions, previewOf, type FilePreview } from "../lib/otherFiles.ts";
  import { Conflict, documentFile, FOLDER_MANIFEST, isInsideReserved, isReservedFolder, NotFound, Refused, refusalOf, type Deletion, type DocumentText, type Project, type RefusalReason, type TreeDocument, type TreeEntry, type TreeFolder, type TreeVisibility } from "../lib/project.ts";
  import { entryMapper } from "../lib/links.ts";
  import { compileLabelFilter, NO_LABEL_FILTER, type LabelFilter } from "../lib/labels.ts";
  import { DEFAULT_CHECK_SECONDS, DEFAULT_SETTINGS, readSettings, setCheckInterval, setExcluded, setShownExtensions, setSoftBreaks, setMarkerSuggestions, setTablePalette, SETTINGS_FILE, type ProjectSettings } from "../lib/projectSettings.ts";
  import { createProjects, DEFAULT_READER, DEFAULT_READING, FolderRefused, MAX_FAVORITES, SIDEBAR_WIDTH, TOC_WIDTH, type DisplayPreferences, type Favorite, type GrantState, type ListedProject, type ProjectInfo, pathOnDisk, projectLabel, type ReadingPreferences, type ReconnectResult, type SyncEntry } from "../lib/projects.ts";
  import { tablePaletteCss, type TablePalette } from "../lib/tablePalette.ts";
  import ProjectSettingsPanel from "./ProjectSettings.svelte";
  import Versions from "./Versions.svelte";
  import { openHistory } from "../lib/history.ts";
  import { syncStateOf, type SyncState } from "../lib/sync.ts";
  import { DEFAULT_PERIOD } from "../lib/period.ts";
  import ProjectSwitcher from "./ProjectSwitcher.svelte";
  import { createLiveSearch, documentsIn, filterTree, searchProject, titleResults, type SearchResult } from "../lib/search.ts";
  import { renderDocument, renderDocumentTree, locateClick, kanbanBlockOf } from "../lib/render.ts";
  import { createTableTicks } from "./tableTicks.ts";
  import { insertMarker, removeMarker, toggleCheck, usedMarkerTexts } from "../lib/markerWrites.ts";
  import { type CardPlace, type ColumnEdit, type ColumnsFailure, createCard, InvalidColumns, loadBoard, moveCard, type Column, type Removal, saveColumns, TakenColumn } from "../lib/board.ts";
  import { columnFolder, type CardTexts } from "../lib/kanban.ts";
  import EditColumns from "./EditColumns.svelte";
  import Board from "./Board.svelte";
  import ArticleTools from "./ArticleTools.svelte";
  import TagMarkers from "./TagMarkers.svelte";
  import { applyLineLabels } from "./lines.ts";
  import { syncScroll } from "./scrollSync.ts";
  import Editor from "./Editor.svelte";
  import Snippets from "./Snippets.svelte";
  import { saveSnippet, type SnippetBlock, type SnippetChange } from "../lib/snippetBlocks.ts";
  import { isBlock, snippetTexts, type SnippetFailure } from "./snippetDialog.ts";
  import { detectSnippet, documentHeadings, parseSnippet, type SnippetData } from "../lib/snippets.ts";
  import Favorites from "./Favorites.svelte";
  import TemplatesMenu from "./TemplatesMenu.svelte";
  import TemplateLibraryScreen from "./TemplateLibrary.svelte";
  import { openTemplates, TEMPLATES_FOLDER, type TemplateEntry, type TemplateFolder, type TemplateLibrary } from "../lib/templates.ts";
  import Header from "./Header.svelte";
  import ReadAloud from "./ReadAloud.svelte";
  import { readingLanguage } from "../lib/readingScript.ts";
  import ResizeHandle from "./ResizeHandle.svelte";
  import Toc, { type Heading } from "./Toc.svelte";
  import Tree, { type Dragging, type DropPosition } from "./Tree.svelte";

  let { host }: { host: ConnectedModule } = $props();

  /** The browser tests set a shorter default check before the page loads, so a test waiting for a check does not wait 5
   * seconds; a Project's own `checkIntervalSeconds` other than the default still applies. */
  const QUICK_CHECK_MS = (globalThis as { livingDocumentationCheckMs?: number }).livingDocumentationCheckMs;
  /** How often the Project is checked for changes made outside (by an agent, on disk), from its setting; null: never. */
  const checkMs = (seconds: number): number | null =>
    seconds === 0 ? null : seconds === DEFAULT_CHECK_SECONDS && QUICK_CHECK_MS !== undefined ? QUICK_CHECK_MS : seconds * 1000;
  const AUTOSAVE_MS = 1000;
  const projects = $derived(createProjects(host));

  let loaded = $state(false);
  let active = $state<ListedProject | null>(null);
  /** Every Project, for the switcher: read again when its menu opens. */
  let allProjects = $state.raw<ListedProject[]>([]);
  let project: Project | null = null;
  let templates = $state.raw<TemplateLibrary | null>(null);
  /** The template library screen is open (a View state, never an address), on this template (none: its first). */
  let libraryOpen = $state<{ selected: string | null } | null>(null);
  let libraryScreen = $state<TemplateLibraryScreen>();
  /** Changes when an agent changed something under `.templates/`: the open library screen reads it again. */
  let templatesChanged = $state(0);
  let tree = $state.raw<TreeEntry[]>([]);
  let path = $state<string | null>(null);
  let current = $state.raw<DocumentText | null>(null);
  /** The path `current` was read at: while another Document is read, `path` is already the new one and `current` the old text. */
  let currentPath = $state<string | null>(null);
  let error = $state<string | null>(null);
  /** The raw text of the failure behind `error`, shown only as a detail. */
  let detail = $state<string | null>(null);
  /** The Documents left through links, oldest first; the Tree clears it. `html`: the HTML view of that Document was open, so Back returns to it. */
  let trail = $state.raw<{ path: string; title: string; html: boolean }[]>([]);
  let article = $state<HTMLElement>();
  /** Read aloud: the voice kept per language and the speed (the Module's storage). */
  let readingPrefs = $state<ReadingPreferences>(DEFAULT_READING);
  /** The sticky header's height: the table of contents and scrolled-to headings sit below it. */
  let headerHeight = $state(0);
  /** The failure toast is red; a confirmation (`tone` "success") is not, and goes away by itself. */
  let tone = $state<"failure" | "success">("failure");
  let confirmation: ReturnType<typeof setTimeout> | undefined;
  /** The User's display preferences (Lines, White background, table of contents), kept in the Module's storage. */
  let display = $state<DisplayPreferences>({ lines: false, whiteBackground: false, showHidden: false, treeLabels: "name", toc: { open: false, width: TOC_WIDTH.default }, sidebar: { width: SIDEBAR_WIDTH.default }, reader: { ...DEFAULT_READER } });
  /** The annotation Marker: Normal shows the annotations, Active also creates them, Hidden shows none. Normal and Hidden are kept. */
  let marker = $state<MarkerState>("normal");
  /** Changes when the open Document or the annotations file changed on disk: the annotations are read again. */
  let annotationsChanged = $state(0);
  let headings = $state.raw<Heading[]>([]);
  /** The Project's favorites in the User's order (personal, ADR 0007), with the Documents' current titles. */
  let favorites = $state.raw<Favorite[]>([]);
  /** The Project's own settings (shared in its .living-doc.json), read when it is opened and when an agent changes the file. */
  let settings = $state<ProjectSettings>(DEFAULT_SETTINGS);
  let settingEdits = 0;
  let favoritesSaving: Promise<void> = Promise.resolve();
  /** The Project's label filter (kept per Project): only the Tree's display uses it. */
  let labelFilter = $state<LabelFilter>({ ...NO_LABEL_FILTER });
  /** The AI skills of the Active Project (none when it has none, or they could not be read) and whether their popup is open. */
  let skills = $state<Skill[]>([]);
  let skillsOpen = $state(false);
  let labelFilterSaving: Promise<void> = Promise.resolve();
  let treeNav = $state<HTMLElement>();
  /** The search field's text, and what it found: null when the field is blank (the whole Tree shows). */
  let query = $state("");
  let searchResults = $state.raw<SearchResult[] | null>(null);
  const liveSearch = createLiveSearch({
    titles: (text) => titleResults(tree, text),
    fullText: (text) => searchProject(project!, tree, text),
    onresults: (results) => (searchResults = results),
    onfailure: (reason) => report(t("searchFailed"), reason),
  });
  onDestroy(() => liveSearch.dispose());
  // The Tree reloaded (agent edits, Show hidden items, a rename…) during a search: search it again.
  $effect(() => {
    void tree;
    untrack(() => liveSearch.refresh());
  });
  /** What the Tree shows: the whole Tree, or only the search results and the Folders leading to them. */
  const shownTree = $derived(searchResults ? filterTree(tree, new Set(searchResults.map((result) => result.path))) : tree);
  const excerpts = $derived(new Map((searchResults ?? []).filter((result) => result.excerpt !== "").map((result) => [result.path, result.excerpt])));
  const compiledFilter = $derived(compileLabelFilter(labelFilter));
  /** What a Tree row shows: a Document's file name or title as chosen, a Folder's name, then the filter. */
  const treeLabel = (entry: TreeFolder | TreeDocument) => {
    const base = entry.kind === "document" && display.treeLabels === "title" ? entry.title : entry.name;
    return compiledFilter.ok ? compiledFilter.apply(base) : base;
  };

  /** Applies a valid filter at once, then keeps it for the Project (one write after the other). */
  function setLabelFilter(next: LabelFilter) {
    labelFilter = next;
    const asked = active!;
    const turn = labelFilterSaving.then(() => projects.setLabelFilter(asked, next));
    labelFilterSaving = turn.then(() => undefined, () => undefined);
    turn.catch((reason) => report(t("labelFilterFailed"), reason));
  }
  let favoriteEdits = 0;
  const starred = $derived(path !== null && favorites.some((each) => each.path === path));

  type Session = { kind: "document" } | { kind: "section"; range: TextRange };
  let session = $state.raw<Session | null>(null);
  const editing = $derived(session?.kind === "document");
  /** The file's text when Edit was clicked, for Revert. */
  let original = "";
  let draft = $state("");
  let saving = $state(false);
  let autosave: Autosave | null = null;
  /** What is on disk when an agent changed the Document during an edit; null: deleted. */
  let conflict = $state.raw<{ theirs: DocumentText | null } | null>(null);
  let comparing = $state(false);
  let checking: ReturnType<typeof setInterval> | undefined;
  /** The open Project is watched for changes made outside: set once it is open, so a settings change reschedules the check. */
  let watching = false;
  /** The check running, which a timer tick, a return to the View or Refresh waits for rather than start another. */
  let checkRunning: Promise<void> | null = null;
  let refreshing = $state(false);
  let stopParams: (() => void) | undefined;

  const model = $derived(current && path ? parseDocument(current.text, path) : null);
  /** A Folder manifest is read, never edited or deleted (docs/spec/documents-reading-and-editing.md, rule 14). */
  const readOnly = $derived(path !== null && path.split("/").pop() === FOLDER_MANIFEST);
  /** What the article is rendered with; the click locator of the Tag markers must build the same tree. */
  const renderLabels = $derived({
    footnotes: t("footnotes"),
    footnoteBack: t("footnoteBack"),
    compareSource: t("compareSource"),
    compareRender: t("compareRender"),
  });
  const renderOptions = $derived({ frontmatter: readOnly, softBreaks: settings.softBreaks, board: boardBlock !== null, sourceTargets: true });
  const renderedHtml = $derived(model ? renderDocument(model, path!, renderLabels, renderOptions) : "");
  // What the article shows, and the text it was drawn from. It is not drawn again while an edit in place is open: an
  // agent's change waits for the edit to close, and the edit is applied to the text it was made on.
  // Derived, not written by an effect: a write inside an effect lets the effects that read `html` (Images, folding)
  // run on the article before `{@html}` has drawn it again, when closing the edit is the only change.
  let editOpen = $state(false);
  /** What the article showed when the edit in place opened; null while none is open. */
  let frozen = $state.raw<{ html: string; base: DocumentText | null } | null>(null);
  const html = $derived(frozen ? frozen.html : renderedHtml);
  const drawnBase = $derived(frozen ? frozen.base : (current ?? null));
  /** The Kanban block that makes the open Document a board (the same rule as its rendering); null: a plain Document. */
  const boardBlock = $derived(model && !readOnly ? kanbanBlockOf(model) : null);
  /** The board of the open Document: its columns and cards; null until loaded. */
  let board = $state.raw<{ path: string; columns: Column[] } | null>(null);
  /**
   * Changes with the open board and its Kanban block only, not with every reading of the Document. None while another
   * Document is read: the block is still the old text's, and its column folders would be created beside the new path.
   */
  const boardKey = $derived(boardBlock && path && currentPath === path ? JSON.stringify([path, boardBlock]) : null);
  let boardLoads = 0;
  $effect(() => {
    void boardKey;
    untrack(() => void refreshBoard(true));
  });

  /** Loads the board of the open Document: its missing column folders are created, then the Tree shows them. */
  async function refreshBoard(withTree: boolean) {
    // While Edit columns saves, the text read is still the old one: its removed columns would be created again. The save
    // refreshes the board when it is done.
    if (editingColumns?.saving) return;
    const block = boardBlock;
    const at = path;
    const mine = ++boardLoads;
    if (!project || !block || !at || currentPath !== at) {
      board = null;
      return;
    }
    if (board?.path !== at) board = null;
    try {
      const columns = await loadBoard(project, at, block);
      if (mine !== boardLoads || path !== at) return;
      board = { path: at, columns };
      if (withTree) tree = await loadTree();
    } catch (reason) {
      if (mine === boardLoads && path === at) report(t("boardLoadFailed"), reason);
    }
  }

  const boardFailure = (column: Column) =>
    column.failure instanceof Refused
      ? `${t("boardColumnFailed", { column: column.label })} ${refusalMessage(column.failure.reason)}`
      : `${t("boardColumnFailed", { column: column.label })} ${t("detail", { reason: column.failure instanceof Error ? column.failure.message : String(column.failure) })}`;

  // Edit columns: the dialog over the open board.
  let editingColumns = $state<{ saving: boolean; failure: string | null } | null>(null);

  /** The reason a column-folder step failed, as a message naming its path. */
  const columnsFailureMessage = (each: ColumnsFailure) =>
    `${t(each.step === "rename" ? "columnsRenameFailed" : each.step === "move" ? "columnsMoveFailed" : "columnsRemoveFolderFailed", { path: each.path })} ${each.reason instanceof Refused ? refusalMessage(each.reason.reason, true) : each.reason instanceof Error ? t("detail", { reason: each.reason.message }) : ""}`.trim();

  async function saveBoardColumns(rows: ColumnEdit[], removals: Record<string, Removal>) {
    const shown = board;
    const base = current;
    const at = path;
    const asking = editingColumns;
    if (!shown || !base || !at || !project || !asking || asking.saving) return;
    asking.saving = true;
    asking.failure = null;
    if (!(await beforeChange())) {
      editingColumns = null;
      return;
    }
    let result: Awaited<ReturnType<typeof saveColumns>>;
    try {
      result = await saveColumns(project, at, base, shown.columns, rows, removals);
    } catch (reason) {
      asking.saving = false;
      if (reason instanceof TakenColumn) {
        asking.failure = t("columnsTaken", { name: `“${reason.label}”`, folder: columnFolder(reason.label) });
      } else if (reason instanceof Conflict) {
        editingColumns = null;
        report(t("columnsChanged"));
        current = reason.theirs ?? (await project.read(at).catch(() => current));
        await refreshBoard(true);
      } else if (reason instanceof InvalidColumns) {
        asking.failure = t("columnsSaveFailed");
      } else asking.failure = `${t("columnsSaveFailed")} ${failureText(reason, true)}`;
      return;
    }
    editingColumns = null;
    await afterChange(at, at, false);
    await refreshBoard(false);
    if (result.failures.length > 0) report(result.failures.map(columnsFailureMessage).join(" "));
  }

  /** The library's folders and templates, for the New card forms of the board. */
  let cardTemplates = $state.raw<TemplateFolder[]>([]);
  async function readCardTemplates() {
    try {
      cardTemplates = (await templates?.list()) ?? [];
    } catch (reason) {
      report(t("templatesReadFailed"), reason);
    }
  }

  /** A new card in a column: its file with a skeleton or a template, last in the column; resolves with the reason it was refused, null when created. */
  async function createBoardCard(column: Column, name: string, template: string | null): Promise<string | null> {
    if (!project || !templates || !(await beforeChange())) return t("cardCreateFailed");
    const texts: CardTexts = { description: t("cardDescription"), contentHeading: t("cardContentHeading"), content: t("cardContent") };
    const shown = board?.columns.find((each) => each.folder === column.folder) ?? column;
    try {
      await createCard(project, templates, shown, name, texts, template, new Date());
    } catch (reason) {
      if (reason instanceof NotFound) return t("templateNotFound");
      return `${t("cardCreateFailed")} ${failureText(reason, false)}`;
    }
    tree = await loadTree().catch(() => tree);
    await refreshBoard(false);
    return null;
  }

  /** A card dropped in a column: its file moves there, before or after another card or at the end. */
  async function moveBoardCard(card: { path: string; name: string }, column: Column, place?: CardPlace) {
    const shown = board;
    if (!shown || !project || !(await beforeChange())) return;
    let to: string;
    try {
      to = await moveCard(project, shown.columns, card.path, column.folder, place);
    } catch (reason) {
      if (reason instanceof Refused && reason.reason === "taken") report(t("boardMoveTaken", { name: card.name, column: column.label }));
      else reportFailure(t("boardMoveFailed", { name: card.name }), reason);
      return;
    }
    if (to !== card.path) await afterChange(card.path, to, false);
    await refreshBoard(false);
  }
  /** The live preview of the section being edited, rendered as a Document of its own; its links do nothing. */
  const previewHtml = $derived(
    session?.kind === "section" && path
      ? renderDocument(parseDocument(draft, path), path, {
          footnotes: t("footnotes"),
          footnoteBack: t("footnoteBack"),
          compareSource: t("compareSource"),
          compareRender: t("compareRender"),
        }, { softBreaks: settings.softBreaks })
      : "",
  );
  const hasHeading = $derived(model ? /^ {0,3}# /m.test(model.body) : false);

  /** The HTML view is open on the Document (a View state, never an address), and the template dialog with its saving state. */
  let htmlOpen = $state(false);
  let htmlView = $state<ReturnType<typeof HtmlView>>();
  let choosing = $state<{ saving: boolean; failure: string | null } | null>(null);
  const templateOf = $derived(model ? htmlTemplateOf(model.htmlTemplate) : null);

  /** Opens the template dialog, nothing saving and no failure yet. */
  function openChooser() {
    choosing = { saving: false, failure: null };
  }

  /** Writes `html_template` (only that line, version-checked); the dialog stays open on a conflict or a failure. */
  async function chooseTemplate(id: HtmlTemplateId) {
    if (!current || !path || !project || !choosing || choosing.saving) return;
    if (templateOf?.id === id) return void (choosing = null);
    const edit = setField(current.text, "html_template", id);
    if (!edit) {
      choosing = null;
      htmlOpen = false;
      report(t("htmlFixFrontmatter"));
      startEditing();
      return;
    }
    const asked = path;
    const text = applyEdits(current.text, [edit]);
    choosing = { saving: true, failure: null };
    try {
      const version = await project.save(asked, text, current.version);
      if (path === asked) current = { text, version };
      choosing = null;
    } catch (reason) {
      if (reason instanceof Conflict) {
        if (reason.theirs && path === asked) current = reason.theirs;
        choosing = { saving: false, failure: t("htmlChangedOnDisk") };
      } else choosing = { saving: false, failure: t("htmlSaveFailed", { reason: reason instanceof Error ? reason.message : String(reason) }) };
    }
  }

  /** When the open Document's file was last modified; refetched when the path or its version changes (an own save, an agent edit). */
  let modifiedAt = $state<number | null>(null);
  $effect(() => {
    const asked = path;
    void current?.version;
    const open = project;
    if (!asked || !open) {
      modifiedAt = null;
      return;
    }
    void open.modified(asked).then(
      (at) => {
        if (path === asked) modifiedAt = at;
      },
      () => {
        if (path === asked) modifiedAt = null;
      },
    );
  });

  /** Writes the Type (only that line, version-checked); an empty value clears it. */
  async function saveType(value: string) {
    if (!current || !path || !project) return;
    const edit = setType(current.text, value);
    if (!edit) {
      report(t("htmlFixFrontmatter"));
      startEditing();
      return;
    }
    const text = applyEdits(current.text, [edit]);
    if (text === current.text) return;
    const asked = path;
    try {
      const version = await project.save(asked, text, current.version);
      if (path === asked) current = { text, version };
    } catch (reason) {
      if (reason instanceof Conflict) {
        if (reason.theirs && path === asked) current = reason.theirs;
        report(t("typeChangedOnDisk"));
      } else report(t("typeSaveFailed", { reason: reason instanceof Error ? reason.message : String(reason) }));
    }
  }

  /** Writes `language: <code>` in place, version-checked; resolves to a translated failure, or null when written (docs/spec/read-aloud.md, rules 4–5). */
  async function saveLanguage(code: string): Promise<string | null> {
    if (!current || !path || !project) return t("failed");
    const edit = setField(current.text, "language", code);
    if (!edit) return t("htmlFixFrontmatter");
    const asked = path;
    const text = applyEdits(current.text, [edit]);
    try {
      const version = await project.save(asked, text, current.version);
      if (path === asked) current = { text, version };
      return null;
    } catch (reason) {
      if (reason instanceof Conflict) {
        if (reason.theirs && path === asked) current = reason.theirs;
        return t("readingLanguageChanged");
      }
      return t("readingLanguageFailed", { reason: reason instanceof Error ? reason.message : String(reason) });
    }
  }

  /** Shows `message`, the raw reason, if any, only as a detail (docs/spec/cross-cutting.md, Failures). */
  function report(message: string, reason?: unknown) {
    clearTimeout(confirmation);
    tone = "failure";
    error = message;
    detail = reason === undefined ? null : t("detail", { reason: reason instanceof Error ? reason.message : String(reason) });
  }

  function dismiss() {
    clearTimeout(confirmation);
    error = null;
    detail = null;
  }

  /** A short confirmation in the toast, gone after a moment. */
  function notify(message: string) {
    clearTimeout(confirmation);
    tone = "success";
    error = message;
    detail = null;
    confirmation = setTimeout(dismiss, 2000);
  }

  /** Copies `text`: the open Document's path in the Project, or an entry's path on disk. */
  async function copyPath(text: string) {
    menu = null;
    try {
      await navigator.clipboard.writeText(text);
      notify(t("pathCopied"));
    } catch (reason) {
      report(t("pathCopyFailed"), reason);
    }
  }

  /**
   * Widths not yet kept: the pointer or the keys change them at once, the write comes after, and a later write may land
   * before an earlier one is answered. Null when nothing is pending, and the kept width shows.
   */
  let pendingSidebar = $state<number | null>(null);
  let pendingToc = $state<number | null>(null);
  /** The sidebar's width while its handle is dragged, before it is written. */
  let draggedWidth = $state<number | null>(null);
  /** The active Project's sidebar width, null until it is read (the last width chosen shows meanwhile). */
  let projectSidebar = $state<number | null>(null);
  const sidebarWidth = $derived(draggedWidth ?? pendingSidebar ?? projectSidebar ?? display.sidebar.width);
  const tocWidth = $derived(pendingToc ?? display.toc.width);

  /**
   * The widths asked so far: only the last write clears the pending width. Comparing widths would not do: 272, 288, 272
   * cleared it when the first 272 was kept, and 288 showed until the last write landed.
   */
  let sidebarWrites = 0;
  let tocWrites = 0;

  /** Keeps the width for the Project it was chosen in, and as the width of a Project that has none of its own. */
  async function keepSidebar(width: number) {
    const write = ++sidebarWrites;
    const asked = active!;
    pendingSidebar = width;
    writing = writing.then(async () => {
      try {
        const kept = await projects.setSidebarWidth(asked, width);
        display = { ...display, sidebar: { width: kept } };
        if (active === asked) projectSidebar = kept;
      } catch (reason) {
        fail(reason);
      }
    });
    await writing;
    if (write === sidebarWrites) pendingSidebar = null;
  }

  async function keepToc(width: number) {
    const write = ++tocWrites;
    pendingToc = width;
    await setDisplay({ toc: { width } });
    if (write === tocWrites) pendingToc = null;
  }

  /** Writes follow one another, so that key presses in a row are kept in order. */
  let writing: Promise<void> = Promise.resolve();

  function setDisplay(changes: Parameters<typeof projects.setPreferences>[0]) {
    writing = writing.then(async () => {
      try {
        display = await projects.setPreferences(changes);
      } catch (reason) {
        fail(reason);
      }
    });
    return writing;
  }

  /** Voice and speed writes follow one another: each reads the kept choices and writes them back whole. */
  let readingWrites: Promise<void> = Promise.resolve();
  function keepReading(write: () => Promise<ReadingPreferences>) {
    readingWrites = readingWrites.then(async () => {
      try {
        readingPrefs = await write();
      } catch (reason) {
        report(t("readingSettingsFailed"), reason);
      }
    });
  }
  const keepReadingVoice = (language: string, voice: string | null) => keepReading(() => projects.setReadingVoice(language, voice));
  const keepReadingRate = (rate: number) => keepReading(() => projects.setReadingRate(rate));

  /** Normal → Active → Hidden → Normal; only Normal and Hidden are remembered (docs/spec/annotations.md rule 5). */
  function cycleMarker() {
    marker = NEXT_MARKER[marker];
    if (marker !== "active") void setDisplay({ markerHidden: marker === "hidden" });
  }

  /** Scrolls to a heading of the table of contents, opening the folded sections around it first. */
  function goToHeading(id: string) {
    const target = article?.querySelector(`#${CSS.escape(id)}`);
    for (let each = target?.closest("details"); each; each = each.parentElement?.closest("details")) each.open = true;
    target?.scrollIntoView();
  }

  const fail = (reason: unknown) => report(t("failed"), reason);

  /**
   * The Document the View is opened on, from the Host's params (`project`, `doc`), as from the Widget. The View is an
   * about:srcdoc page in the Host: it has no address of its own, so navigation never goes through the URL.
   */
  function route(params: Record<string, string> | undefined): { project: string; path: string | null } | null {
    return params?.project ? { project: params.project, path: params.doc ?? null } : null;
  }

  async function start() {
    display = await projects.preferences();
    readingPrefs = await projects.readingPreferences();
    marker = display.markerHidden ? "hidden" : "normal";
    const list = await projects.list();
    const wanted = route(host.context.params);
    const activeId = (await projects.active())?.id;
    // A deep link opens its Project; else the Active Project.
    allProjects = list;
    active = list.find((each) => each.id === wanted?.project) ?? list.find((each) => each.id === activeId) ?? null;
    if (active && active.id !== activeId) await projects.setActive(active);
    loaded = true;
    void loadRepository();
    if (active?.state === "available") await openActive(wanted?.path ?? null);
  }

  /** The favorites read again: after a rename, move, delete or agent edit, and when the menu opens. */
  async function loadFavorites() {
    if (!active) return;
    const asked = active;
    const edits = favoriteEdits;
    try {
      const latest = await projects.favorites(asked);
      // A list read before the User's last change would put it back.
      if (active === asked && edits === favoriteEdits) favorites = latest;
    } catch (reason) {
      fail(reason);
    }
  }

  /** The Project's settings read again: when it is opened, and when an agent or a teammate changed the file. */
  async function loadSettings() {
    if (!project) return;
    const asked = project;
    const edits = settingEdits;
    try {
      const latest = await readSettings(asked);
      // A read made before the User's last change would put the old value back.
      if (project === asked && edits === settingEdits) await useSettings(latest);
    } catch (reason) {
      fail(reason);
    }
  }

  /** Takes `next` as the Project's settings; when what the Tree shows changed, the Tree reloads (and the panel of a file it no longer holds goes). */
  async function useSettings(next: ProjectSettings) {
    const asked = project!;
    const changed = JSON.stringify(next.visibility) !== JSON.stringify(settings.visibility);
    const interval = next.checkIntervalSeconds !== settings.checkIntervalSeconds;
    settings = next;
    if (interval) scheduleChecks();
    asked.setVisibility(next.visibility);
    if (!changed) return;
    const latest = await asked.tree({ hidden: display.showHidden });
    if (project !== asked) return;
    tree = latest;
    closeFileIfGone();
  }

  /** Whether the Tree holds the other file `path`. */
  const treeHolds = (entries: TreeEntry[], file: string): boolean =>
    entries.some((entry) => entry.path === file || (entry.kind === "folder" && treeHolds(entry.children, file)));

  /** The panel of an other file goes when the Tree no longer shows that file. */
  function closeFileIfGone() {
    if (openFile && !treeHolds(tree, openFile.path)) closeFile();
  }

  /** Shows a Tree list change at once, then keeps it in the Project's file; if it cannot be kept, the previous list comes back with a message. */
  const changeVisibility = (next: TreeVisibility, write: (project: Project) => Promise<void>) => changeShared({ visibility: next }, write);

  /** Shows a shared setting's new value at once, then keeps it in the Project's file; if it cannot be kept, the disk's value comes back with a message. */
  async function changeShared(next: Partial<ProjectSettings>, write: (project: Project) => Promise<void>) {
    if (!project) return;
    const asked = project;
    const previous = settings;
    const edit = ++settingEdits;
    try {
      await useSettings({ ...settings, ...next });
      await write(asked);
    } catch (reason) {
      if (project !== asked) return;
      if (edit === settingEdits) await useSettings(previous).catch(fail);
      if (reason instanceof Refused) report(refusalMessage(reason.reason));
      else if (reason instanceof Conflict) {
        report(t("settingsConflict"));
        settingEdits++;
        void loadSettings();
      } else fail(reason);
    }
  }

  const changeSoftBreaks = (on: boolean) => changeShared({ softBreaks: on }, (asked) => setSoftBreaks(asked, on));

  /** Saves a restore of the Versions dialog at the version it was made from; a Conflict goes back to the dialog. */
  async function writeRestore(asked: string, text: string, version: string): Promise<DocumentText> {
    try {
      const saved = { text, version: await project!.save(asked, text, version) };
      if (path === asked) current = saved;
      return saved;
    } catch (reason) {
      // The reading view behind shows what is on disk too.
      if (reason instanceof Conflict && reason.theirs && path === asked) current = reason.theirs;
      throw reason;
    }
  }

  /** Writes a Tag marker edit to the open Document; the View then shows the text it saved. */
  async function writeMarker(message: string, write: (project: Project, file: string) => Promise<DocumentText>): Promise<boolean> {
    if (!project || !path) return false;
    const asked = path;
    try {
      const saved = await write(project, asked);
      if (path === asked) current = saved;
      return true;
    } catch (reason) {
      if (reason instanceof Refused) report(refusalMessage(reason.reason));
      else report(message, reason);
      return false;
    }
  }

  /** Shows the marker suggestions at once, then keeps them; if they cannot be kept, the disk's come back with a message. */
  const changeMarkerSuggestions = (texts: string[]) => changeShared({ markerSuggestions: texts }, (asked) => setMarkerSuggestions(asked, texts));

  /** Shows the table colours at once, then keeps them; if they cannot be kept, the disk's come back with a message. */
  const changeTablePalette = (next: TablePalette) => changeShared({ tablePalette: next }, (asked) => setTablePalette(asked, next));
  const changeCheckInterval = (seconds: number) => changeShared({ checkIntervalSeconds: seconds }, (asked) => setCheckInterval(asked, seconds));

  // The Project's table colours reach the reading view and the snippet dialog's grid (both inside `.document`) through
  // one style element of the page; it goes when the palette is empty, and so when the Project changes to one without.
  $effect(() => {
    const css = tablePaletteCss(settings.tablePalette, "document");
    let element = document.head.querySelector<HTMLStyleElement>("style[data-ld-table-palette]");
    if (!css) {
      element?.remove();
      return;
    }
    if (!element) {
      element = document.createElement("style");
      element.dataset.ldTablePalette = "";
      document.head.append(element);
    }
    element.textContent = css;
  });

  /** Shows `next` at once, then keeps it; if it cannot be kept, the previous list comes back with a message. */
  async function saveFavorites(next: Favorite[]) {
    const previous = favorites;
    favorites = next;
    const edit = ++favoriteEdits;
    const project = active!;
    // One save after the other, so that a quick series (Alt + ↓ twice) is kept in the order it was made.
    const turn = favoritesSaving.then(() => projects.setFavorites(project, next.map(({ path, title }) => ({ path, title }))));
    favoritesSaving = turn.then(() => undefined, () => undefined);
    try {
      await turn;
    } catch (reason) {
      // A later change, already shown, carries this one on: putting this list back would hide it.
      if (edit === favoriteEdits) favorites = previous;
      report(t("favoritesFailed"), reason);
    }
  }

  function toggleFavorite() {
    if (path === null || !model) return;
    if (starred) return void saveFavorites(favorites.filter((each) => each.path !== path));
    if (favorites.length >= MAX_FAVORITES) return report(t("favoritesFull", { max: MAX_FAVORITES }));
    void saveFavorites([...favorites, { path, title: model.title, missing: false }]);
  }

  function moveFavorite(from: number, to: number) {
    const next = [...favorites];
    next.splice(to, 0, ...next.splice(from, 1));
    void saveFavorites(next);
  }

  /** The Tree as the display preferences want it: with the hidden items when Show hidden items is on. */
  const loadTree = () => project!.tree({ hidden: display.showHidden });

  /** Reads the AI skills of the Project asked for; a result that comes back after another Project became active is dropped, a failure shows no tag. */
  async function loadSkills() {
    const asked = project;
    const found = await asked!.skills().catch(() => [] as Skill[]);
    if (project === asked) skills = found;
  }

  async function openActive(wantedPath: string | null) {
    project = projects.open(active!);
    skills = [];
    skillsOpen = false;
    void loadSkills();
    templates = openTemplates(project);
    labelFilter = { ...NO_LABEL_FILTER };
    const asked = active;
    // A width pending for the Project left no longer shows.
    sidebarWrites++;
    pendingSidebar = null;
    projectSidebar = null;
    void projects.sidebarWidth(active!).then((kept) => {
      if (active === asked) projectSidebar = kept;
    }, fail);
    void projects.labelFilter(active!).then((kept) => {
      if (active === asked) labelFilter = kept;
    }, fail);
    settings = DEFAULT_SETTINGS;
    // The settings first: the Tree shows what they say.
    await loadSettings();
    tree = await loadTree();
    // From here the User can open a Document from the Tree: the start Document does not replace it.
    const shownBefore = shows;
    await project.check();
    void loadFavorites();
    const target = wantedPath ?? (await projects.startDocument(active!));
    if (target && shows === shownBefore) await show(target);
    watching = true;
    scheduleChecks();
  }

  /** Starts the periodic check at the Project's interval, or none when it is 0 (the check on return to the View stays). */
  function scheduleChecks() {
    clearInterval(checking);
    checking = undefined;
    const ms = checkMs(settings.checkIntervalSeconds);
    if (watching && ms !== null) checking = setInterval(() => void checkOutside(), ms);
  }

  /** How many times a Document was asked to open. */
  let shows = 0;
  async function show(target: string, loaded?: DocumentText) {
    shows++;
    // The text typed is saved before another Document opens; on a conflict or a failure, the open one stays.
    if (!(await leave())) return;
    libraryOpen = null;
    stopEditing();
    closeFile();
    htmlOpen = false;
    choosing = null;
    path = target;
    error = null;
    detail = null;
    try {
      const text = loaded ?? (await project!.read(target));
      // Another Document was asked for while this one was read (a click while the start Document loads): it wins.
      if (path !== target) return;
      current = text;
      currentPath = target;
      await projects.opened(active!, target);
    } catch (reason) {
      if (path !== target) return;
      current = null;
      if (reason instanceof NotFound) report(t("notFound"));
      else fail(reason);
      return;
    }
    await revealInTree(target);
  }

  /** Opens the closed Folders around the Document and scrolls its row into view in the Tree. */
  async function revealInTree(target: string) {
    const folders: string[] = [];
    for (let slash = target.indexOf("/"); slash !== -1; slash = target.indexOf("/", slash + 1)) folders.push(target.slice(0, slash));
    if (folders.some((folder) => closed.has(folder))) closed = new Set([...closed].filter((folder) => !folders.includes(folder)));
    await tick();
    treeNav?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }

  /** Opens a Document from the Tree (or the Host): a new reading, without a back trail. */
  async function openFresh(target: string) {
    if (!(await leave())) return;
    trail = [];
    await show(target);
  }

  /** Follows a link to a Document: it is read first, so a missing one leaves the open Document in place. */
  async function follow(target: string, anchor: string | null) {
    // A link to the open Document only moves within it.
    if (target === path) return htmlOpen ? htmlView?.scrollToAnchor(anchor) : scrollTo(anchor);
    // From the HTML view, the target opens in its HTML view when it has a known template.
    const fromHtml = htmlOpen;
    if (!(await leave())) return;
    let loaded: DocumentText;
    try {
      loaded = await project!.read(target);
    } catch (reason) {
      if (reason instanceof NotFound) report(t("linkMissing", { path: target }));
      else report(t("linkFailed", { path: target }), reason);
      return;
    }
    if (current && path && model) trail = [...trail, { path, title: model.title, html: fromHtml }];
    await show(target, loaded);
    if (path !== target || !current) return;
    if (fromHtml && htmlTemplateOf(parseDocument(loaded.text, target).htmlTemplate)) {
      htmlOpen = true;
      await tick();
      htmlView?.scrollToAnchor(anchor);
      return;
    }
    await tick();
    scrollTo(anchor);
  }

  async function back(index: number) {
    const entry = trail[index]!;
    trail = trail.slice(0, index);
    await show(entry.path);
    // The view mode recorded comes back with the Document (the HTML view only while the Document still has a template).
    if (entry.html && path === entry.path && model && htmlTemplateOf(model.htmlTemplate)) htmlOpen = true;
  }

  /** Scrolls to the element of the article with this id, or to the top. */
  function scrollTo(anchor: string | null) {
    const target = anchor ? article?.querySelector(`#${CSS.escape(anchor)}`) : null;
    if (target) target.scrollIntoView();
    else article?.closest("main")?.scrollTo(0, 0);
  }

  /** Links of the article carry data attributes, never an address: the View is an about:srcdoc page. */
  function activate(event: Event) {
    const box = (event.target as Element).closest<HTMLInputElement>("input[data-table-check]");
    // An open edit cancels the click on a box (the helper), and follows no link.
    if (box) return checkBox(event, box);
    if (editOpen) return;
    const link = (event.target as Element).closest<HTMLElement>("[data-doc], [data-file], [data-anchor]");
    if (!link) return;
    const { doc, file, anchor } = link.dataset;
    if (doc) void follow(doc, anchor ?? null);
    else if (file) report(t("fileUnavailable", { path: file }));
    else scrollTo(anchor!);
  }

  /** A table's check box: shown ticked at once and written to the Document; a refused or failed write unticks it again. */
  const ticks = createTableTicks();
  function checkBox(event: Event, box: HTMLInputElement) {
    const table = box.closest("table");
    const done = ticks.tick(event, box, blockActionsOn && !editOpen, (range) => tickWrite((asked, file) => toggleCheck(asked, file, current!, range)));
    if (!done) return;
    keepInPlace(table);
    // The failure is reported by writeMarker; the helper has put the box back.
    done.catch(() => {});
  }

  /** Writes a tick through writeMarker (which reports a refusal or failure); rejects when nothing was written. */
  async function tickWrite(write: (project: Project, file: string) => Promise<DocumentText>) {
    if (!(await writeMarker(t("checkFailed"), write))) throw new Error("tick not written");
  }

  /**
   * Keeps `element` at its place on screen while the Document is drawn again after a write: Images read again and
   * diagrams drawn again change the height above it. Stops after a while, or as soon as the User scrolls.
   */
  function keepInPlace(element: Element | null, top = element?.getBoundingClientRect().top ?? 0) {
    const scroller = article?.closest("main");
    if (!element || !article || !scroller) return;
    const tables = () => [...article!.querySelectorAll(element.tagName)];
    const index = tables().indexOf(element);
    const adjust = () => {
      const now = tables()[index];
      if (now) scroller.scrollTop += now.getBoundingClientRect().top - top;
    };
    const observer = new ResizeObserver(adjust);
    observer.observe(article);
    const stop = () => {
      observer.disconnect();
      for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) scroller.removeEventListener(type, stop);
    };
    for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) scroller.addEventListener(type, stop, { passive: true });
    setTimeout(stop, 3000);
  }

  function activateKey(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.target as Element).matches("[role=link]")) activate(event);
  }

  // Images are read after each render; a newer render (or leaving) releases the object URLs of this one.
  $effect(() => {
    html;
    if (!article || !project) return;
    return loadImages(article, (imagePath) => project!.readBytes(imagePath), (imagePath) => t("imageNotFound", { path: imagePath }));
  });

  // The preview of the section editor shows its Images like the reading; each is read once while the editor is open
  // (not again at every keystroke).
  let preview = $state<HTMLElement>();
  let previewPane = $state<HTMLElement>();
  // The Markdown and its preview scroll together.
  $effect(() => {
    if (!sectionEditor || !previewPane || !preview) return;
    const editor = sectionEditor;
    return syncScroll({ editor: editor.scroller(), lineTop: (offset) => editor.lineTop(offset), preview: previewPane, article: preview });
  });
  let previewImages = new Map<string, Promise<Uint8Array>>();
  $effect(() => {
    previewHtml;
    if (!preview || !project) return;
    const read = (imagePath: string) => {
      if (!previewImages.has(imagePath)) {
        // A failed read is tried again at the next render: the Image may have been added meanwhile.
        const reading = project!.readBytes(imagePath);
        reading.catch(() => previewImages.delete(imagePath));
        previewImages.set(imagePath, reading);
      }
      return previewImages.get(imagePath)!;
    };
    return loadImages(preview, read, (imagePath) => t("imageNotFound", { path: imagePath }));
  });

  // Long code blocks fold after each render; the next render (or leaving) undoes this one.
  // The code blocks unfolded in the open Document; another Document starts folded.
  let unfolded = new Set<number>();
  $effect(() => {
    path;
    unfolded = new Set();
  });
  $effect(() => {
    html;
    if (!article) return;
    return decorateCollapsible(article, { more: t("showMore"), less: t("showLess") }, unfolded);
  });

  // Diagrams are drawn after each render; they follow the theme of the Document (dark, unless the white background is on).
  let hostDark = $state(document.documentElement.dataset.mode === "dark");
  const dark = $derived(hostDark && !display.whiteBackground);
  $effect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => (hostDark = root.dataset.mode === "dark"));
    observer.observe(root, { attributes: true, attributeFilter: ["data-mode"] });
    return () => observer.disconnect();
  });
  $effect(() => {
    html;
    if (!article) return;
    return drawDiagrams(article, { dark, failed: (reason) => t("diagramFailed", { reason }) });
  });
  // The section editor's preview draws its diagrams like the reading, after each render of the draft.
  $effect(() => {
    previewHtml;
    if (!preview) return;
    return drawDiagrams(preview, { dark, failed: (reason) => t("diagramFailed", { reason }) });
  });

  // Lines: each block of the article names the lines it comes from, after each render and each change of the setting.
  $effect(() => {
    html;
    if (!article || !display.lines || !current) return;
    return applyLineLabels(article, current.text);
  });

  // The table of contents lists the headings of each render.
  $effect(() => {
    html;
    if (!article) return;
    headings = [...article.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")]
      .map((each) => ({ id: each.id, text: (each.textContent ?? "").trim(), level: Number(each.tagName.slice(1)) }))
      .filter((each) => each.id && each.text);
  });

  // The reader settings live on the root too: every Document shown (reading, preview, snippet grid, template previews)
  // takes the same size, font and spacing; the column width applies to the reading area only (document.css).
  $effect(() => {
    const root = document.documentElement;
    root.classList.add("ld-reader");
    root.dataset.readerSize = display.reader.size;
    root.dataset.readerFont = display.reader.font;
    root.dataset.readerLeading = display.reader.leading;
    root.dataset.readerWidth = display.reader.width;
  });

  // White background lives on the root, where the dark theme of the Document is switched off.
  $effect(() => {
    document.documentElement.classList.toggle("ld-white-background", display.whiteBackground);
    return () => document.documentElement.classList.remove("ld-white-background");
  });

  /** The message for a folder the Host refused, null for any other failure. */
  function refusedText(reason: unknown): string | null {
    if (!(reason instanceof FolderRefused)) return null;
    return reason.reason === "overlapping" ? (reason.project ? t("overlapNamed", { name: projectLabel(reason.project) }) : t("overlapUnnamed")) : null;
  }

  async function loadProjects() {
    try {
      allProjects = await projects.list();
    } catch (reason) {
      fail(reason);
    }
  }

  /** Forgets what the open Project showed, before another one opens (its text was saved by `leave`). */
  function resetOpen() {
    watching = false;
    clearInterval(checking);
    project = null;
    templates = null;
    libraryOpen = null;
    stopEditing();
    closeFile();
    htmlOpen = false;
    choosing = null;
    path = null;
    current = null;
    trail = [];
    tree = [];
    favorites = [];
    settings = DEFAULT_SETTINGS;
    closed = new Set();
    query = "";
    liveSearch.search("");
    error = null;
    detail = null;
    menu = null;
    creating = renaming = moving = deleting = null;
    settingsOpen = false;
  }

  /** Makes `next` the Active Project and opens it (an Unavailable one shows its screen). */
  async function openProjectAs(next: ListedProject | null) {
    resetOpen();
    active = next;
    repository = null;
    versionsOpen = false;
    if (!next) return;
    void loadRepository();
    try {
      await projects.setActive(next);
      if (next.state === "available") await openActive(null);
    } catch (reason) {
      fail(reason);
    }
  }

  /** Switches to another Project, once the open Document's text is saved. */
  async function switchTo(next: ListedProject) {
    if (active?.id === next.id) return;
    if (!(await leave())) return;
    await openProjectAs(next);
  }

  /** The Host's folder prompt opens first, straight from the click; the text typed is saved after. */
  async function connectFolder() {
    const previous = active;
    try {
      const connected = await projects.connect();
      if (!connected) return;
      if (!(await leave())) {
        // The open Document could not be saved: it stays the Active Project.
        if (previous) await projects.setActive(previous);
        void loadProjects();
        return;
      }
      await loadProjects();
      await openProjectAs({ ...connected, state: "available" });
    } catch (reason) {
      const refused = refusedText(reason);
      if (refused) report(refused);
      else fail(reason);
    }
  }

  /** The folder chosen for an `elsewhere` Project (or its repository) is not called like the one it was connected with: the User decides. */
  let confirming = $state<{ chosen: string; name: string; result: Extract<ReconnectResult, { kind: "differentName" }>; target: ListedProject; repository: boolean; running: boolean } | null>(null);

  /** Opens the Project once its folder is granted here. */
  async function openReconnected(target: ListedProject) {
    await loadProjects();
    const now = { ...target, state: "available" as const };
    if (active?.id === target.id) await openProjectAs(now);
    else await switchTo(now);
  }

  /** Asks the User to allow the Project's folder again, or to choose it when it is elsewhere, straight from the click, then opens it. */
  function reconnectProject(target: ListedProject) {
    const asked = projects.reconnect(target);
    void (async () => {
      try {
        const result = await asked;
        if (result.kind === "differentName") confirming = { chosen: result.name, name: target.name, result, target, repository: false, running: false };
        else if (result.kind === "available") await openReconnected(target);
      } catch (reason) {
        const refused = refusedText(reason);
        if (refused) report(refused);
        else fail(reason);
      }
    })();
  }

  /** The User answered the question about a folder of another name. */
  async function answerDifferentName(use: boolean) {
    const asked = confirming;
    if (!asked || asked.running) return;
    asked.running = true;
    try {
      if (use) await asked.result.keep();
      else await asked.result.drop();
      confirming = null;
      await loadProjects();
      if (!use) return;
      if (asked.repository) await loadRepository();
      else await openReconnected(asked.target);
    } catch (reason) {
      confirming = null;
      if (asked.repository) repositoryFailure = t("repositoryFailed");
      else fail(reason);
    }
  }

  let removing = $state<{ project: ListedProject; running: boolean } | null>(null);

  async function confirmRemoval() {
    const asked = removing;
    if (!asked || asked.running) return;
    asked.running = true;
    const wasActive = asked.project.id === active?.id;
    try {
      if (wasActive && !(await leave())) return void (removing = null);
      await projects.remove(asked.project);
      removing = null;
      await loadProjects();
      if (wasActive) {
        // The first Project left that can open; else one that waits for its folder; else the welcome screen.
        await openProjectAs(allProjects.find((each) => each.state === "available") ?? allProjects[0] ?? null);
      }
    } catch (reason) {
      removing = null;
      report(t("removeProjectFailed"), reason);
    }
  }

  // The Project settings panel of the Active Project.
  let settingsOpen = $state(false);
  let repository = $state<{ id: string; name: string; state: GrantState; folder: Folder; project: Folder } | null>(null);
  /** The Versions dialog is open (a View state, never an address). */
  let versionsOpen = $state(false);
  let repositoryFailure = $state<string | null>(null);
  /** What `tessello sync` did for the Active Project, null without a Repository grant (or until read). */
  let sync = $state.raw<{ state: SyncState; entry: SyncEntry | null; now: number } | null>(null);
  /** The last read of what `tessello sync` did failed. */
  let syncFailed = $state(false);

  /** Reads `syncStatus` and the Project's `sync` entry again. A failure keeps what is shown. */
  async function loadSync() {
    const asked = active;
    if (!asked || !repository) {
      sync = null;
      return;
    }
    try {
      const [status, entry] = await Promise.all([host.storage.get("syncStatus"), projects.syncEntry(asked)]);
      const now = Date.now();
      if (active?.id === asked.id && settingsOpen && repository) {
        sync = { state: syncStateOf(status, asked.id, now), entry, now };
        syncFailed = false;
      }
    } catch {
      // The block keeps what it showed, under a translated message.
      if (active?.id === asked.id) syncFailed = true;
    }
  }

  /** Looks for the Project folder in its repository without blocking the dialog, to record its path for `tessello sync`. */
  async function findProjectPath() {
    const asked = active;
    if (!asked || !repository || repository.state !== "available") return;
    try {
      if ((await projects.syncEntry(asked))?.path !== undefined) return;
      const grant = await projects.repository(asked);
      if (!grant || grant.state !== "available") return;
      const found = await (await openHistory(host.files, grant.folder, grant.project)).projectPath();
      if (found === null) return;
      await projects.foundProjectPath(asked, found);
      await loadSync();
    } catch {
      // The entry just lacks the path.
    }
  }

  async function loadRepository() {
    const asked = active;
    if (!asked) return;
    try {
      const kept = await projects.repository(asked);
      if (active?.id === asked.id) repository = kept && { id: kept.id, name: kept.name, state: kept.state, folder: kept.folder, project: kept.project };
    } catch (reason) {
      fail(reason);
      return;
    }
    await loadSync();
    void findProjectPath();
  }

  $effect(() => {
    if (!settingsOpen) return;
    const timer = setInterval(() => void loadSync(), 15_000);
    return () => clearInterval(timer);
  });

  function openSettings() {
    repository = null;
    sync = null;
    syncFailed = false;
    repositoryFailure = null;
    settingsOpen = true;
    void loadRepository();
  }

  /** The Host's folder prompt opens straight from the click. */
  function connectRepository() {
    const asked = active!;
    const prompt = projects.connectRepository(asked);
    void (async () => {
      try {
        const connected = await prompt;
        if (!connected) return;
        repositoryFailure = null;
        await loadRepository();
      } catch (reason) {
        repositoryFailure = reason instanceof FolderRefused && reason.reason === "notContaining" ? t("notContaining", { name: asked.name }) : t("repositoryFailed");
      }
    })();
  }

  /** The repository's folder is chosen again, straight from the click (it is elsewhere). */
  function reconnectRepository() {
    const asked = active!;
    const prompt = projects.reconnectRepository(asked);
    void (async () => {
      try {
        const result = await prompt;
        if (result.kind === "differentName") {
          confirming = { chosen: result.name, name: repository?.name ?? "", result, target: asked, repository: true, running: false };
        } else if (result.kind === "available") {
          repositoryFailure = null;
          await loadRepository();
        }
      } catch (reason) {
        repositoryFailure = reason instanceof FolderRefused && reason.reason === "notContaining" ? t("notContaining", { name: asked.name }) : t("repositoryFailed");
      }
    })();
  }

  async function disconnectRepository() {
    try {
      await projects.disconnectRepository(active!);
      repositoryFailure = null;
      await loadRepository();
    } catch {
      repositoryFailure = t("repositoryFailed");
    }
  }

  /** Keeps a change of the Active Project's own name or location, then shows the Project as kept. */
  async function changeProject(change: (project: ListedProject) => Promise<ProjectInfo>, failure: string) {
    const asked = active;
    if (!asked) return;
    try {
      const kept = await change(asked);
      if (active?.id === asked.id) active = { ...kept, state: asked.state };
      allProjects = allProjects.map((each) => (each.id === kept.id ? { ...kept, state: each.state } : each));
    } catch (reason) {
      report(failure, reason);
    }
  }

  /** An empty name shows the folder's name again. */
  const renameProject = (name: string) => changeProject((project) => projects.setDisplayName(project, name), t("projectNameFailed"));
  /** An empty location forgets it. */
  const locateProject = async (location: string) => {
    await changeProject((project) => projects.setLocation(project, location), t("projectLocationFailed"));
    await loadSync();
  };
  const changeVersionsPeriod = (days: number) => changeProject((project) => projects.setVersionsPeriod(project, days), t("versionsPeriodFailed"));

  const reconnect = () => reconnectProject(active!);

  /** Agent edits: the Tree updates silently; the open Document reloads, or is a conflict while edited. One check at a time. */
  function checkOutside(): Promise<void> {
    if (!project || document.hidden) return Promise.resolve();
    checkRunning ??= checkOnce().finally(() => (checkRunning = null));
    return checkRunning;
  }

  /** The Refresh button of the Tree: a check now, whatever the Project's interval. */
  async function refresh() {
    refreshing = true;
    try {
      await checkOutside();
    } finally {
      refreshing = false;
    }
  }

  async function checkOnce() {
    if (!project) return;
    const checked = path;
    try {
      const changes = await project.check();
      if (changes.tree) tree = await loadTree();
      if (changes.tree || changes.documents.some(touchesSkills)) void loadSkills();
      if (libraryOpen && (changes.tree || changes.documents.some((changed) => changed.startsWith(`${TEMPLATES_FOLDER}/`)))) templatesChanged++;
      if (boardBlock && (changes.tree || changes.documents.length > 0)) void refreshBoard(false);
      if (changes.tree || changes.documents.length > 0) void loadFavorites();
      if (changes.documents.includes(SETTINGS_FILE)) void loadSettings();
      if (changes.documents.includes(ANNOTATIONS_FILE) || (checked && changes.documents.includes(checked))) annotationsChanged++;
      // A save of ours still running shows as a change: it is not an agent's edit (theirs would fail that save instead).
      if (!checked || !changes.documents.includes(checked) || autosave?.saving) return;
      const theirs = await project.read(checked).catch(() => null);
      if (path !== checked) return;
      if (session) {
        if (theirs?.text !== composed(draft)) {
          conflict = { theirs };
          autosave?.pause();
        } else current = theirs;
      } else if (theirs) {
        current = theirs;
      }
    } catch (reason) {
      fail(reason);
    }
  }

  /** Saves what was typed before the open Document is left; false, with the reason shown, when it cannot be. */
  async function leave(): Promise<boolean> {
    if (libraryScreen && !(await libraryScreen.flush())) return false;
    if (!autosave || (await autosave.flush())) return true;
    if (conflict) report(t("conflictPending"));
    return false;
  }

  /** The full file text of the editing session for the editor's `text`. */
  function composed(text: string): string {
    if (!session || !current) return text;
    if (session.kind === "document") return text;
    return applyEdits(current.text, [replaceSection(current.text, session.range, text)]);
  }

  let mainEditor = $state<Editor>();
  let sectionEditor = $state<Editor>();
  /** The open snippets dialog of an editor (the whole Document's or the section's): where it starts, and the editor it writes into. */
  let snippets = $state<{ editor: Editor | undefined; start: { kind: "picker" } | { kind: "form"; data: SnippetData } } | null>(null);

  /** The editor of the editing session: the section dialog's, or the whole Document's. */
  const activeEditor = (): Editor | undefined => (session?.kind === "section" ? sectionEditor : mainEditor);

  /** Opens the snippets dialog on the editor's selection: straight on its form when the selection is a snippet, else the picker. */
  function openSnippets() {
    const editor = activeEditor();
    const selected = editor?.selection() ?? "";
    const kind = selected.trim() === "" ? null : detectSnippet(selected);
    snippets = { editor, start: kind ? { kind: "form", data: parseSnippet(kind, selected, snippetTexts()) } : { kind: "picker" } };
  }

  /**
   * The block action open in the reading view: the dialog (insert after a block, or edit one) and where it writes. `base` is
   * the text the blocks were located in; after a "moved" outcome it is the text on disk and `place` the change located there.
   */
  let blockDialog = $state<{
    base: DocumentText;
    place: SnippetChange;
    start: { kind: "picker" } | { kind: "form"; data: SnippetData };
    mode: "insert" | "edit";
    focusCell?: { row: number; column: number };
  } | null>(null);
  /** The confirmation of a block deletion, waiting for the User's answer. */
  let blockDeletion = $state<((yes: boolean) => void) | null>(null);
  let blockDeletionConfirmed = false;

  /** Whether the reading view offers the snippet actions: not read-only, not a Kanban board, not while editing. */
  const blockActionsOn = $derived(!readOnly && !boardBlock && !session && !!current);

  function insertBlock(base: DocumentText, after: TextRange | null) {
    blockDialog = { base, place: { kind: "insert", after, markdown: "" }, start: { kind: "picker" }, mode: "insert" };
  }

  function editBlock(base: DocumentText, block: SnippetBlock, focusCell?: { row: number; column: number }) {
    blockDeletionConfirmed = false;
    blockDialog = { base, place: { kind: "replace", block, markdown: "" }, start: { kind: "form", data: parseSnippet(block.kind, block.markdown, snippetTexts()) }, mode: "edit", focusCell };
  }

  /** Saves `change` on `base`: what the dialog shows when it did not work, null when saved. `message` tells the failure when there is no dialog. */
  async function saveBlock(base: DocumentText, change: SnippetChange): Promise<{ failure: SnippetFailure | null; reason?: unknown; base?: DocumentText; place?: SnippetChange }> {
    const asked = path!;
    try {
      const saved = await saveSnippet(project!, asked, base, change);
      if (saved.kind === "saved") {
        if (path === asked) current = { text: saved.text, version: saved.version };
        return { failure: null };
      }
      if (saved.kind === "moved") {
        if (path === asked) current = saved.base;
        return { failure: { message: t("snMoved"), copy: null, retry: true }, base: saved.base, place: saved.change };
      }
      return { failure: { message: t("snGone"), copy: saved.markdown, retry: false } };
    } catch (reason) {
      return { failure: { message: t("snSaveFailed"), copy: null, retry: true }, reason };
    }
  }

  async function submitBlock(markdown: string): Promise<SnippetFailure | null> {
    const open = blockDialog!;
    const result = await saveBlock(open.base, { ...(open.place as Exclude<SnippetChange, { kind: "delete" }>), markdown });
    if (result.base && blockDialog === open) blockDialog = { ...open, base: result.base, place: result.place! };
    return result.failure;
  }

  /** The confirmation "Delete block": true when the User confirms. */
  function answerBlockDeletion(yes: boolean) {
    const resolve = blockDeletion;
    blockDeletion = null;
    resolve?.(yes);
  }
  const askBlockDeletion = () => new Promise<boolean>((resolve) => (blockDeletion = resolve));

  async function deleteBlockInDialog(): Promise<SnippetFailure | null | "stay"> {
    const open = blockDialog!;
    if (!blockDeletionConfirmed) {
      if (!(await askBlockDeletion())) return "stay";
      blockDeletionConfirmed = true;
    }
    const result = await saveBlock(open.base, { kind: "delete", block: (open.place as Extract<SnippetChange, { kind: "replace" }>).block });
    // The dialog stays an edit of the block, wherever it was found again.
    if (result.base && result.place?.kind === "delete" && blockDialog === open) blockDialog = { ...open, base: result.base, place: { kind: "replace", block: result.place.block, markdown: "" } };
    return result.failure;
  }

  /** "Delete <kind>" of the menu: after the confirmation, a failure shows in the toast. */
  async function deleteBlockFromMenu(base: DocumentText, block: SnippetBlock) {
    if (!(await askBlockDeletion())) return;
    const result = await saveBlock(base, { kind: "delete", block });
    if (result.failure) report(result.reason === undefined ? result.failure.message : t("snDeleteFailed"), result.reason);
  }

  function startEditing() {
    open({ kind: "document" }, current!.text);
  }

  /** An edit made in the HTML page, on the text the page was drawn from: a changed file is a Conflict and nothing is written. */
  async function saveHtmlEdit(base: DocumentText, edit: TextEdit): Promise<"saved" | "conflict" | "failed"> {
    const asked = path!;
    try {
      const text = applyEdits(base.text, [edit]);
      const version = await project!.save(asked, text, base.version);
      if (path === asked) current = { text, version };
      return "saved";
    } catch (reason) {
      if (reason instanceof Conflict) return "conflict";
      report(t("saveFailed"), reason);
      return "failed";
    }
  }

  // A double-click on a block of the reading edits it in place, as in the HTML view (blockEditing.ts).
  // The edited block and where it was on screen when the edit opened: a field hides it while it is open.
  let editedBlock: { element: Element | null; top: number } = { element: null, top: 0 };
  const editor = createBlockEditor({
    containers: "article.document, .ld-card-body, .ld-column",
    theme: "view",
    softBreaks: () => settings.softBreaks,
    write: saveHtmlEdit,
    sectionAt: (text, offset) => sectionAt(text, offset),
    onsection: (range) => startSection(range),
    onstatus: (message) => {
      if (message) report(message);
    },
    onopen: (open, block) => {
      frozen = open ? { html, base: drawnBase } : null;
      editOpen = open;
      // Measured while still on screen (a field hides it); drawn again there after the save.
      if (open) editedBlock = { element: block, top: block?.getBoundingClientRect().top ?? 0 };
      else keepInPlace(editedBlock.element, editedBlock.top);
    },
  });
  function editInPlace(event: MouseEvent) {
    if (!blockActionsOn || editOpen || !drawnBase) return;
    editor.edit(event.target, drawnBase);
  }

  function startSection(range: TextRange) {
    open({ kind: "section", range }, current!.text.slice(range.from, range.to));
  }

  function open(kind: Session, text: string) {
    original = current!.text;
    previewImages = new Map();
    draft = text;
    session = kind;
    saving = false;
    autosave = createAutosave({
      saved: text,
      delay: AUTOSAVE_MS,
      save: async (full) => {
        const whole = composed(full);
        const version = await project!.save(path!, whole, current!.version);
        if (session?.kind === "section") {
          const edit = replaceSection(current!.text, session.range, full);
          session = { kind: "section", range: { from: session.range.from, to: session.range.from + edit.text.length } };
        }
        current = { text: whole, version };
      },
      onchange: () => (saving = autosave?.saving ?? false),
      onerror: (reason) => {
        if (reason instanceof Conflict) {
          conflict = { theirs: reason.theirs };
          autosave?.pause();
        } else report(t("saveFailed"), reason);
      },
    });
  }

  /** The pane of the section dialog that takes its whole width; null when both show side by side. */
  let expandedPane = $state<"editor" | "preview" | null>(null);
  const toggleExpanded = (pane: "editor" | "preview") => (expandedPane = expandedPane === pane ? null : pane);

  /** Ends the editing session without saving anything (the caller has flushed or stopped the autosave). */
  function stopEditing() {
    session = null;
    expandedPane = null;
    autosave = null;
    conflict = null;
    comparing = false;
    saving = false;
  }

  function typed(text: string) {
    draft = text;
    autosave?.typed(text);
  }

  /** Keep mine: my text overwrites what is on disk. */
  async function keepMine() {
    const theirs = conflict?.theirs;
    if (!theirs || !autosave) return;
    try {
      // Mine is the whole file as I edit it: my section in the text I started from, not in theirs.
      const whole = composed(draft);
      const version = await project!.save(path!, whole, theirs.version);
      if (session?.kind === "section") {
        const edit = replaceSection(current!.text, session.range, draft);
        session = { kind: "section", range: { from: session.range.from, to: session.range.from + edit.text.length } };
      }
      current = { text: whole, version };
      autosave.reset(draft);
      autosave.resume();
      conflict = null;
      comparing = false;
    } catch (reason) {
      if (reason instanceof Conflict) conflict = { theirs: reason.theirs };
      else report(t("saveFailed"), reason);
    }
  }

  /** Take theirs: the disk's text is loaded, after my text went to the clipboard so that nothing is lost. */
  async function takeTheirs() {
    const theirs = conflict?.theirs;
    if (!theirs || !autosave) return;
    try {
      await navigator.clipboard.writeText(draft);
    } catch (reason) {
      report(t("textCopyFailed"), reason);
      return;
    }
    current = theirs;
    if (session?.kind === "document") {
      draft = theirs.text;
      autosave.reset(theirs.text);
      autosave.resume();
      conflict = null;
      comparing = false;
    } else {
      // The section's range no longer applies to the disk's version: the editor closes on it.
      await autosave.stop();
      stopEditing();
      notify(t("textCopied"));
    }
  }

  /** Formats the open editor's text (the button, and Done); never while a conflict is shown. A section keeps the line breaks that end it, before the next heading. */
  function formatDraft() {
    const editor = activeEditor();
    if (!editor || conflict) return;
    const formatted = formatMarkdown(draft);
    editor.replaceText(
      session?.kind === "section" && formatted !== "" ? formatted.trimEnd() + draft.match(/[\r\n]*$/)![0] : formatted,
    );
  }

  async function done() {
    if (!autosave) return;
    formatDraft();
    if (await autosave.flush()) stopEditing();
  }

  let reverting = $state(false);

  // Images and files pasted or dropped in an editor: saved in images/ or files/, their link given back to the editor.
  /** The name dialog of a pasted image, shown while it waits for its Name; `job` holds what the dialog acts on. */
  let naming = $state.raw<{ name: string; extension: string; failure: string | null; running: boolean } | null>(null);
  let job: { file: File; bytes: Uint8Array; documentPath: string; resolve: (link: string | null) => void; reject: (reason: unknown) => void } | null = null;
  /** Pastes and drops are handled one after the other: only one name dialog at a time. */
  let pasting: Promise<unknown> = Promise.resolve();
  const namingRefusal = $derived(
    naming ? (naming.name === "" ? "empty" : (refusalOf("folder", naming.name, []) ?? refusalOf("folder", `${naming.name}.${naming.extension}`, []))) : null,
  );

  function pasteFiles(files: File[]): Promise<string | null> {
    const run = pasting.then(() => savePasted(files));
    pasting = run.catch(() => {});
    return run;
  }

  /** Saves each file in order and answers the links to insert, one per line; null when nothing was saved. */
  async function savePasted(files: File[]): Promise<string | null> {
    const documentPath = path;
    if (!project || documentPath === null) return null;
    const links: string[] = [];
    for (const file of files) {
      const image = isImage(file);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const link = image ? await askImageName(file, bytes, documentPath) : await saveFile(file, bytes, documentPath);
        if (link !== null) links.push(link);
      } catch (reason) {
        report(t(image ? "imageSaveFailed" : "fileSaveFailed"), reason);
      }
    }
    return links.length > 0 ? links.join("\n") : null;
  }

  /** File attachment: saves `file` under files/ as a pasted file (never as an image) and resolves with its link; rejects on failure. */
  async function attachFile(file: File): Promise<string> {
    const documentPath = path;
    if (!project || documentPath === null) throw new Error("no document");
    return saveFile(file, new Uint8Array(await file.arrayBuffer()), documentPath);
  }

  async function saveFile(file: File, bytes: Uint8Array, documentPath: string): Promise<string> {
    const { base, extension } = splitName(cleanFileName(file.name));
    const free = freeName(base, extension, await project!.fileNames("files"));
    const fileName = extension === "" ? free : `${free}.${extension}`;
    return pastedLink(documentPath, await project!.addFile("files", fileName, bytes), "file", fileName);
  }

  /** Opens the name dialog for a pasted image; resolves with its link once saved, or null when the User cancels. */
  async function askImageName(file: File, bytes: Uint8Array, documentPath: string): Promise<string | null> {
    const extension = imageExtension(file.type, file.name);
    const name = freeName(timestampName(new Date()), extension, await project!.fileNames("images"));
    return new Promise((resolve, reject) => {
      job = { file, bytes, documentPath, resolve, reject };
      naming = { name, extension, failure: null, running: false };
    });
  }

  async function saveNamedImage() {
    if (!naming || !job || !project || namingRefusal !== null || naming.running) return;
    const { name, extension } = naming;
    const current = job;
    naming = { ...naming, running: true };
    const taken = async () => {
      const proposed = freeName(name, extension, await project!.fileNames("images"));
      naming = { name: proposed, extension, failure: t("imageNameTaken", { file: `${name}.${extension}`, proposed }), running: false };
    };
    try {
      if (freeName(name, extension, await project.fileNames("images")) !== name) return await taken();
      const saved = await project.addFile("images", `${name}.${extension}`, current.bytes);
      naming = null;
      job = null;
      current.resolve(pastedLink(current.documentPath, saved, "image", name));
    } catch (reason) {
      if (reason instanceof Refused && reason.reason === "taken") return await taken().catch((again) => failNaming(current, again));
      failNaming(current, reason);
    }
  }

  function failNaming(current: NonNullable<typeof job>, reason: unknown) {
    naming = null;
    job = null;
    current.reject(reason);
  }

  function cancelNaming() {
    if (naming?.running) return;
    naming = null;
    job?.resolve(null);
    job = null;
  }

  // The New document / New folder dialog.
  let creating = $state<{ kind: "document" | "folder"; name: string; folder: string; failure: string | null; templateFolder: string; template: string; templateMissing: boolean } | null>(null);
  /** The library's folders, read when the New document dialog opens (the template selects). */
  let templateFolders = $state.raw<TemplateFolder[]>([]);
  const templatesOfFolder = $derived(templateFolders.find((each) => each.name === creating?.templateFolder)?.templates ?? []);

  /** Chooses the template folder ("" = Blank document) and its first template, or `path`, and fills the Name from it. */
  function chooseTemplateFolder(name: string, path?: string) {
    if (!creating) return;
    creating.failure = null;
    creating.templateFolder = name;
    creating.templateMissing = false;
    const first = templateFolders.find((each) => each.name === name)?.templates ?? [];
    chooseTemplateEntry(first.find((each) => each.path === path) ?? first[0]);
  }
  function chooseTemplateEntry(entry: TemplateEntry | undefined) {
    if (!creating) return;
    creating.failure = null;
    creating.template = entry?.path ?? "";
    if (entry) creating.name = entry.name;
  }

  /** Every Folder of the Tree, by path, in Tree order. */
  function folderPaths(entries: TreeEntry[]): string[] {
    return entries.flatMap((entry) => (entry.kind === "folder" ? [entry.path, ...folderPaths(entry.children)] : []));
  }
  const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf("/")));
  /** The entries of the Folder `folder` ("" = Project root) as the Tree shows them. */
  function entriesOf(folder: string, entries: TreeEntry[] = tree): TreeEntry[] {
    if (folder === "") return entries;
    for (const entry of entries) {
      if (entry.kind !== "folder") continue;
      if (entry.path === folder) return entry.children;
      const found = entriesOf(folder, entry.children);
      if (found.length > 0) return found;
    }
    return [];
  }
  const REFUSALS: Record<RefusalReason, MessageKey> = {
    empty: "refusedEmpty",
    characters: "refusedCharacters",
    edges: "refusedEdges",
    extension: "refusedExtension",
    reserved: "refusedReserved",
    taken: "refusedTaken",
    invalidManifest: "refusedInvalidManifest",
    intoItself: "refusedIntoItself",
    missing: "refusedMissing",
    reservedFolder: "refusedReservedFolder",
    invalidSettings: "refusedInvalidSettings",
    invalidAnnotations: "annotationsInvalid",
    passageChanged: "refusedPassageChanged",
  };
  /** The message of a refusal; `change` for a rename or a move, whose invalid-manifest wording is not about adding entries. */
  const refusalMessage = (reason: RefusalReason, change = false) =>
    t(reason === "invalidManifest" && change ? "refusedInvalidManifestChange" : REFUSALS[reason]);
  /** What a dialog shows for a failed request: a refusal's message, else the generic failure with the raw reason as detail. */
  const failureText = (reason: unknown, change: boolean) =>
    reason instanceof Refused ? refusalMessage(reason.reason, change) : `${t("failed")} ${t("detail", { reason: reason instanceof Error ? reason.message : String(reason) })}`;
  const refusal = $derived(creating ? refusalOf(creating.kind, creating.name, entriesOf(creating.folder).map((entry) => entry.name), creating.folder) : null);
  /** The path the entry will have: a Name already ending in .md is the file name itself. */
  const createdPath = $derived.by(() => {
    if (!creating) return "";
    const file = creating.kind === "document" ? documentFile(creating.name) : creating.name;
    return creating.folder === "" ? file : `${creating.folder}/${file}`;
  });

  /** Counts the template-list reads of the dialog: only the latest one is applied. */
  let templateListRead = 0;

  /**
   * Opens the dialog at once, its location `folder` (by default the open Document's Folder); for a Document it then reads
   * the library's folders for the template selects, `template` chosen.
   */
  async function startCreating(kind: "document" | "folder", template?: string, folder?: string) {
    creating = { kind, name: "", folder: folder ?? (path ? folderOf(path) : ""), failure: null, templateFolder: "", template: "", templateMissing: false };
    if (kind !== "document" || !templates) return;
    const mine = ++templateListRead;
    try {
      const folders = await templates.list();
      if (mine !== templateListRead || creating?.kind !== "document") return;
      templateFolders = folders;
      const wanted = template && folders.find((each) => each.templates.some((entry) => entry.path === template));
      if (wanted) chooseTemplateFolder(wanted.name, template);
      else if (template) {
        // The template asked for was deleted meanwhile: said, and Create stays disabled until another choice.
        creating.templateMissing = true;
        creating.failure = t("templateNotFound");
      }
    } catch (reason) {
      if (mine === templateListRead) report(t("templatesReadFailed"), reason);
    }
  }

  async function create() {
    if (!creating || !project || refusal) return;
    const { kind, name, folder } = creating;
    try {
      let made: string;
      if (kind === "folder") made = await project.createFolder(folder, name);
      else if (creating.template !== "" && templates) made = await templates.createDocument(creating.template, folder, name);
      else made = await project.createDocument(folder, name);
      tree = await loadTree();
      creating = null;
      if (kind === "document") await openFresh(made);
    } catch (reason) {
      if (!creating) return;
      creating.failure = reason instanceof NotFound && creating.template !== "" ? t("templateNotFound") : failureText(reason, false);
    }
  }

  // Renaming and moving: from the entry menu, and by drag and drop.
  type Movable = TreeFolder | TreeDocument;
  const isMovable = (entry: TreeEntry | null): entry is Movable => entry?.kind === "folder" || entry?.kind === "document";
  const nameOf = (file: string) => file.slice(file.lastIndexOf("/") + 1);
  /** The name the User types for an entry: a Document's without .md. */
  const displayName = (entry: TreeEntry) => (entry.kind === "document" ? entry.name.replace(/\.md$/i, "") : entry.name);
  function findEntry(target: string, entries: TreeEntry[] = tree): TreeEntry | null {
    for (const entry of entries) {
      if (entry.path === target) return entry;
      if (entry.kind === "folder" && target.startsWith(`${entry.path}/`)) return findEntry(target, entry.children);
    }
    return null;
  }

  let menu = $state.raw<{ entry: Movable; x: number; y: number } | null>(null);
  let renaming = $state<{ entry: Movable; name: string; failure: string | null } | null>(null);
  let moving = $state<{ entry: Movable; destination: string | null; failure: string | null } | null>(null);
  /** The Folders the User closed; the others are open. */
  let closed = $state.raw<ReadonlySet<string>>(new Set());
  const collapseAll = () => (closed = new Set([...closed, ...folderPaths(tree)]));
  let dragSource = $state<string | null>(null);
  let dropMark = $state.raw<{ path: string; position: DropPosition } | null>(null);
  let hover: { path: string; timer: ReturnType<typeof setTimeout> } | null = null;
  const HOVER_OPENS_MS = 600;

  const renameRefusal = $derived(
    renaming
      ? refusalOf(
          renaming.entry.kind,
          renaming.name,
          entriesOf(folderOf(renaming.entry.path))
            .filter((entry) => entry.path !== renaming!.entry.path)
            .map((entry) => entry.name),
          folderOf(renaming.entry.path),
        )
      : null,
  );
  /** The Folders an entry can move to: not its own, and for a Folder not itself nor one of its descendants. */
  const moveOptions = $derived.by(() => {
    if (!moving) return [];
    const { entry } = moving;
    return ["", ...folderPaths(tree).filter((folder) => !isInsideReserved(folder))].filter(
      (folder) => folder !== folderOf(entry.path) && !(entry.kind === "folder" && (folder === entry.path || folder.startsWith(`${entry.path}/`))),
    );
  });
  const moveTaken = $derived(
    moving !== null && moving.destination !== null && entriesOf(moving.destination).some((entry) => entry.name.toLowerCase() === moving!.entry.name.toLowerCase()),
  );
  const movedPath = $derived(moving && moving.destination !== null ? (moving.destination === "" ? moving.entry.name : `${moving.destination}/${moving.entry.name}`) : "");

  /** Before a rename or a move, which may rewrite the open file: its autosave is flushed and its editing ended. */
  async function beforeChange(): Promise<boolean> {
    if (!(await leave())) return false;
    stopEditing();
    return true;
  }

  /** After an entry went from `from` to `to`: the Tree reloads and the open Document and the back trail follow it. */
  async function afterChange(from: string, to: string, isFolder: boolean, reveal?: string) {
    const map = entryMapper(from, to, isFolder);
    try {
      tree = await loadTree();
      void loadFavorites();
      trail = trail.map((entry) => ({ ...entry, path: map(entry.path) ?? entry.path }));
      const folders = new Set([...closed].map((folder) => map(folder) ?? folder));
      if (reveal !== undefined) folders.delete(reveal);
      closed = folders;
      if (!path) return;
      const previous = path;
      const next = map(previous) ?? previous;
      path = next;
      // Its links may have been rewritten: it is read again.
      try {
        current = await project!.read(next);
        currentPath = next;
        if (next !== previous) await projects.opened(active!, next);
      } catch (reason) {
        current = null;
        if (reason instanceof NotFound) report(t("notFound"));
        else throw reason;
      }
    } catch (reason) {
      fail(reason);
    }
  }

  function openMenu(entry: Movable, x: number, y: number) {
    menu = { entry, x: Math.max(0, Math.min(x, window.innerWidth - 200)), y: Math.max(0, Math.min(y, window.innerHeight - 260)) };
  }

  /** New document or New folder from a Folder's menu: the dialog opens with that Folder as the location. */
  function createIn(kind: "document" | "folder") {
    const folder = menu!.entry.path;
    menu = null;
    void startCreating(kind, undefined, folder);
  }

  function startRenaming(entry: TreeEntry) {
    menu = null;
    renaming = { entry, name: displayName(entry), failure: null };
  }

  function startMoving(entry: TreeEntry) {
    menu = null;
    moving = { entry, destination: null, failure: null };
    moving.destination = moveOptions[0] ?? null;
  }

  async function rename() {
    if (!renaming || !project || renameRefusal) return;
    const { entry, name } = renaming;
    if (name === displayName(entry)) {
      renaming = null;
      return;
    }
    if (!(await beforeChange())) {
      renaming = null;
      return;
    }
    let to: string;
    try {
      to = await project.rename(entry.path, name);
    } catch (reason) {
      if (renaming) renaming.failure = failureText(reason, true);
      return;
    }
    renaming = null;
    await afterChange(entry.path, to, entry.kind === "folder");
  }

  async function moveFromDialog() {
    if (!moving || !project || moving.destination === null || moveTaken) return;
    const { entry, destination } = moving;
    if (!(await beforeChange())) {
      moving = null;
      return;
    }
    let to: string;
    try {
      to = await project.move(entry.path, destination);
    } catch (reason) {
      if (moving) moving.failure = failureText(reason, true);
      return;
    }
    moving = null;
    await afterChange(entry.path, to, entry.kind === "folder", destination);
  }

  function cancelHover() {
    if (hover) clearTimeout(hover.timer);
    hover = null;
  }

  function endDrag() {
    cancelHover();
    dragSource = null;
    dropMark = null;
  }

  async function dropped(target: Movable, position: DropPosition) {
    const sourcePath = dragSource;
    endDrag();
    const source = sourcePath ? findEntry(sourcePath) : null;
    if (!isMovable(source) || !project) return;
    if (source.path === target.path) return;
    const folder = position === "inside" ? target.path : folderOf(target.path);
    const place = position === "before" ? { before: target.name } : position === "after" ? { after: target.name } : undefined;
    if (!(await beforeChange())) return;
    let to: string;
    try {
      to = await project.move(source.path, folder, place);
    } catch (reason) {
      if (reason instanceof Refused) report(`${t("moveFailed", { name: source.name })} ${refusalMessage(reason.reason, true)}`);
      else report(t("moveFailed", { name: source.name }), reason);
      return;
    }
    await afterChange(source.path, to, source.kind === "folder", folder);
  }

  /** Reports a failure: a refusal's message after `message`, else `message` with the raw reason as detail. */
  function reportFailure(message: string, reason: unknown) {
    if (reason instanceof Refused) report(`${message} ${refusalMessage(reason.reason, true)}`);
    else report(message, reason);
  }

  async function setHidden(entry: Movable) {
    menu = null;
    if (!project) return;
    try {
      await project.setHidden(entry.path, !entry.hidden);
      tree = await loadTree();
    } catch (reason) {
      reportFailure(t(entry.hidden ? "showFailed" : "hideFailed", { name: entry.name }), reason);
    }
  }

  /** Show hidden items: the Tree reloads with or without them; the panel of an other file goes when they are hidden. */
  async function toggleHidden() {
    await setDisplay({ showHidden: !display.showHidden });
    try {
      if (project) tree = await loadTree();
      closeFileIfGone();
    } catch (reason) {
      fail(reason);
    }
  }

  // Deleting a Document or a Folder, after a confirmation that says what goes with it.
  let deleting = $state<{ entry: { kind: "document" | "folder"; name: string; path: string }; counts: Deletion; running: boolean; failure: string | null } | null>(null);

  async function askDeletion(entry: { kind: "document" | "folder"; name: string; path: string }) {
    menu = null;
    if (!project) return;
    try {
      deleting = { entry, counts: await project.deletion(entry.path), running: false, failure: null };
    } catch (reason) {
      reportFailure(t("deleteFailed", { name: entry.name }), reason);
    }
  }

  /** What a deletion removes, as a sentence: only the kinds that are there. */
  const holds = (counts: Deletion) =>
    [
      counts.documents > 0 ? tn("countDocuments", counts.documents) : "",
      counts.images > 0 ? tn("countImages", counts.images) : "",
      counts.others > 0 ? tn("countOthers", counts.others) : "",
    ]
      .filter(Boolean)
      .join(", ");

  /** The Documents of the Tree, in the order it shows them. */
  function documentPaths(entries: TreeEntry[]): string[] {
    return entries.flatMap((entry) => (entry.kind === "document" ? [entry.path] : entry.kind === "folder" ? documentPaths(entry.children) : []));
  }

  async function confirmDeletion() {
    const asked = deleting;
    if (!asked || asked.running || !project) return;
    const { entry } = asked;
    asked.running = true;
    asked.failure = null;
    if (!(await beforeChange())) {
      deleting = null;
      return;
    }
    const gone = (each: string) => each === entry.path || each.startsWith(`${entry.path}/`);
    // The Document to open next, chosen in the Tree as it was: the one after, else the one before.
    const documents = documentPaths(tree);
    const at = path === null ? -1 : documents.indexOf(path);
    const next = at < 0 ? null : (documents.slice(at + 1).find((each) => !gone(each)) ?? documents.slice(0, at).reverse().find((each) => !gone(each)) ?? null);
    try {
      await project.remove(entry.path);
    } catch (reason) {
      asked.running = false;
      asked.failure = `${t("deleteFailed", { name: entry.name })} ${failureText(reason, true)}`;
      return;
    }
    deleting = null;
    try {
      tree = await loadTree();
      void loadFavorites();
      trail = trail.filter((each) => !gone(each.path));
      closed = new Set([...closed].filter((folder) => !gone(folder)));
      if (openFile && gone(openFile.path)) closeFile();
      if (path !== null && gone(path)) {
        if (next) await show(next);
        else {
          path = null;
          current = null;
        }
      } else if (path !== null) {
        // Links to what went are text now.
        current = await project.read(path);
      }
    } catch (reason) {
      fail(reason);
    }
  }

  // The panel of an other file, in place of the Document, which stays loaded behind it.
  let openFile = $state.raw<{ name: string; path: string; preview: FilePreview; url: string | null; bytes: Uint8Array | null; versioned: boolean; unplayable?: boolean } | null>(null);
  let fileRead = 0;
  /** The other file the Versions dialog compares, as read when it opened. */
  let fileVersions = $state.raw<{ path: string; current: DocumentText } | null>(null);

  function closeFile() {
    fileRead++;
    fileVersions = null;
    if (openFile?.url) URL.revokeObjectURL(openFile.url);
    openFile = null;
  }

  async function openOther(file: string) {
    if (!project) return;
    const reading = ++fileRead;
    const name = nameOf(file);
    if (!(await beforeChange()) || reading !== fileRead) return;
    try {
      const bytes = await project.readBytes(file);
      // A later click wins over this slower one.
      if (reading !== fileRead) return;
      const preview = previewOf(name, bytes);
      const url = preview.kind === "image" || preview.kind === "video" || preview.kind === "audio" ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: preview.mime })) : null;
      closeFile();
      fileRead = reading;
      openFile = { name, path: file, preview, url, bytes: preview.kind === "binary" || preview.kind === "audio" ? bytes : null, versioned: hasVersions(preview, bytes.length) };
    } catch (reason) {
      if (reading === fileRead) report(t("openFileFailed", { name }), reason);
    }
  }

  /** Opens the Versions dialog of the open other file, from its text as it is on disk now. */
  async function openFileVersions() {
    if (!project || !openFile) return;
    const asked = openFile.path;
    try {
      const current = await project.read(asked);
      if (openFile?.path === asked) fileVersions = { path: asked, current };
    } catch (reason) {
      report(t("openFileFailed", { name: nameOf(asked) }), reason);
    }
  }

  /** Saves a restore of the other file's Versions dialog; the panel then shows the text on disk. */
  async function writeFileRestore(asked: string, text: string, version: string): Promise<DocumentText> {
    const shows = (shown: string) => {
      if (openFile?.path === asked) openFile = { ...openFile, preview: { kind: "text", text: shown, truncated: false } };
    };
    try {
      const saved = { text, version: await project!.save(asked, text, version) };
      shows(text);
      return saved;
    } catch (reason) {
      if (reason instanceof Conflict && reason.theirs) shows(reason.theirs.text);
      throw reason;
    }
  }

  /** An audio file the browser cannot decode (an Apple Lossless .m4a in Chrome) is offered as Download instead. */
  function unplayable(path: string) {
    if (openFile?.path === path) openFile = { ...openFile, unplayable: true };
  }

  /** The file is handed to the browser through a link made here, never one in the markup (the View has no address). */
  function download() {
    if (!openFile?.bytes) return;
    const url = URL.createObjectURL(new Blob([openFile.bytes as BlobPart]));
    const link = document.createElement("a");
    link.download = openFile.name;
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const drag: Dragging = {
    get source() {
      return dragSource;
    },
    get mark() {
      return dropMark;
    },
    get closed() {
      return closed;
    },
    start: (source) => (dragSource = source),
    over(entry, position) {
      if (dropMark?.path !== entry.path || dropMark.position !== position) dropMark = { path: entry.path, position };
      if (entry.kind === "folder" && position === "inside" && closed.has(entry.path)) {
        if (hover?.path === entry.path) return;
        cancelHover();
        hover = {
          path: entry.path,
          timer: setTimeout(() => {
            hover = null;
            closed = new Set([...closed].filter((folder) => folder !== entry.path));
          }, HOVER_OPENS_MS),
        };
      } else cancelHover();
    },
    leave(entry) {
      if (dropMark?.path === entry.path) dropMark = null;
      cancelHover();
    },
    drop: (entry, position) => void dropped(entry, position),
    end: endDrag,
    toggle(folder, open) {
      if (open === closed.has(folder)) closed = open ? new Set([...closed].filter((each) => each !== folder)) : new Set([...closed, folder]);
    },
    menu: openMenu,
  };

  /** Selects the text of a field when it appears. */
  function selectAll(node: HTMLInputElement) {
    void tick().then(() => node.select());
  }

  /** Arrow keys move through the items of the entry menu. */
  function menuKey(event: KeyboardEvent) {
    const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role=menuitem]")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") items[(at + 1) % items.length]?.focus();
    else if (event.key === "ArrowUp") items[(at - 1 + items.length) % items.length]?.focus();
    else return;
    event.preventDefault();
  }

  function focusFirst(node: HTMLElement) {
    node.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }

  /** Opens a `<dialog>` as a modal when it appears (the Host's frame blocks window.confirm). */
  function modal(node: HTMLDialogElement) {
    node.showModal();
  }

  /** Opens the template library screen on `selected`, once the text typed in the open Document is saved. */
  async function openLibrary(selected: string | null) {
    if (!(await leave())) return;
    libraryOpen = { selected };
  }

  /** Back to the Documents, once the template's text is saved; a pending conflict keeps the screen open. */
  async function closeLibrary(): Promise<boolean> {
    if (!(await leave())) return false;
    libraryOpen = null;
    return true;
  }

  /** Leaves the library like Back does, then opens the New document dialog on `template`. */
  async function useFromLibrary(template: string) {
    if (await closeLibrary()) startCreating("document", template);
  }

  async function revert() {
    if (!autosave) return;
    if (composed(draft) !== original || current!.text !== original) {
      reverting = true;
      return;
    }
    await doRevert();
  }

  async function doRevert() {
    reverting = false;
    if (!autosave) return;
    await autosave.stop();
    if (current!.text !== original) {
      try {
        // Reverting overwrites a change made on disk meanwhile, as Keep mine does.
        await project!.save(path!, original, conflict?.theirs?.version ?? current!.version);
      } catch (reason) {
        if (reason instanceof Conflict) {
          conflict = { theirs: reason.theirs };
          autosave.reset(draft);
          autosave.pause();
        } else report(t("revertFailed"), reason);
        return;
      }
    }
    const reread = await project!.read(path!).catch(() => null);
    stopEditing();
    if (reread) current = reread;
  }

  /** The View, already loaded, opened again on a Document, as from the Widget. */
  function onParams(params: Record<string, string>) {
    const wanted = route(params);
    if (wanted?.path && project && active?.id === wanted.project && wanted.path !== path) void openFresh(wanted.path);
  }

  function onVisibility() {
    if (!document.hidden) void checkOutside();
  }

  onMount(() => {
    void start().catch(fail);
    stopParams = host.onNavigationParams(onParams);
    document.addEventListener("visibilitychange", onVisibility);
  });

  onDestroy(() => {
    watching = false;
    clearInterval(checking);
    clearTimeout(confirmation);
    closeFile();
    stopParams?.();
    document.removeEventListener("visibilitychange", onVisibility);
  });
</script>

{#snippet filePanel(file: NonNullable<typeof openFile>)}
  <section class="file" aria-labelledby="file-title">
    <h2 id="file-title">{file.name}</h2>
    {#if file.versioned && repository}
      <p class="file-tools"><button type="button" title={t("versionsFileHint")} onclick={() => void openFileVersions()}>{t("versions")}</button></p>
    {/if}
    {#if file.preview.kind === "image"}
      <img src={file.url} alt={file.name} />
    {:else if file.preview.kind === "video"}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video src={file.url} controls></video>
    {:else if file.preview.kind === "audio" && !file.unplayable}
      <audio src={file.url} controls aria-label={file.name} onerror={() => unplayable(file.path)}></audio>
    {:else if file.preview.kind === "audio"}
      <p>{t("cannotPlayFile")}</p>
      <button type="button" class="primary" onclick={download}>{t("download")}</button>
    {:else if file.preview.kind === "text"}
      {#if file.preview.truncated}<p class="muted">{t("truncated")}</p>{/if}
      <pre>{file.preview.text}</pre>
    {:else}
      <p>{t("cannotShowFile")}</p>
      <button type="button" class="primary" onclick={download}>{t("download")}</button>
    {/if}
  </section>
{/snippet}

{#snippet trailButtons()}
  {#if trail.length > 0}
    <div class="trail" role="group" aria-label={t("trail")}>
      {#each trail as entry, index (index)}
        <button onclick={() => void back(index)}>← {entry.title}</button>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet compareTable(mine: string, theirs: string)}
  <section class="compare" aria-label={t("compare")}>
    <table>
      <thead><tr><th></th><th>{t("mine")}</th><th></th><th>{t("theirs")}</th></tr></thead>
      <tbody>
        {#each sideBySide(mine, theirs) as row, index (index)}
          <tr class={row.kind}>
            <td class="n">{row.mineLine ?? ""}</td>
            <td><pre>{row.mine ?? ""}</pre></td>
            <td class="n">{row.theirsLine ?? ""}</td>
            <td><pre>{row.theirs ?? ""}</pre></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
{/snippet}

{#snippet switcher(withSettings: boolean)}
  <ProjectSwitcher
    active={active!}
    projects={allProjects}
    settings={withSettings}
    onshow={() => void loadProjects()}
    onswitch={(next) => void switchTo(next)}
    onreconnect={reconnectProject}
    onremove={(target) => (removing = { project: target, running: false })}
    onconnect={() => void connectFolder()}
    onsettings={openSettings}
  />
{/snippet}

{#if !loaded}
  <p class="center muted">…</p>
{:else if !active}
  <main class="welcome">
    <h1>{t("title")}</h1>
    <p>{t("intro")}</p>
    <p class="muted">{t("connectHint")}</p>
    <button class="primary" onclick={connectFolder}>{t("connect")}</button>
  </main>
{:else if active.state !== "available"}
  <main class="welcome">
    {#if active.state === "elsewhere"}
      <h1>{t("elsewhereTitle", { name: projectLabel(active) })}</h1>
      <p>{t("elsewhereText")}</p>
      <button class="primary" onclick={reconnect}>{t("chooseFolder")}</button>
    {:else}
      <h1>{t("unavailable", { name: projectLabel(active) })}</h1>
      <p>{t("unavailableText")}</p>
      <button class="primary" onclick={reconnect}>{t("reconnect")}</button>
    {/if}
    <div class="other-projects">
      {@render switcher(false)}
    </div>
  </main>
{:else if libraryOpen && templates}
  <TemplateLibraryScreen
    bind:this={libraryScreen}
    library={templates}
    selected={libraryOpen.selected}
    softBreaks={settings.softBreaks}
    readBytes={(imagePath) => project!.readBytes(imagePath)}
    report={report}
    {notify}
    {failureText}
    {refusalMessage}
    changeCount={templatesChanged}
    onuse={(template) => void useFromLibrary(template)}
    onback={() => void closeLibrary()}
  />
{:else}
  <div class="layout" style:--sidebar-width="{sidebarWidth}px">
    <nav aria-label={t("documents")} bind:this={treeNav}>
      <div class="nav-head">
        {@render switcher(true)}
        {#if skills.length > 0}
          <button type="button" class="skills-tag" title={t("aiSkillsTagTitle")} onclick={() => (skillsOpen = true)}>{t("aiSkillsTag", { count: skills.length })}</button>
        {/if}
        <div class="ld-form search"><input type="search" aria-label={t("searchDocuments")} placeholder={t("searchDocuments")} bind:value={query} oninput={() => liveSearch.search(query)} /></div>
        <div class="nav-tools">
        <Favorites
          entries={favorites}
          onshow={() => void loadFavorites()}
          onopen={(target) => void openFresh(target)}
          onremove={(target) => void saveFavorites(favorites.filter((each) => each.path !== target))}
          onmove={moveFavorite}
        />
        {#if templates}
          <TemplatesMenu library={templates} onopen={(selected) => void openLibrary(selected)} onuse={(template) => startCreating("document", template)} onfail={report} />
        {/if}
        <div class="creators">
          <button type="button" class="icon" aria-label={t("newDocument")} title={t("newDocument")} onclick={() => startCreating("document")}>
            {@render entryIcon("document")}
          </button>
          <button type="button" class="icon" aria-label={t("newFolder")} title={t("newFolder")} onclick={() => startCreating("folder")}>
            {@render entryIcon("folder")}
          </button>
          <button type="button" class="icon" aria-label={t("showHidden")} title={t("showHidden")} aria-pressed={display.showHidden} onclick={() => void toggleHidden()}>
            {@render entryIcon(display.showHidden ? "eye" : "eyeOff")}
          </button>
          <button type="button" class="icon" aria-label={t("collapseAll")} title={t("collapseAllTitle")} disabled={searchResults !== null || !tree.some((entry) => entry.kind === "folder")} onclick={collapseAll}>
            {@render entryIcon("collapse")}
          </button>
          <button type="button" class="icon" aria-label={t("refreshTree")} title={t("refreshTreeTitle")} disabled={refreshing} onclick={() => void refresh()}>
            {@render entryIcon("refresh")}
          </button>
        </div>
        </div>
      </div>
      <p class="count muted" aria-live="polite">{tn("countDocuments", documentsIn(shownTree).length)}</p>
      <div class="nav-scroll">
        {#if searchResults && shownTree.length === 0}
          <p class="muted">{t("noDocumentsFound")}</p>
        {:else if tree.length === 0}
          <p class="muted">{t("emptyProject")}</p>
        {:else}
          <Tree entries={shownTree} current={path} open={(target) => void openFresh(target)} onfile={(target) => void openOther(target)} {drag} label={treeLabel} searching={searchResults !== null} {excerpts} />
        {/if}
      </div>
    </nav>
    <ResizeHandle
      label={t("resizeSidebar")}
      width={sidebarWidth}
      bounds={SIDEBAR_WIDTH}
      widens="right"
      left="calc(var(--sidebar-width) - 3px)"
      onmove={(moved) => (draggedWidth = moved)}
      onkept={(kept) => {
        void keepSidebar(kept);
        draggedWidth = null;
      }}
    />
    <main style:--header-height="{headerHeight}px">
      {#if openFile}
        {@render filePanel(openFile)}
      {:else if path === null}
        <p class="muted choose">{t("chooseDocument")}</p>
      {:else if current && model}
        {#if htmlOpen && !editing && !readOnly}
          <HtmlView
            bind:this={htmlView}
            {model}
            {current}
            path={path!}
            softBreaks={settings.softBreaks}
            tablePalette={settings.tablePalette}
            paused={session?.kind === "section" || blockDialog !== null}
            onedit={saveHtmlEdit}
            tickable={blockActionsOn}
            ontick={(base, range) => tickWrite((asked, file) => toggleCheck(asked, file, base, range))}
            onsection={startSection}
            onsnippet={editBlock}
            readBytes={(imagePath) => project!.readBytes(imagePath)}
            onback={() => (htmlOpen = false)}
            onchoose={openChooser}
            onfollow={(doc, anchor) => void follow(doc, anchor)}
            onfile={(file) => report(t("fileUnavailable", { path: file }))}
            onfail={report}
            savelanguage={saveLanguage}
            readingPreferences={readingPrefs}
            onvoice={keepReadingVoice}
            onrate={keepReadingRate}
            trailBar={trailButtons}
          />
        {:else}
        <!-- The header stays on top while the Document scrolls, while reading and while editing. -->
        <div class="sticky" bind:offsetHeight={headerHeight}>
        <Header
          {editing}
          {saving}
          {readOnly}
          board={boardBlock !== null}
          lines={display.lines}
          whiteBackground={display.whiteBackground}
          tocOpen={display.toc.open}
          {marker}
          onmarker={cycleMarker}
          favorite={starred}
          treeLabels={display.treeLabels}
          reader={display.reader}
          onreader={(reader) => void setDisplay({ reader })}
          {labelFilter}
          softBreaks={settings.softBreaks}
          htmlAction={templateOf ? "view" : "generate"}
          onhtml={() => (templateOf ? (htmlOpen = true) : openChooser())}
          onhtmlchange={openChooser}
          onsoftbreaks={(on) => void changeSoftBreaks(on)}
          onlabels={(treeLabels) => void setDisplay({ treeLabels })}
          onfilter={setLabelFilter}
          oncopypath={() => void copyPath(path!)}
          onlines={() => void setDisplay({ lines: !display.lines })}
          onwhite={() => void setDisplay({ whiteBackground: !display.whiteBackground })}
          ontoc={() => void setDisplay({ toc: { open: !display.toc.open } })}
          onfavorite={toggleFavorite}
          onedit={startEditing}
          oneditcolumns={() => (editingColumns = { saving: false, failure: null })}
          ondelete={() => void askDeletion({ kind: "document", name: nameOf(path!), path: path! })}
          ondone={() => void done()}
          onrevert={() => void revert()}
          onsnippets={openSnippets}
          onformat={formatDraft}
          onversions={repository && current ? () => (versionsOpen = true) : undefined}
        >
          {#snippet listen()}
            <ReadAloud
              {article}
              selection={() => document.getSelection()}
              preferences={readingPrefs}
              onvoice={keepReadingVoice}
              onrate={keepReadingRate}
              language={readingLanguage(model.frontmatter.fields)}
              content={`${path}\n${html}`}
              savelanguage={saveLanguage}
              onfail={report}
            />
          {/snippet}
        </Header>
        </div>
        {#if conflict}
          <div class="banner" role="alert">
            <p>{conflict.theirs ? t("changedOutside") : t("deletedOutside")}</p>
            {#if conflict.theirs}
              <button onclick={() => (comparing = !comparing)}>{t("compare")}</button>
              <button onclick={() => void keepMine()}>{t("keepMine")}</button>
              <button class="primary" onclick={() => void takeTheirs()}>{t("takeTheirs")}</button>
            {/if}
          </div>
          {#if comparing && conflict.theirs}
            {@render compareTable(composed(draft), conflict.theirs.text)}
          {/if}
        {/if}
        {#if editing}
          <Editor bind:this={mainEditor} text={draft} label={t("markdown")} onchange={typed} onfiles={pasteFiles} />
        {:else}
          {@render trailButtons()}
          <div class="reading">
            <div class="page">
            {#if !readOnly}
              <DocumentMeta
                created={model.created}
                modified={modifiedAt}
                type={model.type}
                description={model.description}
                tags={model.tags}
                invalid={model.frontmatter.valid ? null : { line: model.frontmatter.line }}
                suggest={() => project!.types()}
                onsave={saveType}
              />
            {/if}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
            <article class="document" lang={readingLanguage(model.frontmatter.fields) ?? currentLocale()} class:ld-show-source-lines={display.lines} bind:this={article} onclick={activate} onkeydown={activateKey} ondblclick={editInPlace}>
              {#if !hasHeading}<h1>{model.title}</h1>{/if}
              {@html html}
            </article>
            {#if boardBlock && board?.path === path}
              <Board columns={board.columns} templates={cardTemplates} onadding={() => void readCardTemplates()} oncreate={createBoardCard} onopen={(card) => void follow(card, null)} onmove={(card, column, place) => void moveBoardCard(card, column, place)} failure={boardFailure} />
            {/if}
            </div>
            {#if display.toc.open && headings.length > 0 && !boardBlock}
              <Toc
                {headings}
                width={tocWidth}
                onselect={goToHeading}
                onresized={(width) => void keepToc(width)}
              />
            {/if}
          </div>
          <ArticleTools
            {article}
            {notify}
            fail={report}
            sectionAt={(offset) => (readOnly || boardBlock || session || !current ? null : sectionAt(current.text, offset))}
            onsection={startSection}
            base={() => (blockActionsOn ? current : null)}
            editing={() => editOpen}
            onedit={editBlock}
            oninsert={insertBlock}
            ondelete={(base, block) => void deleteBlockFromMenu(base, block)}
          />
          <TagMarkers
            {article}
            fail={report}
            base={() => (blockActionsOn ? current : null)}
            editing={() => editOpen}
            locate={(block, offset) => (model && path ? locateClick(renderDocumentTree(model, path, renderLabels, renderOptions), block, offset) : null)}
            suggested={settings.markerSuggestions}
            loadUsed={() => usedMarkerTexts(project!, tree, settings.softBreaks)}
            oninsert={(text, at, tag, block) => void writeMarker(t("tmInsertFailed"), (asked, file) => insertMarker(asked, file, text, at, tag, block))}
            onremove={(text, range) => void writeMarker(t("tmRemoveFailed"), (asked, file) => removeMarker(asked, file, text, range))}
          />
          {#if !readOnly && !boardBlock}
            <Annotations
              {article}
              {html}
              path={path!}
              {marker}
              editing={() => editOpen}
              {headerHeight}
              changeCount={annotationsChanged}
              read={() => readAnnotations(project!, path!)}
              add={(draft) => addAnnotation(project!, path!, draft)}
              edit={(id, note) => editAnnotation(project!, path!, id, note)}
              remove={(id) => removeAnnotation(project!, path!, id)}
              reply={(id, text) => replyToAnnotation(project!, path!, id, text)}
              setStatus={(id, status) => setAnnotationStatus(project!, path!, id, status)}
              fail={report}
            />
          {/if}
        {/if}
        {/if}
      {/if}
    </main>
  </div>
{/if}

{#if session?.kind === "section" && current}
  {@const compareWith = conflict?.theirs}
  <dialog
    use:modal
    class="section"
    aria-label={t("editSection")}
    oncancel={(event) => { event.preventDefault(); void done(); }}
    onkeydown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); void done(); } }}
  >
    <header class="toolbar">
      <h2>{t("editSection")}</h2>
      <p class="muted hint">{t("sectionHint")}</p>
      {#if saving}<span class="muted" role="status">{t("saving")}</span>{/if}
      <button title={t("snippetsHint")} onclick={openSnippets}>{t("snippets")}</button>
      <button title={t("formatHint")} onclick={formatDraft}>{t("format")}</button>
      <button onclick={() => void revert()}>{t("revert")}</button>
      <button class="primary" onclick={() => void done()}>{t("done")}</button>
    </header>
    {#if conflict}
      <div class="banner" role="alert">
        <p>{compareWith ? t("changedOutside") : t("deletedOutside")}</p>
        {#if compareWith}
          <button onclick={() => (comparing = !comparing)}>{t("compare")}</button>
          <button onclick={() => void keepMine()}>{t("keepMine")}</button>
          <button class="primary" onclick={() => void takeTheirs()}>{t("takeTheirs")}</button>
        {/if}
      </div>
      {#if comparing && compareWith}
        {@render compareTable(composed(draft), compareWith.text)}
      {/if}
    {/if}
    <!-- Either pane can take the whole width; the other stays mounted, hidden, so the editor keeps its state. -->
    <div class="panes" class:expanded={expandedPane !== null}>
      <div class="pane" hidden={expandedPane === "preview"}>
        <div class="pane-bar">
          <button type="button" onclick={() => toggleExpanded("editor")}>{expandedPane === "editor" ? t("showBoth") : t("expandEditor")}</button>
        </div>
        <Editor bind:this={sectionEditor} text={draft} label={t("markdown")} wrap={expandedPane !== "editor"} onchange={typed} onfiles={pasteFiles} />
      </div>
      <div class="pane" hidden={expandedPane === "editor"}>
        <div class="pane-bar">
          <button type="button" onclick={() => toggleExpanded("preview")}>{expandedPane === "preview" ? t("showBoth") : t("expandPreview")}</button>
        </div>
        <section class="preview" aria-label={t("preview")} bind:this={previewPane}>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
          <article class="document" bind:this={preview} onclick={(event) => event.preventDefault()}>{@html previewHtml}</article>
        </section>
      </div>
    </div>
  </dialog>
{/if}

{#if snippets}
  {@const editor = snippets.editor}
  <Snippets
    start={snippets.start}
    mode="insert"
    documents={documentsIn(tree).map(({ path, title }) => ({ path, title }))}
    headings={documentHeadings(composed(draft))}
    headingsOf={async (target) => documentHeadings((await project!.read(target)).text)}
    onattach={attachFile}
    onsubmit={async (markdown, data) => {
      editor?.replaceSelection(markdown, isBlock(data.kind));
      return null;
    }}
    onclose={() => {
      snippets = null;
      editor?.focus();
    }}
  />
{/if}

{#if blockDialog}
  <Snippets
    start={blockDialog.start}
    mode={blockDialog.mode}
    documents={documentsIn(tree).map(({ path, title }) => ({ path, title }))}
    headings={documentHeadings(blockDialog.base.text)}
    headingsOf={async (target) => documentHeadings((await project!.read(target)).text)}
    onattach={attachFile}
    onsubmit={submitBlock}
    ondelete={blockDialog.mode === "edit" ? deleteBlockInDialog : undefined}
    focusCell={blockDialog.focusCell}
    onclose={() => (blockDialog = null)}
  />
{/if}

{#if blockDeletion}
  <dialog use:modal aria-labelledby="delete-block-title" class="create" oncancel={(event) => { event.preventDefault(); answerBlockDeletion(false); }}>
    <form onsubmit={(event) => { event.preventDefault(); answerBlockDeletion(true); }}>
      <header>
        <span class="badge-icon danger">{@render entryIcon("delete")}</span>
        <h2 id="delete-block-title">{t("snDeleteTitle")}</h2>
      </header>
      <p>{t("snDeleteText")}</p>
      <div class="actions">
        <button type="button" onclick={() => answerBlockDeletion(false)}>{t("cancel")}</button>
        <button type="submit" class="danger">{t("delete")}</button>
      </div>
    </form>
  </dialog>
{/if}

<!-- Lucide's file-plus, folder-plus, pencil and folder-input (ISC licence), drawn with the text's colour. -->
{#snippet entryIcon(kind: "document" | "folder" | "rename" | "move" | "delete" | "eye" | "eyeOff" | "refresh" | "collapse")}
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    {#if kind === "delete"}
      <path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /><path d="M10 11v6" /><path d="M14 11v6" />
    {:else if kind === "eye"}
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" />
    {:else if kind === "eyeOff"}
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" /><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" /><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" /><path d="m2 2 20 20" />
    {:else if kind === "refresh"}
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" />
    {:else if kind === "collapse"}
      <path d="m7 20 5-5 5 5" /><path d="m7 4 5 5 5-5" />
    {:else if kind === "rename"}
      <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />
    {:else if kind === "move"}
      <path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1" /><path d="M2 13h10" /><path d="m9 16 3-3-3-3" />
    {:else if kind === "document"}
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M12 12v6" /><path d="M9 15h6" />
    {:else}
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" /><path d="M12 10v6" /><path d="M9 13h6" />
    {/if}
  </svg>
{/snippet}

{#if editingColumns && board?.path === path}
  <EditColumns columns={board.columns} saving={editingColumns.saving} failure={editingColumns.failure} onsave={(rows, removals) => void saveBoardColumns(rows, removals)} onclose={() => (editingColumns = null)} />
{/if}

{#if creating}
  <dialog use:modal aria-labelledby="create-title" class="create" oncancel={() => (creating = null)}>
    <form onsubmit={(event) => { event.preventDefault(); void create(); }}>
      <header>
        <span class="badge-icon">{@render entryIcon(creating.kind)}</span>
        <h2 id="create-title">{creating.kind === "document" ? t("newDocument") : t("newFolder")}</h2>
      </header>
      <div class="field">
        <label for="create-name">{t("name")}</label>
        <input
          id="create-name"
          type="text"
          class:invalid={creating.failure !== null || (refusal !== null && refusal !== "empty")}
          bind:value={creating.name}
          oninput={() => creating && (creating.failure = null)}
          aria-describedby="create-problem"
          autocomplete="off"
          spellcheck="false"
        />
      </div>
      {#if creating.kind === "document"}
        <div class="field">
          <label for="create-template-folder">{t("templateFolder")}</label>
          <div class="select">
            <select id="create-template-folder" value={creating.templateFolder} onchange={(event) => chooseTemplateFolder(event.currentTarget.value)}>
              <option value="">{t("blankDocument")}</option>
              {#each templateFolders as each (each.name)}
                <option value={each.name}>{each.name}</option>
              {/each}
            </select>
          </div>
        </div>
        {#if creating.templateFolder !== ""}
          <div class="field">
            <label for="create-template">{t("template")}</label>
            <div class="select">
              <select id="create-template" value={creating.template} onchange={(event) => chooseTemplateEntry(templatesOfFolder.find((each) => each.path === event.currentTarget.value))}>
                {#each templatesOfFolder as each (each.path)}
                  <option value={each.path}>{each.name}</option>
                {/each}
              </select>
            </div>
          </div>
          {#if creating.template !== ""}<p class="hint muted">{t("templateCopyHint")}</p>{/if}
        {/if}
      {/if}
      <div class="field">
        <label for="create-location">{t("location")}</label>
        <div class="select">
          <select id="create-location" bind:value={creating.folder} onchange={() => creating && (creating.failure = null)}>
            <option value="">{t("rootLocation")}</option>
            {#each folderPaths(tree).filter((each) => !isInsideReserved(each)) as folder (folder)}
              <option value={folder}>/{folder}</option>
            {/each}
          </select>
        </div>
      </div>
      <div class="preview-path">
        <span>{t("willBeCreatedAt")}</span>
        <code>{createdPath}</code>
      </div>
      <div id="create-problem">
        {#if creating.failure}
          <p class="problem" role="alert">{creating.failure}</p>
        {:else if refusal && refusal !== "empty"}
          <p class="problem" role="alert">{refusalMessage(refusal)}</p>
        {/if}
      </div>
      <div class="actions">
        <button type="button" onclick={() => (creating = null)}>{t("cancel")}</button>
        <button type="submit" class="primary" disabled={refusal !== null || creating.templateMissing}>{t("create")}</button>
      </div>
    </form>
  </dialog>
{/if}

{#if naming}
  <dialog use:modal aria-labelledby="image-title" class="create ld-form" oncancel={(event) => { event.preventDefault(); cancelNaming(); }}>
    <form onsubmit={(event) => { event.preventDefault(); void saveNamedImage(); }}>
      <header>
        <h2 id="image-title">{t("saveImage")}</h2>
      </header>
      <label class="field">
        {t("name")}
        <span class="named">
          <input
            type="text"
            class:invalid={naming.failure !== null || (namingRefusal !== null && namingRefusal !== "empty")}
            value={naming.name}
            oninput={(event) => naming && (naming = { ...naming, name: event.currentTarget.value, failure: null })}
            autocomplete="off"
            spellcheck="false"
          />
          <span class="muted">.{naming.extension}</span>
        </span>
      </label>
      <p class="hint muted">{t("imageSavedIn")}</p>
      {#if naming.failure}
        <p class="invalid" role="alert">{naming.failure}</p>
      {:else if namingRefusal && namingRefusal !== "empty"}
        <p class="invalid" role="alert">{refusalMessage(namingRefusal)}</p>
      {/if}
      <div class="actions">
        <button type="button" onclick={cancelNaming}>{t("cancel")}</button>
        <button type="submit" class="primary" disabled={namingRefusal !== null || naming.running}>{t("saveNamed")}</button>
      </div>
    </form>
  </dialog>
{/if}

{#if renaming}
  <dialog use:modal aria-labelledby="rename-title" class="create" oncancel={() => (renaming = null)}>
    <form onsubmit={(event) => { event.preventDefault(); void rename(); }}>
      <header>
        <span class="badge-icon">{@render entryIcon("rename")}</span>
        <h2 id="rename-title">{renaming.entry.kind === "document" ? t("renameDocument") : t("renameFolder")}</h2>
      </header>
      <div class="field">
        <label for="rename-name">{t("newName")}</label>
        <input
          id="rename-name"
          type="text"
          use:selectAll
          class:invalid={renaming.failure !== null || (renameRefusal !== null && renameRefusal !== "empty")}
          bind:value={renaming.name}
          oninput={() => renaming && (renaming.failure = null)}
          aria-describedby="rename-problem"
          autocomplete="off"
          spellcheck="false"
        />
      </div>
      <p class="hint">{t("renameHint")}</p>
      <div id="rename-problem">
        {#if renaming.failure}
          <p class="problem" role="alert">{renaming.failure}</p>
        {:else if renameRefusal && renameRefusal !== "empty"}
          <p class="problem" role="alert">{refusalMessage(renameRefusal, true)}</p>
        {/if}
      </div>
      <div class="actions">
        <button type="button" onclick={() => (renaming = null)}>{t("cancel")}</button>
        <button type="submit" class="primary" disabled={renameRefusal !== null}>{t("rename")}</button>
      </div>
    </form>
  </dialog>
{/if}

{#if moving}
  <dialog use:modal aria-labelledby="move-title" class="create" oncancel={() => (moving = null)}>
    <form onsubmit={(event) => { event.preventDefault(); void moveFromDialog(); }}>
      <header>
        <span class="badge-icon">{@render entryIcon("move")}</span>
        <h2 id="move-title">{moving.entry.kind === "document" ? t("moveDocument") : t("moveFolder")}</h2>
      </header>
      <div class="field">
        <label for="move-destination">{t("destination")}</label>
        <div class="select">
          <select id="move-destination" bind:value={moving.destination} onchange={() => moving && (moving.failure = null)}>
            {#each moveOptions as folder (folder)}
              <option value={folder}>{folder === "" ? t("rootLocation") : `/${folder}`}</option>
            {/each}
          </select>
        </div>
      </div>
      <div class="preview-path">
        <span>{t("willBeMovedTo")}</span>
        <code>{movedPath}</code>
      </div>
      <div id="move-problem">
        {#if moving.failure}
          <p class="problem" role="alert">{moving.failure}</p>
        {:else if moveTaken}
          <p class="problem" role="alert">{refusalMessage("taken")}</p>
        {/if}
      </div>
      <div class="actions">
        <button type="button" onclick={() => (moving = null)}>{t("cancel")}</button>
        <button type="submit" class="primary" disabled={moving.destination === null || moveTaken}>{t("move")}</button>
      </div>
    </form>
  </dialog>
{/if}

{#if deleting}
  {@const { entry, counts } = deleting}
  <dialog use:modal aria-labelledby="delete-title" class="create" oncancel={(event) => { event.preventDefault(); if (!deleting?.running) deleting = null; }}>
    <form onsubmit={(event) => { event.preventDefault(); void confirmDeletion(); }}>
      <header>
        <span class="badge-icon danger">{@render entryIcon("delete")}</span>
        <h2 id="delete-title">{entry.kind === "document" ? t("deleteDocument") : t("deleteFolder")}</h2>
      </header>
      <p>{entry.kind === "document" ? t(boardBlock !== null && entry.path === path ? "deleteBoardText" : "deleteDocumentText", { name: entry.name }) : t("deleteFolderText", { name: entry.name })}</p>
      {#if entry.kind === "folder"}
        <p>{holds(counts) ? t("folderHolds", { list: holds(counts) }) : t("folderEmpty")}</p>
      {/if}
      {#if counts.linking > 0}
        <p>{tn(entry.kind === "document" ? "linkingDocument" : "linkingFolder", counts.linking)}</p>
      {/if}
      <p>{t("cannotUndo")}</p>
      {#if deleting.failure}<p class="problem" role="alert">{deleting.failure}</p>{/if}
      <div class="actions">
        <button type="button" disabled={deleting.running} onclick={() => (deleting = null)}>{t("cancel")}</button>
        <button type="submit" class="danger" disabled={deleting.running}>{deleting.running ? t("deleting") : t("delete")}</button>
      </div>
    </form>
  </dialog>
{/if}

{#if confirming}
  <DifferentNameDialog
    chosen={confirming.chosen}
    name={confirming.name}
    running={confirming.running}
    onuse={() => void answerDifferentName(true)}
    oncancel={() => void answerDifferentName(false)}
  />
{/if}

{#if removing}
  {@const { project: leaving } = removing}
  <dialog use:modal aria-labelledby="remove-project-title" class="create" oncancel={(event) => { event.preventDefault(); if (!removing?.running) removing = null; }}>
    <form onsubmit={(event) => { event.preventDefault(); void confirmRemoval(); }}>
      <header>
        <span class="badge-icon danger">{@render entryIcon("delete")}</span>
        <h2 id="remove-project-title">{t("removeProjectTitle", { name: projectLabel(leaving) })}</h2>
      </header>
      <p>{t("removeProjectText")}</p>
      <div class="actions">
        <button type="button" disabled={removing.running} onclick={() => (removing = null)}>{t("cancel")}</button>
        <button type="submit" class="danger" disabled={removing.running}>{removing.running ? t("removing") : t("remove")}</button>
      </div>
    </form>
  </dialog>
{/if}

{#if fileVersions && repository && active}
  <Versions files={host.files} repository={repository.folder} project={repository.project} path={fileVersions.path} current={fileVersions.current} title={t("versionsFileTitle")} write={(text, version) => writeFileRestore(fileVersions!.path, text, version)} period={active.versionsPeriod ?? DEFAULT_PERIOD} onprojectpath={(found) => void projects.foundProjectPath(active!, found).catch(() => {})} onclose={() => (fileVersions = null)} />
{/if}
{#if versionsOpen && repository && active && path && current}
  <Versions files={host.files} repository={repository.folder} project={repository.project} {path} current={current} write={(text, version) => writeRestore(path!, text, version)} period={active.versionsPeriod ?? DEFAULT_PERIOD} onprojectpath={(found) => void projects.foundProjectPath(active!, found).catch(() => {})} onclose={() => (versionsOpen = false)} />
{/if}

{#if settingsOpen && active}
  <ProjectSettingsPanel
    folderName={active.name}
    displayName={active.displayName ?? ""}
    onname={(name) => void renameProject(name)}
    location={active.location ?? ""}
    onlocation={(location) => void locateProject(location)}
    versionsPeriod={active.versionsPeriod ?? DEFAULT_PERIOD}
    onversionsperiod={(days) => void changeVersionsPeriod(days)}
    {repository}
    failure={repositoryFailure}
    {sync}
    {syncFailed}
    softBreaks={settings.softBreaks}
    visibility={settings.visibility}
    onconnectrepository={connectRepository}
    onreconnectrepository={reconnectRepository}
    ondisconnectrepository={() => void disconnectRepository()}
    onsoftbreaks={(on) => void changeSoftBreaks(on)}
    markerSuggestions={settings.markerSuggestions}
    onmarkersuggestions={(texts) => void changeMarkerSuggestions(texts)}
    tablePalette={settings.tablePalette}
    ontablepalette={(palette) => void changeTablePalette(palette)}
    checkIntervalSeconds={settings.checkIntervalSeconds}
    oncheckinterval={(seconds) => void changeCheckInterval(seconds)}
    onshown={(list) => void changeVisibility({ ...settings.visibility, shownExtensions: list }, (asked) => setShownExtensions(asked, list))}
    onexcluded={(list) => void changeVisibility({ ...settings.visibility, excluded: list }, (asked) => setExcluded(asked, list))}
    onclose={() => (settingsOpen = false)}
  />
{/if}

{#if menu}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="menu" role="menu" aria-label={menu.entry.name} style:left="{menu.x}px" style:top="{menu.y}px" use:focusFirst onkeydown={menuKey}>
    {#if active?.location}
      <button type="button" role="menuitem" onclick={() => void copyPath(pathOnDisk(active!.location!, menu!.entry.path))}>{t("copyPath")}</button>
    {/if}
    <button type="button" role="menuitem" onclick={() => void setHidden(menu!.entry)}>{menu.entry.hidden ? t("show") : t("hide")}</button>
    {#if !(menu.entry.kind === "folder" && isReservedFolder(menu.entry.path))}
      {#if menu.entry.kind === "folder"}
        <button type="button" role="menuitem" onclick={() => createIn("document")}>{t("newDocument")}</button>
        <button type="button" role="menuitem" onclick={() => createIn("folder")}>{t("newFolder")}</button>
      {/if}
      <button type="button" role="menuitem" onclick={() => startRenaming(menu!.entry)}>{t("rename")}</button>
      <button type="button" role="menuitem" onclick={() => startMoving(menu!.entry)}>{t("moveTo")}</button>
      <button type="button" role="menuitem" onclick={() => void askDeletion(menu!.entry)}>{t("delete")}</button>
    {/if}
  </div>
{/if}

<svelte:window
  onkeydown={(event) => { if (event.key === "Escape" && menu) menu = null; }}
  onpointerdown={(event) => { if (menu && !(event.target as Element).closest("[role=menu]")) menu = null; }}
/>

{#if skillsOpen}
  <SkillsDialog {skills} onclose={() => (skillsOpen = false)} />
{/if}

{#if choosing && model}
  <HtmlTemplateDialog
    current={templateOf?.id ?? null}
    unknown={model.htmlTemplate !== null && !templateOf ? model.htmlTemplate : null}
    saving={choosing.saving}
    failure={choosing.failure}
    onchoose={(id) => void chooseTemplate(id)}
    onclose={() => (choosing = null)}
  />
{/if}

{#if reverting}
  <dialog use:modal aria-labelledby="revert-title" oncancel={() => (reverting = false)}>
    <h2 id="revert-title">{t("revertTitle")}</h2>
    <p>{t("revertText")}</p>
    <div class="actions">
      <button onclick={() => (reverting = false)}>{t("keepEditing")}</button>
      <button class="primary" onclick={() => void doRevert()}>{t("revert")}</button>
    </div>
  </dialog>
{/if}

{#if error}
  <div class="toast" class:success={tone === "success"} role="status">
    <p>{error}{#if detail}<br /><small>{detail}</small>{/if}</p>
    <button class="close" aria-label={t("close")} onclick={dismiss}>×</button>
  </div>
{/if}

<style>
  .center {
    text-align: center;
  }
  .muted {
    color: var(--ink-muted, #777);
  }
  .welcome {
    max-width: 36rem;
    margin: 15vh auto;
    padding: 0 1rem;
  }
  .layout {
    display: grid;
    grid-template-columns: var(--sidebar-width) 1fr;
    height: 100%;
    position: relative;
  }
  /* The head of the sidebar (Project, search, tools, count) stays in place; only the Tree below it scrolls. The nav does
     not clip, so the head's menus can open wider than the sidebar. */
  nav {
    border-right: 1px solid var(--line);
    padding: 1rem 0 0 1rem;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .nav-head,
  .count {
    flex: none;
    margin-right: 1rem;
  }
  .nav-scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 1rem 1rem 0;
  }
  .other-projects {
    margin-top: 1.5rem;
    display: flex;
    justify-content: center;
  }
  main {
    padding: 0 2rem 1rem;
    overflow: auto;
  }
  .sticky {
    position: sticky;
    top: 0;
    z-index: 5;
    padding: 1rem 0 0.5rem;
    background: var(--bg);
  }
  /* A block edited in place (blockEditing.ts): outlined in the accent colour, light or dark. */
  main :global(article.document [contenteditable]) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 2px;
  }
  main :global(.document [id]) {
    scroll-margin-top: calc(var(--header-height, 0px) + 0.5rem);
  }
  .reading {
    display: flex;
    align-items: flex-start;
    gap: 1.5rem;
  }
  .reading .page {
    flex: 1;
    min-width: 0;
  }
  .reading article {
    flex: 1;
    min-width: 0;
  }
  .trail {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.5rem 0;
  }
  .banner {
    border: 1px solid #d9a400;
    background: color-mix(in srgb, #ffd54a 25%, transparent);
    border-radius: 6px;
    padding: 0.5rem 1rem;
    margin: 0.5rem 0;
  }
  .compare {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }
  .compare {
    display: block;
    overflow: auto;
    max-height: 40vh;
  }
  .compare table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  .compare th {
    text-align: left;
  }
  .compare pre {
    white-space: pre-wrap;
    margin: 0;
  }
  .compare td.n {
    width: 2.5rem;
    color: var(--ink-muted, #777);
    text-align: right;
    vertical-align: top;
  }
  .compare tr.changed {
    background: color-mix(in srgb, #ffd54a 30%, transparent);
  }
  .compare tr.removed {
    background: color-mix(in srgb, #e53935 22%, transparent);
  }
  .compare tr.added {
    background: color-mix(in srgb, #43a047 22%, transparent);
  }
  dialog {
    background: var(--panel);
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  dialog.section {
    box-sizing: border-box;
    width: 80vw;
    height: 90vh;
    padding: 0.75rem 1rem;
  }
  dialog.section[open] {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  dialog.section .toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  dialog.section h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  dialog.section .hint {
    margin: 0 auto 0 0;
  }
  .panes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
    flex: 1;
    min-height: 0;
  }
  .panes.expanded {
    grid-template-columns: 1fr;
  }
  .pane {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-height: 0;
    min-width: 0;
  }
  .pane[hidden] {
    display: none;
  }
  .pane-bar {
    display: flex;
    justify-content: flex-end;
  }
  .pane-bar button {
    font-size: 0.8rem;
    padding: 0.1rem 0.5rem;
  }
  /* The pane's content scrolls both ways when it is wider or taller than the pane. */
  .pane > :global(:last-child) {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .preview {
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 0 1rem;
  }
  /* The Project's name on its own line, the sidebar's tools below it. */
  .nav-head {
    display: grid;
    gap: 0.25rem;
    margin-bottom: 0.75rem;
  }
  .skills-tag {
    justify-self: start;
    font: inherit;
    font-size: 0.75rem;
    padding: 0 0.6rem;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, var(--panel));
    border: 1px solid var(--line);
    border-radius: 999px;
    cursor: pointer;
  }
  .skills-tag:hover {
    border-color: var(--accent);
  }
  .search input {
    width: 100%;
    box-sizing: border-box;
  }
  .count {
    margin: 0 0 0.35rem;
    font-size: 0.75rem;
  }
  /* One row at the default sidebar width; in a narrower sidebar the last tools wrap. */
  .nav-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.125rem;
  }
  .creators {
    display: contents;
  }
  button.icon {
    display: inline-grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    padding: 0;
    border-color: transparent;
    background: transparent;
    color: var(--muted, #777);
    transition: background-color 120ms, color 120ms;
  }
  button.icon:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
  }
  button.icon:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  dialog.create {
    width: min(92vw, 28rem);
    padding: 1.25rem 1.5rem 1.25rem;
    box-shadow: 0 20px 50px rgb(0 0 0 / 0.25);
  }
  dialog.create::backdrop {
    background: rgb(0 0 0 / 0.35);
  }
  dialog.create header {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    margin-bottom: 1.25rem;
  }
  dialog.create h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  .badge-icon {
    display: inline-grid;
    place-items: center;
    width: 2.1rem;
    height: 2.1rem;
    border-radius: 8px;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin-bottom: 1rem;
  }
  .field label {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--muted, #777);
  }
  .field input,
  .field select {
    width: 100%;
    box-sizing: border-box;
    font: inherit;
    color: var(--ink);
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 0.5rem 0.7rem;
    transition: border-color 120ms, box-shadow 120ms;
  }
  .field input:hover,
  .field select:hover {
    border-color: color-mix(in srgb, var(--ink) 30%, var(--line));
  }
  .field input:focus,
  .field select:focus {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent);
  }
  .field input.invalid {
    border-color: #e53935;
  }
  .field input.invalid:focus {
    box-shadow: 0 0 0 3px rgb(229 57 53 / 0.2);
  }
  /* The select draws its own chevron, in the text's colour, instead of the browser's. */
  .select {
    position: relative;
  }
  .select select {
    appearance: none;
    padding-right: 2.2rem;
    cursor: pointer;
  }
  .select::after {
    content: "";
    position: absolute;
    right: 0.9rem;
    top: 50%;
    width: 0.45rem;
    height: 0.45rem;
    border-right: 1.75px solid var(--muted, #777);
    border-bottom: 1.75px solid var(--muted, #777);
    transform: translateY(-70%) rotate(45deg);
    pointer-events: none;
  }
  .preview-path {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.55rem 0.75rem;
    margin-bottom: 1rem;
    border-radius: 6px;
    background: color-mix(in srgb, var(--ink) 5%, transparent);
    font-size: 0.8rem;
    color: var(--muted, #777);
  }
  .preview-path code {
    color: var(--ink);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .problem {
    color: #e53935;
    font-size: 0.875rem;
    margin: -0.25rem 0 1rem;
  }
  .named {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .named input {
    flex: 1;
    min-width: 0;
  }
  dialog.create .actions {
    margin-top: 0.5rem;
  }
  dialog.create .actions button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .choose {
    margin-top: 2rem;
  }
  .file {
    padding-top: 1rem;
  }
  .file h2 {
    margin-top: 0;
    overflow-wrap: anywhere;
  }
  .file-tools {
    margin: 0 0 0.75rem;
  }
  .file img,
  .file video {
    max-width: 100%;
    max-height: 80vh;
  }
  .file audio {
    width: min(100%, 32rem);
  }
  .file pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .badge-icon.danger {
    color: #e53935;
    background: color-mix(in srgb, #e53935 14%, transparent);
  }
  button.danger {
    background: #e53935;
    border-color: #e53935;
    color: #fff;
  }
  button.danger:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  button[aria-pressed="true"].icon {
    color: var(--accent);
  }
  .hint {
    margin: -0.5rem 0 1rem;
    font-size: 0.8rem;
    color: var(--muted, #777);
  }
  .menu {
    position: fixed;
    z-index: 20;
    min-width: 10rem;
    display: flex;
    flex-direction: column;
    padding: 0.25rem;
    background: var(--panel);
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
  }
  .menu button {
    text-align: left;
    border: none;
    background: transparent;
    padding: 0.4rem 0.7rem;
    border-radius: 5px;
  }
  .menu button:hover,
  .menu button:focus-visible {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    outline: none;
  }
  dialog .actions {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
  }
  /* Failures float at the bottom of the screen, wherever the reader has scrolled (Sonner-like). */
  .toast {
    position: fixed;
    right: 1rem;
    bottom: 1rem;
    z-index: 10;
    max-width: min(28rem, calc(100vw - 2rem));
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.75rem 0.75rem 0.75rem 1rem;
    background: var(--panel);
    color: var(--ink);
    border: 1px solid var(--line);
    border-left: 4px solid #c62828;
    border-radius: 8px;
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
    animation: toast-in 160ms ease-out;
  }
  .toast.success {
    border-left-color: #2e7d32;
  }
  .toast p {
    margin: 0;
  }
  .toast .close {
    border: none;
    background: none;
    padding: 0 0.25rem;
    font-size: 1.2em;
    line-height: 1;
  }
  @keyframes toast-in {
    from {
      transform: translateY(0.5rem);
      opacity: 0;
    }
  }
</style>
