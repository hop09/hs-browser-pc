<!--
  Titlebar — frameless window controls.
  Identical markup to the existing titlebar.
-->
<script>
  function minimize() { window.electronAPI.window.minimize(); }
  function maximize() { window.electronAPI.window.maximize(); }
  function close()    { window.electronAPI.window.close(); }
</script>

<div class="titlebar">
  <div class="titlebar__left">
    <img src="assets/icon.png" alt="" class="titlebar__icon" />
    <span class="titlebar__title">HS Browser</span>
  </div>
  <div class="titlebar__controls">
    <button class="titlebar__btn" on:click={minimize} aria-label="Minimize">
      <svg viewBox="0 0 24 24"><line x1="5" y1="12" x2="19" y2="12"/></svg>
    </button>
    <button class="titlebar__btn" on:click={maximize} aria-label="Maximize">
      <svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1"/></svg>
    </button>
    <button class="titlebar__btn titlebar__btn--close" on:click={close} aria-label="Close">
      <svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
    </button>
  </div>
</div>
