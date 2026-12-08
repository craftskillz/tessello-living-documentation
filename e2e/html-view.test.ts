import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, describe, test } from "node:test";
import { until } from "@tessello/sdk/testing";
import { useBrowser, withProject, type Opened } from "./living-documentation.ts";

useBrowser();

/** The open View and its address: after every journey, the address must not have changed (an about:srcdoc page in the Host). */
let watched: { page: Opened["page"]; address: string } | null = null;

async function project(...args: Parameters<typeof withProject>) {
  const opened = await withProject(...args);
  watched = { page: opened.page, address: opened.page.url() };
  return opened;
}

afterEach(() => {
  if (watched) assert.equal(watched.page.url(), watched.address);
  watched = null;
});

/** A 1x1 PNG. */
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64"));

const GUIDE = [
  "---",
  "title: Guide",
  "html_template: article",
  "---",
  "# Guide to things",
  "",
  "The lead paragraph.",
  "",
  "## First part",
  "",
  "<!-- quote-type: info -->",
  "> Careful",
  "",
  "A <# todo #> marker.",
  "",
  "![pic](pic.png)",
  "",
  "## Second part",
  "",
  "Last words.",
  "",
].join("\n");

const choose = async (page: Opened["page"], name: string) => page.getByRole("dialog", { name: "Choose an HTML template" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();

describe("the template dialog", () => {
  test("Generate as HTML on a Document without frontmatter writes only the frontmatter on top", async () => {
    const { page, host, disk } = await project({ "a.md": "# A\n\nBody.\n" });
    await page.getByRole("button", { name: "Generate as HTML" }).click();
    const dialog = page.getByRole("dialog", { name: "Choose an HTML template" });
    await dialog.getByText("A template only changes the presentation: the content remains that of this document.").waitFor();
    assert.deepEqual(await dialog.getByRole("group").evaluateAll((each) => each.map((one) => one.querySelector("legend")?.textContent)), ["Interviews", "Articles"]);

    await choose(page, "Interview sheet");

    await page.getByRole("button", { name: "View as HTML" }).waitFor();
    assert.equal(await dialog.count(), 0);
    assert.equal(host.folders.read(disk, "a.md"), "---\nhtml_template: interview-sheet\n---\n# A\n\nBody.\n");
  });

  test("changing the template changes only that line; the current one chosen again writes nothing", async () => {
    const { page, host, disk } = await project({ "a.md": "---\ntitle: A\nhtml_template: interview-sheet\ncolor: blue\n---\n\n# A\n" });
    await page.getByRole("button", { name: "Change the HTML template" }).click();
    const dialog = page.getByRole("dialog", { name: "Choose an HTML template" });
    await dialog.getByText("Current template").waitFor();

    await choose(page, "Interview sheet");
    await until(async () => (await dialog.count()) === 0, "the dialog closed");
    assert.equal(host.folders.read(disk, "a.md"), "---\ntitle: A\nhtml_template: interview-sheet\ncolor: blue\n---\n\n# A\n");

    await page.getByRole("button", { name: "Change the HTML template" }).click();
    await choose(page, "Article");
    await until(async () => (await dialog.count()) === 0, "the dialog closed");
    assert.equal(host.folders.read(disk, "a.md"), "---\ntitle: A\nhtml_template: article\ncolor: blue\n---\n\n# A\n");
  });

  test("Escape and Close leave the file alone", async () => {
    const { page, host, disk } = await project({ "a.md": "# A\n" });
    await page.getByRole("button", { name: "Generate as HTML" }).click();
    const dialog = page.getByRole("dialog", { name: "Choose an HTML template" });
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await until(async () => (await dialog.count()) === 0, "closed by Escape");
    await page.getByRole("button", { name: "Generate as HTML" }).click();
    await dialog.getByRole("button", { name: "Close" }).click();
    await until(async () => (await dialog.count()) === 0, "closed by Close");
    assert.equal(host.folders.read(disk, "a.md"), "# A\n");
  });

  test("invalid frontmatter: Fix the frontmatter first, the editor opens, the file is untouched", async () => {
    const text = "---\ntitle: [oops\n---\n# A\n";
    const { page, host, disk } = await project({ "a.md": text });
    await page.getByRole("button", { name: "Generate as HTML" }).click();
    await choose(page, "Article");
    await page.getByRole("status").getByText("Fix the frontmatter first").waitFor();
    await page.getByRole("textbox", { name: "Markdown" }).waitFor();
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("a conflict overwrites nothing and tells the User to try again", async () => {
    const { page, host, disk } = await project({ "a.md": "# A\n\nMine.\n" }, { quickChecks: false });
    await page.getByRole("button", { name: "Generate as HTML" }).click();
    await page.getByRole("dialog", { name: "Choose an HTML template" }).waitFor();
    host.folders.write(disk, "a.md", "# A\n\nAgent.\n");

    await choose(page, "Article");

    await page.getByRole("dialog").getByText("This document changed on disk. Try again.").waitFor();
    assert.equal(host.folders.read(disk, "a.md"), "# A\n\nAgent.\n");
    await page.getByText("Agent.").waitFor();
    await choose(page, "Article");
    await page.getByRole("button", { name: "View as HTML" }).waitFor();
    assert.equal(host.folders.read(disk, "a.md"), "---\nhtml_template: article\n---\n# A\n\nAgent.\n");
  });

  test("an unknown template shows Generate as HTML and a note in the dialog", async () => {
    const { page } = await project({ "a.md": "---\nhtml_template: fancy\n---\n# A\n" });
    assert.equal(await page.getByRole("button", { name: "View as HTML" }).count(), 0);
    await page.getByRole("button", { name: "Generate as HTML" }).click();
    await page.getByRole("dialog").getByText("Unknown template “fancy” in this document.").waitFor();
  });

  test("the Folder manifest has no HTML action", async () => {
    const { page } = await project({ "guide/liv-doc-main.md": "---\ntitle: Guide\n---\n\nAbout.\n", "guide/g.md": "# G\n" });
    await page.getByRole("button", { name: "Show hidden items" }).click();
    await page.getByRole("link", { name: "liv-doc-main.md" }).click();
    await page.getByText("Read-only").waitFor();
    assert.equal(await page.getByRole("button", { name: "Generate as HTML" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "View as HTML" }).count(), 0);
  });
});

describe("the HTML view", () => {
  const files = { "guide.md": GUIDE, "pic.png": PNG };

  test("shows the page in place of the reading view and returns with ← Document", async () => {
    const { page } = await project(files);
    await page.getByRole("button", { name: "View as HTML" }).click();
    const view = page.getByRole("region", { name: "HTML view of the document" });
    await view.getByRole("heading", { level: 1, name: "Guide to things" }).waitFor();
    await view.getByText("The lead paragraph.").waitFor();
    await view.getByRole("heading", { name: "First part" }).waitFor();
    await view.getByText("Careful").waitFor();
    await view.locator("mark.ld-tag-marker").waitFor();
    await view.locator('[data-anchor="first-part"]').first().waitFor();
    await view.locator("section#first-part").waitFor();
    await view.locator("img").waitFor();
    await until(async () => (await view.locator("img").getAttribute("src"))?.startsWith("blob:") ?? false, "the image loaded");
    assert.equal(await page.locator("article.document").count(), 0);

    await page.getByRole("button", { name: "← Document" }).click();
    await page.locator("article.document").waitFor();
    assert.equal(await page.getByRole("region", { name: "HTML view of the document" }).count(), 0);
  });

  for (const template of ["article", "interview-sheet"]) {
    test(`${template}: a table's cells keep space on every side, as in the reading view`, async () => {
      const { page } = await project({ "t.md": `---\nhtml_template: ${template}\n---\n# T\n\n## Part\n\n<!-- table-color: info -->\n| Head | Other |\n| -- | -- |\n| a | b |\n` });
      await page.getByRole("button", { name: "View as HTML" }).click();
      const view = page.getByRole("region", { name: "HTML view of the document" });
      for (const cell of [view.locator("thead th").first(), view.locator("tbody td").first()]) {
        await cell.waitFor();
        const padding = await cell.evaluate((element) => {
          const style = getComputedStyle(element);
          return { top: parseFloat(style.paddingTop), left: parseFloat(style.paddingLeft) };
        });
        assert.ok(padding.left >= 8, `left padding ${padding.left}`);
        assert.ok(padding.top >= 6, `top padding ${padding.top}`);
      }
    });
  }

  test("a table of contents link scrolls inside the page", async () => {
    const filler = Array.from({ length: 80 }, (_, i) => `Line ${i}.\n`).join("\n");
    const { page } = await project({ "g.md": `---\nhtml_template: article\n---\n# T\n\n## One\n\n${filler}\n## Two\n\n${filler}\n` });
    await page.getByRole("button", { name: "View as HTML" }).click();
    const view = page.getByRole("region", { name: "HTML view of the document" });
    await view.locator('[data-anchor="two"]').first().click();
    await until(async () => (await view.locator("section#two").boundingBox())!.y < 400, "scrolled to the section");
  });

  test("an agent writing an unknown template shows the message and Choose a template; the file keeps its value", async () => {
    const { page, host, disk } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n\n## S\n\nText.\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).getByText("Text.").waitFor();
    const agent = "---\nhtml_template: fancy\n---\n# A\n\n## S\n\nText.\n";

    host.folders.write(disk, "a.md", agent);

    await page.getByText("This document asks for the HTML template “fancy”, which does not exist.").waitFor();
    await page.getByRole("button", { name: "Choose a template" }).click();
    await page.getByRole("dialog", { name: "Choose an HTML template" }).waitFor();
    assert.equal(host.folders.read(disk, "a.md"), agent);
  });

  test("an agent removing the template shows that the document has none", async () => {
    const { page, host, disk } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).waitFor();
    host.folders.write(disk, "a.md", "# A\n");
    await page.getByText("This document has no HTML template.").waitFor();
  });

  test("Change the HTML template from the HTML view re-renders the page", async () => {
    const { page } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n\n## S\n\nText.\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    const view = page.getByRole("region", { name: "HTML view of the document" });
    await view.locator(".article-header").waitFor();
    await page.getByRole("button", { name: "Change the HTML template" }).click();
    await choose(page, "Interview sheet");
    await view.locator(".sheet-header").waitFor();
  });

  test("opening another Document from the Tree shows its reading view", async () => {
    const { page } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n", "b.md": "# Bee\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).waitFor();
    await page.getByRole("navigation", { name: "Documents" }).getByRole("link", { name: "b.md" }).click();
    await page.getByRole("heading", { level: 1, name: "Bee" }).waitFor();
    assert.equal(await page.getByRole("region", { name: "HTML view of the document" }).count(), 0);
  });

  test("a link to another Document leaves the HTML view and follows the link", async () => {
    const { page } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n\n## S\n\nSee [bee](b.md).\n", "b.md": "# Bee\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).getByRole("link", { name: "bee" }).click();
    await page.getByRole("heading", { level: 1, name: "Bee" }).waitFor();
    assert.equal(await page.getByRole("region", { name: "HTML view of the document" }).count(), 0);
  });
});

describe("links in the HTML view", () => {
  const T = "---\nhtml_template: article\n---\n";
  const filler = Array.from({ length: 80 }, (_, i) => `Line ${i}.\n`).join("\n");
  const region = (page: Opened["page"]) => page.getByRole("region", { name: "HTML view of the document" });

  test("a link to a Document with a template opens its HTML view, and Back returns to the HTML view", async () => {
    const { page } = await project({ "a.md": `${T}# Alpha\n\n## S\n\n[to bee](?doc=b)\n`, "b.md": `${T}# Bee\n\n## T\n\nBee text.\n` });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    await page.getByRole("button", { name: "View as HTML" }).click();
    await region(page).getByRole("link", { name: "to bee" }).click();
    await region(page).getByText("Bee text.").waitFor();
    assert.equal(await page.locator("article.document").count(), 0);

    await page.getByRole("group", { name: "Back to" }).getByRole("button", { name: "← Alpha" }).click();
    await region(page).getByRole("link", { name: "to bee" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "← Alpha" }).count(), 0);
  });

  test("a link to a Document without a template opens its reading view, and Back returns to the HTML view", async () => {
    const { page } = await project({ "a.md": `${T}# Alpha\n\n## S\n\n[to cee](?doc=c)\n`, "c.md": "# Cee\n\nPlain.\n" });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    await page.getByRole("button", { name: "View as HTML" }).click();
    await region(page).getByRole("link", { name: "to cee" }).click();
    await page.getByRole("heading", { level: 1, name: "Cee" }).waitFor();
    assert.equal(await region(page).count(), 0);

    await page.getByRole("button", { name: "← Alpha" }).click();
    await region(page).getByRole("link", { name: "to cee" }).waitFor();
  });

  test("from the reading view, a link to a templated Document opens its reading view, and Back returns to reading", async () => {
    const { page } = await project({ "a.md": "# Alpha\n\n[to bee](?doc=b)\n", "b.md": `${T}# Bee\n\n## T\n\nBee text.\n` });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    await page.getByRole("link", { name: "to bee" }).click();
    await page.getByRole("heading", { level: 1, name: "Bee" }).waitFor();
    assert.equal(await region(page).count(), 0);

    await page.getByRole("button", { name: "← Alpha" }).click();
    await page.getByRole("heading", { level: 1, name: "Alpha" }).waitFor();
    assert.equal(await region(page).count(), 0);
  });

  test("a link to a missing Document leaves the HTML view in place with the message", async () => {
    const { page } = await project({ "a.md": `${T}# Alpha\n\n## S\n\n[gone](?doc=nope)\n` });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    await page.getByRole("button", { name: "View as HTML" }).click();
    await region(page).getByRole("link", { name: "gone" }).click();
    await page.getByText(/nope/).first().waitFor();
    await region(page).getByRole("link", { name: "gone" }).waitFor();
    assert.equal(await page.getByRole("group", { name: "Back to" }).count(), 0);
  });

  test("a link with an anchor scrolls to that section of the target's HTML view", async () => {
    const { page } = await project({
      "a.md": `${T}# Alpha\n\n## S\n\n[x](?doc=b#second-part)\n`,
      "b.md": `${T}# Bee\n\n## First part\n\n${filler}\n## Second part\n\nEnd.\n\n${filler}`,
    });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    await page.getByRole("button", { name: "View as HTML" }).click();
    await region(page).getByRole("link", { name: "x" }).click();
    await region(page).locator("section#second-part").waitFor();
    await until(async () => (await region(page).locator("section#second-part").boundingBox())!.y < 400, "scrolled to the section");
  });

  test("a link to the open Document only scrolls in its HTML view, without a trail entry", async () => {
    const { page } = await project({ "a.md": `${T}# Alpha\n\n## One\n\n[self](?doc=a#two)\n\n${filler}\n## Two\n\nEnd.\n\n${filler}` });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    await page.getByRole("button", { name: "View as HTML" }).click();
    await region(page).getByRole("link", { name: "self" }).click();
    await until(async () => (await region(page).locator("section#two").boundingBox())!.y < 400, "scrolled to the section");
    assert.equal(await page.getByRole("group", { name: "Back to" }).count(), 0);
  });
});

const FRONT = "---\nhtml_template: article\n---\n";
const doc = (body: string) => `${FRONT}# Title\n\n${body}`;
const SOFT_OFF = { ".living-doc.json": '{"markdownSoftBreaks":false}' };
const regionOf = (page: Opened["page"]) => page.getByRole("region", { name: "HTML view of the document" });

async function openHtml(files: Record<string, string | Uint8Array>, options: Parameters<typeof withProject>[1] = {}) {
  const opened = await project(files, options);
  await opened.page.getByRole("button", { name: "View as HTML" }).click();
  const view = regionOf(opened.page);
  await view.locator(".ld-html-page").waitFor();
  return { ...opened, view };
}

/** Double-clicks the first word of a block (it stays selected) and puts the caret right after it. */
async function editAfterFirstWord(page: Opened["page"], block: ReturnType<Opened["page"]["locator"]>) {
  await block.dblclick({ position: { x: 4, y: 6 } });
  await page.locator("[contenteditable]").waitFor();
  await page.keyboard.press("ArrowRight");
}

describe("editing in the HTML view", () => {
  const BODY = "Lead one.\n\n## First\n\nAlpha beta.\n\nOmega.\n\n### Sub\n\nIn sub.\n\n## Second\n\nTail.\n";

  test("a paragraph is edited in place; leaving it writes only its lines, and the page shows it", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, view.locator("p", { hasText: "Alpha beta." }));
    await page.keyboard.type(" Added");
    await page.getByRole("button", { name: "Change the HTML template" }).focus();
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("Alpha beta.", "Alpha Added beta.")), "only that paragraph on disk");
    await view.getByText("Alpha Added beta.").waitFor();
    assert.equal(await view.locator("[contenteditable]").count(), 0);
  });

  test("the scroll position is kept after a save", async () => {
    const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}.\n`).join("\n");
    const { page, host, disk, view } = await openHtml({ "a.md": doc(`## One\n\n${filler}\n## Two\n\nTarget here.\n\n${filler}`) });
    const target = view.locator("p", { hasText: "Target here." });
    await target.scrollIntoViewIfNeeded();
    await editAfterFirstWord(page, target);
    const before = await page.locator("main").first().evaluate((main) => main.scrollTop);
    assert.ok(before > 300);
    await page.keyboard.type(" more");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md")?.includes("Target more here."), "saved");
    await view.getByText("Target more here.").waitFor();
    const after = await page.locator("main").first().evaluate((main) => main.scrollTop);
    assert.ok(Math.abs(after - before) < 5, `scroll ${before} -> ${after}`);
  });

  test("renaming a heading with Enter makes the table of contents follow", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    await view.locator("h2", { hasText: "Second" }).dblclick({ position: { x: 4, y: 6 } });
    await page.keyboard.type("Renamed");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("## Second", "## Renamed")), "heading on disk");
    await view.locator('[data-anchor="renamed"]').first().waitFor();
  });

  test("Escape writes nothing, and an unchanged block writes nothing", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    const text = doc(BODY);
    await editAfterFirstWord(page, view.locator("p", { hasText: "Omega." }));
    await page.keyboard.type(" nope");
    await page.keyboard.press("Escape");
    await view.getByText("Omega.", { exact: true }).waitFor();
    assert.equal(await view.locator("[contenteditable]").count(), 0);
    await editAfterFirstWord(page, view.locator("p", { hasText: "Omega." }));
    await page.keyboard.press("Enter");
    await until(async () => (await view.locator("[contenteditable]").count()) === 0, "closed");
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("emptying a paragraph removes it", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    await view.locator("p", { hasText: "Omega." }).dblclick({ position: { x: 4, y: 6 } });
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("Omega.\n\n", "")), "paragraph removed");
  });

  test("Shift+Enter in a paragraph writes a hard break when soft breaks are off", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY), ...SOFT_OFF });
    await editAfterFirstWord(page, view.locator("p", { hasText: "Omega." }));
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("Next");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("Omega.", "Omega  \nNext.")), "hard break on disk");
  });

  test("a paragraph over two lines shows them without a blank line between while edited", async () => {
    const text = doc("## S\n\nFirst line.\nSecond line.\n");
    for (const files of [{ "a.md": text }, { "a.md": text, ...SOFT_OFF }]) {
      const { page, host, disk, view } = await openHtml(files);
      await editAfterFirstWord(page, view.locator("p", { hasText: "First line." }));
      assert.equal(await view.locator("[contenteditable]").innerText(), "First line.\nSecond line.");
      await page.keyboard.press("Enter");
      await until(async () => (await view.locator("[contenteditable]").count()) === 0, "closed");
      assert.equal(host.folders.read(disk, "a.md"), text);
    }
  });

  test("Shift+Enter in a paragraph writes a bare line ending when soft breaks are on", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, view.locator("p", { hasText: "Omega." }));
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("Next");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("Omega.", "Omega\nNext.")), "line ending on disk");
  });

  test("escaped text opens the section editor instead, and writes nothing", async () => {
    const text = doc("## S\n\nPrix \\*barré\\* ici.\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("p", { hasText: "Prix" }).dblclick();
    await page.getByRole("dialog", { name: "Edit section" }).waitFor();
    assert.equal(host.folders.read(disk, "a.md"), text);
    assert.equal(await view.locator("[contenteditable]").count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Edit section" }).waitFor({ state: "detached" });
    await view.locator("p", { hasText: "Prix" }).waitFor();
  });

  test("an h5 does nothing on double-click", async () => {
    const text = doc("## S\n\n##### Tiny\n\nBody.\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("h5").dblclick();
    assert.equal(await view.locator("[contenteditable], textarea").count(), 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("a list is edited as Markdown in a field: Tab, Shift+Enter, Enter", async () => {
    const text = doc("## S\n\n- a\n- b\n\nAfter.\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("ul").dblclick();
    const field = view.getByRole("textbox", { name: "Markdown of this block" });
    assert.equal(await field.inputValue(), "- a\n- b");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.type("- c");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\n- a\n- b\n  - c\n\nAfter.\n"), "list on disk");
    await view.locator("li", { hasText: "c" }).last().waitFor();
  });

  test("emptying a code block removes it", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc("## S\n\n```\ncode\n```\n\nAfter.\n") });
    await view.locator("pre").dblclick();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Delete");
    await page.keyboard.press("ControlOrMeta+Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\nAfter.\n"), "code removed");
  });

  test("a conflict writes nothing, keeps the edit open and says so", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, view.locator("p", { hasText: "Omega." }));
    await page.keyboard.type(" mine");
    const agent = doc(BODY.replace("Tail.", "Agent tail."));
    host.folders.write(disk, "a.md", agent);
    await page.keyboard.press("Enter");
    await page.getByText("The document changed after opening. Copy your edits and reopen the section to avoid overwriting those changes.").waitFor();
    assert.equal(host.folders.read(disk, "a.md"), agent);
    assert.equal(await view.locator("[contenteditable]").count(), 1);
    assert.match(await view.locator("[contenteditable]").innerText(), /Omega\s+mine\./);
  });

  test("an agent edit during an edit does not redraw the page until the edit closes", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, view.locator("p", { hasText: "Omega." }));
    host.folders.write(disk, "a.md", doc(BODY.replace("Tail.", "Agent tail.")));
    await new Promise((resolve) => setTimeout(resolve, 3000));
    assert.equal(await view.locator("[contenteditable]").count(), 1);
    await page.keyboard.press("Escape");
    await view.getByText("Agent tail.").waitFor();
  });

  test("a link click does nothing and the browser menu stays during an edit", async () => {
    const { page, view } = await openHtml({ "a.md": doc("## S\n\nSee [bee](b.md) now.\n"), "b.md": "# Bee\n" });
    await editAfterFirstWord(page, view.locator("p", { hasText: "See" }));
    await view.getByRole("link", { name: "bee" }).click();
    await view.locator("p", { hasText: "See" }).click({ button: "right" });
    assert.equal(await page.getByRole("dialog", { name: "Edit section" }).count(), 0);
    assert.equal(await page.getByRole("heading", { level: 1, name: "Bee" }).count(), 0);
    assert.equal(await view.locator("[contenteditable]").count(), 1);
  });
});

describe("editing a table cell in the HTML view", () => {
  const ALIGNED = "| A   | B   |\n| --- | --- |\n| one | two |\n| x   | y   |\n";
  const LOOSE = "| A | B |\n|:-:| --- |\n| one | two |\n";
  const cell = (view: ReturnType<typeof regionOf>, text: string) => view.locator("td, th").filter({ hasText: new RegExp(`^${text}$`) });

  async function editCell(page: Opened["page"], view: ReturnType<typeof regionOf>, text: string) {
    await cell(view, text).dblclick();
    await page.locator("[contenteditable]").waitFor();
    await page.keyboard.press("End");
  }

  test("a cell is edited in place and the aligned table is realigned on disk", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(`## S\n\n${ALIGNED}`) });
    await editCell(page, view, "one");
    await page.keyboard.type(" longer");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\n| A          | B   |\n| ---------- | --- |\n| one longer | two |\n| x          | y   |\n"), "realigned on disk");
    await cell(view, "one longer").waitFor();
  });

  test("a table that was not aligned: only that cell changes, and its alignment stays", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(`## S\n\n${LOOSE}`) });
    await editCell(page, view, "one");
    await page.keyboard.type("!");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(`## S\n\n${LOOSE.replace("one", "one!")}`), "only the cell on disk");
    // The page is drawn again from the source: the column keeps its alignment (the template's CSS may restyle it).
    assert.equal(await cell(view, "one!").getAttribute("align"), "center");
  });

  test("a | typed is written \\|", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(`## S\n\n${LOOSE}`) });
    await editCell(page, view, "two");
    await page.keyboard.type("|z");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(`## S\n\n${LOOSE.replace("two", "two\\|z")}`), "escaped pipe on disk");
  });

  test("Shift+Enter writes a <br> and the row stays one line", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc(`## S\n\n${LOOSE}`) });
    await editCell(page, view, "two");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("more");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(`## S\n\n${LOOSE.replace("two", "two<br>more")}`), "br on disk");
  });

  test("a cell with <br> shows one line per break while edited, and an unchanged edit writes nothing", async () => {
    const text = doc("## S\n\n| A |\n|---|\n| x <br> y <br> z |\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("td").dblclick({ position: { x: 4, y: 6 } });
    const field = view.locator("[contenteditable]");
    await field.waitFor();
    assert.equal((await field.innerText()).replace(/ +\n/g, "\n"), "x\ny\nz");
    await page.keyboard.press("Enter");
    await until(async () => (await view.locator("[contenteditable]").count()) === 0, "closed");
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("Escape writes nothing", async () => {
    const text = doc(`## S\n\n${LOOSE}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await editCell(page, view, "one");
    await page.keyboard.type("zzz");
    await page.keyboard.press("Escape");
    await cell(view, "one").waitFor();
    assert.equal(await view.locator("[contenteditable]").count(), 0);
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("an empty cell is filled without the filler space in the Markdown", async () => {
    const { page, host, disk, view } = await openHtml({ "a.md": doc("## S\n\n| A | B |\n| --- | --- |\n| |  two |\n") });
    await view.locator("tbody td").first().dblclick();
    await page.locator("[contenteditable]").waitFor();
    await page.keyboard.type("abc");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\n| A | B |\n| --- | --- |\n| abc |  two |\n"), "filled on disk");
  });

  test("a cell that does not read back as its source opens the whole table's field", async () => {
    const text = doc("## S\n\n| A | B |\n| --- | --- |\n| \\*x\\* | y |\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("tbody td").first().dblclick();
    const field = view.getByRole("textbox", { name: "Markdown of this block" });
    assert.equal(await field.inputValue(), "| A | B |\n| --- | --- |\n| \\*x\\* | y |");
    await page.keyboard.press("Escape");
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("the table's frame opens the whole table's field", async () => {
    // The table now fills the page width, so no mouse position is left outside its cells: a double click that lands on the
    // table's wrapper (as one on its scrolled frame would) is what opens the whole table's field.
    const { view } = await openHtml({ "a.md": doc(`## S\n\n${ALIGNED}`) });
    await view.locator("div.overflow-x-auto").evaluate((wrapper) => wrapper.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, composed: true })));
    await view.getByRole("textbox", { name: "Markdown of this block" }).waitFor();
  });

  test("the check-box column is not edited, the other cells are", async () => {
    const text = doc("## S\n\n<!-- table-checkboxes -->\n|     | Task  |\n| --- | ----- |\n| [x] | Spec  |\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("td.ld-check-cell").dblclick({ position: { x: 2, y: 2 } });
    assert.equal(await view.locator("[contenteditable], textarea").count(), 0);
    await page.getByRole("dialog").count();
    assert.equal(host.folders.read(disk, "a.md"), text);
    await editCell(page, view, "Spec");
    await page.keyboard.type("s");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === text.replace("Spec  ", "Specs "), "task cell on disk");
  });
});

describe("ticking a table's check boxes in the HTML view", () => {
  const TABLE = "<!-- table-checkboxes -->\n|     | Task  |\n| --- | ----- |\n| [x] | Spec  |\n| [ ] | Tests |\n";
  const rowOf = (view: ReturnType<typeof regionOf>, task: string) => view.locator("tr", { hasText: task });
  const checked = (row: ReturnType<typeof regionOf>) => row.locator("input").evaluate((box) => (box as HTMLInputElement).checked);
  const hatched = (row: ReturnType<typeof regionOf>) => row.evaluate((tr) => tr.classList.contains("ld-checked"));

  test("a click ticks the box, hatches the row and writes it; a second click unticks it", async () => {
    const text = doc(`## S\n\n${TABLE}`);
    const { host, disk, view } = await openHtml({ "a.md": text });
    const row = rowOf(view, "Tests");
    assert.equal(await hatched(row), false);
    await row.locator("input").click();
    assert.equal(await hatched(row), true);
    await until(() => host.folders.read(disk, "a.md") === text.replace("| [ ] | Tests", "| [x] | Tests"), "the tick on disk");
    await until(async () => (await checked(row)) && (await hatched(row)), "the box ticked after the new drawing");
    await row.locator("input").click();
    await until(() => host.folders.read(disk, "a.md") === text, "back to [ ] on disk");
    await until(async () => !(await checked(row)) && !(await hatched(row)), "the box unticked after the new drawing");
  });

  test("the page keeps its scroll position when it is drawn again after the tick", async () => {
    const filler = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}.\n`).join("\n");
    const { host, disk, view } = await openHtml({ "a.md": doc(`## S\n\n${filler}\n${TABLE}\n${filler}`) });
    const box = rowOf(view, "Tests").locator("input");
    await box.scrollIntoViewIfNeeded();
    const top = await box.evaluate((el) => el.getBoundingClientRect().top);
    await box.click();
    await until(() => host.folders.read(disk, "a.md")?.includes("| [x] | Tests") === true, "the tick on disk");
    await until(async () => (await checked(rowOf(view, "Tests"))) === true, "the new drawing");
    assert.ok(Math.abs((await box.evaluate((el) => el.getBoundingClientRect().top)) - top) < 2);
  });

  test("a double click on a box opens no edit, of the cell or of the table", async () => {
    const text = doc(`## S\n\n${TABLE}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await rowOf(view, "Tests").locator("input").dblclick();
    assert.equal(await view.locator("[contenteditable], textarea").count(), 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    await until(() => host.folders.read(disk, "a.md") === text, "ticked twice, back as it was");
  });

  test("a refused write puts the box and the row back and says so", async () => {
    const text = doc(`## S\n\n${TABLE}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text }, { quickChecks: false });
    const row = rowOf(view, "Tests");
    // The file changes on disk before the page notices (it looks every 5 seconds): the saved text no longer has the box where the page thinks.
    const agent = doc(`## S\n\nA new paragraph above.\n\n${TABLE}`);
    host.folders.write(disk, "a.md", agent);
    await row.locator("input").click();
    await page.getByText("This passage changed on disk; try again.").waitFor();
    assert.equal(await checked(row), false);
    assert.equal(await hatched(row), false);
    assert.equal(host.folders.read(disk, "a.md"), agent);
  });

  test("the downloaded file's boxes are not clickable", async () => {
    const { page, view } = await openHtml({ "a.md": doc(`## S\n\n${TABLE}`) });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download HTML" }).click()]);
    const html = await readFile((await download.path())!, "utf8");
    assert.equal(html.match(/<input type="checkbox"[^>]* disabled/g)?.length, 2);
    assert.doesNotMatch(html, /data-table-check=/);
    assert.equal(await view.locator("input[disabled]").count(), 0);
  });
});

describe("editing inside Card blocks and column layouts in the HTML view", () => {
  const CARD = "<!-- card: Title -->\n\nCard text here.\n\n<!-- /card -->\n";
  const COLUMNS = "<!-- layout-columns -->\n<!-- col -->\nLeft side.\n<!-- col -->\n- a\n- b\n<!-- /layout-columns -->\n";
  const NESTED = "<!-- card: Outer -->\n\nOuter text.\n\n<!-- card: Inner -->\n\nInner text.\n\n<!-- /card -->\n\n<!-- /card -->\n";
  const sectionEditor = (page: Opened["page"]) => page.getByRole("dialog", { name: "Edit section" });

  test("a paragraph in a Card block is edited in place", async () => {
    const text = doc(`## S\n\n${CARD}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await editAfterFirstWord(page, view.locator(".ld-card-body p", { hasText: "Card text here." }));
    await page.keyboard.type(" Added");
    await page.getByRole("button", { name: "Change the HTML template" }).focus();
    await until(() => host.folders.read(disk, "a.md") === text.replace("Card text here.", "Card Added text here."), "only that paragraph on disk");
  });

  test("a list in a column is edited as Markdown in the field", async () => {
    const text = doc(`## S\n\n${COLUMNS}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator(".ld-column ul").dblclick({ position: { x: 20, y: 6 } });
    const field = view.getByRole("textbox", { name: "Markdown of this block" });
    assert.equal(await field.inputValue(), "- a\n- b");
    await field.fill("- a\n- b\n- c");
    await page.getByRole("button", { name: "Change the HTML template" }).focus();
    await until(() => host.folders.read(disk, "a.md") === text.replace("- b\n", "- b\n- c\n"), "list on disk");
  });

  test("a paragraph in a nested Card block is edited in place", async () => {
    const text = doc(`## S\n\n${NESTED}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await editAfterFirstWord(page, view.locator(".ld-card-body p", { hasText: "Inner text." }));
    await page.keyboard.type(" Added");
    await page.getByRole("button", { name: "Change the HTML template" }).focus();
    await until(() => host.folders.read(disk, "a.md") === text.replace("Inner text.", "Inner Added text."), "only the inner paragraph on disk");
  });

  test("a paragraph in a column layout inside a Card block is edited in place", async () => {
    const text = doc(`## S\n\n<!-- card: Outer -->\n\n${COLUMNS}\n<!-- /card -->\n`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await editAfterFirstWord(page, view.locator(".ld-column p", { hasText: "Left side." }));
    await page.keyboard.type(" Added");
    await page.getByRole("button", { name: "Change the HTML template" }).focus();
    await until(() => host.folders.read(disk, "a.md") === text.replace("Left side.", "Left Added side."), "only the column paragraph on disk");
  });

  test("a table cell in a column is edited in place", async () => {
    const text = doc("## S\n\n<!-- layout-columns -->\n<!-- col -->\n| A   | B   |\n| --- | --- |\n| one | two |\n<!-- col -->\nRight.\n<!-- /layout-columns -->\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator(".ld-column td", { hasText: "two" }).dblclick();
    await page.locator("[contenteditable]").waitFor();
    await page.keyboard.press("End");
    await page.keyboard.type("s");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === text.replace("| one | two |", "| one | twos |").replace("| A   | B   |\n| --- | --- |", "| A   | B    |\n| --- | ---- |"), "the cell on disk, the table realigned");
  });

  test("the Card block's title and the frames of the Card block and the column layout are not edited", async () => {
    const text = doc(`## S\n\n${CARD}\n${COLUMNS}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator(".ld-card-title").dblclick();
    await view.locator(".ld-card").dblclick({ position: { x: 1, y: 1 } });
    await view.locator(".ld-columns").dblclick({ position: { x: 1, y: 1 } });
    assert.equal(await view.locator("[contenteditable], textarea").count(), 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(host.folders.read(disk, "a.md"), text);
  });
});

describe("right-click in the HTML view", () => {
  const CARD = "<!-- card: Title -->\n\nCard text here.\n\n<!-- /card -->\n";
  const IMAGE_CARD = "<!-- card: Pics -->\n\n![pic](pic.png)\n\n<!-- /card -->\n";
  const TABLE = "| A   | B   |\n| --- | --- |\n| one | two |\n";
  const form = (page: Opened["page"]) => page.getByRole("dialog", { name: "Edit snippet" });
  const anyDialog = (page: Opened["page"]) => page.getByRole("dialog");

  /** Right-clicks `target` and tells whether the page's own handler prevented the browser's menu. */
  async function rightClick(page: Opened["page"], target: ReturnType<Opened["page"]["locator"]>): Promise<boolean> {
    await page.evaluate(() => {
      const mark = window as unknown as { __prevented?: boolean };
      mark.__prevented = undefined;
      document.addEventListener("contextmenu", (event) => (mark.__prevented = event.defaultPrevented), { once: true });
    });
    await target.click({ button: "right" });
    return page.evaluate(() => (window as unknown as { __prevented?: boolean }).__prevented === true);
  }

  test("on a table opens the Table form; a change saved is on disk and in the page", async () => {
    const text = doc(`## S\n\n${TABLE}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    assert.equal(await rightClick(page, view.locator("td", { hasText: "two" })), true);
    const dialog = form(page);
    await dialog.waitFor();
    assert.equal(await view.locator(".ld-html-page").count(), 1);
    await dialog.getByRole("textbox", { name: "Row 2, column 2" }).fill("deux");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\n| A   | B    |\n| --- | ---- |\n| one | deux |\n"), "the table, realigned, on disk");
    await view.locator("td", { hasText: "deux" }).waitFor();
    assert.equal(await anyDialog(page).count(), 0);
  });

  test("on a table's check box cell opens the Table form like any cell", async () => {
    const text = doc("## S\n\n<!-- table-checkboxes -->\n|     | Task  |\n| --- | ----- |\n| [x] | Spec  |\n");
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.locator("input[type=checkbox]").click({ button: "right" });
    await form(page).waitFor();
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("on a Card's text opens the Card form", async () => {
    const { page, view } = await openHtml({ "a.md": doc(`## S\n\n${CARD}`) });
    assert.equal(await rightClick(page, view.getByText("Card text here.")), true);
    const dialog = form(page);
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel("Title").inputValue(), "Title");
  });

  test("on a list in a column of a layout opens the Layout form", async () => {
    const { page, view } = await openHtml({ "a.md": doc("## S\n\n<!-- layout-columns -->\n<!-- col -->\nLeft side.\n<!-- col -->\n- a\n- b\n<!-- /layout-columns -->\n") });
    assert.equal(await rightClick(page, view.locator(".ld-column li", { hasText: "b" })), true);
    const dialog = form(page);
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel("Columns").isDisabled(), true);
  });

  test("on an image inside a Card opens the Image form", async () => {
    const { page, view } = await openHtml({ "a.md": doc(`## S\n\n${IMAGE_CARD}`), "pic.png": PNG });
    await view.locator(".ld-card-body img").waitFor();
    await view.locator(".ld-card-body img").click({ button: "right" });
    const dialog = form(page);
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel("Alt text").inputValue(), "pic");
  });

  test("on a paragraph, a heading and a list: no dialog, the browser's menu is not prevented", async () => {
    const { page, view } = await openHtml({ "a.md": doc("## S\n\nPlain words.\n\n### Sub\n\n- item one\n- item two\n") });
    for (const target of [view.getByText("Plain words."), view.locator("h3", { hasText: "Sub" }), view.getByText("item two")]) {
      assert.equal(await rightClick(page, target), false);
      await page.keyboard.press("Escape");
      assert.equal(await anyDialog(page).count(), 0);
    }
  });

  test("on the title and in the lead: the browser's menu stays", async () => {
    const { page, view } = await openHtml({ "a.md": doc("Lead one.\n\n## S\n\nBody.\n") });
    assert.equal(await rightClick(page, view.locator("h1")), false);
    assert.equal(await rightClick(page, view.getByText("Lead one.")), false);
    assert.equal(await anyDialog(page).count(), 0);
  });

  test("with text selected, no form opens", async () => {
    const { page, view } = await openHtml({ "a.md": doc(`## S\n\n${CARD}`) });
    await view.getByText("Card text here.").dblclick();
    assert.equal(await rightClick(page, view.getByText("Card text here.")), false);
    assert.equal(await anyDialog(page).count(), 0);
  });

  test("Escape closes the form and writes nothing", async () => {
    const text = doc(`## S\n\n${CARD}`);
    const { page, host, disk, view } = await openHtml({ "a.md": text });
    await view.getByText("Card text here.").click({ button: "right" });
    await form(page).waitFor();
    await page.keyboard.press("Escape");
    await form(page).waitFor({ state: "detached" });
    await view.locator(".ld-html-page").waitFor();
    assert.equal(host.folders.read(disk, "a.md"), text);
  });
});

describe("Download HTML", () => {
  test("hands over one standalone file with the style, the image and no script", async () => {
    const { page } = await project({ "guide.md": GUIDE, "pic.png": PNG });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).getByText("The lead paragraph.").waitFor();

    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download HTML" }).click()]);

    assert.equal(download.suggestedFilename(), "guide.html");
    const text = await readFile((await download.path())!, "utf8");
    assert.ok(text.startsWith("<!DOCTYPE html>"));
    assert.equal(text.match(/<style/g)?.length, 1);
    assert.ok(!text.includes("<script"));
    assert.ok(text.includes("data:image/png;base64,"));
    assert.ok(text.includes("Guide to things"));
  });

  test("an image that cannot be read is left out, not a failure", async () => {
    const { page } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n\n## S\n\n![gone](nope.png)\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).getByText("gone").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download HTML" }).click()]);
    const text = await readFile((await download.path())!, "utf8");
    assert.ok(text.startsWith("<!DOCTYPE html>"));
    assert.ok(!text.includes("data:image"));
  });

  test("embeds a drawn diagram", async () => {
    const { page } = await project({ "a.md": "---\nhtml_template: article\n---\n# A\n\n## S\n\n```mermaid\ngraph TD\n  A[Start] --> B[End]\n```\n" });
    await page.getByRole("button", { name: "View as HTML" }).click();
    await page.getByRole("region", { name: "HTML view of the document" }).locator("svg").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download HTML" }).click()]);
    const text = await readFile((await download.path())!, "utf8");
    assert.ok(text.includes("<svg"));
    assert.ok(text.includes("Start"));
  });
});

describe("in French", () => {
  test("every label of the feature is French in a French Host", async () => {
    const { page } = await project({ "a.md": "# A\n\n## S\n\nText.\n" }, { locale: "fr" });
    await page.getByRole("button", { name: "Générer en HTML" }).click();
    const dialog = page.getByRole("dialog", { name: "Choisir un modèle HTML" });
    await dialog.getByRole("button", { name: "Fermer" }).waitFor();
    await choose2(page, "Article");
    await page.getByRole("button", { name: "Voir en HTML" }).click();
    await page.getByRole("region", { name: "Vue HTML du document" }).waitFor();
    for (const name of ["← Document", "Changer le modèle HTML", "Télécharger le HTML"]) await page.getByRole("button", { name }).waitFor();
  });
});

const choose2 = (page: Opened["page"], name: string) => page.getByRole("dialog", { name: "Choisir un modèle HTML" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();

describe("a table wider than the page in the HTML view", () => {
  const HEADS = ["#", "Thème", "Prérequis", "Tâches de préparation", "Préparation Amont", "Format proposé", "Journées de coaching", "Questions Arolla", "Demande d'aide Capitalisation Arolla <br> (Non bloquant)"];
  const LONG = "Presentation Skill Superpowers destinée au profils produits de type Managers <br> Atelier de Vibe Coding de l'un des sujets proposés avec Superpowers";
  const row = (n: number) => `| ${n} | Vibe coding pour les managers | 1 à 3 sujets de projets <br> Intallation NodeJS <br> Installation Claude Code CLI | Récupérer 2 ou 3 sujets proposé par les managers pour le vibe coding + Prérequis | 0.5 J | ${LONG} | 1 J | Question numéro ${n} | Demande d'aide numéro ${n} |`;
  const WIDE = (marks: string) => `${marks}| ${HEADS.join(" | ")} |\n| ${HEADS.map(() => "---").join(" | ")} |\n${[1, 2, 3, 4, 5, 6].map(row).join("\n")}\n`;
  const MARKS = "<!-- table-fill: striped -->\n<!-- table-border: soft-bordered -->\n<!-- table-rounded -->\n<!-- table-color: success -->\n";
  const NARROW = "| A | B |\n| --- | --- |\n| one | two |\n";
  const frontOf = (template: string) => `---\nhtml_template: ${template}\n---\n# Title\n\n## S\n\n`;

  /** Measures the wrapper of the first table and the table inside it. */
  const measure = (view: ReturnType<typeof regionOf>) =>
    view.locator("div.overflow-x-auto").first().evaluate((wrapper) => {
      const table = wrapper.querySelector("table")!;
      const cells = [...table.querySelectorAll("tr:first-child > *")];
      const last = cells[cells.length - 1]!.getBoundingClientRect();
      const box = wrapper.getBoundingClientRect();
      const frame = table.getBoundingClientRect();
      return {
        scrolls: wrapper.scrollWidth > wrapper.clientWidth,
        tableOverflow: getComputedStyle(table).overflowX,
        tableScrolls: table.scrollWidth > table.clientWidth,
        tableRight: frame.right,
        lastRight: last.right,
        boxRight: box.right,
      };
    });

  // The Interview sheet turns its tables into blocks under 860px: its table is wide-screen there.
  const WIDTH = { article: 700, "interview-sheet": 1000 };
  for (const template of ["article", "interview-sheet"] as const) {
    for (const [name, marks] of [["rounded", MARKS], ["not rounded", MARKS.replace("<!-- table-rounded -->\n", "")]] as const) {
      test(`${template}, ${name}: the wrapper scrolls sideways and the last column is reachable, never clipped`, async () => {
        const { page, view } = await openHtml({ "a.md": `${frontOf(template)}${WIDE(marks)}` });
        await page.setViewportSize({ width: WIDTH[template], height: 900 });
        const before = await measure(view);
        assert.equal(before.scrolls, true);
        assert.equal(before.tableScrolls, false);
        await view.locator("div.overflow-x-auto").first().evaluate((wrapper) => { wrapper.scrollLeft = wrapper.scrollWidth; });
        const after = await measure(view);
        assert.ok(after.lastRight <= after.boxRight + 1, `the last cell ends at ${after.lastRight}, the wrapper at ${after.boxRight}`);
        assert.ok(after.tableRight >= after.lastRight - 1, "the table's frame reaches its last cell");
        assert.ok(after.lastRight > 0);
      });

      test(`${template}, ${name}: a double-click on the last column's cell, scrolled into view, edits it in place`, async () => {
        const { page, host, disk, view } = await openHtml({ "a.md": `${frontOf(template)}${WIDE(marks)}` });
        await page.setViewportSize({ width: WIDTH[template], height: 900 });
        const cell = view.locator("td", { hasText: "Demande d'aide numéro 6" });
        await view.locator("div.overflow-x-auto").first().evaluate((wrapper) => { wrapper.scrollLeft = wrapper.scrollWidth; });
        await cell.dblclick();
        await page.locator("[contenteditable]").waitFor();
        await page.keyboard.press("End");
        await page.keyboard.type("!");
        await page.keyboard.press("Enter");
        await until(() => host.folders.read(disk, "a.md")?.includes("Demande d'aide numéro 6! |"), "the last cell written");
      });
    }

    test(`${template}: a narrow table does not scroll`, async () => {
      const { page, view } = await openHtml({ "a.md": `${frontOf(template)}${MARKS}${NARROW}` });
      await page.setViewportSize({ width: WIDTH[template], height: 900 });
      assert.equal((await measure(view)).scrolls, false);
    });
  }
});
