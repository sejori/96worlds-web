import { API_BASE, type AuthState } from './auth';
import { escapeHtml, initAppShell, openAccountMenu } from './app_shell';
import cartridgesData from './data/showcase_cartridges.json';

interface ShowcaseSample {
  slug: string;
  id: string;
  publicRoomCode: string;
  title: string;
  badge: string;
  prompt: string;
  videoWebm: string;
  videoMp4: string;
  poster: string;
  telemetry?: {
    scultaModels?: number;
    turns?: number;
    costUsd?: number;
  };
}

interface PublicRoomCard {
  id: string;
  roomCode: string;
  title: string;
  badge: string;
  prompt: string;
  videoWebm?: string;
  videoMp4?: string;
  poster?: string;
  activePlayers: number;
  maxPlayers: number;
  chips: string[];
  isLiveBackend?: boolean;
}

const SAMPLES = cartridgesData as ShowcaseSample[];
let renderedRooms: PublicRoomCard[] = [];
let signedIn = false;

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url) || url.startsWith('./') || url.startsWith('/showcase/')) {
    return url;
  }
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

function renderCards(): void {
  const grid = el<HTMLElement>('showcase-rooms-grid');
  if (!grid) return;

  const cardsHtml = renderedRooms
    .map((room, idx) => {
      const videoHtml = room.videoMp4
        ? `<video class="showcase-card-video" muted loop playsinline preload="none"${room.poster ? ` poster="${escapeHtml(room.poster)}"` : ''}>
            ${room.videoWebm ? `<source src="${escapeHtml(room.videoWebm)}" type="video/webm" />` : ''}
            <source src="${escapeHtml(room.videoMp4)}" type="video/mp4" />
          </video>
          <button type="button" class="video-play-trigger" data-play-video aria-label="Play ${escapeHtml(room.title)} preview video">
            <span aria-hidden="true">▶</span> Play Preview
          </button>`
        : `<div class="showcase-card-placeholder">
            <span class="studio-badge">Live Room</span>
            <strong>${escapeHtml(room.roomCode)}</strong>
          </div>`;

      const secondaryBtn = signedIn
        ? `<a href="./worlds.html?prompt=${encodeURIComponent(room.prompt)}" class="btn btn-ghost btn-sm">Remix World</a>`
        : `<button type="button" class="btn btn-ghost btn-sm" data-login-create>Remix</button>`;

      const dotClass = room.activePlayers > 0 ? 'live-dot' : 'live-dot live-dot-idle';

      return `
        <article class="card showcase-room-card" data-room-code="${escapeHtml(room.roomCode)}">
          <div class="showcase-card-media">
            ${videoHtml}
            <span class="showcase-card-badge">${escapeHtml(room.badge)}</span>
            <span class="showcase-card-players"><span class="${dotClass}" aria-hidden="true"></span>${room.activePlayers}/${room.maxPlayers} online</span>
          </div>
          <div class="showcase-card-body">
            <div class="showcase-card-head">
              <h2>${escapeHtml(room.title)}</h2>
              <code class="studio-room-code">${escapeHtml(room.roomCode)}</code>
            </div>
            <blockquote class="showcase-card-prompt">
              <p>${escapeHtml(room.prompt)}</p>
            </blockquote>
            <div class="showcase-telemetry-row" aria-label="World build telemetry">
              ${room.chips.map((c) => `<span class="telemetry-chip">${escapeHtml(c)}</span>`).join('')}
            </div>
            <div class="showcase-card-actions">
              <a href="./play.html?room=${encodeURIComponent(room.roomCode)}" class="btn btn-cta btn-sm showcase-primary-action">Join Room</a>
              <button type="button" class="btn btn-ghost btn-sm" data-copy-idx="${idx}">Copy Prompt</button>
              ${secondaryBtn}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  const inviteAction = signedIn
    ? `<a href="./worlds.html" class="btn btn-primary btn-sm">Open World Loom →</a>`
    : `<button type="button" class="btn btn-primary btn-sm" data-login-create>Login to build a world</button>`;

  const inviteCardHtml = `
    <aside class="card showcase-invite-card" aria-label="Build your own world">
      <div class="showcase-invite-icon" aria-hidden="true">∞</div>
      <h2>Loop your own world into existence</h2>
      <p class="studio-muted">
        Have a game idea that isn't here yet? Describe the genre, setting, and rules in plain English — our 9-agent studio builds the 3D realm and records a preview clip automatically.
      </p>
      ${inviteAction}
    </aside>
  `;

  grid.innerHTML = cardsHtml + inviteCardHtml;

  grid.querySelectorAll<HTMLButtonElement>('[data-play-video]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const video = btn.parentElement?.querySelector<HTMLVideoElement>('video');
      if (!video) return;
      video.controls = true;
      btn.classList.add('is-playing');
      video.play().catch(() => {});
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-login-create]').forEach((btn) => {
    btn.addEventListener('click', () => openAccountMenu());
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-copy-idx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.copyIdx);
      const text = renderedRooms[idx]?.prompt || '';
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied!';
        window.setTimeout(() => (btn.textContent = 'Copy Prompt'), 1800);
      } catch {
        btn.textContent = 'Copied';
      }
    });
  });
}

async function loadPublicRooms(): Promise<void> {
  const sampleCards: PublicRoomCard[] = SAMPLES.map((s) => ({
    id: s.id,
    roomCode: s.publicRoomCode,
    title: s.title,
    badge: s.badge,
    prompt: s.prompt,
    videoWebm: s.videoWebm,
    videoMp4: s.videoMp4,
    poster: s.poster,
    activePlayers: 0,
    maxPlayers: 8,
    chips: s.telemetry
      ? [
          '9 Agents',
          `${s.telemetry.scultaModels ?? 0} 3D Assets`,
          `${s.telemetry.turns ?? 0} turns`,
          `$${(s.telemetry.costUsd ?? 0).toFixed(2)}`,
        ]
      : ['Featured Public Room'],
  }));

  const liveByCode = new Map<string, PublicRoomCard>();
  try {
    const res = await fetch(`${API_BASE}/api/worlds`);
    if (res.ok) {
      const data = (await res.json()) as {
        worlds?: Array<{
          world_id?: string;
          room_code?: string;
          title?: string;
          prompt?: string;
          cartridge_id?: string;
          video_url?: string | null;
          poster_url?: string | null;
          active_players?: number;
          max_players?: number;
          is_public?: boolean;
        }>;
      };
      for (const w of data.worlds || []) {
        const code = (w.room_code || '').toUpperCase();
        if (!code) continue;
        liveByCode.set(code, {
          id: w.world_id || code,
          roomCode: code,
          title: w.title || `Room ${code}`,
          badge: w.is_public ? 'Community Room' : 'Live Room',
          prompt: w.prompt || 'Hosted multiplayer world running on Lemony Land.',
          videoMp4: resolveMediaUrl(w.video_url),
          poster: resolveMediaUrl(w.poster_url),
          activePlayers: w.active_players ?? 0,
          maxPlayers: w.max_players ?? 8,
          chips: ['Live Room', w.cartridge_id || 'custom'],
          isLiveBackend: true,
        });
      }
    }
  } catch {
    // Showcase works cleanly offline using bundled sample rooms
  }

  for (const s of sampleCards) {
    const live = liveByCode.get(s.roomCode.toUpperCase());
    if (live) {
      s.activePlayers = live.activePlayers;
      s.maxPlayers = live.maxPlayers;
      liveByCode.delete(s.roomCode.toUpperCase());
    }
  }

  renderedRooms = [...sampleCards, ...Array.from(liveByCode.values())];
  renderCards();
}

function handleAuthChange(state: AuthState): void {
  signedIn = state.isAuthenticated;
  renderCards();
}

function initShowcasePage(): void {
  initAppShell(handleAuthChange);
  loadPublicRooms().catch(() => {});
  el<HTMLButtonElement>('btn-refresh-showcase')?.addEventListener('click', () => {
    loadPublicRooms().catch(() => {});
  });
}

initShowcasePage();
