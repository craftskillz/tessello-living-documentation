<script lang="ts">
  // The question after the User chose a folder whose name is not the Project's (or its repository's) folder name
  // (ADR 0013). It only asks: View keeps or drops the grant. Escape, Cancel or a click outside answer No.
  import { t } from "../lib/i18n.ts";

  let {
    chosen,
    name,
    running,
    onuse,
    oncancel,
  }: {
    /** The name of the folder the User chose. */
    chosen: string;
    /** The name of the folder the Project (or its repository) was connected with. */
    name: string;
    /** The answer is being applied. */
    running: boolean;
    onuse: () => void;
    oncancel: () => void;
  } = $props();

  /** Opens the `<dialog>` as a modal when it appears (the Host's frame blocks window.confirm). */
  function modal(node: HTMLDialogElement) {
    node.showModal();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  use:modal
  class="ld-form"
  aria-labelledby="different-name-title"
  oncancel={(event) => {
    event.preventDefault();
    if (!running) oncancel();
  }}
  onclick={(event) => {
    if (event.target === event.currentTarget && !running) oncancel();
  }}
>
  <div class="body">
    <h2 id="different-name-title">{t("differentNameTitle")}</h2>
    <p class="name">{t("differentNameText", { chosen, name })}</p>
    <div class="actions">
      <button type="button" disabled={running} onclick={oncancel}>{t("cancel")}</button>
      <button type="button" class="primary" disabled={running} onclick={onuse}>{t("useIt")}</button>
    </div>
  </div>
</dialog>

<style>
  /* The form look comes from .ld-form (base.css, docs/ui.md); only the dialog's own layout is here. */
  dialog {
    width: min(92vw, 28rem);
    padding: 0;
    color: var(--ink);
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 20px 50px rgb(0 0 0 / 0.25);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.35);
  }
  .body {
    padding: 0.8rem 1rem;
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.1rem;
  }
  /* A folder name shows in full (docs/ui.md, Names). */
  .name {
    margin: 0 0 0.8rem;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
