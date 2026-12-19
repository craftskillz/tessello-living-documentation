// A Project's settings: the keys of its `.living-doc.json` the Module reads and changes. The file keeps the original's
// format (docs/adr/0003): other keys and their order stay as written.

import type { Json } from "@tessello/sdk";
import { normalizeSuggestions } from "./tagMarkers.ts";
import { normalizePalette, type TablePalette } from "./tablePalette.ts";
import { DEFAULT_VISIBILITY, NotFound, type Project, Refused, type TreeVisibility } from "./project.ts";

/** The Project's metadata file, shared with the original application. */
export const SETTINGS_FILE = ".living-doc.json";

export interface ProjectSettings {
  /** The original's `markdownSoftBreaks`: every newline in a Document is a line break. On unless the file says false. */
  softBreaks: boolean;
  /** The Tree's `treeShownExtensions` and `treeExcluded`: which files it shows and which names count as hidden. */
  visibility: TreeVisibility;
  /** The original's `tagSuggestions`: the texts offered when inserting a Tag marker (normalized; invalid entries dropped). */
  markerSuggestions: string[];
  /** The `colorPalette` key: the accents the User chose for the five predefined table colours (`#rrggbb` by name; a colour missing from it keeps today's). */
  tablePalette: TablePalette;
  /** The `checkIntervalSeconds` key: how often the visible View checks the Project for changes made outside; 0 turns the periodic check off. */
  checkIntervalSeconds: number;
}

/** The periodic check of a Project without `checkIntervalSeconds`, in seconds. */
export const DEFAULT_CHECK_SECONDS = 5;
/** The longest interval kept, a day: a longer one is read as this (a timer cannot wait much past 24 days). */
export const MAX_CHECK_SECONDS = 86_400;

/** The shortest interval kept: a positive value below it is read as it, so that a typo does not make the View list the folder without pause. */
export const MIN_CHECK_SECONDS = 1;

/** The check interval a value gives: 0, or a number from 1 second to a day (a value outside is read as the nearest); anything else gives the default. */
export function normalizeCheckSeconds(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return DEFAULT_CHECK_SECONDS;
  if (value === 0) return 0;
  return Math.min(Math.max(value, MIN_CHECK_SECONDS), MAX_CHECK_SECONDS);
}

/** What a Project without the file, or with a malformed one, has: the original's defaults. */
export const DEFAULT_SETTINGS: ProjectSettings = { softBreaks: true, visibility: DEFAULT_VISIBILITY, markerSuggestions: [], tablePalette: {}, checkIntervalSeconds: DEFAULT_CHECK_SECONDS };

/** The settings file with its version; null when it does not exist. Other read failures propagate. */
const readFile = (project: Project) =>
  project.read(SETTINGS_FILE).catch((error: unknown) => {
    if (error instanceof NotFound) return null;
    throw error;
  });

const isObject = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The parsed object of a settings file's text, or null when it is not JSON or not an object. */
function parseObject(text: string): Record<string, Json> | null {
  try {
    const data: unknown = JSON.parse(text);
    return isObject(data) ? data : null;
  } catch {
    return null;
  }
}

/** The strings of a JSON array, or null when the value is not an array of strings. */
const stringList = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === "string") ? (value as string[]) : null;

/** Extensions as the Tree compares them: trimmed, no leading dot, lower case, empty items dropped. */
const normalizeExtensions = (list: string[]) => list.map((item) => item.trim().replace(/^\./, "").toLowerCase()).filter(Boolean);

/** Excluded names as the Tree compares them: trimmed, empty items dropped, otherwise exact. */
const normalizeNames = (list: string[]) => list.map((item) => item.trim()).filter(Boolean);

/** The Project's settings; a missing, malformed or odd file, or a value that is not a boolean (or, for the Tree's lists, not an array of strings; for the check interval, not a number from 0 up), gives the default. Other read failures propagate. */
export async function readSettings(project: Project): Promise<ProjectSettings> {
  const file = await readFile(project);
  const data = file ? parseObject(file.text) : null;
  const value = data?.markdownSoftBreaks;
  const shown = stringList(data?.treeShownExtensions);
  const excluded = stringList(data?.treeExcluded);
  const tags = stringList(data?.tagSuggestions);
  return {
    softBreaks: typeof value === "boolean" ? value : DEFAULT_SETTINGS.softBreaks,
    visibility: {
      shownExtensions: shown ? normalizeExtensions(shown) : DEFAULT_VISIBILITY.shownExtensions,
      excluded: excluded ? normalizeNames(excluded) : DEFAULT_VISIBILITY.excluded,
    },
    markerSuggestions: tags ? normalizeSuggestions(tags).texts : [],
    tablePalette: normalizePalette(data?.colorPalette),
    checkIntervalSeconds: normalizeCheckSeconds(data?.checkIntervalSeconds),
  };
}

/** The indentation a JSON text uses (tab or spaces of its first indented line), two spaces when it has none. */
const indentOf = (text: string) => text.match(/^([ \t]+)\S/m)?.[1] ?? "  ";

/**
 * Rewrites the Project's settings file with `change` applied to its object, leaving the other keys, their order and the
 * file's indentation as written. A change that returns null leaves a missing file missing. Written at the version read:
 * rejects with Conflict when the file changed meanwhile, and with Refused("invalidSettings"), the file untouched, when
 * it is not a JSON object.
 */
async function rewriteSettings(project: Project, change: (settings: Record<string, Json>) => Record<string, Json> | null): Promise<void> {
  const file = await readFile(project);
  const settings = file ? parseObject(file.text) : {};
  if (!settings) throw new Refused("invalidSettings");
  const changed = change(settings);
  if (!changed) return;
  const text = `${JSON.stringify(changed, null, file ? indentOf(file.text) : "  ")}\n`;
  await project.save(SETTINGS_FILE, text, file?.version ?? null);
}

/**
 * Sets `key` to `value` in the Project's settings file, leaving every other key, their order and the file's indentation
 * as written. Creates the file when it is missing. Written at the version read: rejects with Conflict when the file
 * changed meanwhile, and with Refused("invalidSettings"), the file untouched, when it is not a JSON object.
 */
export const changeSetting = (project: Project, key: string, value: Json): Promise<void> => rewriteSettings(project, (settings) => ({ ...settings, [key]: value }));

/** Turns "every newline is a line break" on or off for the Project. */
export const setSoftBreaks = (project: Project, on: boolean) => changeSetting(project, "markdownSoftBreaks", on);

/** Sets the extensions of the other files the Tree shows (normalized: no dot, lower case, no empty item). */
export const setShownExtensions = (project: Project, list: string[]) => changeSetting(project, "treeShownExtensions", normalizeExtensions(list));

/** Sets the names of the folders and files, at any depth, the Tree treats as hidden (trimmed, no empty item). */
export const setExcluded = (project: Project, list: string[]) => changeSetting(project, "treeExcluded", normalizeNames(list));

/** Sets the Project's Tag marker suggestions (normalized: `<# #>` off, spaces collapsed, duplicates and invalid texts out). */
export const setMarkerSuggestions = (project: Project, texts: string[]) => changeSetting(project, "tagSuggestions", normalizeSuggestions(texts).texts);

/** Sets how often, in seconds, the visible View checks the Project for changes made outside (normalized: 0, or 1 to 86400). */
export const setCheckInterval = (project: Project, seconds: number) => changeSetting(project, "checkIntervalSeconds", normalizeCheckSeconds(seconds));

/**
 * Sets the accents of the five table colours, written in colour order with only the valid entries. An empty palette
 * removes the `colorPalette` key (the defaults are back) and creates no file.
 */
export function setTablePalette(project: Project, palette: TablePalette): Promise<void> {
  const normalized = normalizePalette(palette);
  const entries = Object.entries(normalized);
  return rewriteSettings(project, (settings) => {
    if (entries.length) return { ...settings, colorPalette: Object.fromEntries(entries) };
    if (!("colorPalette" in settings)) return null;
    const { colorPalette: _removed, ...rest } = settings;
    return rest;
  });
}

/** The items of a comma-separated text, trimmed, empty ones dropped; otherwise as typed. */
export const parseList = (text: string): string[] =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

/** A list as the dialog shows it: items joined with ", ". */
export const formatList = (list: string[]): string => list.join(", ");
