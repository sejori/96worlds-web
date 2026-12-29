import { API_BASE, authService, type AuthState } from './auth';

interface WorldEntry {
  world_id: string;
  room_code: string;
  title: string;
  cartridge_id: string;
  pck_url?: string;
  ws_url?: string;
  active_players?: number;
  max_players?: number;
  status?: string;
  runtime?: string;
  videoMp4?: string;
  poster?: string;
  badge?: string;
}

interface ShowcaseItem {
  slug: string;
  id: string;
  title: string;
  badge: string;
  result: string;
  videoMp4: string;
  poster: string;
}

const ENV_VARS = (import.meta as unknown as { env?: Record<string, string> }).env || {};
const GODOT_WEB_URL = ENV_VARS.VITE_GODOT_WEB_URL || '';
const ENV_GOOGLE_CLIENT_ID = (ENV_VARS.VITE_GOOGLE_CLIENT_ID || '').trim();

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

let currentWorlds: WorldEntry[] = [];
let touchControlsEnabled = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
let activeWorld: WorldEntry | null = null;
let stickVector = { x: 0, y: 0 };
let lastAction = 'idle';

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateReadout(): void {
  const readout = el<HTMLElement>('touch-readout');
  if (!readout) return;
  const x = stickVector.x.toFixed(2);
  const y = stickVector.y.toFixed(2);
  readout.textContent = `Stick: (${x}, ${y}) · Action: ${lastAction}`;
}

function sendToGodotIframe(payload: Record<string, unknown>): void {
  const iframe = el<HTMLIFrameElement>('player-godot-iframe');
  if (iframe && !iframe.hidden && iframe.contentWindow) {
    iframe.contentWindow.postMessage(payload, '*');
  }
}

function applyTouchControlsState(): void {
  const btn = el<HTMLButtonElement>('btn-toggle-touch');
  const overlay = el<HTMLElement>('touch-controller-overlay');
  if (btn) {
    btn.textContent = `Touch Controls: ${touchControlsEnabled ? 'ON' : 'OFF'}`;
    btn.setAttribute('aria-pressed', String(touchControlsEnabled));
  }
  if (overlay) {
    overlay.hidden = !touchControlsEnabled;
  }
  sendToGodotIframe({ type: 'playableSetTouchControls', enabled: touchControlsEnabled });
}

function openWorldPlayer(world: WorldEntry): void {
  activeWorld = world;
  const section = el<HTMLElement>('player-stage-section');
  const titleEl = el<HTMLElement>('player-world-title');
  const metaEl = el<HTMLElement>('player-world-meta');
  const wsEl = el<HTMLElement>('player-ws-status');
  const video = el<HTMLVideoElement>('player-stage-video');
  const iframe = el<HTMLIFrameElement>('player-godot-iframe');
  const note = el<HTMLElement>('player-stage-note');

  if (section) section.hidden = false;
  if (titleEl) titleEl.textContent = world.title;
  if (metaEl) metaEl.textContent = `${world.room_code} · ${world.runtime || 'hosted'}`;
  if (wsEl) {
    wsEl.textContent = world.ws_url
      ? `workerd WS: ${world.ws_url}`
      : `Room: ${world.room_code} (${world.active_players ?? 0}/${world.max_players ?? 8} players)`;
  }

  if (GODOT_WEB_URL && iframe && video) {
    const params = new URLSearchParams({
      world: world.world_id,
      touch: touchControlsEnabled ? '1' : '0',
    });
    if (world.pck_url) params.set('pck', world.pck_url);
    if (world.ws_url) params.set('ws', world.ws_url);
    iframe.src = `${GODOT_WEB_URL}?${params.toString()}`;
    iframe.hidden = false;
    video.hidden = true;
    video.pause();
    if (note) {
      note.textContent = `Live Godot 4.7 WebAssembly runtime connected to ${world.room_code}.`;
    }
  } else if (video && iframe) {
    iframe.hidden = true;
    iframe.src = 'about:blank';
    video.hidden = false;
    if (world.poster) video.poster = world.poster;
    if (world.videoMp4) {
      video.src = world.videoMp4;
      video.play().catch(() => {});
    }
    if (note) {
      note.textContent =
        'Interactive preview stage active (virtual touch stick & buttons live). Configure VITE_GODOT_WEB_URL to stream the full Godot 4.7 WebAssembly build artifact.';
    }
  }

  applyTouchControlsState();
  updateReadout();
  section?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderWorlds(): void {
  const grid = el<HTMLElement>('worlds-grid');
  if (!grid) return;
  if (currentWorlds.length === 0) {
    grid.innerHTML = '<p class="studio-muted">No hosted worlds available yet. Generate one on the left!</p>';
    return;
  }

  grid.innerHTML = currentWorlds
    .map(
      (w, idx) => `
      <article class="studio-world-card">
        <div class="studio-world-head">
          <span class="studio-badge">${escapeHtml(w.runtime || 'showcase')}</span>
          <span class="studio-room-code">${escapeHtml(w.room_code)}</span>
        </div>
        <h3 class="studio-world-title">${escapeHtml(w.title)}</h3>
        <p class="studio-world-meta">${escapeHtml(w.cartridge_id)} · ${w.active_players ?? 0}/${w.max_players ?? 8} players</p>
        <div class="studio-world-actions">
          <button type="button" class="btn btn-cta btn-sm" data-play-index="${idx}">Play in Browser</button>
        </div>
      </article>
    `,
    )
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-play-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.playIndex);
      const w = currentWorlds[idx];
      if (w) openWorldPlayer(w);
    });
  });
}

async function loadWorlds(): Promise<void> {
  const combined: WorldEntry[] = [];
  let showcaseItems: ShowcaseItem[] = [];

  try {
    const scRes = await fetch('./showcase_cartridges.json');
    if (scRes.ok) {
      showcaseItems = (await scRes.json()) as ShowcaseItem[];
    }
  } catch {
    // ignore missing showcase manifest
  }

  try {
    const res = await fetch(`${API_BASE}/api/worlds`);
    if (res.ok) {
      const data = (await res.json()) as { runtime?: string; worlds?: WorldEntry[] };
      if (Array.isArray(data.worlds)) {
        for (const w of data.worlds) {
          const match = showcaseItems.find((s) => s.id === w.cartridge_id);
          combined.push({
            ...w,
            runtime: w.runtime || data.runtime || 'workerd',
            videoMp4: w.videoMp4 || match?.videoMp4,
            poster: w.poster || match?.poster,
          });
        }
      }
    }
  } catch {
    // Fallback cleanly to local showcase demo worlds
  }

  if (combined.length === 0 && showcaseItems.length > 0) {
    for (const s of showcaseItems) {
      combined.push({
        world_id: s.slug,
        room_code: `DEMO-${s.slug.slice(0, 4).toUpperCase()}`,
        title: s.result.replace(/^Result:\s*/i, ''),
        cartridge_id: s.id,
        active_players: 0,
        max_players: 8,
        runtime: 'showcase-demo',
        videoMp4: s.videoMp4,
        poster: s.poster,
      });
    }
  }

  currentWorlds = combined;
  renderWorlds();
}

async function checkControlPlaneHealth(): Promise<void> {
  const pill = el<HTMLElement>('studio-runtime-status');
  if (!pill) return;
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { status?: string; engine_target?: string; active_realms?: number };
    pill.classList.add('is-online');
    pill.innerHTML = `<span class="studio-dot"></span><span>API Online · ${escapeHtml(String(data.active_realms ?? 0))} realms</span>`;
  } catch {
    pill.classList.remove('is-online');
    pill.innerHTML = `<span class="studio-dot"></span><span>Offline preview mode</span>`;
  }
}

async function renderAdminUsers(): Promise<void> {
  const list = el<HTMLElement>('admin-users-list');
  if (!list) return;
  const users = await authService.listAdminUsers();
  if (users.length === 0) {
    list.innerHTML = '<li class="studio-muted">No persisted user ledgers loaded yet.</li>';
    return;
  }
  list.innerHTML = users
    .map(
      (u) => `<li><span>${escapeHtml(u.key)}</span><strong>${u.credits_remaining} credits</strong></li>`,
    )
    .join('');
}

function updateAuthUI(state: AuthState): void {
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
    if (emailEl) emailEl.textContent = state.user.email;
    if (creditsEl) creditsEl.textContent = `Credits: ${state.user.credits_remaining}`;
    const isAdmin = Boolean(state.user.is_admin);
    if (adminBadge) adminBadge.hidden = !isAdmin;
    if (adminPanel) adminPanel.hidden = !isAdmin;
    if (adminGiftEmail && !adminGiftEmail.value) {
      adminGiftEmail.value = state.user.email;
    }
    if (isAdmin) {
      renderAdminUsers().catch(() => {});
    }
  } else if (adminPanel) {
    adminPanel.hidden = true;
  }
}

function initVirtualTouchController(): void {
  const toggleBtn = el<HTMLButtonElement>('btn-toggle-touch');
  const closeBtn = el<HTMLButtonElement>('btn-close-player');
  const stick = el<HTMLElement>('virtual-stick');
  const knob = el<HTMLElement>('virtual-stick-knob');

  toggleBtn?.addEventListener('click', () => {
    touchControlsEnabled = !touchControlsEnabled;
    applyTouchControlsState();
  });

  closeBtn?.addEventListener('click', () => {
    const section = el<HTMLElement>('player-stage-section');
    const video = el<HTMLVideoElement>('player-stage-video');
    const iframe = el<HTMLIFrameElement>('player-godot-iframe');
    if (section) section.hidden = true;
    video?.pause();
    if (iframe) iframe.src = 'about:blank';
    activeWorld = null;
  });

  if (stick && knob) {
    let dragging = false;
    const maxRadius = 42;

    const updateStick = (clientX: number, clientY: number) => {
      const rect = stick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      stickVector = { x: dx / maxRadius, y: dy / maxRadius };
      updateReadout();
      sendToGodotIframe({ type: 'touchMove', ...stickVector });
    };

    const resetStick = () => {
      dragging = false;
      knob.style.transform = 'translate(0px, 0px)';
      stickVector = { x: 0, y: 0 };
      updateReadout();
      sendToGodotIframe({ type: 'touchMove', x: 0, y: 0 });
    };

    stick.addEventListener('pointerdown', (e) => {
      dragging = true;
      stick.setPointerCapture?.(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => {
      if (dragging) updateStick(e.clientX, e.clientY);
    });
    stick.addEventListener('pointerup', resetStick);
    stick.addEventListener('pointercancel', resetStick);
  }

  document.querySelectorAll<HTMLButtonElement>('[data-touch-action]').forEach((btn) => {
    const action = btn.dataset.touchAction || 'ACT';
    const press = () => {
      lastAction = action;
      btn.classList.add('is-pressed');
      updateReadout();
      sendToGodotIframe({ type: 'touchAction', action, pressed: true });
    };
    const release = () => {
      btn.classList.remove('is-pressed');
      sendToGodotIframe({ type: 'touchAction', action, pressed: false });
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  });

  // Also echo keyboard WASD/arrows to HUD readout when preview stage is open
  window.addEventListener('keydown', (e) => {
    if (!activeWorld) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      lastAction = e.key;
      updateReadout();
    } else if (['w', 'a', 's', 'd', ' '].includes(e.key.toLowerCase())) {
      lastAction = e.key === ' ' ? 'JUMP' : e.key.toUpperCase();
      updateReadout();
    }
  });

  applyTouchControlsState();
}

async function initGoogleSignIn(): Promise<void> {
  const btnHost = el<HTMLElement>('google-signin-btn');
  const statusEl = el<HTMLElement>('google-oauth-status');
  if (!btnHost) return;

  let clientId = ENV_GOOGLE_CLIENT_ID;
  if (!clientId) {
    try {
      const res = await fetch(`${API_BASE}/api/auth/config`);
      if (res.ok) {
        const cfg = (await res.json()) as { google_client_id?: string | null };
        clientId = (cfg.google_client_id || '').trim();
      }
    } catch {
      // Backend unreachable; fall back cleanly to guest/dev sign-in
    }
  }

  if (!clientId) {
    btnHost.hidden = true;
    if (statusEl) {
      statusEl.textContent = 'Google OAuth ready — set GOOGLE_CLIENT_ID to enable Google Sign-In.';
    }
    return;
  }

  const mountButton = (attemptsLeft: number): void => {
    const gsi = window.google?.accounts?.id;
    if (!gsi) {
      if (attemptsLeft > 0) {
        window.setTimeout(() => mountButton(attemptsLeft - 1), 250);
      } else if (statusEl) {
        statusEl.textContent = 'Google Sign-In script unavailable; use Guest Sign-In below.';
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
        if (statusEl) {
          statusEl.textContent = ok ? '' : 'Google Sign-In verification failed.';
        }
      },
    });
    btnHost.hidden = false;
    btnHost.innerHTML = '';
    gsi.renderButton(btnHost, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular' });
    if (statusEl) statusEl.textContent = '';
  };

  mountButton(20);
}

function initStudio(): void {
  authService.init(updateAuthUI).catch(() => {});
  initGoogleSignIn().catch(() => {});
  checkControlPlaneHealth().catch(() => {});
  loadWorlds().catch(() => {});
  initVirtualTouchController();

  el<HTMLFormElement>('auth-signin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const emailInput = el<HTMLInputElement>('auth-email-input');
    const email = (emailInput?.value || 'creator_guest@playable.gg').trim();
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

  el<HTMLButtonElement>('btn-refresh-worlds')?.addEventListener('click', () => {
    loadWorlds().catch(() => {});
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

  el<HTMLFormElement>('world-gen-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = el<HTMLElement>('gen-status-output');
    if (!authService.isAuthenticated) {
      if (out) out.textContent = 'Please sign in above before generating a world.';
      return;
    }
    const prompt = el<HTMLTextAreaElement>('gen-prompt')?.value.trim() || '';
    const btn = el<HTMLButtonElement>('btn-generate-world');
    if (btn) btn.disabled = true;
    if (out) out.textContent = 'Dispatching 9-agent studio build (agents select genre, camera, tone & streaming terrain)…';

    try {
      const res = await fetch(`${API_BASE}/api/builds`, {
        method: 'POST',
        headers: authService.getAuthHeaders(),
        body: JSON.stringify({ prompt }),
      });
      const data = (await res.json()) as {
        error?: string;
        build_id?: string;
        preview_room_code?: string;
        status?: string;
        config_bundle?: {
          zone_title?: string;
          estimated_cost_usd?: number;
          total_tokens_used?: number;
          total_agent_turns?: number;
        };
      };
      if (!res.ok) {
        if (out) out.textContent = `Build failed (${res.status}): ${data.error || 'Unknown error'}`;
      } else {
        const b = data.config_bundle || {};
        if (out) {
          out.textContent = `World ready: ${b.zone_title || data.build_id} · Room ${data.preview_room_code} · Cost $${Number(b.estimated_cost_usd ?? 0).toFixed(4)} · ${b.total_tokens_used ?? 0} tokens · ${b.total_agent_turns ?? 0} turns`;
        }
        await authService.refreshUser();
        await loadWorlds();
      }
    } catch (err) {
      if (out) out.textContent = `Network error: ${String(err)}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

initStudio();
