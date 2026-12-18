<script lang="ts">
  // The reader settings of the Document header ("Aa"), as a book reader offers them: text size, font, line spacing and the
  // width of the column. It only shows and asks: View keeps the choices and sets them on the reading area.
  import { t, type MessageKey } from "../lib/i18n.ts";
  import { READER_FONTS, READER_LEADINGS, READER_SIZES, READER_WIDTHS, type ReaderPreferences } from "../lib/projects.ts";

  let { reader, onreader }: { reader: ReaderPreferences; onreader: (changes: Partial<ReaderPreferences>) => void } = $props();

  let shown = $state(false);
  let root = $state<HTMLElement>();
  let button = $state<HTMLButtonElement>();

  const SIZE_LABELS: Record<ReaderPreferences["size"], MessageKey> = { small: "readerSmall", medium: "readerMedium", large: "readerLarge" };
  const FONT_LABELS: Record<ReaderPreferences["font"], MessageKey> = { serif: "readerSerif", sans: "readerSans" };
  const LEADING_LABELS: Record<ReaderPreferences["leading"], MessageKey> = { compact: "readerCompact", normal: "readerNormal", relaxed: "readerRelaxed" };
  const WIDTH_LABELS: Record<ReaderPreferences["width"], MessageKey> = { narrow: "readerNarrow", medium: "readerMedium", wide: "readerWide", full: "readerFull" };

  function onwindowkey(event: KeyboardEvent) {
    if (shown && event.key === "Escape") {
      shown = false;
      button?.focus();
    }
  }

  function onwindowpointer(event: PointerEvent) {
    if (shown && root && !root.contains(event.target as Node)) shown = false;
  }
</script>

<svelte:window onkeydown={onwindowkey} onpointerdown={onwindowpointer} />

<div class="reader" bind:this={root}>
  <button type="button" class="aa" bind:this={button} aria-label={t("readerSettings")} title={t("readerSettings")} aria-haspopup="dialog" aria-expanded={shown} onclick={() => (shown = !shown)}>
    <span aria-hidden="true">Aa</span>
  </button>
  {#if shown}
    <div class="panel ld-form" role="dialog" aria-label={t("readerSettings")}>
      <fieldset>
        <legend>{t("readerSize")}</legend>
        <div class="sizes">
          {#each READER_SIZES as size}
            <label class="size" data-size={size}>
              <input type="radio" name="reader-size" checked={reader.size === size} onchange={() => onreader({ size })} />
              <span class="sample" aria-hidden="true">Aa</span>
              {t(SIZE_LABELS[size])}
            </label>
          {/each}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t("readerFont")}</legend>
        {#each READER_FONTS as font}
          <label class="font-{font}"><input type="radio" name="reader-font" checked={reader.font === font} onchange={() => onreader({ font })} /> {t(FONT_LABELS[font])}</label>
        {/each}
      </fieldset>
      <fieldset>
        <legend>{t("readerLeading")}</legend>
        {#each READER_LEADINGS as leading}
          <label><input type="radio" name="reader-leading" checked={reader.leading === leading} onchange={() => onreader({ leading })} /> {t(LEADING_LABELS[leading])}</label>
        {/each}
      </fieldset>
      <fieldset>
        <legend>{t("readerWidth")}</legend>
        {#each READER_WIDTHS as width}
          <label><input type="radio" name="reader-width" checked={reader.width === width} onchange={() => onreader({ width })} /> {t(WIDTH_LABELS[width])}</label>
        {/each}
        <p class="hint muted">{t("readerWidthHint")}</p>
      </fieldset>
    </div>
  {/if}
</div>

<style>
  /* The form look comes from .ld-form (base.css, docs/ui.md); only the popover's own layout is here. */
  .reader {
    position: relative;
  }
  .aa {
    font-family: "Noto Serif Reader", Georgia, serif;
    font-weight: 600;
  }
  .panel {
    position: absolute;
    z-index: 20;
    top: 100%;
    right: 0;
    width: min(20rem, 80vw);
    margin-top: 0.3rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.2);
    text-align: left;
  }
  /* The three sizes side by side, each an "Aa" at its size above its name; the chosen one framed in the accent colour. */
  .sizes {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.4rem;
  }
  /* .ld-form lays a radio's label out in a row; a tile stacks its sample above its name. */
  .ld-form .size {
    position: relative;
    display: grid;
    justify-items: center;
    align-content: end;
    gap: 0.15rem;
    padding: 0.4rem 0.2rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.85em;
  }
  .size:has(input:checked) {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .size:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  /* The radio covers its whole tile, invisible: a click anywhere on the tile chooses it. */
  .size input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .sample {
    font-family: "Noto Serif Reader", Georgia, serif;
    line-height: 1.1;
  }
  .size[data-size="small"] .sample { font-size: 1.15rem; }
  .size[data-size="medium"] .sample { font-size: 1.45rem; }
  .size[data-size="large"] .sample { font-size: 1.8rem; }
  .font-serif {
    font-family: "Noto Serif Reader", Georgia, serif;
  }
</style>
