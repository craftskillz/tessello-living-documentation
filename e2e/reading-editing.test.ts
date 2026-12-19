import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { until } from "@tessello/sdk/testing";
import type { Page } from "playwright";
import { useBrowser, withProject as connected } from "./living-documentation.ts";

useBrowser();

// In the Host, the View is an about:srcdoc page: no journey may change its address.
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

const BODY = "Lead one.\n\n## First\n\nAlpha beta.\n\nOmega.\n\n### Sub\n\nIn sub.\n\n## Second\n\nTail.\n";
const doc = (body: string) => `# Title\n\n${body}`;
const article = (page: Page) => page.locator("article.document");
const editable = (page: Page) => article(page).locator("[contenteditable]");

/** Double-clicks the first word of a block (it stays selected) and puts the caret right after it. */
async function editAfterFirstWord(page: Page, block: ReturnType<Page["locator"]>) {
  await block.dblclick({ position: { x: 4, y: 6 } });
  await editable(page).waitFor();
  await page.keyboard.press("ArrowRight");
}

describe("editing in place in the reading view", () => {
  test("a paragraph is edited in place; leaving it writes only its lines, and the reading shows it", async () => {
    const { page, host, disk } = await withProject({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "Alpha beta." }));
    await page.keyboard.type(" Added");
    await page.getByRole("button", { name: "Edit", exact: true }).focus();
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("Alpha beta.", "Alpha Added beta.")), "only that paragraph on disk");
    await article(page).getByText("Alpha Added beta.").waitFor();
    assert.equal(await editable(page).count(), 0);
  });

  test("renaming a heading with Enter makes the table of contents follow", async () => {
    const { page, host, disk } = await withProject({ "a.md": doc(BODY) });
    await page.getByRole("button", { name: "Table of contents" }).click();
    await article(page).locator("h2", { hasText: "Second" }).dblclick({ position: { x: 4, y: 6 } });
    await page.keyboard.type("Renamed");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("## Second", "## Renamed")), "heading on disk");
    await page.getByRole("complementary", { name: "On this page" }).getByRole("button", { name: "Renamed" }).waitFor();
  });

  test("a list is edited as Markdown in a field", async () => {
    const text = doc("## S\n\n- a\n- b\n\nAfter.\n");
    const { page, host, disk } = await withProject({ "a.md": text });
    await article(page).locator("ul").dblclick();
    const field = article(page).getByRole("textbox", { name: "Markdown of this block" });
    assert.equal(await field.inputValue(), "- a\n- b");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("- c");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\n- a\n- b\n- c\n\nAfter.\n"), "list on disk");
  });

  test("Escape writes nothing", async () => {
    const text = doc(BODY);
    const { page, host, disk } = await withProject({ "a.md": text });
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "Omega." }));
    await page.keyboard.type("zzz");
    await page.keyboard.press("Escape");
    await until(async () => (await editable(page).count()) === 0, "the edit closed");
    await article(page).getByText("Omega.").waitFor();
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("escaped text opens the section editor instead, and writes nothing", async () => {
    const text = doc("## S\n\nPrix \\*barré\\* ici.\n");
    const { page, host, disk } = await withProject({ "a.md": text });
    await article(page).locator("p", { hasText: "Prix" }).dblclick();
    await page.getByRole("dialog", { name: "Edit section" }).waitFor();
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("a conflict writes nothing, keeps the edit open and says so", async () => {
    const { page, host, disk } = await withProject({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "Omega." }));
    await page.keyboard.type(" mine");
    const agent = doc(BODY.replace("Tail.", "Agent tail."));
    host.folders.write(disk, "a.md", agent);
    await page.keyboard.press("Enter");
    await page.getByText("The document changed after opening. Copy your edits and reopen the section to avoid overwriting those changes.").waitFor();
    assert.equal(host.folders.read(disk, "a.md"), agent);
    assert.equal(await editable(page).count(), 1);
    assert.match(await editable(page).innerText(), /Omega\s+mine\./);
  });

  test("an agent edit during an edit does not draw the reading again until the edit closes", async () => {
    const { page, host, disk } = await withProject({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "Omega." }));
    host.folders.write(disk, "a.md", doc(BODY.replace("Tail.", "Agent tail.")));
    await new Promise((resolve) => setTimeout(resolve, 3000));
    assert.equal(await editable(page).count(), 1);
    await page.keyboard.press("Escape");
    await article(page).getByText("Agent tail.").waitFor();
  });

  test("a link click and the right-click menu do nothing during an edit", async () => {
    const { page } = await withProject({ "a.md": doc("## S\n\nSee [bee](b.md) now.\n"), "b.md": "# Bee\n" });
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "See" }));
    await article(page).getByRole("link", { name: "bee" }).click();
    await article(page).locator("p", { hasText: "See" }).click({ button: "right" });
    assert.equal(await page.getByRole("menuitem").count(), 0);
    assert.equal(await page.getByRole("heading", { level: 1, name: "Bee" }).count(), 0);
    assert.equal(await editable(page).count(), 1);
  });

  test("in the dark theme the edited block is readable and outlined", async () => {
    const { page, host } = await withProject({ "a.md": doc(BODY) });
    host.setTheme("dark");
    await page.waitForFunction(() => document.documentElement.dataset.mode === "dark");
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "Omega." }));
    const look = await editable(page).evaluate((each) => {
      const style = getComputedStyle(each);
      return { color: style.color, background: getComputedStyle(document.querySelector("main")!).backgroundColor, outline: style.outlineStyle, width: style.outlineWidth };
    });
    assert.notEqual(look.color, look.background);
    assert.equal(look.outline, "solid");
    assert.notEqual(look.width, "0px");
    await page.keyboard.press("Escape");
    await article(page).locator("p", { hasText: "Alpha" }).dblclick();
    await article(page).locator("p", { hasText: "Alpha" }).waitFor();
  });

  test("a read-only Folder manifest, nothing is editable", async () => {
    const { page } = await withProject({ "a.md": doc(BODY), "guide/liv-doc-main.md": "---\ntitle: Guide\n---\n\nSome words here.\n", "guide/g.md": "# G\n" });
    await page.getByRole("button", { name: "Show hidden items" }).click();
    await page.getByRole("link", { name: "liv-doc-main.md" }).click();
    await page.getByText("Read-only").waitFor();
    await article(page).locator("p", { hasText: "Some words" }).dblclick();
    assert.equal(await page.locator("article.document [contenteditable], article.document textarea").count(), 0);
  });

  test("the Images of the Document still show after a heading is renamed in place", async () => {
    // A 1x1 PNG.
    const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64"));
    const text = doc("## Slide 1\n\n<!-- card: Limits | style: bristol | width: 2/3 -->\n![a dot](../images/dot.png)\n<!-- /card -->\n");
    const { page, host, disk } = await withProject({ "docs/a.md": text, "images/dot.png": png });
    await page.getByRole("link", { name: "a.md", exact: true }).click();
    const shown = () => page.waitForFunction(() => {
      const image = document.querySelector<HTMLImageElement>("article.document img[data-image]");
      return !!image && image.src.startsWith("blob:") && image.complete && image.naturalWidth > 0;
    });
    await shown();
    await article(page).locator("h2", { hasText: "Slide 1" }).dblclick({ position: { x: 4, y: 6 } });
    await page.keyboard.type("Page");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "docs/a.md") === text.replace("## Slide 1", "## Page 1"), "heading on disk");
    await article(page).locator("h2", { hasText: "Page 1" }).waitFor();
    await shown();
  });
});

describe("editing a table cell in the reading view", () => {
  const ALIGNED = "| A   | B   |\n| --- | --- |\n| one | two |\n| x   | y   |\n";
  const cell = (page: Page, text: string) => article(page).locator("td, th").filter({ hasText: new RegExp(`^${text}$`) });

  test("a cell is edited in place and the aligned table is realigned on disk", async () => {
    const { page, host, disk } = await withProject({ "a.md": doc(`## S\n\n${ALIGNED}`) });
    await cell(page, "one").dblclick();
    await editable(page).waitFor();
    await page.keyboard.press("End");
    await page.keyboard.type(" longer");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("## S\n\n| A          | B   |\n| ---------- | --- |\n| one longer | two |\n| x          | y   |\n"), "realigned on disk");
    await cell(page, "one longer").waitFor();
  });

  test("a cell that does not read back as its source opens the whole table's field", async () => {
    const text = doc("## S\n\n| A | B |\n| --- | --- |\n| \\*x\\* | y |\n");
    const { page, host, disk } = await withProject({ "a.md": text });
    await article(page).locator("tbody td").first().dblclick();
    const field = article(page).getByRole("textbox", { name: "Markdown of this block" });
    assert.equal(await field.inputValue(), "| A | B |\n| --- | --- |\n| \\*x\\* | y |");
    await page.keyboard.press("Escape");
    assert.equal(host.folders.read(disk, "a.md"), text);
  });

  test("a double-click on a cell no longer opens the Table form; the right-click menu does", async () => {
    const { page } = await withProject({ "a.md": doc(`## S\n\n${ALIGNED}`) });
    await cell(page, "two").dblclick();
    await editable(page).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.keyboard.press("Escape");
    await until(async () => (await editable(page).count()) === 0, "the edit closed");
    await cell(page, "two").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit table" }).click();
    await page.getByRole("dialog").waitFor();
  });

  test("the check box cell of a body row is not edited, and a click on a box does not tick during an edit", async () => {
    const text = doc("## S\n\n<!-- table-checkboxes -->\n|     | Task  |\n| --- | ----- |\n| [ ] | Spec  |\n| [ ] | Code  |\n");
    const { page, host, disk } = await withProject({ "a.md": text });
    await article(page).locator("td.ld-check-cell").first().evaluate((td) => td.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    assert.equal(await editable(page).count(), 0);
    await cell(page, "Spec").dblclick();
    await editable(page).waitFor();
    await article(page).locator("input[data-table-check]").nth(1).evaluate((box: HTMLInputElement) => box.click());
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(host.folders.read(disk, "a.md")?.includes("[x]"), false);
  });
});

describe("annotations and editing", () => {
  const marker = (page: Page) => page.getByRole("button", { name: /^(Marker|Marqueur)$/ });

  test("with the Marker active a drag-selection opens the popup, a double-click edits and opens none", async () => {
    const { page } = await withProject({ "a.md": doc("The quick brown fox jumps over the lazy dog.\n") });
    await marker(page).click();
    const popup = page.getByRole("dialog", { name: "New annotation" });
    const paragraph = article(page).locator("p");
    await paragraph.dblclick({ position: { x: 4, y: 6 } });
    await editable(page).waitFor();
    assert.equal(await popup.count(), 0);
    await page.keyboard.press("Escape");
    await until(async () => (await editable(page).count()) === 0, "the edit closed");

    const box = (await paragraph.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await popup.waitFor();
  });

  test("a paragraph with an annotation highlight is edited in place and saved without the highlight", async () => {
    const note = { id: "n1", selectedText: "brown fox", contextBefore: "The quick ", contextAfter: " jumps over", note: "Which?", createdAt: "2026-03-05T12:00:00.000Z" };
    const text = doc("The quick brown fox jumps over the lazy dog.\n");
    const { page, host, disk } = await withProject({ "a.md": text, ".annotations.json": JSON.stringify({ a: [note] }) });
    await article(page).locator("mark.ld-annotation").first().waitFor();
    await editAfterFirstWord(page, article(page).locator("p"));
    await page.keyboard.type("X");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc("TheX quick brown fox jumps over the lazy dog.\n"), "paragraph on disk, without the highlight");
  });

  test("a paragraph inside a Card block is edited in place, alone", async () => {
    const text = doc("## S\n\n<!-- card: Title -->\n\nCard text here.\n\n<!-- /card -->\n");
    const { page, host, disk } = await withProject({ "a.md": text });
    await editAfterFirstWord(page, article(page).locator(".ld-card-body p", { hasText: "Card text here." }));
    await page.keyboard.type("X");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === text.replace("Card text", "CardX text"), "only the Card's paragraph on disk");
  });

  test("Shift+Enter in a paragraph writes a line break", async () => {
    const { page, host, disk } = await withProject({ "a.md": doc(BODY) });
    await editAfterFirstWord(page, article(page).locator("p", { hasText: "Alpha beta." }));
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === doc(BODY.replace("Alpha beta.", "Alpha\n beta.")) || host.folders.read(disk, "a.md") === doc(BODY.replace("Alpha beta.", "Alpha\nbeta.")), "a line break on disk");
  });

  test("after a save the edited block stays where it was on screen", async () => {
    const filler = Array.from({ length: 60 }, (_, index) => `Filler ${index}.`).join("\n\n");
    const text = doc(`${filler}\n\n- one\n- two\n\nEnd.\n`);
    const { page, host, disk } = await withProject({ "a.md": text });
    const list = article(page).locator("ul");
    await list.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const before = (await list.boundingBox())!.y;
    await list.dblclick();
    const field = article(page).getByRole("textbox", { name: "Markdown of this block" });
    await field.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(element.value.length, element.value.length));
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("- three");
    await page.keyboard.press("Enter");
    await until(() => host.folders.read(disk, "a.md") === text.replace("- two\n", "- two\n- three\n"), "list on disk");
    await article(page).getByText("three").waitFor();
    // The scroll is corrected when the article is measured again, before the next frame: it is waited for, not read at once.
    await until(async () => Math.abs((await article(page).locator("ul").boundingBox())!.y - before) <= 2, `the list back at ${before}`);
  });
});
