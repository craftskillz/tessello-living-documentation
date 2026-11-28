// The shared part of ticking a table's check box (reading view and HTML view): the row follows at once, one tick at a time, a failed write puts both back.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createTableTicks } from "../src/view/tableTicks.ts";

function fakeBox(checked: boolean, range = "10-13") {
  const classes = new Set<string>(checked ? ["ld-checked"] : []);
  const row = {
    classList: {
      toggle: (name: string, force: boolean) => void (force ? classes.add(name) : classes.delete(name)),
      contains: (name: string) => classes.has(name),
    },
  };
  // A click has already flipped the box when the handler runs.
  const box = { checked: !checked, dataset: { tableCheck: range }, closest: () => row };
  return { box: box as unknown as HTMLInputElement, row, classes };
}
const fakeEvent = () => {
  const event = { prevented: false, preventDefault: () => void (event.prevented = true) };
  return event;
};

describe("ticking a table's check box", () => {
  test("the row follows the box at once and the range of the box is written", async () => {
    const ticks = createTableTicks();
    const { box, classes } = fakeBox(false);
    const written: unknown[] = [];
    const done = ticks.tick(fakeEvent() as unknown as Event, box, true, async (range) => void written.push(range));
    assert.equal(classes.has("ld-checked"), true);
    await done;
    assert.deepEqual(written, [{ from: 10, to: 13 }]);
    assert.equal(box.checked, true);
  });

  test("unticking takes the hatching off", async () => {
    const { box, classes } = fakeBox(true);
    await createTableTicks().tick(fakeEvent() as unknown as Event, box, true, async () => {});
    assert.equal(box.checked, false);
    assert.equal(classes.has("ld-checked"), false);
  });

  test("a refused or failed write puts the box and the row back and rejects", async () => {
    const { box, classes } = fakeBox(false);
    await assert.rejects(
      createTableTicks().tick(fakeEvent() as unknown as Event, box, true, async () => Promise.reject(new Error("refused")))!,
      /refused/,
    );
    assert.equal(box.checked, false);
    assert.equal(classes.has("ld-checked"), false);
  });

  test("while one tick is being written the others wait; afterwards ticking works again", async () => {
    const ticks = createTableTicks();
    let finish!: () => void;
    const first = ticks.tick(fakeEvent() as unknown as Event, fakeBox(false).box, true, () => new Promise<void>((resolve) => (finish = resolve)));
    const event = fakeEvent();
    const second = fakeBox(false);
    assert.equal(ticks.tick(event as unknown as Event, second.box, true, async () => {}), null);
    assert.equal(event.prevented, true);
    assert.equal(second.classes.has("ld-checked"), false);
    finish();
    await first;
    assert.notEqual(ticks.tick(fakeEvent() as unknown as Event, fakeBox(false).box, true, async () => {}), null);
  });

  test("a failed tick lets the next one through", async () => {
    const ticks = createTableTicks();
    await ticks.tick(fakeEvent() as unknown as Event, fakeBox(false).box, true, () => Promise.reject(new Error("no")))!.catch(() => {});
    assert.notEqual(ticks.tick(fakeEvent() as unknown as Event, fakeBox(false).box, true, async () => {}), null);
  });

  test("when ticking is not allowed the click is cancelled and nothing is written", () => {
    const { box, classes } = fakeBox(false);
    const event = fakeEvent();
    let wrote = false;
    assert.equal(createTableTicks().tick(event as unknown as Event, box, false, async () => void (wrote = true)), null);
    assert.equal(event.prevented, true);
    assert.equal(wrote, false);
    assert.equal(classes.has("ld-checked"), false);
  });
});
