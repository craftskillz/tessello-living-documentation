// What the browser tests share: the built package served from dist/, its View opened in Chromium against the Test Host
// of the SDK, whose disk and folder picker the tests drive. Every wait goes through `until` or Playwright's own wait.

import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, afterEach } from "node:test";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import {
  createTestHost,
  type FolderServer,
  serveFolder,
  setWaitTimeout,
  slowDownCpu,
  type TestFolder,
  type TestHost,
  type TestHostOptions,
  type TestSurface,
  WIDGET_SIZES,
} from "@tessello/sdk/testing";

// The View checks the Project for agent edits every 5 seconds as shipped: waits must outlast one check.
setWaitTimeout(12_000);
/** The change check of a View opened with `quickChecks` (the default): a test waiting for it waits this long. */
const QUICK_CHECK_MS = 250;

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const manifest = JSON.parse(
  await readFile(`${DIST}manifest.json`, "utf8").catch(() => {
    throw new Error("No dist/: run `npm run build` before the browser tests.");
  }),
);
const module = { id: manifest.id as string, version: manifest.version as string };

/** dist/ served and Chromium started, at the first test that opens a page: a file whose tests are all filtered out
 * starts nothing. (Node may run the file's `after` before an async `before` ends; what it then started stayed open.) */
let started: Promise<{ browser: Browser; server: FolderServer }> | undefined;

function start() {
  started ??= (async () => {
    const server = await serveFolder(DIST);
    try {
      return { server, browser: await chromium.launch() };
    } catch (reason) {
      await server.close();
      throw reason;
    }
  })();
  return started;
}

/**
 * With E2E_TRACE=<folder>, every page of a test records a Playwright trace (screenshots, DOM snapshots, console), kept in
 * that folder only when the test fails: open one with `npx playwright show-trace <file>`.
 */
const TRACES = process.env.E2E_TRACE;
let tracing: BrowserContext[] = [];

async function contextOf(browser: Browser, options: Parameters<Browser["newContext"]>[0]): Promise<BrowserContext> {
  const context = await browser.newContext(options);
  if (TRACES) {
    await context.tracing.start({ screenshots: true, snapshots: true });
    tracing.push(context);
  }
  return context;
}

/** Closes what the tests of the file that calls it started. */
export function useBrowser(): void {
  afterEach(async (t) => {
    const contexts = tracing;
    tracing = [];
    if (!TRACES) return;
    // Node sets `passed` on the context an afterEach hook receives; its types do not declare it yet.
    const passed = (t as { passed?: boolean }).passed !== false;
    if (!passed) await mkdir(TRACES, { recursive: true });
    const name = (t.fullName ?? t.name).replace(/[^\w.-]+/g, "_").slice(0, 120);
    for (const [i, context] of contexts.entries()) {
      await context.tracing.stop(passed ? undefined : { path: `${TRACES}/${name}-${i}.zip` }).catch(() => undefined);
    }
  });
  after(async () => {
    const running = await started?.catch(() => undefined);
    started = undefined;
    await running?.browser.close();
    await running?.server.close();
  });
}

export interface Opened {
  page: Page;
  host: TestHost;
  surface: TestSurface;
}

/** Opens the View on a Test Host of its own, with the Module's Permissions. */
export async function openView(
  options: { storage?: TestHostOptions["storage"]; locale?: string; host?: TestHost; init?: (page: Page) => Promise<void>; quickChecks?: boolean } = {},
): Promise<Opened> {
  const host = options.host ?? createTestHost({ module, permissions: manifest.permissions, storage: options.storage, locale: options.locale });
  const { browser, server } = await start();
  const page = await (await contextOf(browser, { permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  await slowDownCpu(page);
  if (options.quickChecks ?? true) await page.addInitScript((ms) => ((globalThis as { livingDocumentationCheckMs?: number }).livingDocumentationCheckMs = ms), QUICK_CHECK_MS);
  await options.init?.(page);
  const surface = await host.attach(page, { surface: "view" });
  await page.goto(`${server.url}/${manifest.view.entry}`);
  return { page, host, surface };
}

/**
 * The View with a Project connected on a folder holding `files`, as the User does on a first visit. `quickChecks: false`
 * keeps the shipped 5-second change check: for a test that changes the disk and acts before the View notices.
 */
export async function withProject(
  files: Record<string, string | Uint8Array>,
  options: { locale?: string; init?: (page: Page) => Promise<void>; quickChecks?: boolean } = {},
): Promise<Opened & { disk: TestFolder }> {
  const opened = await openView({ locale: options.locale, init: options.init, quickChecks: options.quickChecks });
  const disk = opened.host.folders.create("docs", files);
  opened.host.folders.choose(disk);
  await opened.page.getByRole("button", { name: options.locale === "fr" ? "Connecter un dossier" : "Connect a folder" }).click();
  await opened.page.getByRole("navigation", { name: "Documents" }).waitFor();
  return { ...opened, disk };
}

/** The Widget, at size M, on the Test Host of a View: the same Module's storage and folders. */
export async function openWidget(host: TestHost): Promise<Opened> {
  const { browser, server } = await start();
  const page = await (await contextOf(browser, { viewport: WIDGET_SIZES.M })).newPage();
  const surface = await host.attach(page, { surface: "widget" });
  await page.goto(`${server.url}/${manifest.widget.entry}`);
  return { page, host, surface };
}
