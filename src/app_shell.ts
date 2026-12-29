import { API_BASE, authService, type AuthState } from './auth';

const ENV_VARS = (import.meta as unknown as { env?: Record<string, string> }).env || {};
const ENV_GOOGLE_CLIENT_ID = (ENV_VARS.VITE_GOOGLE_CLIENT_ID || '').trim();
const THEME_KEY = 'lemony_theme';
const LEGACY_THEME_KEY = '96worlds_theme';

interface GoogleAccountsId {
  initialize(opts: {
    client_id: string;
    callback: (resp: { credential?: string }) => void;
    auto_select?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    opts: { theme?: string; size?: string; text?: string; shape?: string },
  ): void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
  }
}

export const DEMO_PROMPT_PLACEHOLDER =
  'Procedurally generated cubic voxel world where my friends and I can mine, harvest and build...';

export interface ZestPromptPreset {
  label: string;
  prompt: string;
}

export const ZEST_PROMPT_PRESETS: ZestPromptPreset[] = [
  {
    label: 'Voxel Fort',
    prompt:
      'Procedurally generated cubic voxel world where my friends and I can mine, harvest and build to defend ourselves from monsters at night',
  },
  {
    label: 'Citrus Sky Islands',
    prompt:
      'Sunlit floating citrus archipelago with rope bridges, glider pads, and cooperative sky-shrine puzzles for four friends',
  },
  {
    label: 'Toy Car GP',
    prompt:
      'Playful racing sandbox where my friends and I snap together stunt tracks and race miniature turbo cars across a cozy bedroom floor',
  },
  {
    label: 'Lantern Village RPG',
    prompt:
      'Cozy tile-based fantasy village where friends craft gear, brew potions, and explore glowing autumn forests together',
  },
];

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

let gsiInitialized = false;
let accountPopoverOpen = false;

export function isAccountMenuOpen(): boolean {
  return accountPopoverOpen;
}

export function setAccountMenuOpen(open: boolean): void {
  const popover = el<HTMLElement>('account-menu-popover');
  const trigger = el<HTMLButtonElement>('btn-account-menu');
  accountPopoverOpen = open;
  if (popover) popover.hidden = !open;
  if (trigger) trigger.setAttribute('aria-expanded', String(open));
  if (open) {
    if (!gsiInitialized) {
      initGoogleSignIn().catch(() => {});
    }
  }
}

export function openAccountMenu(): void {
  setAccountMenuOpen(true);
  const emailInput = el<HTMLInputElement>('auth-email-input');
  if (!authService.isAuthenticated && emailInput) {
    window.setTimeout(() => emailInput.focus(), 40);
  }
}

function renderHeaderMarkup(activePage: string): string {
  const navItem = (href: string, id: string, label: string, pageKey: string) =>
    `<a href="${href}" id="${id}"${activePage === pageKey ? ' aria-current="page"' : ''}>${label}</a>`;

  return `
    <div class="container app-header-inner">
      <a href="./" class="brand" aria-label="Lemony Land home">
        <span class="hanko hanko-sm" aria-hidden="true"><span>檸地</span></span>
        <span class="wordmark"><span class="wordmark-lemony">lemony</span> <span class="wordmark-land">land</span></span>
        <span class="brand-infinity-glyph" aria-hidden="true" title="Lemniscate — infinite worlds">∞</span>
      </a>

      <nav class="app-nav" id="app-primary-nav" aria-label="Primary">
        ${navItem('./', 'nav-home', 'Home', 'home')}
        ${navItem('./showcase.html', 'nav-showcase', 'Showcase', 'showcase')}
        ${navItem('./worlds.html', 'nav-worlds', 'My Worlds', 'worlds')}
        ${navItem('./guide.html', 'nav-guide', 'Guide', 'guide')}
      </nav>

      <div class="app-header-actions">
        <button type="button" id="theme-toggle" class="icon-btn theme-toggle" aria-label="Toggle colour theme">
          <span class="theme-to-dark">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" /></svg>
            <span class="visually-hidden">Switch to dark theme</span>
          </span>
          <span class="theme-to-light">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor" /><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></svg>
            <span class="visually-hidden">Switch to light theme</span>
          </span>
        </button>

        <div class="account-menu-wrap">
          <button
            type="button"
            id="btn-account-menu"
            class="btn btn-cta btn-sm account-trigger"
            aria-expanded="false"
            aria-controls="account-menu-popover"
          >
            <span id="account-trigger-label">Log In</span>
          </button>

          <div id="account-menu-popover" class="card account-popover" role="dialog" aria-label="Account and login menu" hidden>
            <div class="account-popover-head">
              <div>
                <p class="account-popover-kicker">Lemony Land ∞ Account</p>
                <strong id="account-popover-title">Sign in to build worlds</strong>
              </div>
              <button type="button" id="btn-close-account-menu" class="icon-btn icon-btn-sm" aria-label="Close account menu">×</button>
            </div>

            <div id="auth-signed-out" class="account-section">
              <p class="studio-muted account-copy">
                Sign in to craft new worlds, rotate room codes, and manage credits. Joining a room code never needs an account.
              </p>
              <div id="google-signin-wrap" class="google-signin-wrap" hidden>
                <div id="google-signin-btn"></div>
                <p id="google-oauth-status" class="studio-muted" role="status"></p>
              </div>
              <div id="google-signin-divider" class="account-divider" hidden><span>or continue with email</span></div>
              <form id="auth-signin-form" class="account-form" aria-label="Creator sign-in">
                <label class="studio-field" for="auth-email-input">
                  <span>Email address</span>
                  <input
                    id="auth-email-input"
                    type="email"
                    class="studio-input"
                    placeholder="creator@lemonyland.gg"
                    value="creator_guest@lemonyland.gg"
                    required
                  />
                </label>
                <button type="submit" id="btn-creator-signin" class="btn btn-cta btn-sm">Sign In</button>
              </form>
            </div>

            <div id="auth-signed-in" class="account-section" hidden>
              <div class="account-user-card">
                <div class="account-user-line">
                  <strong id="auth-user-email">—</strong>
                  <span class="studio-badge studio-badge-admin" id="auth-admin-badge" hidden>ADMIN</span>
                </div>
                <span class="studio-badge studio-badge-credits" id="studio-credits-badge">Credits: 0</span>
              </div>

              <div class="account-quick-links">
                <a href="./worlds.html" class="btn btn-ghost btn-sm">My Worlds</a>
                <a href="./showcase.html" class="btn btn-ghost btn-sm">Public Rooms</a>
              </div>

              <div class="account-admin-box" id="admin-console-panel" hidden>
                <div class="account-admin-head">
                  <strong>Admin Credit Gifting</strong>
                  <span class="studio-badge studio-badge-admin">ADMIN</span>
                </div>
                <form id="admin-gift-form" class="account-admin-form">
                  <label class="studio-field">
                    <span>Email</span>
                    <input id="admin-gift-email" type="email" class="studio-input" placeholder="you@domain.com" required />
                  </label>
                  <div class="account-admin-row">
                    <label class="studio-field">
                      <span>Amount</span>
                      <input id="admin-gift-amount" type="number" min="1" max="100000" value="50" class="studio-input" required />
                    </label>
                    <label class="studio-field">
                      <span>Reason</span>
                      <input id="admin-gift-reason" type="text" class="studio-input" value="Creator grant" />
                    </label>
                  </div>
                  <button type="submit" id="btn-admin-gift" class="btn btn-cta btn-sm">Gift Credits</button>
                </form>
                <p class="studio-feedback" id="admin-gift-feedback" role="status"></p>
                <div class="studio-ledger-wrap">
                  <div class="studio-ledger-head">
                    <span>User Ledgers</span>
                    <button type="button" id="btn-admin-load-users" class="btn btn-ghost btn-xs">Reload</button>
                  </div>
                  <ul id="admin-users-list" class="studio-users-list"></ul>
                </div>
              </div>

              <div class="account-footer-actions">
                <button type="button" id="btn-refresh-user" class="btn btn-ghost btn-sm">Refresh</button>
                <button type="button" id="btn-sign-out" class="btn btn-ghost btn-sm">Sign Out</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderFooterMarkup(): string {
  return `
    <div class="container footer-inner">
      <div class="footer-brand">
        <span class="hanko hanko-sm" aria-hidden="true"><span>檸地</span></span>
        <div>
          <span class="wordmark"><span class="wordmark-lemony">lemony</span> <span class="wordmark-land">land</span></span>
          <p>Infinite playful AI worlds — inspired by the lemniscate (∞).</p>
        </div>
      </div>
      <nav class="footer-links" aria-label="Footer">
        <a href="./">Home</a>
        <a href="./showcase.html">Showcase</a>
        <a href="./worlds.html">My Worlds</a>
        <a href="./guide.html">Guide</a>
        <a href="./play.html">Web Player</a>
      </nav>
      <p class="footer-meta">
        <span>© 2026 Lemony Land (檸地 · ∞)</span>
        <span>Built with Godot Engine 4.7 and open source.</span>
      </p>
    </div>
  `;
}

function initThemeToggle(): void {
  const root = document.documentElement;
  const button = el<HTMLButtonElement>('theme-toggle');
  if (!button) return;

  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  const getSystemTheme = () => (darkQuery.matches ? 'dark' : 'light');
  const getEffectiveTheme = () => root.dataset.theme || getSystemTheme();

  button.addEventListener('click', () => {
    const current = getEffectiveTheme();
    const next = current === 'dark' ? 'light' : 'dark';
    const system = getSystemTheme();

    if (next === system) {
      delete root.dataset.theme;
      try {
        localStorage.removeItem(THEME_KEY);
        localStorage.removeItem(LEGACY_THEME_KEY);
      } catch {
        // ignore
      }
    } else {
      root.dataset.theme = next;
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
    }
  });
}

async function renderAdminUsers(): Promise<void> {
  const list = el<HTMLElement>('admin-users-list');
  if (!list) return;
  const users = await authService.listAdminUsers();
  if (users.length === 0) {
    list.innerHTML = '<li class="studio-muted">No persisted user ledgers yet.</li>';
    return;
  }
  list.innerHTML = users
    .map((u) => `<li><span>${escapeHtml(u.key)}</span><strong>${u.credits_remaining} cr</strong></li>`)
    .join('');
}

async function initGoogleSignIn(): Promise<void> {
  const wrap = el<HTMLElement>('google-signin-wrap');
  const divider = el<HTMLElement>('google-signin-divider');
  const btnHost = el<HTMLElement>('google-signin-btn');
  const statusEl = el<HTMLElement>('google-oauth-status');
  if (!btnHost || gsiInitialized) return;
  gsiInitialized = true;

  let clientId = ENV_GOOGLE_CLIENT_ID;
  if (!clientId) {
    try {
      const res = await fetch(`${API_BASE}/api/auth/config`);
      if (res.ok) {
        const cfg = (await res.json()) as { google_client_id?: string | null };
        clientId = (cfg.google_client_id || '').trim();
      }
    } catch {
      // Backend unreachable; keep email sign-in clean and unobtrusive
    }
  }

  if (!clientId) {
    if (wrap) wrap.hidden = true;
    if (divider) divider.hidden = true;
    return;
  }

  if (wrap) wrap.hidden = false;
  if (divider) divider.hidden = false;

  const mountButton = (attemptsLeft: number): void => {
    const gsi = window.google?.accounts?.id;
    if (!gsi) {
      if (attemptsLeft > 0) {
        window.setTimeout(() => mountButton(attemptsLeft - 1), 250);
      } else if (statusEl) {
        statusEl.textContent = 'Google Sign-In unavailable right now; use email sign-in below.';
      }
      return;
    }

    gsi.initialize({
      client_id: clientId,
      callback: async ({ credential }) => {
        if (!credential) {
          if (statusEl) statusEl.textContent = 'Google Sign-In returned no credential.';
          return;
        }
        if (statusEl) statusEl.textContent = 'Verifying Google account…';
        const ok = await authService.loginWithGoogleCredential(credential);
        if (statusEl) statusEl.textContent = ok ? '' : 'Google Sign-In verification failed.';
      },
    });
    btnHost.hidden = false;
    btnHost.innerHTML = '';
    gsi.renderButton(btnHost, { theme: 'outline', size: 'medium', text: 'signin_with', shape: 'rectangular' });
    if (statusEl) statusEl.textContent = '';
  };

  mountButton(16);
}

function updateAccountUI(state: AuthState): void {
  const trigger = el<HTMLButtonElement>('btn-account-menu');
  const triggerLabel = el<HTMLElement>('account-trigger-label');
  const popoverTitle = el<HTMLElement>('account-popover-title');
  const signedOut = el<HTMLElement>('auth-signed-out');
  const signedIn = el<HTMLElement>('auth-signed-in');
  const emailEl = el<HTMLElement>('auth-user-email');
  const creditsEl = el<HTMLElement>('studio-credits-badge');
  const adminBadge = el<HTMLElement>('auth-admin-badge');
  const adminPanel = el<HTMLElement>('admin-console-panel');
  const adminGiftEmail = el<HTMLInputElement>('admin-gift-email');

  if (signedOut) signedOut.hidden = state.isAuthenticated;
  if (signedIn) signedIn.hidden = !state.isAuthenticated;

  if (state.isAuthenticated && state.user) {
    const shortName = state.user.email.split('@')[0]?.slice(0, 14) || 'Account';
    if (trigger) trigger.classList.add('is-signed-in');
    if (triggerLabel) triggerLabel.textContent = `${shortName} · ${state.user.credits_remaining} cr`;
    if (popoverTitle) popoverTitle.textContent = state.user.name || shortName;
    if (emailEl) emailEl.textContent = state.user.email;
    if (creditsEl) creditsEl.textContent = `Credits: ${state.user.credits_remaining}`;
    const isAdmin = Boolean(state.user.is_admin);
    if (adminBadge) adminBadge.hidden = !isAdmin;
    if (adminPanel) adminPanel.hidden = !isAdmin;
    if (adminGiftEmail && !adminGiftEmail.value) {
      adminGiftEmail.value = state.user.email;
    }
    if (isAdmin) renderAdminUsers().catch(() => {});
  } else {
    if (trigger) trigger.classList.remove('is-signed-in');
    if (triggerLabel) triggerLabel.textContent = 'Log In';
    if (popoverTitle) popoverTitle.textContent = 'Sign in to build worlds';
    if (adminPanel) adminPanel.hidden = true;
  }
}

export function initAppShell(onAuthChange?: (state: AuthState) => void): void {
  const activePage = document.documentElement.dataset.page || 'home';
  const header = document.querySelector<HTMLElement>('header.site-header');
  if (header) {
    header.innerHTML = renderHeaderMarkup(activePage);
  }
  const footer = document.querySelector<HTMLElement>('footer.site-footer');
  if (footer && !footer.innerHTML.trim()) {
    footer.innerHTML = renderFooterMarkup();
  }

  initThemeToggle();

  el<HTMLButtonElement>('btn-account-menu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    setAccountMenuOpen(!accountPopoverOpen);
  });
  el<HTMLButtonElement>('btn-close-account-menu')?.addEventListener('click', () => {
    setAccountMenuOpen(false);
  });
  document.addEventListener('click', (e) => {
    if (!accountPopoverOpen) return;
    const popover = el<HTMLElement>('account-menu-popover');
    const trigger = el<HTMLElement>('btn-account-menu');
    const target = e.target as Node;
    if (popover && !popover.contains(target) && trigger && !trigger.contains(target)) {
      setAccountMenuOpen(false);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && accountPopoverOpen) {
      setAccountMenuOpen(false);
    }
  });

  el<HTMLFormElement>('auth-signin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = el<HTMLInputElement>('auth-email-input')?.value.trim() || 'creator_guest@lemonyland.gg';
    const btn = el<HTMLButtonElement>('btn-creator-signin');
    if (btn) btn.disabled = true;
    await authService.loginAsGuestCreator(email);
    if (btn) btn.disabled = false;
  });

  el<HTMLButtonElement>('btn-refresh-user')?.addEventListener('click', () => {
    authService.refreshUser().catch(() => {});
  });

  el<HTMLButtonElement>('btn-sign-out')?.addEventListener('click', () => {
    authService.logout();
  });

  el<HTMLButtonElement>('btn-admin-load-users')?.addEventListener('click', () => {
    renderAdminUsers().catch(() => {});
  });

  el<HTMLFormElement>('admin-gift-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = el<HTMLInputElement>('admin-gift-email')?.value.trim() || '';
    const amount = Number(el<HTMLInputElement>('admin-gift-amount')?.value || '0');
    const reason = el<HTMLInputElement>('admin-gift-reason')?.value.trim() || 'Admin credit grant';
    const out = el<HTMLElement>('admin-gift-feedback');
    if (out) out.textContent = 'Gifting credits…';
    const res = await authService.giftCredits(email, amount, reason);
    if (out) {
      out.textContent = res.ok
        ? `Granted ${amount} credits to ${email} (new balance: ${res.new_balance ?? 'updated'}).`
        : `Gift failed: ${res.error}`;
    }
    if (res.ok) renderAdminUsers().catch(() => {});
  });

  authService
    .init((state) => {
      updateAccountUI(state);
      if (onAuthChange) onAuthChange(state);
    })
    .catch(() => {});

  initGoogleSignIn().catch(() => {});
}
