<script lang="ts">
  // The popup of the AI skills of the Project (docs/spec/ai-skills.md, rule 8): a list to search and filter by harness, and
  // a skill's SKILL.md read-only. It only shows: nothing is written. Escape, Close or a click outside close it.
  import { t } from "../lib/i18n.ts";
  import { parseDocument } from "../lib/document.ts";
  import { renderDocument } from "../lib/render.ts";
  import { fold } from "../lib/search.ts";
  import type { Harness, Skill } from "../lib/skills.ts";

  let { skills, onclose }: { skills: Skill[]; onclose: () => void } = $props();

  let query = $state("");
  let reading = $state<Skill | null>(null);

  /** The harnesses present in the skills, in order of first appearance. */
  const harnesses = $derived([...new Set(skills.flatMap((skill) => skill.harnesses))] as Harness[]);
  let hiddenHarnesses = $state<Harness[]>([]);
  const shown = $derived(
    skills.filter((skill) => {
      if (!skill.harnesses.some((harness) => !hiddenHarnesses.includes(harness))) return false;
      const wanted = fold(query.trim());
      return wanted === "" || fold(skill.name).includes(wanted) || fold(skill.description ?? "").includes(wanted);
    }),
  );
  const labels = $derived({ footnotes: t("footnotes"), footnoteBack: t("footnoteBack"), compareSource: t("compareSource"), compareRender: t("compareRender") });
  const html = $derived(reading ? renderDocument(parseDocument(reading.body, reading.locations[0]), reading.locations[0], labels, { softBreaks: false }) : "");

  function toggle(harness: Harness, on: boolean) {
    hiddenHarnesses = on ? hiddenHarnesses.filter((each) => each !== harness) : [...hiddenHarnesses, harness];
  }

  /** Opens the `<dialog>` as a modal when it appears (the Host's frame blocks window.confirm). */
  function modal(node: HTMLDialogElement) {
    node.showModal();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  use:modal
  class="ld-form"
  aria-labelledby="skills-title"
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div class="body">
    <header>
      <h2 id="skills-title">{t("aiSkillsTitle", { count: skills.length })}</h2>
      <button type="button" class="close" aria-label={t("close")} title={t("close")} onclick={onclose}>×</button>
    </header>
    {#if reading}
      <div class="reading-head">
        <button type="button" onclick={() => (reading = null)}>{t("skillBack")}</button>
        <strong class="name">{reading.name}</strong>
      </div>
      <!-- The page is an about:srcdoc one: no click in the body may follow a link. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <article class="document" onclick={(event) => event.preventDefault()}>{@html html}</article>
    {:else}
      <input type="search" aria-label={t("searchSkills")} placeholder={t("searchSkills")} bind:value={query} />
      {#if harnesses.length > 1}
        <fieldset class="harnesses">
          <legend>{t("skillHarnesses")}</legend>
          {#each harnesses as harness (harness)}
            <label class="check"><input type="checkbox" checked={!hiddenHarnesses.includes(harness)} onchange={(event) => toggle(harness, event.currentTarget.checked)} />{harness}</label>
          {/each}
        </fieldset>
      {/if}
      {#if shown.length === 0}
        <p class="hint muted">{t("noSkillMatches")}</p>
      {:else}
        <ul class="skills">
          {#each shown as skill (skill.id)}
            <li data-skill={skill.id}>
              <button type="button" class="skill-name" onclick={() => (reading = skill)}>{skill.name}</button>
              <span class="badges">{#each skill.harnesses as harness (harness)}<span class="badge">{harness}</span>{/each}</span>
              <p class="description" class:muted={skill.description === null}>{skill.description ?? t("noSkillDescription")}</p>
              {#if skill.origin}<p class="origin muted">{t("skillFrom", { source: skill.origin })}</p>{/if}
              {#each skill.locations as location (location)}<p class="mono location muted">{location}</p>{/each}
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>
</dialog>

<style>
  /* The form look comes from .ld-form (base.css, docs/ui.md); only the dialog's own layout is here. */
  dialog {
    width: min(92vw, 40rem);
    max-height: 85vh;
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
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  .close {
    line-height: 1;
  }
  input[type="search"] {
    width: 100%;
    box-sizing: border-box;
  }
  .harnesses {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 1rem;
    margin: 0.5rem 0 0;
    padding: 0;
    border: 0;
  }
  .skills {
    list-style: none;
    margin: 0.6rem 0 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  li {
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
    overflow-wrap: anywhere;
  }
  li p {
    margin: 0.2rem 0 0;
  }
  .skill-name {
    font: inherit;
    font-weight: 700;
    color: var(--ink);
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
    text-align: left;
  }
  .skill-name:hover {
    color: var(--accent);
    text-decoration: underline;
  }
  .badges {
    margin-left: 0.4rem;
  }
  .badge {
    display: inline-block;
    margin: 0 0.25rem 0.1rem 0;
    padding: 0 0.45rem;
    font-size: 0.75rem;
    color: var(--accent);
    border: 1px solid var(--accent);
    border-radius: 999px;
  }
  .origin,
  .location {
    font-size: 0.8rem;
  }
  .reading-head {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-bottom: 0.5rem;
  }
  .name {
    overflow-wrap: anywhere;
  }
  article {
    max-height: 60vh;
    overflow: auto;
  }
</style>
