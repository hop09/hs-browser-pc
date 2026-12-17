<!--
  AccountTab — Profile name, group/tag, cookies, notes.
-->
<script>
  export let name = '';
  export let group = '';
  export let cookies = '';
  export let notes = '';
  export let noteColor = 'gold';

  const NOTE_COLORS = [
    { value: 'gold', label: 'Gold', bg: '#fff6d8', accent: '#f4a51c' },
    { value: 'mint', label: 'Mint', bg: '#dcfce7', accent: '#22c55e' },
    { value: 'sky', label: 'Sky', bg: '#e0f2fe', accent: '#0284c7' },
    { value: 'violet', label: 'Violet', bg: '#ede9fe', accent: '#7c3aed' },
    { value: 'rose', label: 'Rose', bg: '#ffe4e6', accent: '#e11d48' },
    { value: 'slate', label: 'Slate', bg: '#f1f5f9', accent: '#64748b' }
  ];
</script>

<div class="cp-tab-content active" data-cp-content="account">
  <div class="cp-field">
    <label class="cp-label" for="cp-name">Profile Name</label>
    <input class="cp-input" type="text" id="cp-name" placeholder="Enter profile name..." autocomplete="off" bind:value={name} />
  </div>
  <div class="cp-field">
    <label class="cp-label" for="cp-group">Group / Tag</label>
    <input class="cp-input" type="text" id="cp-group" placeholder="Enter group tag..." autocomplete="off" bind:value={group} />
  </div>
  <div class="cp-field">
    <label class="cp-label" for="cp-cookies">Cookies (JSON)</label>
    <textarea class="cp-textarea" id="cp-cookies" rows="4" placeholder='[{{"name":"...","value":"...","domain":"..."}}]' bind:value={cookies}></textarea>
  </div>
  <div class="cp-field">
    <div class="cp-note-head">
      <label class="cp-label" for="cp-notes">Notes</label>
      <div class="cp-note-colors" aria-label="Note color">
        {#each NOTE_COLORS as color}
          <button
            type="button"
            class="cp-note-color"
            class:cp-note-color--active={noteColor === color.value}
            style="--note-bg:{color.bg};--note-accent:{color.accent}"
            title={color.label}
            aria-label={`Use ${color.label} note color`}
            aria-pressed={noteColor === color.value}
            on:click={() => noteColor = color.value}
          ></button>
        {/each}
      </div>
    </div>
    <textarea class="cp-textarea" id="cp-notes" rows="3" placeholder="Add notes..." bind:value={notes}></textarea>
  </div>
</div>
