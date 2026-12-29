import { API_BASE } from './auth';
import { escapeHtml, initAppShell } from './app_shell';
import { InteractiveBrowserClient, type WorldTheme } from './play_canvas';
import cartridgesData from './data/showcase_cartridges.json';

interface ShowcaseLookup {
  publicRoomCode: string;
  title: string;
  badge: string;
  theme?: WorldTheme;
}

interface RoomConfig {
  world_id: string;
  room_code: string;
  title: string;
  ws_url?: string;
  ws_path?: string;
  max_players?: number;
  theme?: WorldTheme;
}

const ENV_VARS = (import.meta as unknown as { env?: Record<string, string> }).env || {};
const GODOT_WEB_URL = ENV_VARS.VITE_GODOT_WEB_URL || '';
const SAMPLES = cartridgesData as ShowcaseLookup[];

const isTouchDevice =
  typeof window !== 'undefined' &&
  (window.matchMedia('(pointer: coarse)').matches ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    'ontouchstart' in window);

let touchControlsEnabled = isTouchDevice;
let activeClient: InteractiveBrowserClient | null = null;
let activeRoom: RoomConfig | null = null;
let stickVector = { x: 0, y: 0 };
let lastAction = 'idle';

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function resolvePlayerName(): string {
  const input = el<HTMLInputElement>('player-name-input')?.value.trim();
  if (input) return input.slice(0, 24);
  try {
    const saved = localStorage.getItem('lemony_player_name');
    if (saved && saved.trim()) return saved.trim().slice(0, 24);
    const generated = `Player-${Math.floor(100 + Math.random() * 900)}`;
    localStorage.setItem('lemony_player_name', generated);
    return generated;
  } catch {
    return `Player-${Math.floor(100 + Math.random() * 900)}`;
  }
}

function resolveWsUrl(room: RoomConfig): string {
  if (room.ws_url && /^wss?:\/\//i.test(room.ws_url)) return room.ws_url;
  const baseOrigin = /^https?:\/\//i.test(API_BASE) ? API_BASE : window.location.origin;
  const wsBase = baseOrigin.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://').replace(/\/+$/, '');
  const path = room.ws_path || `/ws/worlds/${encodeURIComponent(room.room_code)}`;
  return `${wsBase}${path.startsWith('/') ? path : `/${path}`}`;
}

function buildShareUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  url.hash = '';
  return url.toString();
}

function updateReadout(): void {
  const readout = el<HTMLElement>('touch-readout');
  if (!readout) return;
  const x = stickVector.x.toFixed(2);
  const y = stickVector.y.toFixed(2);
  readout.textContent = touchControlsEnabled
    ? `Stick: (${x}, ${y}) · Action: ${lastAction}`
    : `Mouse & Keyboard · Action: ${lastAction}`;
}

function applyInputMode(): void {
  const btn = el<HTMLButtonElement>('btn-toggle-touch');
  const overlay = el<HTMLElement>('touch-controller-overlay');
  const stageMedia = el<HTMLElement>('studio-stage-media');
  const modePill = el<HTMLElement>('player-input-mode-pill');
  const hint = el<HTMLElement>('player-controls-hint');

  const mode = touchControlsEnabled ? 'touch' : 'mouse-keyboard';
  if (stageMedia) stageMedia.dataset.inputMode = mode;
  if (btn) {
    btn.textContent = `Touch Controls: ${touchControlsEnabled ? 'ON' : 'OFF'}`;
    btn.setAttribute('aria-pressed', String(touchControlsEnabled));
  }
  if (overlay) {
    overlay.hidden = !touchControlsEnabled;
  }
  if (modePill) {
    modePill.textContent = touchControlsEnabled ? 'Input: Touch Controls' : 'Input: Mouse & Keyboard';
  }
  if (hint) {
    hint.textContent = touchControlsEnabled
      ? 'Drag the left thumbstick to move. Tap ATTACK / JUMP / USE / PAUSE with your right thumb.'
      : 'Mouse & Keyboard: WASD / Arrows Move · Mouse Aim · Click Attack · Space Jump · E Use · Esc Pause';
  }
  updateReadout();
}

function mountRoom(room: RoomConfig): void {
  if (activeClient) {
    activeClient.destroy();
    activeClient = null;
  }
  activeRoom = room;
  lastAction = 'idle';
  stickVector = { x: 0, y: 0 };

  const gate = el<HTMLElement>('play-join-gate');
  const stageSection = el<HTMLElement>('player-stage-section');
  const titleEl = el<HTMLElement>('player-world-title');
  const metaEl = el<HTMLElement>('player-world-meta');
  const wsEl = el<HTMLElement>('player-ws-status');
  const countBadge = el<HTMLElement>('player-count-badge');
  const shareUrlInput = el<HTMLInputElement>('player-share-url');
  const shareFeedback = el<HTMLElement>('player-share-feedback');
  const rosterEl = el<HTMLElement>('player-roster');
  const stageMedia = el<HTMLElement>('studio-stage-media');
  const canvas = el<HTMLCanvasElement>('player-stage-canvas');
  const iframe = el<HTMLIFrameElement>('player-godot-iframe');

  const wsUrl = resolveWsUrl(room);
  const shareUrl = buildShareUrl(room.room_code);
  try {
    window.history.replaceState(null, '', shareUrl);
  } catch {
    // ignore
  }

  if (gate) gate.hidden = true;
  if (stageSection) stageSection.hidden = false;
  if (titleEl) titleEl.textContent = room.title;
  if (metaEl) metaEl.textContent = `ROOM ${room.room_code}`;
  if (shareUrlInput) shareUrlInput.value = shareUrl;
  if (shareFeedback) {
    shareFeedback.textContent = 'Share this link so friends can join immediately — no login required.';
  }
  if (countBadge) countBadge.textContent = `1/${room.max_players ?? 8} online`;
  if (wsEl) wsEl.textContent = `CONNECTING · ${room.room_code}`;

  if (GODOT_WEB_URL && iframe && canvas) {
    const params = new URLSearchParams({
      world: room.world_id,
      room: room.room_code,
      touch: touchControlsEnabled ? '1' : '0',
      ws: wsUrl,
    });
    iframe.src = `${GODOT_WEB_URL}?${params.toString()}`;
    iframe.hidden = false;
    canvas.hidden = true;
  } else if (canvas && iframe) {
    iframe.hidden = true;
    iframe.src = 'about:blank';
    canvas.hidden = false;

    activeClient = new InteractiveBrowserClient(canvas, {
      roomCode: room.room_code,
      title: room.title,
      wsUrl,
      playerName: resolvePlayerName(),
      theme: room.theme,
      onStatusChange: (info) => {
        if (info.rotatedTo && shareFeedback) {
          shareFeedback.textContent = `Host rotated this room code to ${info.rotatedTo}.`;
        }
        if (wsEl) {
          wsEl.textContent = `${info.connected ? 'LIVE' : 'CONNECTING'} · ${info.roomCode} · (${info.localPos[0]}, ${info.localPos[2]})`;
        }
        if (countBadge) {
          countBadge.textContent = `${info.activePlayers}/${info.maxPlayers} online`;
        }
        if (rosterEl) {
          rosterEl.innerHTML = info.players
            .map(
              (p) =>
                `<span class="studio-roster-chip" data-peer-id="${escapeHtml(p.peer_id)}"><span class="studio-roster-dot" style="background:${escapeHtml(p.color)}"></span>${escapeHtml(p.name)}${p.peer_id === info.peerId ? ' (You)' : ''}</span>`,
            )
            .join('');
        }
        if (stageMedia) {
          const remoteOnly = info.players.filter((p) => p.peer_id !== info.peerId);
          stageMedia.dataset.wsConnected = String(info.connected);
          stageMedia.dataset.activePlayers = String(info.activePlayers);
          stageMedia.dataset.localPos = info.localPos.join(',');
          stageMedia.dataset.remotePlayers = JSON.stringify(remoteOnly);
        }
      },
    });
  }

  applyInputMode();
}

async function joinRoomByCode(rawCode: string): Promise<void> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!code) return;

  const sample = SAMPLES.find((s) => s.publicRoomCode.toUpperCase() === code);
  const initialRoom: RoomConfig = {
    world_id: sample ? sample.publicRoomCode.toLowerCase() : `room_${code.toLowerCase()}`,
    room_code: code,
    title: sample ? sample.title : `Room ${code}`,
    max_players: 8,
    theme: sample?.theme,
  };

  // Mount immediately so joining a room feels instant even while backend wakes
  mountRoom(initialRoom);

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${API_BASE}/api/rooms/${encodeURIComponent(code)}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (res.ok && activeRoom?.room_code === code) {
      const data = (await res.json()) as {
        world_id?: string;
        room_code?: string;
        title?: string;
        ws_url?: string;
        ws_path?: string;
        max_players?: number;
        found?: boolean;
        theme?: WorldTheme;
      };
      const resolvedTitle = data.found ? data.title || initialRoom.title : sample?.title || data.title || initialRoom.title;
      const needsRemount = Boolean(data.ws_url && data.ws_url !== resolveWsUrl(initialRoom));
      if (needsRemount) {
        mountRoom({
          world_id: data.world_id || initialRoom.world_id,
          room_code: data.room_code || code,
          title: resolvedTitle,
          ws_url: data.ws_url,
          ws_path: data.ws_path,
          max_players: data.max_players ?? 8,
          theme: data.theme && Object.keys(data.theme).length > 0 ? data.theme : sample?.theme,
        });
      } else {
        const titleEl = el<HTMLElement>('player-world-title');
        if (titleEl && resolvedTitle) titleEl.textContent = resolvedTitle;
        if (activeRoom) activeRoom.title = resolvedTitle;
      }
    }
  } catch {
    // Direct WS room join continues seamlessly without blocking the UI
  }
}

function initControls(): void {
  const toggleBtn = el<HTMLButtonElement>('btn-toggle-touch');
  const shareBtn = el<HTMLButtonElement>('btn-share-room');
  const shareUrlInput = el<HTMLInputElement>('player-share-url');
  const shareFeedback = el<HTMLElement>('player-share-feedback');
  const stick = el<HTMLElement>('virtual-stick');
  const knob = el<HTMLElement>('virtual-stick-knob');
  const canvas = el<HTMLCanvasElement>('player-stage-canvas');

  toggleBtn?.addEventListener('click', () => {
    touchControlsEnabled = !touchControlsEnabled;
    applyInputMode();
  });

  shareUrlInput?.addEventListener('click', () => shareUrlInput.select());

  shareBtn?.addEventListener('click', async () => {
    if (!activeRoom) return;
    const url = shareUrlInput?.value || buildShareUrl(activeRoom.room_code);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && shareUrlInput) {
      shareUrlInput.focus();
      shareUrlInput.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
    }
    if (shareFeedback) {
      shareFeedback.textContent = copied
        ? `Room link copied! (${activeRoom.room_code})`
        : `Share link ready: ${url}`;
    }
  });

  // Mouse & keyboard aiming/attacking on canvas
  if (canvas) {
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' && activeClient) {
        activeClient.aimTowardCanvasCoords(e.clientX, e.clientY);
      }
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && activeClient) {
        lastAction = e.button === 2 ? 'USE' : 'ATTACK';
        activeClient.triggerAction(lastAction);
        updateReadout();
      }
    });
    canvas.addEventListener('contextmenu', (e) => {
      if (!touchControlsEnabled) e.preventDefault();
    });
  }

  // Multi-touch virtual thumbstick
  if (stick && knob) {
    let activePointerId: number | null = null;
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
      activeClient?.setStick(stickVector.x, stickVector.y);
      updateReadout();
    };

    const resetStick = (pointerId?: number) => {
      if (pointerId !== undefined && activePointerId !== null && pointerId !== activePointerId) return;
      activePointerId = null;
      knob.style.transform = 'translate(0px, 0px)';
      stickVector = { x: 0, y: 0 };
      activeClient?.setStick(0, 0);
      updateReadout();
    };

    stick.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null) return;
      activePointerId = e.pointerId;
      stick.setPointerCapture?.(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => {
      if (activePointerId === e.pointerId) updateStick(e.clientX, e.clientY);
    });
    stick.addEventListener('pointerup', (e) => resetStick(e.pointerId));
    stick.addEventListener('pointercancel', (e) => resetStick(e.pointerId));
  }

  document.querySelectorAll<HTMLButtonElement>('[data-touch-action]').forEach((btn) => {
    const action = btn.dataset.touchAction || 'ATTACK';
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lastAction = action;
      btn.classList.add('is-pressed');
      activeClient?.triggerAction(action);
      updateReadout();
    });
    const release = () => btn.classList.remove('is-pressed');
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  });

  window.addEventListener('keydown', (e) => {
    if (!activeRoom) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const lower = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(lower)) {
      activeClient?.setKey(lower, true);
      lastAction = lower.toUpperCase();
      updateReadout();
    } else if (e.key === ' ') {
      e.preventDefault();
      lastAction = 'JUMP';
      activeClient?.triggerAction('JUMP');
      updateReadout();
    } else if (lower === 'e') {
      lastAction = 'USE';
      activeClient?.triggerAction('USE');
      updateReadout();
    } else if (lower === 'f') {
      lastAction = 'ATTACK';
      activeClient?.triggerAction('ATTACK');
      updateReadout();
    } else if (e.key === 'Escape') {
      lastAction = 'PAUSE';
      activeClient?.triggerAction('PAUSE');
      updateReadout();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (!activeRoom) return;
    activeClient?.setKey(e.key.toLowerCase(), false);
  });

  applyInputMode();
}

function initPlayPage(): void {
  initAppShell();
  initControls();

  el<HTMLFormElement>('play-join-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const customName = el<HTMLInputElement>('player-name-input')?.value.trim();
    if (customName) {
      try {
        localStorage.setItem('lemony_player_name', customName.slice(0, 24));
      } catch {
        // ignore
      }
    }
    const code = el<HTMLInputElement>('play-room-code-input')?.value || '';
    joinRoomByCode(code).catch(() => {});
  });

  const initialCode = new URLSearchParams(window.location.search).get('room')?.trim();
  if (initialCode) {
    joinRoomByCode(initialCode).catch(() => {});
  }
}

initPlayPage();
