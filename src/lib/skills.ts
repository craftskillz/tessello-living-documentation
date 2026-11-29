// The AI skills of a Project (docs/spec/ai-skills.md): the `<name>/SKILL.md` folders found directly in the skills folders
// of the harnesses, at the Project folder's root. Read-only, and only through the Project folder grant.

import type { Files, Folder } from "@tessello/sdk";
import { parseDocument } from "./document.ts";

/** An AI coding tool that reads skills. */
export type Harness = "Claude Code" | "Codex" | "Cursor" | "OpenCode" | "GitHub Copilot" | "Gemini CLI";

/** The skills folders at a Project root and the harnesses that read each one, in priority order: the only place to change when a convention changes. */
export const SKILLS_FOLDERS: readonly { folder: string; harnesses: readonly Harness[] }[] = [
  { folder: ".claude/skills", harnesses: ["Claude Code", "Cursor", "OpenCode", "GitHub Copilot"] },
  { folder: ".agents/skills", harnesses: ["Codex", "Gemini CLI", "Cursor", "OpenCode", "GitHub Copilot"] },
  { folder: ".codex/skills", harnesses: ["Codex", "Cursor"] },
  { folder: ".github/skills", harnesses: ["GitHub Copilot"] },
  { folder: ".cursor/skills", harnesses: ["Cursor"] },
  { folder: ".gemini/skills", harnesses: ["Gemini CLI"] },
  { folder: ".opencode/skills", harnesses: ["OpenCode"] },
];

/** One AI skill, the copies found in several skills folders merged. */
export interface Skill {
  /** The frontmatter `name`, else the skill folder's name. */
  name: string;
  /** The skill folder's name (the merge key). */
  id: string;
  description: string | null;
  /** Union of the harnesses of every folder it was found in, in a stable order (the order of first appearance in SKILLS_FOLDERS). */
  harnesses: Harness[];
  /** Project paths of each SKILL.md it was found at, in table order, e.g. ".agents/skills/tdd/SKILL.md". */
  locations: string[];
  /** `source` of its entry in `skills-lock.json` at the Project root, else null. */
  origin: string | null;
  /** The SKILL.md text without its frontmatter (of the first location). */
  body: string;
}

const LOCK_FILE = "skills-lock.json";

/** Whether a change to the file at `path` (relative to the Project folder) can change the skills found: the lock file, or a file in a skills folder. */
export const touchesSkills = (path: string): boolean => path === LOCK_FILE || SKILLS_FOLDERS.some((each) => path.startsWith(`${each.folder}/`));

/** The paths of the SKILL.md files directly inside the folders of `folder`'s skills folder `root`; none when it does not exist. */
async function skillFiles(files: Files, folder: Folder, root: string): Promise<string[]> {
  try {
    const entries = await files.list(folder, root);
    const found = entries.flatMap((entry) => {
      const match = entry.kind === "file" ? /^([^/]+)\/SKILL\.md$/.exec(entry.path.slice(root.length + 1)) : null;
      return entry.path.startsWith(`${root}/`) && match ? [entry.path] : [];
    });
    return found.sort();
  } catch {
    // `not_found` (no such skills folder) or an unreadable one: it holds no skills.
    return [];
  }
}

/** The `source` of each skill named in `skills-lock.json`, by skill folder name; empty when the file is missing or malformed. */
async function originsOf(files: Files, folder: Folder): Promise<Map<string, string>> {
  const origins = new Map<string, string>();
  try {
    const lock: unknown = JSON.parse((await files.read(folder, LOCK_FILE)).content);
    const skills = typeof lock === "object" && lock !== null ? (lock as { skills?: unknown }).skills : null;
    if (typeof skills !== "object" || skills === null || Array.isArray(skills)) return origins;
    for (const [id, entry] of Object.entries(skills)) {
      const source = typeof entry === "object" && entry !== null ? (entry as { source?: unknown }).source : null;
      if (typeof source === "string" && source.trim() !== "") origins.set(id, source.trim());
    }
  } catch {
    origins.clear();
  }
  return origins;
}

/** Every AI skill of the Project folder, sorted by name (case and accents ignored). Never rejects for a missing folder, an unreadable file or bad YAML. */
export async function findSkills(files: Files, folder: Folder): Promise<Skill[]> {
  const [origins, listings] = await Promise.all([originsOf(files, folder), Promise.all(SKILLS_FOLDERS.map((each) => skillFiles(files, folder, each.folder)))]);
  // Every copy of each skill first, in table order: its locations and harnesses.
  const copies = new Map<string, { harnesses: Harness[]; locations: string[] }>();
  for (const [index, paths] of listings.entries()) {
    for (const path of paths) {
      const id = path.split("/").at(-2)!;
      const found = copies.get(id) ?? { harnesses: [], locations: [] };
      copies.set(id, found);
      found.locations.push(path);
      for (const harness of SKILLS_FOLDERS[index]!.harnesses) if (!found.harnesses.includes(harness)) found.harnesses.push(harness);
    }
  }
  // Then its name, description and text from the first copy that can be read; none readable leaves it out.
  const byId = new Map<string, Skill>();
  for (const [id, { harnesses, locations }] of copies) {
    for (const path of locations) {
      const text = await files.read(folder, path).then((file) => file.content, () => null);
      if (text === null) continue;
      const model = parseDocument(text, path);
      const fields: Record<string, unknown> = model.frontmatter.valid ? model.frontmatter.fields : {};
      const name = typeof fields.name === "string" && fields.name.trim() !== "" ? fields.name.trim() : id;
      byId.set(id, { name, id, description: model.frontmatter.valid ? model.description : null, harnesses, locations, origin: origins.get(id) ?? null, body: model.body });
      break;
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
