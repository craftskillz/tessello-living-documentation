// The AI skills of a Project (docs/spec/ai-skills.md), found in its folder on the Test Host's disk.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { connect, type Files, type Folder } from "@tessello/sdk";
import { createTestHost } from "@tessello/sdk/testing";
import { findSkills, SKILLS_FOLDERS, touchesSkills } from "../src/lib/skills.ts";

/** The skills found in a Project folder holding `files`; a file whose path contains `unreadable` cannot be read. */
async function skillsOf(files: Record<string, string | Uint8Array>, unreadable?: string) {
  const host = createTestHost({ module: { id: "@craftskillz/living-documentation", version: "0.0.1" }, permissions: { folders: true } });
  host.folders.choose(host.folders.create("docs", files));
  const module = await connect({ transport: host.mount({ surface: "view" }).transport });
  const folder = (await module.folders.request())!;
  const read = ((f: Folder, path: string, options?: { as?: "text" }) =>
    unreadable && path.includes(unreadable) ? Promise.reject(new Error("unreadable")) : module.files.read(f, path, options)) as Files["read"];
  return findSkills({ ...module.files, read }, folder);
}

const skill = (name: string, description?: string) => `---\nname: ${name}\n${description ? `description: ${description}\n` : ""}---\nBody of ${name}.\n`;

describe("the skills folders", () => {
  const expected: Record<string, string[]> = {
    ".claude/skills": ["Claude Code", "Cursor", "OpenCode", "GitHub Copilot"],
    ".agents/skills": ["Codex", "Gemini CLI", "Cursor", "OpenCode", "GitHub Copilot"],
    ".codex/skills": ["Codex", "Cursor"],
    ".github/skills": ["GitHub Copilot"],
    ".cursor/skills": ["Cursor"],
    ".gemini/skills": ["Gemini CLI"],
    ".opencode/skills": ["OpenCode"],
  };

  test("the table lists the seven folders in priority order", () => {
    assert.deepEqual(SKILLS_FOLDERS.map((each) => each.folder), Object.keys(expected));
  });

  for (const [folder, harnesses] of Object.entries(expected)) {
    test(`a skill in ${folder} is read by ${harnesses.join(", ")}`, async () => {
      const skills = await skillsOf({ [`${folder}/tdd/SKILL.md`]: skill("tdd", "Test first") });

      assert.deepEqual(skills.map((each) => ({ id: each.id, harnesses: each.harnesses, locations: each.locations })), [
        { id: "tdd", harnesses, locations: [`${folder}/tdd/SKILL.md`] },
      ]);
    });
  }
});

describe("a skill", () => {
  test("takes its name and description from the frontmatter, and its body is the text after it", async () => {
    const [found] = await skillsOf({ ".agents/skills/tdd/SKILL.md": skill("Test Driven", "Red, green") });

    assert.equal(found?.name, "Test Driven");
    assert.equal(found?.id, "tdd");
    assert.equal(found?.description, "Red, green");
    assert.equal(found?.body, "Body of Test Driven.\n");
  });

  test("without a name it takes its folder's name, without a description it has none", async () => {
    const [found] = await skillsOf({ ".agents/skills/plain/SKILL.md": "# Just text\n" });

    assert.equal(found?.name, "plain");
    assert.equal(found?.description, null);
    assert.equal(found?.body, "# Just text\n");
  });

  test("with bad YAML it is still listed, under its folder's name, with the text after the frontmatter", async () => {
    const [found] = await skillsOf({ ".agents/skills/broken/SKILL.md": "---\nname: [unclosed\ndescription: nope\n---\nStill here.\n" });

    assert.equal(found?.name, "broken");
    assert.equal(found?.description, null);
    assert.equal(found?.body, "Still here.\n");
  });

  test("is not one when its SKILL.md lies deeper, or when its folder has none", async () => {
    const skills = await skillsOf({
      ".agents/skills/group/inner/SKILL.md": skill("inner"),
      ".agents/skills/empty/README.md": "# no skill\n",
      ".agents/skills/SKILL.md": skill("loose"),
    });

    assert.deepEqual(skills, []);
  });

  test("found in several skills folders is one skill, merged", async () => {
    const skills = await skillsOf({
      ".agents/skills/tdd/SKILL.md": skill("From agents", "Agents text"),
      ".claude/skills/tdd/SKILL.md": skill("From claude", "Claude text"),
    });

    assert.equal(skills.length, 1);
    assert.deepEqual(skills[0], {
      name: "From claude",
      id: "tdd",
      description: "Claude text",
      harnesses: ["Claude Code", "Cursor", "OpenCode", "GitHub Copilot", "Codex", "Gemini CLI"],
      locations: [".claude/skills/tdd/SKILL.md", ".agents/skills/tdd/SKILL.md"],
      origin: null,
      body: "Body of From claude.\n",
    });
  });

  test("an unreadable SKILL.md skips that skill only", async () => {
    const skills = await skillsOf({ ".agents/skills/good/SKILL.md": skill("good"), ".agents/skills/bad/SKILL.md": skill("bad") }, "/bad/");

    assert.deepEqual(skills.map((each) => each.id), ["good"]);
  });

  test("whose first copy is unreadable takes the next copy's text and keeps both locations", async () => {
    const [found, ...others] = await skillsOf(
      { ".claude/skills/tdd/SKILL.md": skill("From claude"), ".agents/skills/tdd/SKILL.md": skill("From agents", "Agents text") },
      ".claude/",
    );

    assert.equal(others.length, 0);
    assert.equal(found?.name, "From agents");
    assert.equal(found?.description, "Agents text");
    assert.deepEqual(found?.locations, [".claude/skills/tdd/SKILL.md", ".agents/skills/tdd/SKILL.md"]);
    assert.deepEqual(found?.harnesses, ["Claude Code", "Cursor", "OpenCode", "GitHub Copilot", "Codex", "Gemini CLI"]);
  });
});

describe("the list of skills", () => {
  test("is empty for a Project without a skills folder", async () => {
    assert.deepEqual(await skillsOf({ "readme.md": "# Hi\n" }), []);
  });

  test("is sorted by name, ignoring case and accents", async () => {
    const skills = await skillsOf({
      ".agents/skills/b/SKILL.md": skill("Zeta"),
      ".agents/skills/c/SKILL.md": skill("alpha"),
      ".agents/skills/d/SKILL.md": skill("Écrire"),
      ".agents/skills/e/SKILL.md": skill("Beta"),
    });

    assert.deepEqual(skills.map((each) => each.name), ["alpha", "Beta", "Écrire", "Zeta"]);
  });
});

describe("the origin of a skill", () => {
  const files = { ".agents/skills/tdd/SKILL.md": skill("tdd"), ".agents/skills/mine/SKILL.md": skill("mine") };

  test("is the source its entry names in skills-lock.json", async () => {
    const skills = await skillsOf({ ...files, "skills-lock.json": JSON.stringify({ version: 1, skills: { tdd: { source: "mattpocock/skills", hash: "x" } } }) });

    assert.deepEqual(skills.map((each) => [each.id, each.origin]), [["mine", null], ["tdd", "mattpocock/skills"]]);
  });

  test("is ignored when the lock file is malformed", async () => {
    for (const lock of ["{ not json", "[]", JSON.stringify({ skills: { tdd: "mattpocock/skills" } }), JSON.stringify({ skills: null })]) {
      const skills = await skillsOf({ ...files, "skills-lock.json": lock });
      assert.deepEqual(skills.map((each) => each.origin), [null, null], lock);
    }
  });
});

describe("a change that touches the skills", () => {
  test("is one to the lock file or inside a skills folder, not elsewhere", () => {
    assert.deepEqual(
      ["skills-lock.json", ".claude/skills/tdd/SKILL.md", ".github/skills/x/notes.md", "guide/skills-lock.json", ".claude/settings.json", "skills/tdd/SKILL.md"].map(touchesSkills),
      [true, true, true, false, false, false],
    );
  });
});
