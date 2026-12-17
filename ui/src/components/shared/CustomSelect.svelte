<!--
  CustomSelect — styled dropdown replacement for native <select>.
  Supports flat options, grouped options, searchable mode, keyboard nav.
  Usage:
    <CustomSelect options={[{value:'a',label:'A'}]} bind:value={x} />
    <CustomSelect {groups} searchable bind:value={y} placeholder="Pick..." />
-->
<script>
  import { createEventDispatcher, tick } from 'svelte';

  /** @type {{value:string, label:string}[]} */
  export let options = [];

  /** @type {{label:string, options:{value:string,label:string}[]}[] | null} */
  export let groups = null;

  export let value = '';
  export let placeholder = 'Select...';
  export let searchable = false;
  export let disabled = false;
  export let size = ''; // '' | 'sm' | 'xs'

  const dispatch = createEventDispatcher();

  let open = false;
  let search = '';
  let highlightIndex = -1;
  let wrapperEl;
  let dropdownEl;
  let searchInputEl;

  // Portal action: moves the dropdown node to document.body so it escapes
  // any overflow:hidden/auto ancestors. Cleaned up on destroy.
  function portal(node) {
    document.body.appendChild(node);
    return {
      destroy() {
        if (node.parentNode) node.parentNode.removeChild(node);
      }
    };
  }

  // Normalise flat options
  $: normOptions = options.map(o => typeof o === 'string' ? { value: o, label: o } : o);

  // All options flattened (for keyboard nav & search)
  $: allFlat = groups
    ? groups.flatMap(g => g.options)
    : normOptions;

  $: selectedOpt = allFlat.find(o => o.value === value);
  $: displayLabel = selectedOpt ? selectedOpt.label : placeholder;

  // Filtered lists
  $: q = search.toLowerCase();
  $: filteredFlat = searchable && q
    ? allFlat.filter(o => o.label.toLowerCase().includes(q))
    : allFlat;

  $: filteredGroups = groups && searchable && q
    ? groups.map(g => ({
        ...g,
        options: g.options.filter(o => o.label.toLowerCase().includes(q))
      })).filter(g => g.options.length > 0)
    : groups;

  async function toggle() {
    if (disabled) return;
    open = !open;
    if (open) {
      search = '';
      highlightIndex = -1;
      await tick();
      searchInputEl?.focus();
      positionDropdown();
    }
  }

  function select(opt) {
    value = opt.value;
    open = false;
    search = '';
    dispatch('change', { value: opt.value });
  }

  function positionDropdown() {
    if (!wrapperEl || !dropdownEl) return;
    const rect = wrapperEl.getBoundingClientRect();
    const dropH = Math.min(dropdownEl.scrollHeight, 260);
    const spaceBelow = window.innerHeight - rect.bottom - 8;

    dropdownEl.style.width = rect.width + 'px';
    dropdownEl.style.left = rect.left + 'px';

    if (spaceBelow < dropH && rect.top > dropH) {
      dropdownEl.style.top = 'auto';
      dropdownEl.style.bottom = (window.innerHeight - rect.top + 4) + 'px';
      dropdownEl.classList.add('cs-dropdown--above');
    } else {
      dropdownEl.style.top = (rect.bottom + 4) + 'px';
      dropdownEl.style.bottom = 'auto';
      dropdownEl.classList.remove('cs-dropdown--above');
    }
  }

  function handleKeydown(e) {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        toggle();
      }
      return;
    }

    const list = filteredFlat;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        highlightIndex = Math.min(highlightIndex + 1, list.length - 1);
        scrollToHighlighted();
        break;
      case 'ArrowUp':
        e.preventDefault();
        highlightIndex = Math.max(highlightIndex - 1, 0);
        scrollToHighlighted();
        break;
      case 'Enter':
        e.preventDefault();
        if (highlightIndex >= 0 && highlightIndex < list.length) {
          select(list[highlightIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        open = false;
        search = '';
        wrapperEl?.querySelector('.cs-trigger')?.focus();
        break;
    }
  }

  function scrollToHighlighted() {
    setTimeout(() => {
      dropdownEl?.querySelector('.cs-option--hl')?.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  function handleWindowClick(e) {
    if (open && wrapperEl && !wrapperEl.contains(e.target) &&
        dropdownEl && !dropdownEl.contains(e.target)) {
      open = false;
      search = '';
    }
  }
</script>

<svelte:window on:mousedown={handleWindowClick} />

<div
  class="cs-wrapper {size ? 'cs-wrapper--' + size : ''}"
  class:cs-wrapper--open={open}
  class:cs-wrapper--disabled={disabled}
  bind:this={wrapperEl}
>
  <!-- Trigger button -->
  <button
    class="cs-trigger"
    on:click={toggle}
    on:keydown={handleKeydown}
    type="button"
    aria-haspopup="listbox"
    aria-expanded={open}
    {disabled}
  >
    <span class="cs-trigger__text" class:cs-trigger__text--placeholder={!selectedOpt}>
      {displayLabel}
    </span>
    <svg class="cs-trigger__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"/>
    </svg>
  </button>

  <!-- Dropdown (portaled to body to escape overflow clipping) -->
  {#if open}
    <div class="cs-dropdown" bind:this={dropdownEl} on:keydown={handleKeydown} use:portal>
      {#if searchable}
        <div class="cs-search">
          <svg class="cs-search__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            class="cs-search__input"
            type="text"
            placeholder="Search..."
            bind:value={search}
            bind:this={searchInputEl}
            on:keydown={handleKeydown}
          />
        </div>
      {/if}

      <div class="cs-options" role="listbox">
        {#if groups && (!searchable || !q)}
          <!-- Grouped options -->
          {#each groups as group}
            <div class="cs-group">
              <div class="cs-group__label">{group.label}</div>
              {#each group.options as opt}
                <button
                  class="cs-option"
                  class:cs-option--selected={opt.value === value}
                  on:click={() => select(opt)}
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                >
                  <span class="cs-option__text">{opt.label}</span>
                  {#if opt.value === value}
                    <svg class="cs-option__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  {/if}
                </button>
              {/each}
            </div>
          {/each}
        {:else if groups && searchable && q}
          <!-- Grouped + filtered -->
          {#each filteredGroups as group}
            <div class="cs-group">
              <div class="cs-group__label">{group.label}</div>
              {#each group.options as opt}
                <button
                  class="cs-option"
                  class:cs-option--selected={opt.value === value}
                  on:click={() => select(opt)}
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                >
                  <span class="cs-option__text">{opt.label}</span>
                  {#if opt.value === value}
                    <svg class="cs-option__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  {/if}
                </button>
              {/each}
            </div>
          {:else}
            <div class="cs-empty">No results</div>
          {/each}
        {:else}
          <!-- Flat options -->
          {#each filteredFlat as opt, i}
            <button
              class="cs-option"
              class:cs-option--selected={opt.value === value}
              class:cs-option--hl={i === highlightIndex}
              on:click={() => select(opt)}
              on:mouseenter={() => highlightIndex = i}
              type="button"
              role="option"
              aria-selected={opt.value === value}
            >
              <span class="cs-option__text">{opt.label}</span>
              {#if opt.value === value}
                <svg class="cs-option__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              {/if}
            </button>
          {:else}
            <div class="cs-empty">No results</div>
          {/each}
        {/if}
      </div>
    </div>
  {/if}
</div>
