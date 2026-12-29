import { authService, type AuthState } from './auth';
import {
  DEMO_PROMPT_PLACEHOLDER,
  ZEST_PROMPT_PRESETS,
  escapeHtml,
  initAppShell,
  openAccountMenu,
} from './app_shell';
import cartridgesData from './data/showcase_cartridges.json';

interface ShowcaseRoom {
  slug: string;
  publicRoomCode: string;
  title: string;
  badge: string;
  prompt: string;
  poster: string;
  telemetry?: {
    scultaModels?: number;
    costUsd?: number;
  };
}

const SAMPLES = cartridgesData as ShowcaseRoom[];

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function updateCreateButton(state: AuthState): void {
  const btn = el<HTMLButtonElement>('btn-home-create');
  if (!btn) return;
  btn.textContent = state.isAuthenticated ? 'Create a room' : 'Login to create a room';
}

function renderZestChips(promptInput: HTMLTextAreaElement | null): void {
  const host = el<HTMLElement>('home-zest-chips');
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

function renderFeaturedRooms(): void {
  const grid = el<HTMLElement>('home-featured-rooms');
  if (!grid) return;
  grid.innerHTML = SAMPLES.slice(0, 3)
    .map(
      (s) => `
      <article class="card home-room-card">
        <div class="home-room-thumb-wrap">
          <img src="${escapeHtml(s.poster)}" alt="${escapeHtml(s.title)} preview" class="home-room-thumb" loading="lazy" />
          <span class="studio-badge home-room-badge">${escapeHtml(s.badge)}</span>
        </div>
        <div class="home-room-body">
          <div class="home-room-head">
            <h3>${escapeHtml(s.title)}</h3>
            <code class="studio-room-code">${escapeHtml(s.publicRoomCode)}</code>
          </div>
          <p class="home-room-prompt">${escapeHtml(s.prompt)}</p>
          <div class="home-room-actions">
            <a href="./play.html?room=${encodeURIComponent(s.publicRoomCode)}" class="btn btn-cta btn-sm">Join Room</a>
            <a href="./showcase.html" class="btn btn-text btn-sm">Watch Video →</a>
          </div>
        </div>
      </article>
    `,
    )
    .join('');
}

function initHome(): void {
  initAppShell(updateCreateButton);

  const promptInput = el<HTMLTextAreaElement>('home-prompt-input');
  if (promptInput) {
    promptInput.placeholder = DEMO_PROMPT_PLACEHOLDER;
  }
  renderZestChips(promptInput);

  el<HTMLFormElement>('home-join-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = el<HTMLInputElement>('home-room-code')?.value || '';
    const code = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) {
      el<HTMLInputElement>('home-room-code')?.focus();
      return;
    }
    window.location.href = `./play.html?room=${encodeURIComponent(code)}`;
  });

  el<HTMLFormElement>('home-create-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!authService.isAuthenticated) {
      openAccountMenu();
      return;
    }
    const prompt = promptInput?.value.trim() || '';
    const target = prompt
      ? `./worlds.html?prompt=${encodeURIComponent(prompt)}`
      : './worlds.html';
    window.location.href = target;
  });

  renderFeaturedRooms();
}

initHome();
