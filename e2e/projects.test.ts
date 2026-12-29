import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { until } from "@tessello/sdk/testing";
import { openView, type Opened, useBrowser, withProject } from "./living-documentation.ts";

useBrowser();

const ALPHA = { "a.md": "# Alpha document\n", "sub/s.md": "# Alpha document\n" };
const BETA = { "b.md": "# Beta document\n" };

/** The View with the Project "alpha" connected, then "beta" (the Active Project), as the User adds them. */
async function twoProjects(locale?: string) {
  const opened = await openView({ locale });
  const alpha = opened.host.folders.create("alpha", ALPHA);
  const beta = opened.host.folders.create("beta", BETA);
  opened.host.folders.choose(alpha);
  await opened.page.getByRole("button", { name: locale === "fr" ? "Connecter un dossier" : "Connect a folder" }).click();
  await opened.page.getByRole("heading", { level: 1, name: "Alpha document" }).waitFor();
  const address = opened.page.url();
  opened.host.folders.choose(beta);
  await openSwitcher(opened);
  await opened.page.getByRole("button", { name: locale === "fr" ? "Connecter un dossier" : "Connect a folder" }).click();
  await opened.page.getByRole("heading", { level: 1, name: "Beta document" }).waitFor();
  return { ...opened, alpha, beta, address };
}

/** Opens the Project switcher of the sidebar and returns its menu. */
async function openSwitcher({ page }: Opened) {
  await page.locator(".switcher > button").click();
  return page.getByRole("dialog", { name: /^(Projects|Projets)$/ });
}

const tree = (page: Opened["page"]) => page.getByRole("navigation", { name: "Documents" });

describe("the Project switcher", () => {
  test("connects a second Project and switches back and forth, the Tree following", async () => {
    const { page, address } = await twoProjects();
    assert.deepEqual(await tree(page).getByRole("link").allInnerTexts(), ["b.md"]);

    let menu = await openSwitcher({ page } as Opened);
    assert.equal(await menu.getByRole("button", { name: "beta", exact: true }).getAttribute("aria-current"), "true");
    await menu.getByRole("button", { name: "alpha", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Alpha document" }).waitFor();
    assert.ok((await tree(page).getByRole("link").allInnerTexts()).includes("a.md"));

    menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "beta", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Beta document" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("each Project keeps its own sidebar width", async () => {
    const { page, address } = await twoProjects();
    const separator = page.getByRole("separator", { name: "Resize the sidebar" });
    const width = async () => Math.round((await tree(page).boundingBox())!.width);
    const dragBy = async (dx: number) => {
      const box = (await separator.boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + 100];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 5 });
      await page.mouse.up();
    };
    const switchTo = async (name: string, heading: string) => {
      const menu = await openSwitcher({ page } as Opened);
      await menu.getByRole("button", { name, exact: true }).click();
      await page.getByRole("heading", { level: 1, name: heading }).waitFor();
    };

    await dragBy(100);
    assert.equal(await width(), 356);
    await switchTo("alpha", "Alpha document");
    // alpha has no width of its own yet: it takes the last one chosen.
    await until(async () => (await width()) === 356, "alpha at the last width chosen");
    await dragBy(-100);
    assert.equal(await width(), 256);

    await switchTo("beta", "Beta document");
    await until(async () => (await width()) === 356, "beta back at its width");
    await switchTo("alpha", "Alpha document");
    await until(async () => (await width()) === 256, "alpha back at its width");
    assert.equal(page.url(), address);
  });

  test("a folder inside an existing Project is refused, naming that Project", async () => {
    const { page, host, alpha, address } = await twoProjects();
    host.folders.choose(host.folders.inside(alpha, "sub"));

    const menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "Connect a folder" }).click();

    await page.getByText("This folder overlaps the Project “alpha”: it is that folder, inside it or around it. Choose another folder.").waitFor();
    await page.getByRole("heading", { level: 1, name: "Beta document" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("removing a Project asks first, forgets it and leaves its files on disk", async () => {
    const { page, host, alpha, address } = await twoProjects();

    let menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "Remove alpha" }).click();
    const confirm = page.getByRole("dialog", { name: "Remove the Project “alpha”?" });
    await confirm.getByText("Its files stay on disk.").waitFor();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "alpha", exact: true }).waitFor();

    await menu.getByRole("button", { name: "Remove alpha" }).click();
    await page.getByRole("dialog", { name: "Remove the Project “alpha”?" }).getByRole("button", { name: "Remove", exact: true }).click();

    menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "beta", exact: true }).waitFor();
    assert.equal(await menu.getByRole("button", { name: "alpha", exact: true }).count(), 0);
    assert.equal(host.folders.read(alpha, "a.md"), "# Alpha document\n");
    await page.getByRole("heading", { level: 1, name: "Beta document" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("removing the Active Project opens another; removing the last one shows the welcome screen", async () => {
    const { page, address } = await twoProjects();

    await (await openSwitcher({ page } as Opened)).getByRole("button", { name: "Remove beta" }).click();
    await page.getByRole("dialog", { name: "Remove the Project “beta”?" }).getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Alpha document" }).waitFor();

    await (await openSwitcher({ page } as Opened)).getByRole("button", { name: "Remove alpha" }).click();
    await page.getByRole("dialog", { name: "Remove the Project “alpha”?" }).getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("button", { name: "Connect a folder" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("after a browser restart, the Unavailable Projects are listed and reconnected from the switcher", async () => {
    const first = await twoProjects();
    first.host.folders.restart();

    const { page } = await openView({ host: first.host });
    await page.getByText("beta is unavailable").waitFor();
    const address = page.url();
    const menu = await openSwitcher({ page } as Opened);
    await menu.getByText("unavailable", { exact: true }).first().waitFor();
    await menu.getByRole("button", { name: "Reconnect alpha" }).click();
    await page.getByRole("heading", { level: 1, name: "Alpha document" }).waitFor();
    assert.equal(page.url(), address);

    // The Project switched to is open; the other is still unavailable and can be removed.
    const again = await openSwitcher({ page } as Opened);
    await again.getByRole("button", { name: "Remove beta" }).click();
    await page.getByRole("dialog", { name: "Remove the Project “beta”?" }).getByRole("button", { name: "Remove", exact: true }).click();
    const last = await openSwitcher({ page } as Opened);
    await last.getByRole("button", { name: "alpha", exact: true }).waitFor();
    assert.equal(await last.getByRole("button", { name: "beta", exact: true }).count(), 0);
  });
});

describe("Project settings", () => {
  async function inRepository() {
    const opened = await openView();
    const repository = opened.host.folders.create("repo", { "docs/a.md": "# A\n", "src/main.ts": "" });
    const docs = opened.host.folders.inside(repository, "docs");
    opened.host.folders.choose(docs);
    await opened.page.getByRole("button", { name: "Connect a folder" }).click();
    await opened.page.getByRole("heading", { level: 1, name: "A" }).waitFor();
    return { ...opened, repository, docs, address: opened.page.url() };
  }

  async function openSettings(opened: Opened) {
    const menu = await openSwitcher(opened);
    await menu.getByRole("button", { name: "Project settings…" }).click();
    return opened.page.getByRole("dialog", { name: "Project settings" });
  }

  test("Connect repository refuses a folder that does not hold the Project folder, accepts the one that does, and Disconnect forgets it", async () => {
    const opened = await inRepository();
    const { page, host, repository, address } = opened;
    const settings = await openSettings(opened);
    await settings.getByText("Connect the git repository that holds this Project folder to see its versions.").waitFor();

    host.folders.choose(host.folders.create("apart", {}));
    await settings.getByRole("button", { name: "Connect repository" }).click();
    await settings.getByRole("alert").getByText("This folder does not contain the Project folder “docs”. Choose the root of the repository that holds it.").waitFor();

    host.folders.choose(repository);
    await settings.getByRole("button", { name: "Connect repository" }).click();
    await settings.getByText("repo", { exact: true }).waitFor();
    assert.equal(await settings.getByRole("button", { name: "Connect repository" }).count(), 0);

    await settings.getByRole("button", { name: "Disconnect" }).click();
    await settings.getByRole("button", { name: "Connect repository" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("the name shown replaces the folder's name in the sidebar and the switcher; the folder's name stays in the settings", async () => {
    const opened = await inRepository();
    const { page, address } = opened;
    const settings = await openSettings(opened);
    await settings.getByText("docs", { exact: true }).waitFor();
    const name = settings.getByRole("textbox", { name: "Name shown" });
    assert.equal(await name.inputValue(), "");

    await name.fill("A rather long name for the team's handbook");
    await name.press("Enter");
    await settings.getByRole("button", { name: "Close" }).click();
    await settings.waitFor({ state: "detached" });

    const current = page.locator(".switcher > button");
    await until(async () => (await current.innerText()).includes("A rather long name for the team's handbook"), "the name shown in the sidebar");
    // The whole name shows: the sidebar's tools are on the line below it.
    const nameBox = (await page.locator(".switcher .name").boundingBox())!;
    const toolsBox = (await page.locator(".nav-tools").boundingBox())!;
    assert.ok(toolsBox.y >= nameBox.y + nameBox.height - 1);
    assert.equal(await page.locator(".switcher .name").evaluate((node) => node.scrollWidth <= node.clientWidth), true);

    const reopened = await openSettings(opened);
    await reopened.getByRole("textbox", { name: "Name shown" }).fill("");
    await reopened.getByRole("textbox", { name: "Name shown" }).press("Enter");
    await reopened.getByRole("button", { name: "Close" }).click();
    await until(async () => (await current.innerText()).trim().startsWith("docs"), "the folder's name again");
    assert.equal(page.url(), address);
  });

  test("the location typed is kept and shown again when the settings reopen", async () => {
    const opened = await inRepository();
    const { page, address } = opened;
    const settings = await openSettings(opened);
    const location = settings.getByRole("textbox", { name: "Location on disk" });
    assert.equal(await location.inputValue(), "");

    await location.fill("/Users/me/work/repo/docs");
    await location.press("Enter");
    await settings.getByRole("button", { name: "Close" }).click();
    await settings.waitFor({ state: "detached" });

    const reopened = await openSettings(opened);
    await until(async () => (await reopened.getByRole("textbox", { name: "Location on disk" }).inputValue()) === "/Users/me/work/repo/docs", "the location kept");
    assert.equal(page.url(), address);
  });

  test("an entry's menu offers Copy path first once the location is typed, and copies the path on disk", async () => {
    const opened = await openView();
    const { page } = opened;
    opened.host.folders.choose(opened.host.folders.create("docs", { "a.md": "# A\n", "guide/intro.md": "# Intro\n" }));
    await page.getByRole("button", { name: "Connect a folder" }).click();
    await page.getByRole("heading", { level: 1, name: "A" }).waitFor();
    const address = page.url();
    const items = page.getByRole("menu").getByRole("menuitem");

    const folder = tree(page).getByText("guide", { exact: true });
    await folder.click({ button: "right" });
    assert.deepEqual(await items.allInnerTexts(), ["Hide", "New document", "New folder", "Rename", "Move to…", "Delete"]);
    await page.keyboard.press("Escape");

    const settings = await openSettings(opened);
    const location = settings.getByRole("textbox", { name: "Location on disk" });
    await location.fill("/Users/me/work/docs/");
    await location.press("Enter");
    await settings.getByRole("button", { name: "Close" }).click();
    await settings.waitFor({ state: "detached" });

    await folder.click({ button: "right" });
    assert.deepEqual(await items.allInnerTexts(), ["Copy path", "Hide", "New document", "New folder", "Rename", "Move to…", "Delete"]);
    const bounds = (await page.getByRole("menu").boundingBox())!;
    assert.ok(bounds.height <= 260, `the menu is ${bounds.height}px high`);
    await items.getByText("Copy path").click();
    await page.getByRole("status").getByText("Path copied").waitFor();
    assert.equal(await page.getByRole("menu").count(), 0);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "/Users/me/work/docs/guide");

    await tree(page).getByRole("link", { name: "intro.md" }).click({ button: "right" });
    await items.getByText("Copy path").click();
    await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === "/Users/me/work/docs/guide/intro.md", "the Document's path");
    assert.equal(page.url(), address);
  });

  test("the line break checkbox writes .living-doc.json only when changed", async () => {
    const opened = await inRepository();
    const { page, host, docs, address } = opened;
    const settings = await openSettings(opened);
    const checkbox = settings.getByRole("checkbox", { name: "Treat every newline as a line break" });
    assert.equal(await checkbox.isChecked(), true);
    assert.equal(host.folders.read(docs, ".living-doc.json"), null);

    await checkbox.uncheck();

    await until(() => host.folders.read(docs, ".living-doc.json")?.includes('"markdownSoftBreaks": false'), "the setting on disk");
    await settings.getByRole("button", { name: "Close" }).click();
    await settings.waitFor({ state: "detached" });
    assert.equal(page.url(), address);
  });
});

/**
 * A Project "docs" connected and starred in a first browser, then the View of a second one (another Test Host) that reads the first one's
 * storage and holds none of its grants: the Project is elsewhere there (ADR 0013).
 */
async function inAnotherBrowser() {
  const first = await withProject({ "a.md": "# Alpha document\n", "b.md": "# Bee document\n" });
  await first.page.getByRole("link", { name: "b.md" }).click();
  await first.page.getByRole("heading", { level: 1, name: "Bee document" }).waitFor();
  await first.page.getByRole("button", { name: "Favorite", exact: true }).click();
  const stored = async () => Object.fromEntries(await Promise.all((await first.host.storage.keys()).map(async (key) => [key, await first.host.storage.get(key)])));
  await until(async () => JSON.stringify((await stored()).favorites ?? {}).includes("b.md"), "the favorite kept");
  const storage = (await stored()) as NonNullable<Parameters<typeof openView>[0]>["storage"];
  const second = await openView({ storage });
  return { first, ...second };
}

describe("a Project connected in another browser", () => {
  test("the unavailable screen says so; choosing a folder of the same name opens the Project with its favorites", async () => {
    const { page, host } = await inAnotherBrowser();
    await page.getByRole("heading", { level: 1, name: "“docs” was connected in another browser" }).waitFor();
    await page.getByText("Its folder is granted in another browser or Chrome profile. Choose it again to open the Project here; its favorites and settings stay.").waitFor();
    const address = page.url();

    host.folders.choose(host.folders.create("docs", { "a.md": "# Alpha document\n", "b.md": "# Bee here\n" }));
    await page.getByRole("button", { name: "Choose its folder" }).click();

    await page.getByRole("navigation", { name: "Documents" }).waitFor();
    await page.getByRole("button", { name: "Favorites", exact: true }).click();
    await page.getByRole("dialog", { name: "Favorites" }).getByText("Bee here").waitFor();
    assert.equal(page.url(), address);
  });

  test("a folder of another name asks first: Cancel keeps the screen, Use it opens the Project", async () => {
    const { page, host } = await inAnotherBrowser();
    const address = page.url();
    host.folders.choose(host.folders.create("handbook", { "a.md": "# Alpha document\n" }));
    await page.getByRole("button", { name: "Choose its folder" }).click();

    const dialog = page.getByRole("dialog", { name: "Use this folder?" });
    await dialog.getByText("This folder is called “handbook”; the Project's folder is called “docs”. Use it for this Project?").waitFor();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("heading", { level: 1, name: "“docs” was connected in another browser" }).waitFor();

    host.folders.choose(host.folders.create("handbook", { "a.md": "# Alpha document\n" }));
    await page.getByRole("button", { name: "Choose its folder" }).click();
    await page.getByRole("dialog", { name: "Use this folder?" }).press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("heading", { level: 1, name: "“docs” was connected in another browser" }).waitFor();

    host.folders.choose(host.folders.create("handbook", { "a.md": "# Alpha document\n" }));
    await page.getByRole("button", { name: "Choose its folder" }).click();
    await page.getByRole("dialog", { name: "Use this folder?" }).getByRole("button", { name: "Use it" }).click();
    await page.getByRole("navigation", { name: "Documents" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("the switcher marks it In another browser, with Choose its folder, among available Projects", async () => {
    const { page, host } = await inAnotherBrowser();
    const address = page.url();
    host.folders.choose(host.folders.create("beta", { "b.md": "# Beta document\n" }));
    let menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "Connect a folder" }).click();
    await page.getByRole("heading", { level: 1, name: "Beta document" }).waitFor();

    menu = await openSwitcher({ page } as Opened);
    await menu.getByText("In another browser", { exact: true }).waitFor();
    host.folders.choose(host.folders.create("docs", { "a.md": "# Alpha document\n" }));
    await menu.getByRole("button", { name: "Choose the folder of docs" }).click();
    await page.getByRole("heading", { level: 1, name: "Alpha document" }).waitFor();
    assert.equal(page.url(), address);
  });
});

describe("a repository connected in another browser", () => {
  test("Project settings show it elsewhere; Choose it asks for the folder, refusing one that does not hold the Project", async () => {
    const first = await openView();
    const repo = first.host.folders.create("repo", { "docs/a.md": "# A\n", "src/main.ts": "" });
    first.host.folders.choose(first.host.folders.inside(repo, "docs"));
    await first.page.getByRole("button", { name: "Connect a folder" }).click();
    await first.page.getByRole("heading", { level: 1, name: "A" }).waitFor();
    const settings1 = await (async () => {
      await (await openSwitcher(first)).getByRole("button", { name: "Project settings…" }).click();
      return first.page.getByRole("dialog", { name: "Project settings" });
    })();
    first.host.folders.choose(repo);
    await settings1.getByRole("button", { name: "Connect repository" }).click();
    await settings1.getByRole("button", { name: "Disconnect" }).waitFor();
    const storage = Object.fromEntries(await Promise.all((await first.host.storage.keys()).map(async (key) => [key, await first.host.storage.get(key)])));

    const second = await openView({ storage: storage as never });
    const { page, host } = second;
    const address = page.url();
    const repo2 = host.folders.create("repo", { "docs/a.md": "# A\n", "src/main.ts": "" });
    host.folders.choose(host.folders.inside(repo2, "docs"));
    await page.getByRole("button", { name: "Choose its folder" }).click();
    await page.getByRole("heading", { level: 1, name: "A" }).waitFor();
    await (await openSwitcher(second)).getByRole("button", { name: "Project settings…" }).click();
    const settings = page.getByRole("dialog", { name: "Project settings" });
    await settings.getByText("(in another browser)").waitFor();

    host.folders.choose(host.folders.create("apart", {}));
    await settings.getByRole("button", { name: "Choose it" }).click();
    await settings.getByRole("alert").getByText("This folder does not contain the Project folder “docs”. Choose the root of the repository that holds it.").waitFor();

    host.folders.choose(repo2);
    await settings.getByRole("button", { name: "Choose it" }).click();
    await settings.getByText("(in another browser)").waitFor({ state: "detached" });
    assert.equal(page.url(), address);
  });
});

describe("in French", () => {
  test("an overlapping folder is refused with a French message", async () => {
    const { page, host, alpha, address } = await twoProjects("fr");
    host.folders.choose(host.folders.inside(alpha, "sub"));

    const menu = await openSwitcher({ page } as Opened);
    await menu.getByRole("button", { name: "Connecter un dossier" }).click();

    await page.getByText("Ce dossier chevauche le projet « alpha » : c'est ce dossier, il est dedans ou autour. Choisissez un autre dossier.").waitFor();
    assert.equal(page.url(), address);
  });
});
