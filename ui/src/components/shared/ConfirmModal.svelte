<!--
  ConfirmModal — reusable confirmation / info modal that replaces native confirm().
  Driven by the confirmModal store. Call openConfirm() to show.
-->
<script>
  import { confirmModal, closeConfirm } from '$lib/stores/confirm.js';

  let modalEl;

  $: visible = $confirmModal.open;
  $: title = $confirmModal.title || 'Confirm';
  $: message = $confirmModal.message || '';
  $: confirmLabel = $confirmModal.confirmLabel || 'Confirm';
  $: cancelLabel = $confirmModal.cancelLabel || 'Cancel';
  $: variant = $confirmModal.variant || 'default'; // 'default' | 'danger' | 'info'
  $: icon = $confirmModal.icon || variant;
  $: showCancel = $confirmModal.showCancel !== false;

  function handleOverlay(e) {
    if (e.target === e.currentTarget) handleCancel();
  }

  function handleConfirm() {
    const cb = $confirmModal.onConfirm;
    closeConfirm();
    if (cb) cb();
  }

  function handleCancel() {
    const cb = $confirmModal.onCancel;
    closeConfirm();
    if (cb) cb();
  }

  function handleKeydown(e) {
    if (!visible) return;
    if (e.key === 'Escape') handleCancel();
    if (e.key === 'Enter') handleConfirm();
  }
</script>

<svelte:window on:keydown={handleKeydown} />

{#if visible}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <div class="confirm-overlay" on:click={handleOverlay} role="dialog" aria-modal="true" aria-labelledby="confirm-title">
    <div class="confirm-modal confirm-modal--{variant}" bind:this={modalEl}>
      <div class="confirm-modal__icon confirm-modal__icon--{icon}">
        {#if icon === 'danger'}
          <svg viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        {:else if icon === 'info'}
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
        {:else}
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        {/if}
      </div>

      <h3 class="confirm-modal__title" id="confirm-title">{title}</h3>
      <p class="confirm-modal__message">{message}</p>

      <div class="confirm-modal__actions">
        {#if showCancel}
          <button class="confirm-modal__btn confirm-modal__btn--cancel" on:click={handleCancel}>
            {cancelLabel}
          </button>
        {/if}
        <button
          class="confirm-modal__btn confirm-modal__btn--confirm confirm-modal__btn--{variant}"
          on:click={handleConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  </div>
{/if}
