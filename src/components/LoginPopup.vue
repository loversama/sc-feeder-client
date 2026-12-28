<template>
  <div class="login-popup-container">
    <div class="logo-section">
      <img src="/voidlog-icon-colour.png" alt="VOIDLOG.GG Logo" class="logo" />
      <div class="brand-container">
        <h1><span class="brand-white">VOIDLOG</span><span class="brand-purple">.GG</span></h1>
        <div class="alpha-badge">
          <span class="alpha-tag">Alpha</span>
        </div>
      </div>
    </div>

    <div v-if="showLoginForm" class="login-form-section">
      <h2>Login</h2>
      <form @submit.prevent="handleLogin">
        <div class="input-group">
          <label for="identifier">Username or Email</label>
          <input type="text" id="identifier" v-model="loginForm.identifier" :disabled="isLoading" />
        </div>
        <div class="input-group">
          <label for="password">Password</label>
          <input type="password" id="password" v-model="loginForm.password" :disabled="isLoading" />
        </div>
        <p class="register-info">
          Don't have an account? <a href="#" @click.prevent="openRegisterPage" class="register-link">Register</a>
        </p>
        <p v-if="error" class="error-message">{{ error }}</p>
        <button type="submit" :disabled="isLoading" class="btn-primary">
          {{ isLoading ? 'Logging in...' : 'Login' }}
        </button>
        <button type="button" @click="goBack" :disabled="isLoading" class="btn-secondary">
          Back
        </button>
      </form>
    </div>

    <div v-else-if="inBrowser" class="initial-options-section">
      <p class="browser-note" role="status">Finish in your browser.</p>
      <button type="button" @click="cancelBrowser" class="btn-secondary">Cancel</button>
    </div>

    <div v-else class="initial-options-section">
      <p v-if="error" class="error-message" role="alert">{{ error }}</p>
      <button type="button" @click="continueWithDiscord" :disabled="isLoading" class="btn-discord">
        Continue with Discord
      </button>
      <button @click="showLogin" :disabled="isLoading" class="btn-primary">
        Login
      </button>
      <button @click="continueAsGuest" :disabled="isLoading" class="btn-secondary">
        Continue as Guest
      </button>
      <p class="guest-info">
        You can log in later from the application settings.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch } from 'vue'

// State management
const isLoading = ref(false)
const error = ref<string>('')
const showLoginForm = ref(false)
const inBrowser = ref(false)

const continueWithDiscord = async () => {
  error.value = ''
  inBrowser.value = true
  try {
    const result = await window.logMonitorApi.authLoginInBrowser()
    if (result.success) {
      await window.logMonitorApi.authLoginSuccess()
      await window.logMonitorApi.authCloseLoginWindow()
    } else if (!result.cancelled) {
      error.value = result.error || 'Sign-in did not work. Please try again.'
    }
  } catch (err) {
    error.value = 'Sign-in did not work. Please try again.'
    console.error('Browser sign-in error:', err)
  } finally {
    inBrowser.value = false
  }
}

const cancelBrowser = () => window.logMonitorApi.authCancelBrowserLogin()

// Form data
const loginForm = reactive({
  identifier: '',
  password: ''
})

// Methods
const handleLogin = async () => {
  if (!loginForm.identifier || !loginForm.password) {
    error.value = 'Please enter both username/email and password'
    return
  }

  isLoading.value = true
  error.value = ''

  try {
    const result = await window.logMonitorApi.authLogin(loginForm.identifier, loginForm.password)
    
    if (result.success) {
      // Login successful - trigger main window creation and close login window
      await window.logMonitorApi.authLoginSuccess()
      await window.logMonitorApi.authCloseLoginWindow()
    } else {
      error.value = result.error || 'Login failed. Please check your credentials.'
    }
  } catch (err) {
    error.value = 'Network error. Please check your connection and try again.'
    console.error('Login error:', err)
  } finally {
    isLoading.value = false
  }
}

const continueAsGuest = async () => {
  try {
    isLoading.value = true
    await window.logMonitorApi.authContinueAsGuest()
  } catch (err) {
    console.error('Guest mode error:', err)
    // Fallback: close window
    await window.logMonitorApi.authCloseLoginWindow()
  } finally {
    isLoading.value = false
  }
}

const showLogin = () => {
  showLoginForm.value = true
  error.value = ''
}

const goBack = () => {
  showLoginForm.value = false
  error.value = ''
  loginForm.identifier = ''
  loginForm.password = ''
}

const openRegisterPage = () => {
  // Use the exposed API to open the registration page in the default browser
  if (window.logMonitorApi && window.logMonitorApi.openExternal) {
    window.logMonitorApi.openExternal('https://voidlog.gg/register')
  } else {
    // Fallback: try to open in current window (not recommended but better than nothing)
    window.open('https://voidlog.gg/register', '_blank')
  }
}

// Watch for login form visibility and resize window accordingly
watch(showLoginForm, async (newValue) => {
  try {
    if (newValue) {
      // Login form is showing - resize to taller height (original + 300px)
      await window.logMonitorApi?.authResizeLoginWindow(800)
    } else {
      // Back to initial view - resize to original height
      await window.logMonitorApi?.authResizeLoginWindow(560)
    }
  } catch (error) {
    console.error('Failed to resize login window:', error)
  }
})
</script>

<style scoped>
.btn-discord {
  width: 100%;
  padding: 12px;
  margin-bottom: 10px;
  border: none;
  border-radius: 5px;
  background: #5865f2;
  color: #fff;
  font-family: inherit;
  font-size: 1em;
  cursor: pointer;
}
.btn-discord:hover { background: #4752c4; }
.btn-discord:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.btn-discord:disabled { opacity: 0.6; cursor: default; }
.browser-note { margin: 0 0 8px; text-align: center; }

.login-popup-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  background-color: var(--th-bg, #2c2c2c);
  color: var(--th-text, #f0f0f0);
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  padding: 40px 20px;
  box-sizing: border-box;
  transition: all 0.3s ease;
}

.logo-section {
  text-align: center;
  margin-bottom: 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  transition: all 0.3s ease;
}

.logo {
  width: 140px;
  height: 140px;
  margin-bottom: 15px;
  display: block;
  margin-left: auto;
  margin-right: auto;
}

h1 {
  font-size: 1.125rem;
  margin: 0;
  font-weight: 600;
  text-transform: uppercase;
}

.brand-white {
  color: var(--th-strong, #ffffff);
}

.brand-purple {
  color: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 80%, transparent);
}

.brand-container {
  display: flex;
  align-items: center;
  gap: 12px;
}

.alpha-badge {
  display: flex;
  align-items: center;
}

.alpha-tag {
  background: linear-gradient(135deg, color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 20%, transparent) 0%, color-mix(in srgb, var(--th-acc, rgb(139, 92, 246)) 20%, transparent) 100%);
  border: 1px solid color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 30%, transparent);
  color: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 90%, transparent);
  font-weight: 600;
  letter-spacing: 0.025em;
  font-size: 0.75rem;
  padding: 4px 8px;
  border-radius: 4px;
}

h2 {
  font-size: 1.5em;
  margin-bottom: 20px;
  color: var(--th-text, #f0f0f0);
}

.initial-options-section {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 320px;
}

.login-form-section {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 400px;
  background-color: var(--th-panel, #3a3a3a);
  padding: 30px;
  border-radius: 10px;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.3);
  margin-top: 20px;
}

.input-group {
  margin-bottom: 15px;
}

.input-group label {
  display: block;
  margin-bottom: 5px;
  font-size: 0.9em;
}

.input-group input[type="text"],
.input-group input[type="password"] {
  width: 100%;
  padding: 10px;
  border: 1px solid var(--th-line, #555);
  border-radius: 5px;
  background-color: var(--th-bg, #3c3c3c);
  color: var(--th-text, #f0f0f0);
  box-sizing: border-box;
}

.input-group input[type="text"]:focus,
.input-group input[type="password"]:focus {
  outline: none;
  border-color: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 80%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 30%, transparent);
}

.btn-primary,
.btn-secondary {
  width: 100%;
  padding: 12px;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  font-size: 1em;
  margin-bottom: 10px;
  transition: background-color 0.2s ease;
}

.btn-primary {
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 80%, transparent); /* Purple-blue accent color */
  color: var(--th-on-acc, white);
}

.btn-primary:hover:not(:disabled) {
  background-color: var(--th-acc-hi, rgba(79, 82, 221, 0.9)); /* Darker purple-blue on hover */
}

.btn-secondary {
  background-color: var(--th-raise, #555); /* Darker grey */
  color: var(--th-strong, white);
}

.btn-secondary:hover:not(:disabled) {
  background-color: var(--th-panel, #666); /* Lighter grey on hover */
}

.btn-primary:disabled,
.btn-secondary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.error-message {
  color: #ff6b6b; /* Red for errors */
  font-size: 0.9em;
  margin-top: -5px;
  margin-bottom: 15px;
  text-align: center;
}

.guest-info {
  font-size: 0.8em;
  color: var(--th-dim, #aaa);
  text-align: center;
  margin-top: 10px;
}

.register-info {
  font-size: 0.9em;
  color: var(--th-dim, #ccc);
  text-align: center;
  margin-top: 10px;
  margin-bottom: 15px;
}

.register-link {
  color: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 80%, transparent);
  text-decoration: none;
  font-weight: 600;
  transition: color 0.2s ease;
}

.register-link:hover {
  color: var(--th-acc, rgba(99, 102, 241, 1));
  text-decoration: underline;
}

/* Adjustments when login form is visible */
.login-popup-container:has(.login-form-section) .logo-section {
  margin-bottom: 20px;
}

.login-popup-container:has(.login-form-section) .logo {
  width: 100px;
  height: 100px;
}

.login-popup-container:has(.login-form-section) h1 {
  font-size: 1.5em;
}

/* Fallback for browsers that don't support :has() */
@media (max-height: 700px) {
  .logo {
    width: 100px !important;
    height: 100px !important;
  }
  
  .logo-section {
    margin-bottom: 20px !important;
  }
  
  h1 {
    font-size: 1.5em !important;
  }
  
  .login-popup-container {
    padding: 20px;
  }
  
  .login-form-section {
    padding: 20px;
    margin-top: 10px;
  }
}
</style>