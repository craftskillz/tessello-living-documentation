// Ticking a table's check box, shared by the reading view and the HTML view: the row follows the box at once, the cell is
// written, and a refused or failed write puts both back. While one tick is being written the others wait: the next
// box's range is only known on the saved text.

import type { TextRange } from "../lib/edits.ts";

export interface TableTicks {
  /**
   * Handles the click on `box` (already flipped by the browser). Returns null when the click is cancelled (ticking not
   * `allowed`, or another tick being written); otherwise a promise that resolves when `write` has, or, if `write`
   * rejects, once the box and the row are put back, rejects with the same reason.
   */
  tick(event: Event, box: HTMLInputElement, allowed: boolean, write: (range: TextRange) => Promise<unknown>): Promise<void> | null;
}

export function createTableTicks(): TableTicks {
  let saving = false;
  return {
    tick(event, box, allowed, write) {
      if (!allowed || saving) {
        event.preventDefault();
        return null;
      }
      const [from, to] = box.dataset.tableCheck!.split("-").map(Number);
      const show = () => box.closest("tr")?.classList.toggle("ld-checked", box.checked);
      show();
      saving = true;
      return write({ from: from!, to: to! })
        .then(() => undefined)
        .catch((reason) => {
          box.checked = !box.checked;
          show();
          throw reason;
        })
        .finally(() => (saving = false));
    },
  };
}
