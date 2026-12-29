import { API_BASE, authService, type AuthState, type FollowUpPromptEntry, type MyWorldRecord } from './auth';
import {
  DEMO_PROMPT_PLACEHOLDER,
  ZEST_PROMPT_PRESETS,
  escapeHtml,
  initAppShell,
  openAccountMenu,
} from './app_shell';

// Preserve backwards-compatibility for old shared links pointing at studio.html?room=CODE
const legacyRoom = new URLSearchParams(window.location.search).get('room')?.trim();
if (legacyRoom && window.location.pathname.endsWith('studio.html')) {
  window.location.replace(`./play.html?room=${encodeURIComponent(legacyRoom)}`);
}

let myWorlds: MyWorldRecord[] = [];
let currentAuth: AuthState = authService.getState();

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url) || url.startsWith('./')) return url;
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

function buildShareLink(roomCode: string): string {
  const url = new URL('./play.html', window.location.href);
  url.searchParams.set('room', roomCode);
  return url.toString();
}

function setBuildProgress(visible: boolean, stageIndex = 0, label = ''): void {
  const panel = el<HTMLElement>('build-progress-panel');
  const labelEl = el<HTMLElement>('build-progress-label');
  const pctEl = el<HTMLElement>('build-progress-pct');
  const meter = el<HTMLElement>('build-meter');
  const fill = el<HTMLElement>('build-meter-fill');
  if (!panel) return;
  panel.hidden = !visible;
  if (!visible) return;

  const pctMap = [25, 55, 82, 100];
  const pct = pctMap[Math.min(stageIndex, pctMap.length - 1)] ?? 25;
  if (labelEl && label) labelEl.textContent = label;
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (meter) meter.setAttribute('aria-valuenow', String(pct));
  if (fill) fill.style.width = `${pct}%`;

  panel.querySelectorAll<HTMLElement>('.build-stage').forEach((node) => {
    const idx = Number(node.dataset.stage || '0');
    node.classList.toggle('is-done', idx < stageIndex || stageIndex >= 3);
    node.classList.toggle('is-active', idx === stageIndex && stageIndex < 3);
  });
}

function renderZestChips(promptInput: HTMLTextAreaElement | null): void {
  const host = el<HTMLElement>('worlds-zest-chips');
  if (!host || !promptInput) return;

  host.innerHTML = `
    <span class="prompt-zest-label">Zest a prompt:</span>
    ${ZEST_PROMPT_PRESETS.map(
      (preset, idx) =>
        `<button type="button" class="zest-chip" data-zest-idx="${idx}">${escapeHtml(preset.label)}</button>`,
    ).join('')}
  `;

  host.querySelectorAll<HTMLButtonElement>('[data-zest-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.zestIdx);
      const preset = ZEST_PROMPT_PRESETS[idx];
      if (!preset) return;
      promptInput.value = preset.prompt;
      promptInput.focus();
    });
  });
}

function updateComposerState(state: AuthState): void {
  currentAuth = state;
  const genBtn = el<HTMLButtonElement>('btn-generate-world');
  if (genBtn) {
    genBtn.textContent = state.isAuthenticated
      ? 'Create a room (3 Credits)'
      : 'Login to create a room';
  }
  const signedOutGate = el<HTMLElement>('worlds-signed-out-gate');
  const worldsGrid = el<HTMLElement>('my-worlds-grid');
  if (signedOutGate) signedOutGate.hidden = state.isAuthenticated;
  if (worldsGrid) worldsGrid.hidden = !state.isAuthenticated;
  if (state.isAuthenticated) {
    loadMyWorlds().catch(() => {});
  } else {
    myWorlds = [];
  }
}

function renderWorldMedia(w: MyWorldRecord): string {
  const videoSrc = resolveMediaUrl(w.video_url);
  const posterSrc = resolveMediaUrl(w.poster_url);
  if (videoSrc) {
    return `<video class="world-preview-video" muted loop playsinline preload="none"${posterSrc ? ` poster="${escapeHtml(posterSrc)}"` : ''}>
      <source src="${escapeHtml(videoSrc)}" type="video/mp4" />
    </video>
    <button type="button" class="video-play-trigger" data-play-video aria-label="Play ${escapeHtml(w.title || w.room_code)} preview video">
      <span aria-hidden="true">▶</span> Play Preview
    </button>`;
  }
  const skyTop = w.theme?.sky_top_hex || '#0f172a';
  const skyBottom = w.theme?.sky_bottom_hex || '#1e3a8a';
  return `<div class="world-preview-placeholder" style="background:linear-gradient(135deg,${escapeHtml(skyTop)},${escapeHtml(skyBottom)})">
    <span class="studio-badge">${escapeHtml(w.video_status === 'READY' ? 'Video Ready' : 'Preview Rendering Unavailable')}</span>
    <strong>${escapeHtml(w.room_code)}</strong>
  </div>`;
}

function renderFollowUpList(entries?: FollowUpPromptEntry[]): string {
  if (!entries || entries.length === 0) {
    return '<li class="world-followup-empty">No follow-up prompts yet — iterate on this world anytime.</li>';
  }
  return entries
    .map(
      (f) =>
        `<li><span class="world-followup-text">${escapeHtml(f.prompt)}</span><span class="studio-badge">${escapeHtml(f.status)}</span></li>`,
    )
    .join('');
}

function renderMyWorlds(): void {
  const grid = el<HTMLElement>('my-worlds-grid');
  if (!grid) return;

  if (myWorlds.length === 0) {
    grid.innerHTML = `
      <div class="card studio-panel worlds-empty-card">
        <h3>No worlds in this pocket of infinity yet</h3>
        <p class="studio-muted">Describe your first world above to generate its preview video and shareable multiplayer room code.</p>
      </div>`;
    return;
  }

  grid.innerHTML = myWorlds
    .map(
      (w) => `
      <article class="card world-manage-card" data-world-id="${escapeHtml(w.world_id)}">
        <div class="world-preview-frame">
          ${renderWorldMedia(w)}
        </div>
        <div class="world-manage-body">
          <div class="world-manage-head">
            <h3>${escapeHtml(w.title || w.world_id)}</h3>
            <span class="studio-badge studio-badge-online">${escapeHtml(w.status || 'READY')}</span>
          </div>
          <p class="world-manage-prompt">${escapeHtml(w.prompt || '')}</p>

          <div class="world-room-bar">
            <div class="world-room-code-wrap">
              <span class="world-room-label">Room code</span>
              <code class="world-room-code" data-world-room-code="${escapeHtml(w.world_id)}">${escapeHtml(w.room_code)}</code>
            </div>
            <div class="world-room-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-rotate-world="${escapeHtml(w.world_id)}">Rotate Code</button>
              <button type="button" class="btn btn-ghost btn-sm" data-copy-link="${escapeHtml(w.room_code)}">Copy Link</button>
              <a href="./play.html?room=${encodeURIComponent(w.room_code)}" class="btn btn-cta btn-sm">Join Room</a>
            </div>
          </div>

          <p class="studio-feedback world-card-feedback" data-feedback-for="${escapeHtml(w.world_id)}" role="status"></p>

          <div class="world-followup-box">
            <label class="world-followup-label" for="followup-${escapeHtml(w.world_id)}">Follow-up prompt (adjust or expand world)</label>
            <form class="world-followup-form" data-followup-form="${escapeHtml(w.world_id)}">
              <input
                id="followup-${escapeHtml(w.world_id)}"
                type="text"
                class="studio-input"
                placeholder="Send a follow-up prompt to adjust or expand this world…"
                required
              />
              <button type="submit" class="btn btn-ghost btn-sm">Send Follow-Up</button>
            </form>
            <ul class="world-followup-list" data-followup-list="${escapeHtml(w.world_id)}">
              ${renderFollowUpList(w.follow_up_prompts)}
            </ul>
          </div>
        </div>
      </article>
    `,
    )
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-play-video]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const video = btn.parentElement?.querySelector<HTMLVideoElement>('video');
      if (!video) return;
      video.controls = true;
      btn.classList.add('is-playing');
      video.play().catch(() => {});
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-rotate-world]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const worldId = btn.dataset.rotateWorld || '';
      const fb = grid.querySelector<HTMLElement>(`[data-feedback-for="${CSS.escape(worldId)}"]`);
      btn.disabled = true;
      if (fb) fb.textContent = 'Rotating room code…';
      const res = await authService.rotateWorldRoomCode(worldId);
      btn.disabled = false;
      if (!res.ok || !res.room_code) {
        if (fb) fb.textContent = `Could not rotate code: ${res.error || 'Unknown error'}`;
        return;
      }
      const target = myWorlds.find((w) => w.world_id === worldId);
      if (target) target.room_code = res.room_code;
      renderMyWorlds();
      const updatedFb = grid.querySelector<HTMLElement>(`[data-feedback-for="${CSS.escape(worldId)}"]`);
      if (updatedFb) {
        updatedFb.textContent = `Room code rotated to ${res.room_code}. Previous links are now closed.`;
      }
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.dataset.copyLink || '';
      const link = buildShareLink(code);
      try {
        await navigator.clipboard.writeText(link);
        btn.textContent = 'Copied!';
        window.setTimeout(() => (btn.textContent = 'Copy Link'), 1800);
      } catch {
        btn.textContent = 'Link Ready';
      }
    });
  });

  grid.querySelectorAll<HTMLFormElement>('[data-followup-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const worldId = form.dataset.followupForm || '';
      const input = form.querySelector<HTMLInputElement>('input');
      const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      const fb = grid.querySelector<HTMLElement>(`[data-feedback-for="${CSS.escape(worldId)}"]`);
      const text = input?.value.trim() || '';
      if (!text) return;

      if (submitBtn) submitBtn.disabled = true;
      if (fb) fb.textContent = 'Queueing follow-up prompt…';
      const res = await authService.sendFollowUpPrompt(worldId, text);
      if (submitBtn) submitBtn.disabled = false;

      if (!res.ok) {
        if (fb) fb.textContent = `Follow-up failed: ${res.error}`;
        return;
      }
      const target = myWorlds.find((w) => w.world_id === worldId);
      if (target) {
        if (res.follow_up_prompts) target.follow_up_prompts = res.follow_up_prompts;
        else if (res.entry) target.follow_up_prompts = [...(target.follow_up_prompts || []), res.entry];
      }
      if (input) input.value = '';
      renderMyWorlds();
      const updatedFb = grid.querySelector<HTMLElement>(`[data-feedback-for="${CSS.escape(worldId)}"]`);
      if (updatedFb) updatedFb.textContent = 'Follow-up prompt queued for world iteration!';
    });
  });
}

async function loadMyWorlds(): Promise<void> {
  if (!authService.isAuthenticated) return;
  const serverWorlds = await authService.listMyWorlds();
  myWorlds = serverWorlds;
  renderMyWorlds();
}

function renderGeneratedPreview(world: MyWorldRecord, costUsd: number, tokens: number, turns: number): void {
  const wrap = el<HTMLElement>('generated-preview-card');
  if (!wrap) return;
  wrap.hidden = false;
  wrap.innerHTML = `
    <div class="world-preview-frame">
      ${renderWorldMedia(world)}
    </div>
    <div class="world-manage-body">
      <div class="world-manage-head">
        <h3>Preview ready: ${escapeHtml(world.title)}</h3>
        <span class="studio-badge studio-badge-online">${escapeHtml(world.room_code)}</span>
      </div>
      <div class="showcase-telemetry-row">
        <span class="telemetry-chip">Cost $${costUsd.toFixed(4)}</span>
        <span class="telemetry-chip">${tokens} tokens</span>
        <span class="telemetry-chip">${turns} agent turns</span>
      </div>
      <div class="world-room-actions">
        <a href="./play.html?room=${encodeURIComponent(world.room_code)}" class="btn btn-cta btn-sm">Join Room</a>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-copy-preview-link">Copy Share Link</button>
      </div>
    </div>
  `;
  wrap.querySelectorAll<HTMLButtonElement>('[data-play-video]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const video = btn.parentElement?.querySelector<HTMLVideoElement>('video');
      if (!video) return;
      video.controls = true;
      btn.classList.add('is-playing');
      video.play().catch(() => {});
    });
  });
  el<HTMLButtonElement>('btn-copy-preview-link')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(buildShareLink(world.room_code));
      btn.textContent = 'Copied!';
    } catch {
      btn.textContent = 'Ready';
    }
  });
}

function initWorldsPage(): void {
  initAppShell(updateComposerState);

  const promptInput = el<HTMLTextAreaElement>('gen-prompt');
  if (promptInput) {
    promptInput.placeholder = DEMO_PROMPT_PLACEHOLDER;
    const prefill = new URLSearchParams(window.location.search).get('prompt');
    if (prefill) promptInput.value = prefill;
  }
  renderZestChips(promptInput);

  el<HTMLButtonElement>('btn-worlds-gate-login')?.addEventListener('click', () => {
    openAccountMenu();
  });

  el<HTMLButtonElement>('btn-refresh-my-worlds')?.addEventListener('click', () => {
    loadMyWorlds().catch(() => {});
  });

  el<HTMLFormElement>('world-gen-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = el<HTMLElement>('gen-status-output');
    if (!currentAuth.isAuthenticated) {
      openAccountMenu();
      return;
    }

    const prompt = promptInput?.value.trim() || '';
    if (!prompt) {
      promptInput?.focus();
      return;
    }

    const btn = el<HTMLButtonElement>('btn-generate-world');
    if (btn) btn.disabled = true;
    if (out) out.textContent = 'Dispatching 9-agent studio build and recording your preview video…';
    setBuildProgress(true, 0, '∞ Parsing world lore & multiplayer rules…');

    let stageIdx = 0;
    const stageLabels = [
      '∞ Parsing world lore & multiplayer rules…',
      '∞ Sculpting 3D terrain & bespoke props…',
      '∞ Capturing automated gameplay preview clip…',
    ];
    const progressTimer = window.setInterval(() => {
      if (stageIdx < 2) {
        stageIdx += 1;
        setBuildProgress(true, stageIdx, stageLabels[stageIdx]);
      }
    }, 2400);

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
        video_status?: string;
        downloads?: { video_url?: string; poster_url?: string };
        config_bundle?: {
          zone_title?: string;
          sky_top_hex?: string;
          sky_bottom_hex?: string;
          grid_tint_hex?: string;
          boss_name?: string;
          estimated_cost_usd?: number;
          total_tokens_used?: number;
          total_agent_turns?: number;
        };
      };

      if (!res.ok) {
        setBuildProgress(false);
        if (out) out.textContent = `Build failed (${res.status}): ${data.error || 'Unknown error'}`;
      } else {
        setBuildProgress(true, 3, '∞ World portal ready!');
        const b = data.config_bundle || {};
        const worldRecord: MyWorldRecord = {
          world_id: data.build_id || `w_${Date.now()}`,
          build_id: data.build_id,
          room_code: data.preview_room_code || 'LMN-NEW',
          title: b.zone_title || data.build_id || 'New Lemony World',
          prompt,
          status: data.status || 'COMPLETED',
          video_status: data.video_status || (data.downloads?.video_url ? 'READY' : 'UNAVAILABLE'),
          video_url: data.downloads?.video_url || null,
          poster_url: data.downloads?.poster_url || null,
          follow_up_prompts: [],
          theme: {
            sky_top_hex: b.sky_top_hex,
            sky_bottom_hex: b.sky_bottom_hex,
            grid_tint_hex: b.grid_tint_hex,
            zone_title: b.zone_title,
            boss_name: b.boss_name,
          },
        };
        if (out) {
          out.textContent = `World ready: ${worldRecord.title} (${worldRecord.room_code}). Watch your preview below before entering!`;
        }
        renderGeneratedPreview(
          worldRecord,
          Number(b.estimated_cost_usd ?? 0),
          Number(b.total_tokens_used ?? 0),
          Number(b.total_agent_turns ?? 0),
        );
        await authService.refreshUser();
        await loadMyWorlds();
      }
    } catch (err) {
      setBuildProgress(false);
      if (out) out.textContent = `Network error: ${String(err)}`;
    } finally {
      window.clearInterval(progressTimer);
      if (btn) btn.disabled = false;
    }
  });
}

initWorldsPage();
