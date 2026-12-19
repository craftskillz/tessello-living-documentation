// The check for changes made outside (docs/spec/cross-cutting.md, Agent edits): its interval, the Project setting
// `checkIntervalSeconds`, and the Tree's Refresh button.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { until } from "@tessello/sdk/testing";
import { type Opened, useBrowser, withProject } from "./living-documentation.ts";

useBrowser();

const FILE = ".living-doc.json";
/** Longer than several quick checks (250 ms): a check that would run has run. */
const SEVERAL_CHECKS_MS = 1200;

const link = (page: Opened["page"], name: string) => page.getByRole("navigation", { name: "Documents" }).getByRole("link", { name });

/** The View hidden then shown again, as when the User comes back to it. */
const comeBack = (page: Opened["page"]) =>
  page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });

async function openSettings(page: Opened["page"]) {
  await page.locator(".switcher > button").click();
  await page.getByRole("dialog", { name: /^Projects$/ }).getByRole("button", { name: "Project settings…" }).click();
  return page.getByRole("dialog", { name: "Project settings" });
}

describe("checkIntervalSeconds 0", () => {
  test("an agent's new Document is not picked up periodically; Refresh shows it, the address unchanged", async () => {
    const { page, host, disk } = await withProject({ "a.md": "# A\n", [FILE]: '{"checkIntervalSeconds":0}\n' });
    const address = page.url();
    await link(page, "a.md").waitFor();

    host.folders.write(disk, "b.md", "# B\n");
    await page.waitForTimeout(SEVERAL_CHECKS_MS);
    assert.equal(await link(page, "b.md").count(), 0);

    await page.getByRole("button", { name: "Refresh" }).click();
    await link(page, "b.md").waitFor();
    assert.equal(page.url(), address);
  });

  test("coming back to the View still checks", async () => {
    const { page, host, disk } = await withProject({ "a.md": "# A\n\nOld text.\n", [FILE]: '{"checkIntervalSeconds":0}\n' });
    await page.getByText("Old text.").waitFor();

    host.folders.write(disk, "a.md", "# A\n\nAn agent's text.\n");
    await page.waitForTimeout(SEVERAL_CHECKS_MS);
    assert.equal(await page.getByText("An agent's text.").count(), 0);

    await comeBack(page);
    await page.getByText("An agent's text.").waitFor();
  });
});

describe("an interval changed on disk", () => {
  test("from 0 to 1 second, once picked up, brings the periodic check back", async () => {
    const { page, host, disk } = await withProject({ "a.md": "# A\n", [FILE]: '{"checkIntervalSeconds":0}\n' });
    await link(page, "a.md").waitFor();

    host.folders.write(disk, FILE, '{"checkIntervalSeconds":1}\n');
    await comeBack(page);
    // The settings read again (the dialog shows them) before the agent's Document, so only the periodic check can find it.
    const settings = await openSettings(page);
    const field = settings.getByRole("spinbutton", { name: "Check for outside changes every (seconds)" });
    await until(async () => (await field.inputValue()) === "1", "the new interval shown");
    await settings.getByRole("button", { name: "Close" }).click();

    host.folders.write(disk, "b.md", "# B\n");
    await link(page, "b.md").waitFor({ timeout: 2500 });
  });
});

describe("the Refresh button", () => {
  test("picks up an agent's edit at once, without waiting for the 5-second check", async () => {
    const { page, host, disk } = await withProject({ "a.md": "# A\n\nOld text.\n" }, { quickChecks: false });
    await page.getByText("Old text.").waitFor();

    host.folders.write(disk, "a.md", "# A\n\nAn agent's text.\n");
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByText("An agent's text.").waitFor({ timeout: 2500 });
  });

  test("is in French", async () => {
    const { page } = await withProject({ "a.md": "# A\n" }, { locale: "fr" });
    await page.getByRole("button", { name: "Actualiser" }).waitFor();
  });
});

describe("the check interval in Project settings", () => {
  test("shows 5 by default; 0 writes only that key and stops the periodic check", async () => {
    const { page, host, disk } = await withProject({ "a.md": "# A\n", [FILE]: '{"tagSuggestions": ["todo"]}\n' });
    await link(page, "a.md").waitFor();
    const settings = await openSettings(page);
    const field = settings.getByRole("spinbutton", { name: "Check for outside changes every (seconds)" });
    assert.equal(await field.inputValue(), "5");

    await field.fill("0");
    await field.press("Enter");
    await until(async () => String(host.folders.read(disk, FILE)).includes("checkIntervalSeconds"), "the key written");
    assert.deepEqual(JSON.parse(String(host.folders.read(disk, FILE))), { tagSuggestions: ["todo"], checkIntervalSeconds: 0 });
    await settings.getByRole("button", { name: "Close" }).click();

    host.folders.write(disk, "b.md", "# B\n");
    await page.waitForTimeout(SEVERAL_CHECKS_MS);
    assert.equal(await link(page, "b.md").count(), 0);
    await page.getByRole("button", { name: "Refresh" }).click();
    await link(page, "b.md").waitFor();
  });

  test("an emptied field gives the default back; a value below a second is kept as one", async () => {
    const { page, host, disk } = await withProject({ "a.md": "# A\n", [FILE]: '{"checkIntervalSeconds":30}\n' });
    await link(page, "a.md").waitFor();
    const settings = await openSettings(page);
    const field = settings.getByRole("spinbutton", { name: "Check for outside changes every (seconds)" });
    assert.equal(await field.inputValue(), "30");

    await field.fill("0.2");
    await field.press("Enter");
    await until(async () => JSON.parse(String(host.folders.read(disk, FILE))).checkIntervalSeconds === 1, "1 written");
    assert.equal(await field.inputValue(), "1");

    await field.fill("");
    await field.press("Enter");
    await until(async () => JSON.parse(String(host.folders.read(disk, FILE))).checkIntervalSeconds === 5, "5 written");
    assert.equal(await field.inputValue(), "5");
  });
});
