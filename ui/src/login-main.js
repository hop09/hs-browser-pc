/**
 * Login Entry Point
 * Mounts the login/register Svelte app.
 */

// Global CSS imports
import '../css/design-system.css';
import '../css/components/titlebar.css';
import '../css/components/forms.css';
import '../css/login.css';
import '../css/dark-theme.css';

import { mount } from 'svelte';
import LoginApp from './components/login/LoginApp.svelte';

const app = mount(LoginApp, {
  target: document.getElementById('app'),
});

export default app;
