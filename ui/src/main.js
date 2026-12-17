/**
 * Dashboard Entry Point
 * Mounts the main Svelte app for the dashboard page.
 */

// Global CSS imports (existing stylesheets)
import '../css/design-system.css';
import '../css/components/titlebar.css';
import '../css/components/sidebar.css';
import '../css/components/forms.css';
import '../css/components/profile-table.css';
import '../css/components/create-panel.css';
import '../css/components/custom-select.css';
import '../css/components/cache.css';
import '../css/components/confirm-modal.css';
import '../css/components/edit-panel.css';
import '../css/components/settings.css';
import '../css/components/proxy-manager.css';
import '../css/components/extensions-manager.css';
import '../css/dashboard.css';
import '../css/responsive.css';
import '../css/dark-theme.css';
import '../css/premium.css';

import { mount } from 'svelte';
import App from './App.svelte';

const app = mount(App, {
  target: document.getElementById('app'),
});

export default app;
