<!--
  PreferencesTab — Start URL, bookmarks, storage/session toggles.
-->
<script>
  import BookmarkManager from './BookmarkManager.svelte';

  export let startUrl = 'https://www.google.com';
  export let bookmarksEnabled = true;
  export let bookmarks = [];

  export let saveTabs = true;
  export let saveHistory = true;
  export let saveBookmarks = true;
  export let savePasswords = true;
  export let googleServices = false;
  export let allowExtensions = true;
  export let browserPlugins = true;

  // Browser launch flags
  export let appMode = false;
  export let disableNotifications = true;
  export let disableInfobars = true;
  export let disablePopupBlocking = true;
  export let disablePasswordBubble = true;
  export let muteAudio = false;
  export let hideCrashRestore = true;
  export let allowDevTools = false;
</script>

<div class="cp-tab-content active" data-cp-content="preferences">
  <div class="cp-field">
    <label class="cp-label" for="cp-start-url">Start URL</label>
    <input class="cp-input" type="text" id="cp-start-url" placeholder="https://..." bind:value={startUrl} />
  </div>

  <BookmarkManager bind:bookmarks bind:enabled={bookmarksEnabled} />

  <div class="cp-section" style="margin-top:16px">
    <div class="cp-section__title">Storage & Session</div>
    <div class="cp-storage-list">
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Save Tabs</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={saveTabs} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Save History</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={saveHistory} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Save Bookmarks</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={saveBookmarks} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Save Passwords</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={savePasswords} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Enable Google Services</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={googleServices} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Allow Extensions</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={allowExtensions} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <span class="cp-toggle-row__label">Browser Plugins</span>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={browserPlugins} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
    </div>
  </div>

  <div class="cp-section" style="margin-top:16px">
    <div class="cp-section__title">Browser Launch Options</div>
    <p class="cp-section__hint">Control how the browser window behaves when this profile launches.</p>
    <div class="cp-storage-list">
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">App Mode</span>
          <span class="cp-toggle-row__sub">Launch as a chromeless app window (uses Start URL)</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={appMode} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Disable Notifications</span>
          <span class="cp-toggle-row__sub">Block notification permission prompts</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={disableNotifications} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Disable Infobars</span>
          <span class="cp-toggle-row__sub">Hide "Chrome is being controlled" and similar bars</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={disableInfobars} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Disable Popup Blocking</span>
          <span class="cp-toggle-row__sub">Allow all popups without blocking</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={disablePopupBlocking} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Disable Save Password Bubble</span>
          <span class="cp-toggle-row__sub">Suppress "Save password?" prompts</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={disablePasswordBubble} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Mute Audio</span>
          <span class="cp-toggle-row__sub">Mute all audio from this profile</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={muteAudio} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Hide Crash Restore Bubble</span>
          <span class="cp-toggle-row__sub">Hide "Restore pages?" after crash</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={hideCrashRestore} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
      <div class="cp-toggle-row">
        <div>
          <span class="cp-toggle-row__label">Allow DevTools (F12)</span>
          <span class="cp-toggle-row__sub">Show developer tools/debug panel in this profile</span>
        </div>
        <label class="cp-toggle">
          <input type="checkbox" bind:checked={allowDevTools} />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
    </div>
  </div>
</div>
