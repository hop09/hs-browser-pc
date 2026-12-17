<!--
  LoginApp — Top-level component for the login/register page.
  Contains titlebar, brand panel, auth tabs, login form, register form.
-->
<script>
  import Titlebar from '../layout/Titlebar.svelte';

  let activeTab = 'login';
  let alertMsg = '';
  let alertType = 'error';
  let showAlert = false;

  // Login form
  let loginUsername = '';
  let loginPassword = '';
  let loginLoading = false;

  // Register form
  let regUsername = '';
  let regEmail = '';
  let regPassword = '';
  let regConfirm = '';
  let regLoading = false;

  // Password visibility toggles
  let showLoginPwd = false;
  let showRegPwd = false;
  let showRegConfirm = false;

  function switchTab(tab) {
    activeTab = tab;
    showAlert = false;
  }

  $: loginHeaderTitle = activeTab === 'login' ? 'Welcome back' : 'Create account';
  $: loginHeaderSub = activeTab === 'login'
    ? 'Sign in to your account to continue'
    : 'Get started with HS Browser today';

  function displayAlert(msg, type = 'error') {
    alertMsg = msg;
    alertType = type;
    showAlert = true;
  }

  function hideAlertMsg() {
    showAlert = false;
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  async function handleLogin(e) {
    e.preventDefault();
    if (!loginUsername.trim() || !loginPassword) {
      displayAlert('Please fill in all fields');
      return;
    }

    loginLoading = true;
    hideAlertMsg();

    try {
      const result = await window.electronAPI.auth.login(loginUsername.trim(), loginPassword);
      if (!result.success) {
        displayAlert(result.error || 'Login failed. Please check your credentials.');
      }
    } catch {
      displayAlert('Connection error. Please try again.');
    } finally {
      loginLoading = false;
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    if (!regUsername.trim() || !regEmail.trim() || !regPassword || !regConfirm) {
      displayAlert('Please fill in all fields');
      return;
    }
    if (regUsername.trim().length < 3) {
      displayAlert('Username must be at least 3 characters');
      return;
    }
    if (!isValidEmail(regEmail.trim())) {
      displayAlert('Please enter a valid email address');
      return;
    }
    if (regPassword.length < 6) {
      displayAlert('Password must be at least 6 characters');
      return;
    }
    if (regPassword !== regConfirm) {
      displayAlert('Passwords do not match');
      return;
    }

    regLoading = true;
    hideAlertMsg();

    try {
      const result = await window.electronAPI.auth.register(regUsername.trim(), regEmail.trim(), regPassword);
      if (result.success) {
        displayAlert('Account created! You can now log in.', 'success');
        setTimeout(() => switchTab('login'), 1500);
      } else {
        displayAlert(result.error || 'Registration failed. Please try again.');
      }
    } catch {
      displayAlert('Connection error. Please try again.');
    } finally {
      regLoading = false;
    }
  }
</script>

<div class="auth-page">
  <Titlebar />

  <div class="auth-layout">
    <!-- Brand Panel -->
    <div class="auth-brand">
      <div class="auth-brand__bg">
        <div class="auth-brand__shape auth-brand__shape--1"></div>
        <div class="auth-brand__shape auth-brand__shape--2"></div>
        <div class="auth-brand__shape auth-brand__shape--3"></div>
        <div class="auth-brand__shape auth-brand__shape--4"></div>
        <div class="auth-brand__grid"></div>
      </div>
      <div class="auth-brand__content">
        <div class="auth-brand__logo-wrap">
          <img src="assets/icon.png" alt="HS Browser" class="auth-brand__logo" />
        </div>
        <h1 class="auth-brand__name">HS Browser</h1>
        <p class="auth-brand__tagline">The next-generation anti-detect browser for secure, isolated browsing</p>
        <div class="auth-brand__features">
          <div class="auth-brand__feature">
            <div class="auth-brand__feature-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            </div>
            <div class="auth-brand__feature-text">
              <span class="auth-brand__feature-title">Isolated Profiles</span>
              <span class="auth-brand__feature-desc">Each profile runs in its own sandbox</span>
            </div>
          </div>
          <div class="auth-brand__feature">
            <div class="auth-brand__feature-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
            </div>
            <div class="auth-brand__feature-text">
              <span class="auth-brand__feature-title">Fingerprint Spoofing</span>
              <span class="auth-brand__feature-desc">Advanced browser fingerprint masking</span>
            </div>
          </div>
          <div class="auth-brand__feature">
            <div class="auth-brand__feature-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12"/></svg>
            </div>
            <div class="auth-brand__feature-text">
              <span class="auth-brand__feature-title">Cloud Sync</span>
              <span class="auth-brand__feature-desc">Sync profiles across all your devices</span>
            </div>
          </div>
        </div>
      </div>
      <span class="auth-version">v2.0</span>
    </div>

    <!-- Form Panel -->
    <div class="auth-form-panel">
      <div class="auth-form-container">
        <!-- Tab Switcher -->
        <div class="tab-group" id="auth-tabs" data-active={activeTab}>
          <button class="tab-btn" class:active={activeTab === 'login'} on:click={() => switchTab('login')}>Log In</button>
          <button class="tab-btn" class:active={activeTab === 'register'} on:click={() => switchTab('register')}>Sign Up</button>
          <div class="tab-indicator"></div>
        </div>

        <!-- Alert -->
        {#if showAlert}
          <div class="alert alert--{alertType}" role="alert">{alertMsg}</div>
        {/if}

        <!-- Header -->
        <div class="auth-form-header">
          <h2 class="auth-form-header__title">{loginHeaderTitle}</h2>
          <p class="auth-form-header__subtitle">{loginHeaderSub}</p>
        </div>

        <!-- Login Form -->
        {#if activeTab === 'login'}
          <form class="auth-form" on:submit={handleLogin} novalidate>
            <div class="form-group">
              <label class="form-label" for="login-username">Username or Email</label>
              <div class="input-icon-wrap">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                <input class="form-input form-input--icon" type="text" id="login-username" placeholder="Enter your username or email" required autocomplete="username" bind:value={loginUsername} />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="login-password">Password</label>
              <div class="input-password-wrap">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                <input class="form-input form-input--icon form-input--pwd" type={showLoginPwd ? 'text' : 'password'} id="login-password" placeholder="Enter your password" required autocomplete="current-password" bind:value={loginPassword} />
                <button type="button" class="input-password-toggle" class:active={showLoginPwd} on:click={() => showLoginPwd = !showLoginPwd} aria-label="Toggle password visibility">
                  <svg class="icon-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg class="icon-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
            </div>

            <button type="submit" class="btn btn--accent btn--full btn--lg" class:btn--loading={loginLoading} disabled={loginLoading}>
              <span class="btn__text">Log In</span>
              <span class="btn__spinner"></span>
            </button>

            <div class="auth-form__footer">
              <span>Don't have an account?</span>
              <a class="auth-form__link" href="#register" on:click|preventDefault={() => switchTab('register')}>Sign up</a>
            </div>
          </form>
        {/if}

        <!-- Register Form -->
        {#if activeTab === 'register'}
          <form class="auth-form" on:submit={handleRegister} novalidate>
            <div class="form-group">
              <label class="form-label" for="reg-username">Username</label>
              <div class="input-icon-wrap">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                <input class="form-input form-input--icon" type="text" id="reg-username" placeholder="Choose a username" required autocomplete="username" bind:value={regUsername} />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="reg-email">Email Address</label>
              <div class="input-icon-wrap">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
                <input class="form-input form-input--icon" type="email" id="reg-email" placeholder="Enter your email" required autocomplete="email" bind:value={regEmail} />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="reg-password">Password</label>
              <div class="input-password-wrap">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                <input class="form-input form-input--icon form-input--pwd" type={showRegPwd ? 'text' : 'password'} id="reg-password" placeholder="Choose a secure password" required autocomplete="new-password" bind:value={regPassword} />
                <button type="button" class="input-password-toggle" class:active={showRegPwd} on:click={() => showRegPwd = !showRegPwd} aria-label="Toggle password visibility">
                  <svg class="icon-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg class="icon-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="reg-confirm">Confirm Password</label>
              <div class="input-password-wrap">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                <input class="form-input form-input--icon form-input--pwd" type={showRegConfirm ? 'text' : 'password'} id="reg-confirm" placeholder="Confirm your password" required autocomplete="new-password" bind:value={regConfirm} />
                <button type="button" class="input-password-toggle" class:active={showRegConfirm} on:click={() => showRegConfirm = !showRegConfirm} aria-label="Toggle password visibility">
                  <svg class="icon-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg class="icon-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
            </div>

            <button type="submit" class="btn btn--accent btn--full btn--lg" class:btn--loading={regLoading} disabled={regLoading}>
              <span class="btn__text">Create Account</span>
              <span class="btn__spinner"></span>
            </button>

            <div class="auth-form__footer">
              <span>Already have an account?</span>
              <a class="auth-form__link" href="#login" on:click|preventDefault={() => switchTab('login')}>Log in</a>
            </div>
          </form>
        {/if}

      </div>
    </div>
  </div>
</div>
