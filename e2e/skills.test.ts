// The AI skills tag and popup (ticket 49, docs/spec/ai-skills.md rules 7 and 8). Like every journey in the View, none may
// change the page address (the View is an about:srcdoc page in the Host).

import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { until } from "@tessello/sdk/testing";
import type { Page } from "playwright";
import { useBrowser, withProject as connected } from "./living-documentation.ts";

useBrowser();

let opened: { page: Page; address: string } | null = null;
const withProject: typeof connected = async (...args) => {
  const project = await connected(...args);
  opened = { page: project.page, address: project.page.url() };
  return project;
};
afterEach(() => {
  if (opened) assert.equal(opened.page.url(), opened.address, "the page address changed");
  opened = null;
});

const skill = (name: string, description: string, body = `# ${name}\n\nSteps of ${name}.\n`) => `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;
const files = {
  "a.md": "# Alpha\n",
  ".claude/skills/tdd/SKILL.md": skill("tdd", "Test-driven development", "# Red green\n\nWrite the **failing** test first, see [the docs](https://example.com/x).\n"),
  ".agents/skills/tdd/SKILL.md": skill("tdd", "Test-driven development"),
  ".agents/skills/grill/SKILL.md": skill("grill", "Interview me about a plan"),
  "skills-lock.json": JSON.stringify({ version: 1, skills: { tdd: { source: "mattpocock/skills" } } }),
};

const tag = (page: Page) => page.getByRole("button", { name: /^AI skills · \d+$/ });
const popup = (page: Page) => page.getByRole("dialog", { name: /^AI skills/ });
const names = (page: Page) => popup(page).locator("li .skill-name").allInnerTexts();
const open = async (page: Page) => {
  await tag(page).click();
  await popup(page).waitFor();
};

describe("the AI skills tag", () => {
  test("is absent when the Project has no skills", async () => {
    const { page } = await withProject({ "a.md": "# Alpha\n" });
    await page.getByRole("heading", { level: 1, name: "Alpha" }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await tag(page).count(), 0);
  });

  test("shows the count of skills, merged across folders", async () => {
    const { page } = await withProject(files);
    await tag(page).waitFor();
    assert.equal(await tag(page).innerText(), "AI skills · 2");
  });

  test("a skill an agent adds on disk raises the count after a check", async () => {
    const { page, host, disk } = await withProject(files);
    await tag(page).waitFor();
    host.folders.write(disk, ".claude/skills/new/SKILL.md", skill("new", "Fresh"));
    await until(async () => (await tag(page).innerText()) === "AI skills · 3", "the count becomes 3");
  });
});

describe("the AI skills popup", () => {
  test("lists each skill with its description, harnesses, origin and locations", async () => {
    const { page } = await withProject(files);
    await open(page);
    assert.deepEqual(await names(page), ["grill", "tdd"]);
    const row = popup(page).locator("li[data-skill=tdd]");
    assert.match(await row.innerText(), /Test-driven development/);
    assert.match(await row.innerText(), /Claude Code/);
    assert.match(await row.innerText(), /Codex/);
    assert.match(await row.innerText(), /from mattpocock\/skills/);
    assert.match(await row.innerText(), /\.claude\/skills\/tdd\/SKILL\.md/);
    assert.match(await row.innerText(), /\.agents\/skills\/tdd\/SKILL\.md/);
    assert.doesNotMatch(await popup(page).locator("li[data-skill=grill]").innerText(), /from /);
  });

  test("the search matches names and descriptions", async () => {
    const { page } = await withProject(files);
    await open(page);
    await popup(page).getByRole("searchbox").fill("INTERVIEW");
    assert.deepEqual(await names(page), ["grill"]);
    await popup(page).getByRole("searchbox").fill("zzz");
    await popup(page).getByText("No skill matches").waitFor();
  });

  test("unchecking harnesses hides the skills only they read", async () => {
    const { page } = await withProject(files);
    await open(page);
    // grill lives in .agents/skills only: no Claude Code.
    await popup(page).getByLabel("Codex").uncheck();
    await popup(page).getByLabel("Gemini CLI").uncheck();
    await popup(page).getByLabel("Cursor").uncheck();
    await popup(page).getByLabel("OpenCode").uncheck();
    await popup(page).getByLabel("GitHub Copilot").uncheck();
    assert.deepEqual(await names(page), ["tdd"]);
    await popup(page).getByLabel("Claude Code").uncheck();
    await popup(page).getByText("No skill matches").waitFor();
  });

  test("a click on a skill shows its rendered SKILL.md, and Back returns to the list with the search kept", async () => {
    const { page } = await withProject(files);
    await open(page);
    await popup(page).getByRole("searchbox").fill("test");
    await popup(page).getByRole("button", { name: "tdd" }).click();
    await popup(page).getByRole("heading", { level: 1, name: "Red green" }).waitFor();
    assert.equal(await popup(page).locator("article strong").innerText(), "failing");
    await popup(page).getByRole("link", { name: "the docs" }).click();
    await popup(page).getByRole("button", { name: /Back to skills/ }).click();
    assert.equal(await popup(page).getByRole("searchbox").inputValue(), "test");
    assert.deepEqual(await names(page), ["tdd"]);
  });

  test("Escape closes it", async () => {
    const { page } = await withProject(files);
    await open(page);
    await page.keyboard.press("Escape");
    await popup(page).waitFor({ state: "detached" });
  });

  test("Close closes it", async () => {
    const { page } = await withProject(files);
    await open(page);
    await popup(page).getByRole("button", { name: "Close" }).click();
    await popup(page).waitFor({ state: "detached" });
  });
});
