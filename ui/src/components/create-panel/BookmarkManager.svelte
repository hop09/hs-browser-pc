<!--
  BookmarkManager — CRUD list of bookmarks in the Create Panel.
-->
<script>
  import { escapeHTML } from '$lib/utils/helpers.js';

  export let bookmarks = [];
  export let enabled = true;

  let newName = '';
  let newUrl = '';
  let nameInput;

  function addBookmark() {
    const name = newName.trim();
    let url = newUrl.trim();
    if (!name || !url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    bookmarks = [...bookmarks, { name, url }];
    newName = '';
    newUrl = '';
    nameInput?.focus();
  }

  function removeBookmark(idx) {
    bookmarks = bookmarks.filter((_, i) => i !== idx);
  }

  function handleKeydown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      addBookmark();
    }
  }
</script>

<div class="cp-section">
  <div class="cp-section__title">Bookmarks</div>
  <div class="cp-toggle-row">
    <span class="cp-toggle-row__label">Enable Bookmarks</span>
    <label class="cp-toggle">
      <input type="checkbox" bind:checked={enabled} />
      <span class="cp-toggle__slider"></span>
    </label>
  </div>

  {#if enabled}
    <div id="cp-bk-section">
      <div class="cp-bk-list">
        {#if bookmarks.length === 0}
          <div style="font-size:var(--text-xs);color:var(--text-tertiary);padding:8px 0">No bookmarks added.</div>
        {:else}
          {#each bookmarks as bk, i}
            <div class="cp-bk-item">
              <svg class="cp-bk-item__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
              </svg>
              <span class="cp-bk-item__name" title={bk.name}>{escapeHTML(bk.name)}</span>
              <span class="cp-bk-item__url" title={bk.url}>{escapeHTML(bk.url)}</span>
              <button class="cp-bk-item__remove" title="Remove" on:click={() => removeBookmark(i)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
          {/each}
        {/if}
      </div>
      <div class="cp-bk-add-row">
        <input class="cp-input cp-bk-add-name" type="text" placeholder="Name" bind:value={newName} bind:this={nameInput} on:keydown={handleKeydown} />
        <input class="cp-input cp-bk-add-url" type="text" placeholder="https://..." bind:value={newUrl} on:keydown={handleKeydown} />
        <button class="cp-bk-add-btn" title="Add bookmark" on:click={addBookmark}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
        </button>
      </div>
    </div>
  {/if}
</div>
