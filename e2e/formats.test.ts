// Reading the original's formats in the View: columns, callouts, table styles, long code, footnotes and compare.
// Like every journey in the View, none may change the page address (the View is an about:srcdoc page in the Host).

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Page } from "playwright";
import { useBrowser, withProject } from "./living-documentation.ts";

useBrowser();

const filler = "\n\nFiller paragraph.".repeat(80);
const longCode = "```js\n" + Array.from({ length: 40 }, (_, i) => `const value${i} = ${i};`).join("\n") + "\n```\n";

const open = async (page: Page, name = "a.md") => page.getByRole("link", { name, exact: true }).click();
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;
const inView = (page: Page, id: string) =>
  page.waitForFunction((target) => {
    const rect = document.getElementById(target)!.getBoundingClientRect();
    return rect.top >= -2 && rect.bottom <= window.innerHeight;
  }, id);

describe("layout and tables", () => {
  test("columns sit side by side, a callout shows its title, a styled table keeps its classes", async () => {
    const { page } = await withProject({
      "a.md": [
        "# Alpha",
        "",
        "<!-- layout-columns: 1/1 -->",
        "<!-- col -->",
        "Left side",
        "",
        "<!-- col -->",
        "Right side",
        "<!-- /layout-columns -->",
        "",
        "<!-- quote-type: tip -->",
        "<!-- quote-title: Heads up -->",
        "> Mind the gap",
        "",
        "<!-- table-style: striped -->",
        "<!-- table-color: info -->",
        "| a | b |",
        "|---|---|",
        "| 1 | 2 |",
        "",
      ].join("\n"),
    });
    const address = page.url();
    await open(page);
    await page.getByRole("heading", { level: 1, name: "Alpha" }).waitFor();

    const left = await box(page, ".ld-column:nth-child(1)");
    const right = await box(page, ".ld-column:nth-child(2)");
    assert.ok(right.x > left.x + left.width - 1, "the second column starts where the first ends");
    assert.ok(Math.abs(left.y - right.y) < 40, "the columns share a row");

    await page.locator(".ld-callout .ld-callout-title", { hasText: "Heads up" }).waitFor();
    const classes = await page.locator("table").getAttribute("class");
    assert.match(classes!, /table-fill-striped/);
    assert.match(classes!, /table-color-info/);
    const header = await page.locator("table thead th").first().evaluate((th) => getComputedStyle(th).backgroundColor);
    assert.notEqual(header, "rgba(0, 0, 0, 0)", "the colored table tints its header");
    assert.equal(page.url(), address);
  });

  test("stretch fills the short column's callout down to the row height, its text at the top", async () => {
    const { page } = await withProject({
      "a.md": [
        "# Alpha",
        "",
        "<!-- layout-columns: vertical-align: stretch -->",
        "<!-- col -->",
        "Line one\n\nLine two\n\nLine three\n\nLine four\n\nLine five",
        "",
        "<!-- col -->",
        "<!-- quote-type: neutral -->",
        "<!-- quote-title: Notes -->",
        "> Short",
        "<!-- /layout-columns -->",
        "",
      ].join("\n"),
    });
    const address = page.url();
    await open(page);
    await page.getByRole("heading", { level: 1, name: "Alpha" }).waitFor();

    const left = await box(page, ".ld-column:nth-child(1)");
    const callout = await box(page, ".ld-column:nth-child(2) .ld-callout");
    assert.ok(Math.abs(callout.height - left.height) < 2, `callout ${callout.height} vs column ${left.height}`);
    const title = await box(page, ".ld-column:nth-child(2) .ld-callout-title");
    assert.ok(title.y - callout.y < 40, "the callout's content stays at its top");
    assert.equal(page.url(), address);
  });

  const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAr7ZKX0AAAAASUVORK5CYII=", "base64"));
  const aligned = (align: string) => ({
    "a.md": [
      "# Alpha",
      "",
      `<!-- layout-columns: horizontal-align: ${align} -->`,
      "<!-- col -->",
      "![Pic](pic.png)",
      "",
      "<!-- quote-type: neutral -->",
      "> Short",
      "",
      "<!-- col -->",
      "Other column",
      "<!-- /layout-columns -->",
      "",
    ].join("\n"),
    "pic.png": png,
  });
  const middle = (rect: { x: number; width: number }) => rect.x + rect.width / 2;

  for (const [align, place] of [["center", middle], ["right", (rect: { x: number; width: number }) => rect.x + rect.width]] as const) {
    test(`horizontal-align ${align} moves the image and shrinks the callout to its content`, async () => {
      const { page } = await withProject(aligned(align));
      const address = page.url();
      await open(page);
      await page.waitForFunction(() => document.querySelector<HTMLImageElement>("article img")?.naturalWidth! > 0);

      const column = await box(page, ".ld-column:nth-child(1)");
      const image = await box(page, ".ld-column:nth-child(1) img");
      const callout = await box(page, ".ld-column:nth-child(1) .ld-callout");
      assert.ok(callout.width < column.width / 2, `callout ${callout.width} in a column of ${column.width}`);
      for (const [name, rect] of [["image", image], ["callout", callout]] as const) {
        assert.ok(Math.abs(place(rect) - place(column)) < 2, `${name} ${place(rect)} vs column ${place(column)}`);
      }
      assert.equal(page.url(), address);
    });
  }

  test("a border frames each column, normal darker than soft; rounded rounds its corners", async () => {
    const layout = (options: string) => [`<!-- layout-columns: ${options} -->`, "<!-- col -->", "Left", "", "<!-- col -->", "Right", "<!-- /layout-columns -->"].join("\n");
    const { page } = await withProject({ "a.md": ["# Alpha", "", layout("border: soft"), "", layout("border: normal | rounded"), "", layout("rounded"), ""].join("\n") });
    const address = page.url();
    await open(page);
    await page.getByRole("heading", { level: 1, name: "Alpha" }).waitFor();

    const frames = await page.locator(".ld-columns > .ld-column:first-child").evaluateAll((columns) =>
      columns.map((column) => {
        const style = getComputedStyle(column);
        return { width: style.borderTopWidth, style: style.borderTopStyle, color: style.borderTopColor, radius: style.borderTopLeftRadius };
      }),
    );
    const [soft, normal, none] = frames;
    assert.deepEqual([soft!.style, soft!.width, normal!.style, normal!.width], ["solid", "1px", "solid", "1px"]);
    assert.notEqual(soft!.color, normal!.color, "normal is not the soft grey");
    assert.equal(soft!.radius, "0px");
    assert.ok(parseFloat(normal!.radius) > 4, `rounded corner ${normal!.radius}`);
    assert.deepEqual([none!.style, none!.radius], ["none", "0px"], "rounded without a border draws nothing");
    assert.equal(page.url(), address);
  });

  test("horizontal-align stretch widens the image and the callout to the column", async () => {
    const { page } = await withProject(aligned("stretch"));
    const address = page.url();
    await open(page);
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>("article img")?.naturalWidth! > 0);

    const column = await box(page, ".ld-column:nth-child(1)");
    for (const selector of ["img", ".ld-callout"]) {
      const rect = await box(page, `.ld-column:nth-child(1) ${selector}`);
      assert.ok(Math.abs(rect.width - column.width) < 2, `${selector} ${rect.width} vs column ${column.width}`);
    }
    assert.equal(page.url(), address);
  });
});

describe("code", () => {
  test("a long block is collapsed until Show more; a short one has no button; tokens are highlighted", async () => {
    const { page } = await withProject({ "a.md": `# Alpha\n\n${longCode}\n\`\`\`js\nconst short = 1;\n\`\`\`\n` });
    const address = page.url();
    await open(page);
    const more = page.getByRole("button", { name: "▾ Show more" });
    await more.waitFor();
    assert.equal(await page.locator("button.ld-code-toggle").count(), 1);
    assert.equal(await page.locator("pre.ld-collapsible").count(), 1);
    await page.locator("pre code .hljs-keyword").first().waitFor();

    const collapsed = (await box(page, "pre.ld-collapsible")).height;
    assert.ok(collapsed <= 410, `collapsed height ${collapsed}`);
    await more.click();
    await page.getByRole("button", { name: "▴ Show less" }).waitFor();
    assert.ok((await box(page, "pre.ld-collapsible")).height > collapsed + 100);

    await page.getByRole("button", { name: "▴ Show less" }).click();
    await page.getByRole("button", { name: "▾ Show more" }).waitFor();
    assert.ok((await box(page, "pre.ld-collapsible")).height <= 410);
    assert.equal(page.url(), address);
  });
});

describe("footnotes and compare", () => {
  test("a footnote reference scrolls to the footnote, and its back link returns", async () => {
    const { page } = await withProject({ "a.md": `# Alpha\n\nA claim[^x] here.\n${filler}\n\n[^x]: The proof.\n` });
    const address = page.url();
    await open(page);
    await page.getByRole("heading", { level: 2, name: "Footnotes" }).waitFor({ state: "attached" });

    await page.locator("#ld-fnref-x").click();
    await inView(page, "ld-fn-x");
    await page.getByRole("link", { name: "Back to reference" }).click();
    await inView(page, "ld-fnref-x");
    assert.equal(page.url(), address);
  });

  test(":::compare shows the source and the result side by side, with labels", async () => {
    const { page } = await withProject({ "a.md": "# Alpha\n\n:::compare\n**bold**\n:::\n" });
    const address = page.url();
    await open(page);
    await page.locator(".ld-compare-render strong").waitFor();
    const source = await box(page, ".ld-compare-source");
    const render = await box(page, ".ld-compare-render");
    assert.ok(render.x >= source.x + source.width - 1);
    assert.equal(await page.locator(".ld-compare-source code").textContent(), "**bold**");
    const label = await page.locator(".ld-compare-render").evaluate((el) => getComputedStyle(el, "::before").content);
    assert.equal(label, '"Result"');
    assert.equal(page.url(), address);
  });
});

describe("language and theme", () => {
  test("in French the footnotes heading and the code button are French", async () => {
    const { page } = await withProject({ "a.md": `# Alpha\n\nClaim[^x].\n\n${longCode}\n[^x]: Preuve.\n` }, { locale: "fr" });
    const address = page.url();
    await open(page);
    await page.getByRole("heading", { level: 2, name: "Notes de bas de page" }).waitFor({ state: "attached" });
    await page.getByRole("button", { name: "▾ Afficher plus" }).click();
    await page.getByRole("button", { name: "▴ Réduire" }).waitFor();
    assert.equal(page.url(), address);
  });

  test("dark mode recolors the code keywords", async () => {
    const { page } = await withProject({ "a.md": "# Alpha\n\n```js\nconst a = 1;\n```\n" });
    const address = page.url();
    await open(page);
    const keyword = page.locator("pre code .hljs-keyword").first();
    await keyword.waitFor();
    const light = await keyword.evaluate((el) => getComputedStyle(el).color);
    await page.evaluate(() => (document.documentElement.dataset.mode = "dark"));
    const dark = await keyword.evaluate((el) => getComputedStyle(el).color);
    assert.notEqual(light, dark);
    assert.equal(page.url(), address);
  });
});

describe("table lines", () => {
  const densities = ["", "intermediate", "compact"];
  const colors = ["", "info"];
  const directives = (density: string, fill: string, border: string, rounded: boolean, color: string) =>
    [
      density && `<!-- table-style: ${density} -->`,
      fill && `<!-- table-fill: ${fill} -->`,
      border && `<!-- table-border: ${border} -->`,
      rounded && "<!-- table-rounded -->",
      color && `<!-- table-color: ${color} -->`,
    ]
      .filter(Boolean)
      .join("\n");
  const grid = "| H1 | H2 | H3 |\n|----|----|----|\n| a | b | c |\n| d | e | f |\n| g | h | i |\n";

  // Each table of the Document: its label, then the lines the User sees.
  const measure = (page: Page) =>
    page.evaluate(() => {
      const line = (el: Element, side: "Top" | "Right" | "Bottom" | "Left") => {
        const style = getComputedStyle(el);
        return `${style.getPropertyValue(`border-${side.toLowerCase()}-width`)} ${style.getPropertyValue(`border-${side.toLowerCase()}-color`)}`;
      };
      const visible = (text: string) => !text.startsWith("0px");
      return [...document.querySelectorAll(".document table")].map((table) => {
        const rows = [...table.querySelectorAll("tr")];
        const cell = (row: number, column: number) => rows[row]!.children[column]!;
        const outer = (side: "Top" | "Right" | "Bottom" | "Left", edge: Element) => {
          const own = line(table, side);
          return visible(own) ? own : line(edge, side);
        };
        return {
          label: table.previousElementSibling?.textContent ?? table.getAttribute("class"),
          inner: line(cell(1, 0), "Right"),
          top: outer("Top", cell(0, 1)),
          left: outer("Left", cell(1, 0)),
          right: outer("Right", cell(1, 2)),
          bottom: outer("Bottom", cell(3, 1)),
          headBottom: line(cell(0, 0), "Bottom"),
          bodyBottom: line(cell(1, 0), "Bottom"),
        };
      });
    });

  for (const fill of ["full", "striped"]) {
    test(`${fill}: the outer border of a bordered table equals its inner lines, and without Borders the header line equals the others (rounded or not), in both themes`, async () => {
      const cases: { density: string; color: string; border: string; rounded: boolean }[] = [];
      for (const density of densities)
        for (const color of colors) {
          for (const border of ["bordered", "soft-bordered"]) {
            cases.push({ density, color, border, rounded: false });
            cases.push({ density, color, border, rounded: true });
          }
          cases.push({ density, color, border: "", rounded: true });
          cases.push({ density, color, border: "", rounded: false });
        }
      const source = ["# Tables", "", ...cases.map((c) => `${directives(c.density, fill, c.border, c.rounded, c.color)}\n${grid}`)].join("\n");
      const { page } = await withProject({ "a.md": source });
      const address = page.url();
      await open(page);
      await page.locator(".document table").first().waitFor();
      for (const mode of ["light", "dark"]) {
        await page.evaluate((m) => (document.documentElement.dataset.mode = m), mode);
        const tables = await measure(page);
        assert.equal(tables.length, cases.length);
        tables.forEach((t, index) => {
          const c = cases[index]!;
          const name = `${mode} ${fill} ${JSON.stringify(c)}`;
          if (c.border) {
            for (const side of ["top", "left", "right", "bottom"] as const)
              assert.equal(t[side], t.inner, `${name}: outer ${side} equals the inner line`);
            assert.equal(t.headBottom, t.bodyBottom, `${name}: the header line equals the body lines`);
          } else {
            assert.equal(t.headBottom, t.bodyBottom, `${name}: the header line equals the body lines`);
          }
        });
      }
      assert.equal(page.url(), address);
    });
  }

  test("a grey callout has a soft grey background and the left band; the rounded box a thin frame on every side, in both themes", async () => {
    const source = "# Q\n\n<!-- quote-type: neutral -->\n> grey\n\n<!-- quote-type: neutral -->\n<!-- quote-rounded -->\n> boxed\n\n<!-- quote-type: info -->\n<!-- quote-rounded -->\n> info\n";
    const { page } = await withProject({ "a.md": source });
    const address = page.url();
    await open(page);
    await page.locator(".document blockquote").first().waitFor();
    for (const mode of ["light", "dark"]) {
      await page.evaluate((m) => (document.documentElement.dataset.mode = m), mode);
      const [grey, boxed, info] = await page.locator(".document blockquote").evaluateAll((all) =>
        all.map((quote) => {
          const style = getComputedStyle(quote);
          return { bg: style.backgroundColor, left: style.borderLeftWidth, top: style.borderTopWidth, radius: style.borderTopLeftRadius, italic: style.fontStyle };
        }),
      );
      assert.notEqual(grey!.bg, "rgba(0, 0, 0, 0)", `${mode}: the grey callout has a background`);
      assert.equal(grey!.left, "4px", `${mode}: the grey callout keeps the band`);
      assert.equal(grey!.italic, "normal", `${mode}: like the other callouts, not italic`);
      for (const box of [boxed!, info!]) {
        assert.equal(box.left, "1px", `${mode}: no band in the rounded box`);
        assert.equal(box.top, "1px", `${mode}: a frame on every side`);
        assert.ok(parseFloat(box.radius) > 0, `${mode}: rounded corners`);
      }
      assert.notEqual(boxed!.bg, info!.bg, `${mode}: the box keeps its type's background`);
    }
    assert.equal(page.url(), address);
  });

  test("Header fills only the header row, deeper than a colored table's own header, in both themes", async () => {
    const tables = [directives("", "header", "", false, ""), directives("", "header", "", false, "info"), directives("", "", "", false, "info")];
    const source = `# T\n\n${tables.map((d) => `${d}\n${grid}`).join("\n")}`;
    const { page } = await withProject({ "a.md": source });
    const address = page.url();
    await open(page);
    await page.locator(".document table").first().waitFor();
    for (const mode of ["light", "dark"]) {
      await page.evaluate((m) => (document.documentElement.dataset.mode = m), mode);
      const fills = await page.locator(".document table").evaluateAll((all) =>
        all.map((table) => ({
          head: getComputedStyle(table.querySelector("thead th")!).backgroundColor,
          body: getComputedStyle(table.querySelector("tbody td")!).backgroundColor,
          row: getComputedStyle(table.querySelector("tbody tr")!).backgroundColor,
        })),
      );
      const clear = "rgba(0, 0, 0, 0)";
      for (const [index, fill] of fills.entries()) {
        assert.equal(fill.body, clear, `${mode} table ${index}: body cells clear`);
        assert.equal(fill.row, clear, `${mode} table ${index}: body rows clear`);
      }
      assert.notEqual(fills[0]!.head, clear, `${mode}: plain Header fills the header`);
      assert.notEqual(fills[1]!.head, fills[2]!.head, `${mode}: a colored Header differs from the color alone`);
    }
    assert.equal(page.url(), address);
  });

  test("a plain table, with or without a color, draws its header line like the others, in both themes", async () => {
    const source = `# T\n\n${directives("", "", "", false, "info")}\n${grid}\n${directives("", "", "", false, "")}\n${grid}`;
    const { page } = await withProject({ "a.md": source });
    const address = page.url();
    await open(page);
    await page.locator(".document table").first().waitFor();
    for (const mode of ["light", "dark"]) {
      await page.evaluate((m) => (document.documentElement.dataset.mode = m), mode);
      for (const t of await measure(page)) assert.equal(t.headBottom, t.bodyBottom, `${mode} ${t.label}`);
    }
    assert.equal(page.url(), address);
  });

  for (const fill of ["", "full", "striped"]) {
    test(`${fill || "plain"}: a softened-borders table draws its lines in the soft tone, apart from the bordered one, in both themes`, async () => {
      const kinds = [
        { border: "bordered", color: "", fill },
        { border: "soft-bordered", color: "", fill },
        { border: "bordered", color: "info", fill },
        { border: "soft-bordered", color: "info", fill },
        // References: a plain table's row separator, without and with the color.
        { border: "", color: "", fill: "" },
        { border: "", color: "info", fill: "" },
      ];
      const source = ["# T", "", ...kinds.map((k) => `${directives("", k.fill, k.border, false, k.color)}\n${grid}`)].join("\n");
      const { page } = await withProject({ "a.md": source });
      const address = page.url();
      await open(page);
      await page.locator(".document table").first().waitFor();
      const colorOf = (line: string) => line.split(" ").slice(1).join(" ");
      /** The channels of a computed `rgb(…)` / `rgba(…)` / `color(srgb …)` colour, 0–255. */
      const channels = (color: string) => {
        const numbers = (color.match(/[\d.]+/g) ?? []).map(Number);
        return color.startsWith("color(") ? numbers.slice(0, 3).map((each) => each * 255) : numbers.slice(0, 3);
      };
      /** Whether `middle` lies strictly between `one` and `other` on every channel that differs between them. */
      const between = (one: string, middle: string, other: string) => {
        const [a, m, b] = [channels(one), channels(middle), channels(other)];
        const differing = a.map((_, i) => i).filter((i) => Math.abs(a[i]! - b[i]!) > 1);
        return differing.length > 0 && differing.every((i) => Math.min(a[i]!, b[i]!) < m[i]! && m[i]! < Math.max(a[i]!, b[i]!));
      };
      for (const mode of ["light", "dark"]) {
        await page.evaluate((m) => (document.documentElement.dataset.mode = m), mode);
        const [bordered, soft, borderedInfo, softInfo, separator, separatorInfo] = await measure(page);
        assert.notEqual(soft!.inner, bordered!.inner, `${mode}: soft differs from bordered`);
        assert.notEqual(softInfo!.inner, borderedInfo!.inner, `${mode}: soft differs from bordered with Info`);
        assert.equal(soft!.inner.split(" ")[0], "1px");
        // Between the two: more marked than a plain table's row separator, lighter than Borders (with and without the color).
        assert.ok(between(colorOf(bordered!.inner), colorOf(soft!.inner), colorOf(separator!.bodyBottom)), `${mode}: soft between bordered and the separator`);
        assert.ok(between(colorOf(borderedInfo!.inner), colorOf(softInfo!.inner), colorOf(separatorInfo!.bodyBottom)), `${mode}: Info soft between bordered and the separator`);
      }
      assert.equal(page.url(), address);
    });
  }
});
