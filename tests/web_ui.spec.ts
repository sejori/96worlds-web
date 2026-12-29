import { test, expect } from '@playwright/test';
import http from 'node:http';
import crypto from 'node:crypto';
import type { Socket } from 'node:net';

interface RelayPeer {
  peerId: string;
  name: string;
  color: string;
  roomCode: string;
  pos: [number, number, number];
  rotY: number;
  socket: Socket;
}

function encodeWsTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  if (len < 126) {
    const out = Buffer.allocUnsafe(2 + len);
    out[0] = 0x81;
    out[1] = len;
    payload.copy(out, 2);
    return out;
  }
  const out = Buffer.allocUnsafe(4 + len);
  out[0] = 0x81;
  out[1] = 126;
  out.writeUInt16BE(len, 2);
  payload.copy(out, 4);
  return out;
}

function startLocalWsRoomRelay(): Promise<{ port: number; close: () => Promise<void> }> {
  const rooms = new Map<string, Map<string, RelayPeer>>();
  const palette = ['#38bdf8', '#f97316', '#a855f7', '#22c55e', '#f43f5e', '#eab308'];

  const sendJson = (peer: RelayPeer, payload: Record<string, unknown>) => {
    if (!peer.socket.destroyed) {
      peer.socket.write(encodeWsTextFrame(JSON.stringify(payload)));
    }
  };

  const broadcastRoom = (roomCode: string, payload: Record<string, unknown>, excludePeerId?: string) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    for (const peer of room.values()) {
      if (excludePeerId && peer.peerId === excludePeerId) continue;
      sendJson(peer, payload);
    }
  };

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    const reqUrl = new URL(req.url || '/ws/worlds/DEFAULT', 'http://127.0.0.1');
    const roomCode = decodeURIComponent(reqUrl.pathname.split('/').pop() || 'DEFAULT').toUpperCase();
    const peerId = reqUrl.searchParams.get('player_id') || `peer_${Math.random().toString(36).slice(2, 8)}`;
    const name = reqUrl.searchParams.get('name') || 'Player';

    let room = rooms.get(roomCode);
    if (!room) {
      room = new Map<string, RelayPeer>();
      rooms.set(roomCode, room);
    }

    const color = palette[room.size % palette.length];
    const peer: RelayPeer = {
      peerId,
      name,
      color,
      roomCode,
      pos: [0, 0, 0],
      rotY: 0,
      socket,
    };
    room.set(peerId, peer);

    sendJson(peer, {
      t: 'welcome',
      peer_id: peerId,
      room_code: roomCode,
      max_players: 8,
      players: Array.from(room.values()).map((p) => ({
        peer_id: p.peerId,
        name: p.name,
        color: p.color,
        pos: p.pos,
        rot_y: p.rotY,
      })),
    });

    broadcastRoom(
      roomCode,
      {
        t: 'player_joined',
        peer_id: peer.peerId,
        name: peer.name,
        color: peer.color,
        pos: peer.pos,
        rot_y: peer.rotY,
      },
      peer.peerId,
    );

    let rxBuf = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 2) {
        const opcode = rxBuf[0] & 0x0f;
        const masked = (rxBuf[1] & 0x80) !== 0;
        let payloadLen = rxBuf[1] & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (rxBuf.length < 4) return;
          payloadLen = rxBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (rxBuf.length < 10) return;
          payloadLen = Number(rxBuf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (rxBuf.length < offset + maskLen + payloadLen) return;

        const maskKey = masked ? rxBuf.subarray(offset, offset + 4) : null;
        offset += maskLen;
        const payload = Buffer.from(rxBuf.subarray(offset, offset + payloadLen));
        rxBuf = rxBuf.subarray(offset + payloadLen);

        if (maskKey) {
          for (let i = 0; i < payload.length; i++) {
            payload[i] ^= maskKey[i & 3];
          }
        }

        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          const pong = Buffer.allocUnsafe(2 + payload.length);
          pong[0] = 0x8a;
          pong[1] = payload.length;
          payload.copy(pong, 2);
          socket.write(pong);
          continue;
        }
        if (opcode === 0x1) {
          try {
            const msg = JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
            if (msg.t === 'move' && Array.isArray(msg.pos)) {
              peer.pos = [Number(msg.pos[0] || 0), Number(msg.pos[1] || 0), Number(msg.pos[2] || 0)];
              peer.rotY = Number(msg.rot_y || 0);
              broadcastRoom(
                roomCode,
                { t: 'state', peer_id: peer.peerId, pos: peer.pos, rot_y: peer.rotY },
                peer.peerId,
              );
            } else if (msg.t === 'ability') {
              broadcastRoom(
                roomCode,
                { t: 'ability', peer_id: peer.peerId, name: String(msg.name || 'ACT'), pos: peer.pos },
                peer.peerId,
              );
            }
          } catch {
            // ignore malformed JSON
          }
        }
      }
    });

    const cleanup = () => {
      const currentRoom = rooms.get(roomCode);
      if (currentRoom?.delete(peerId)) {
        broadcastRoom(roomCode, { t: 'player_left', peer_id: peerId });
        if (currentRoom.size === 0) rooms.delete(roomCode);
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        port,
        close: () =>
          new Promise<void>((res) => {
            for (const room of rooms.values()) {
              for (const peer of room.values()) peer.socket.destroy();
            }
            server.close(() => res());
          }),
      });
    });
  });
}

test.describe('96worlds.gg Web Suite', () => {
  test('Landing page loads with 96worlds.gg branding and hero copy', async ({ page }) => {
    await page.goto('./');
    await expect(page).toHaveTitle(/96worlds\.gg — Create a world. Write the rules. Bring your friends!/i);
    await expect(page.locator('.site-header .wordmark')).toHaveText('96worlds.gg');

    // Hero headline lines
    const heroTitle = page.locator('.hero-title');
    await expect(heroTitle).toBeVisible();
    await expect(heroTitle).toContainText('Create a world.');
    await expect(heroTitle).toContainText('Write the rules.');
    await expect(heroTitle).toContainText('Bring your friends!');

    // Hero lead text mentions creating, sharing and joining
    const heroLead = page.locator('.hero-lead');
    await expect(heroLead).toContainText('create custom games');
    await expect(heroLead).toContainText('share room codes');

    // Sekai (world) Hanko seal
    const heroHanko = page.locator('.hanko-hero');
    await expect(heroHanko).toBeVisible();
    await expect(heroHanko).toContainText('世界');
  });

  test('Showcase section appears before How it works in page flow', async ({ page }) => {
    await page.goto('./');
    const sections = page.locator('main > section');
    const ids = await sections.evaluateAll((els) => els.map((el) => el.id));
    expect(ids).toEqual(['top', 'showcase', 'how', 'download']);
  });

  test('Hero CTA "Get Started Now" targets download section', async ({ page }) => {
    await page.goto('./');
    const cta = page.locator('#cta-get-started');
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '#download');
    await expect(cta).toHaveText('Get Started Now');

    // Clicking CTA navigates to #download
    await cta.click();
    await expect(page.locator('#download')).toBeInViewport();
  });

  test('How it works section details open-source client, generative systems, multiplayer servers and starter templates', async ({ page }) => {
    await page.goto('./');
    const howSection = page.locator('#how');
    await expect(howSection).toBeVisible();

    // 3 Pillars
    await expect(howSection.getByRole('heading', { name: 'Open-source client' })).toBeVisible();
    await expect(howSection.getByRole('heading', { name: 'Custom generative systems' })).toBeVisible();
    await expect(howSection.getByRole('heading', { name: 'Multiplayer servers' })).toBeVisible();

    // Verification of MIT & engine details
    await expect(howSection.getByText(/Godot Engine 4/i).first()).toBeVisible();
    await expect(howSection.getByText(/Jolt Physics/i).first()).toBeVisible();

    // Starter templates section removed — agents decide world architecture autonomously
    await expect(page.locator('#templates')).toHaveCount(0);
  });

  test('Showcase section displays interactive template carousel with relative sources', async ({ page }) => {
    await page.goto('./');
    const showcase = page.locator('#showcase');
    await expect(showcase).toBeVisible();

    // Template selector tabs
    const tabs = showcase.locator('.showcase-tab');
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(0)).toHaveClass(/is-active/);
    await expect(tabs.nth(0)).toContainText('Voxel Survival');

    // Initial slide badge and prompt
    const badge = showcase.locator('#showcase-badge');
    await expect(badge).toHaveText('Voxel Survival');

    const title = showcase.locator('#showcase-title');
    await expect(title).toHaveText('Voxel Haven: Nightfall');

    const result = showcase.locator('#showcase-result');
    await expect(result).toHaveText('Result: Voxel Haven: Nightfall');

    const promptBubble = showcase.locator('#showcase-prompt');
    await expect(promptBubble).toBeVisible();
    await expect(promptBubble).toContainText('cubic voxel world');

    // Video player initial sources (strictly relative per Rule 2.3)
    const video = page.locator('#demo-showcase-video');
    await expect(video).toBeVisible();
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/voxel-night-defense.webm');
    await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute('src', './showcase/voxel-night-defense.mp4');
    await expect(video).toHaveAttribute('poster', './showcase/voxel-night-defense-poster.jpg');

    // Next button navigates to slide 2: Track Racer
    const nextBtn = showcase.locator('#showcase-next');
    await nextBtn.click();

    await expect(tabs.nth(1)).toHaveClass(/is-active/);
    await expect(badge).toHaveText('Track Racer');
    await expect(title).toHaveText('Turbo Treads: Bedroom GP');
    await expect(result).toHaveText('Result: Turbo Treads: Bedroom GP');
    await expect(promptBubble).toContainText('toy cars in a bedroom floor setting');
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/bedroom-racer.webm');
    await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute('src', './showcase/bedroom-racer.mp4');
    await expect(video).toHaveAttribute('poster', './showcase/bedroom-racer-poster.jpg');

    // Switching via tab click: jump directly to Space Mystery FPS (index 2)
    const mysteryTab = showcase.locator('#tab-spaceport-mystery');
    await mysteryTab.click();

    await expect(mysteryTab).toHaveClass(/is-active/);
    await expect(badge).toHaveText('Space Mystery FPS');
    await expect(title).toHaveText('Murder at Dock 7');
    await expect(result).toHaveText('Result: Murder at Dock 7');
    await expect(promptBubble).toContainText('murder in a space port');
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/spaceport-mystery.webm');
    await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute('src', './showcase/spaceport-mystery.mp4');
    await expect(video).toHaveAttribute('poster', './showcase/spaceport-mystery-poster.jpg');

    // Switching via dot click: jump to Ancient Greece RTS (index 4)
    const dots = showcase.locator('.carousel-dot');
    await expect(dots).toHaveCount(5);
    await dots.nth(4).click();

    await expect(dots.nth(4)).toHaveClass(/is-active/);
    await expect(badge).toHaveText('Ancient Greece RTS');
    await expect(result).toHaveText('Result: Olympus Ascendant');
    await expect(video.locator('source[type="video/webm"]')).toHaveAttribute('src', './showcase/ancient-greece-rts.webm');

    // Previous button goes back to Medieval RPG (index 3)
    const prevBtn = showcase.locator('#showcase-prev');
    await prevBtn.click();
    await expect(badge).toHaveText('Medieval RPG');

    // Copy Prompt button copies prompt and gives visual feedback
    const copyBtn = showcase.locator('#copy-prompt-btn');
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    await expect(copyBtn).toHaveClass(/is-copied/);
    await expect(copyBtn.locator('.copy-text')).toHaveText('Copied!');

    // Invariant Rule 2.3 check across all 5 showcases: none use leading slash
    for (let i = 0; i < 5; i++) {
      await dots.nth(i).click();
      const webmSrc = await video.locator('source[type="video/webm"]').getAttribute('src');
      const mp4Src = await video.locator('source[type="video/mp4"]').getAttribute('src');
      const posterSrc = await video.getAttribute('poster');

      expect(webmSrc?.startsWith('./showcase/')).toBeTruthy();
      expect(webmSrc?.startsWith('/showcase/')).toBeFalsy();

      expect(mp4Src?.startsWith('./showcase/')).toBeTruthy();
      expect(mp4Src?.startsWith('/showcase/')).toBeFalsy();

      expect(posterSrc?.startsWith('./showcase/')).toBeTruthy();
      expect(posterSrc?.startsWith('/showcase/')).toBeFalsy();
    }
  });

  test('Download section offers 96WorldsLauncher for Windows, macOS, Linux', async ({ page }) => {
    await page.goto('./');
    const dlSection = page.locator('#download');
    await expect(dlSection).toBeVisible();

    // Windows card
    const winDl = dlSection.locator('a[download="96WorldsLauncher-win64.exe"]');
    await expect(winDl).toBeVisible();
    await expect(winDl.locator('.os-name')).toHaveText('Windows');

    // macOS card
    const macDl = dlSection.locator('a[download="96WorldsLauncher-macOS.dmg"]');
    await expect(macDl).toBeVisible();
    await expect(macDl.locator('.os-name')).toHaveText('macOS');

    // Linux card
    const linuxDl = dlSection.locator('a[download="96WorldsLauncher-x86_64.AppImage"]');
    await expect(linuxDl).toBeVisible();
    await expect(linuxDl.locator('.os-name')).toHaveText('Linux');
  });

  test('Discord community links display "Coming soon" state', async ({ page }) => {
    await page.goto('./');
    const navDiscord = page.locator('.discord-link.is-soon');
    await expect(navDiscord).toBeVisible();
    await expect(navDiscord.locator('.soon-ribbon')).toContainText(/Coming soon/i);

    const communityCard = page.locator('.community-card.is-soon');
    await expect(communityCard).toBeVisible();
    await expect(communityCard.locator('.soon-banner')).toContainText(/Coming soon/i);
  });

  test('Language selector switches between English, Brazilian Portuguese and Japanese', async ({ page }) => {
    await page.goto('./');
    const langSelect = page.locator('#lang-select');
    await expect(langSelect).toBeVisible();

    // Switch to Japanese
    await langSelect.selectOption('ja');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page).toHaveTitle(/96worlds\.gg — 世界を創る。ルールを書く。仲間を呼ぼう！/i);
    await expect(page.locator('.hero-title')).toContainText('世界を創る。');
    await expect(page.locator('#cta-get-started')).toHaveText('今すぐ始める');

    // Switch to Brazilian Portuguese
    await langSelect.selectOption('pt-BR');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page).toHaveTitle(/96worlds\.gg — Crie um mundo. Escreva as regras. Traga seus amigos!/i);
    await expect(page.locator('.hero-title')).toContainText('Crie um mundo.');
    await expect(page.locator('#cta-get-started')).toHaveText('Comece agora');

    // Switch back to English
    await langSelect.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.hero-title')).toContainText('Create a world.');
    await expect(page.locator('#cta-get-started')).toHaveText('Get Started Now');
  });

  test('Defaults to system theme and toggles user override', async ({ page }) => {
    // 1. Without click, html has no data-theme override (defaults strictly to system)
    await page.goto('./');
    const htmlEl = page.locator('html');
    await expect(htmlEl).not.toHaveAttribute('data-theme', /.+/);

    // 2. Emulating dark mode applies dark styling by default
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('.theme-to-light')).toBeVisible();

    // 3. Triggering theme toggle adds explicit user override
    const themeBtn = page.locator('#theme-toggle');
    await themeBtn.click();
    await expect(htmlEl).toHaveAttribute('data-theme', 'light');

    // 4. Triggering again reverts back to system default (removes data-theme)
    await themeBtn.click();
    await expect(htmlEl).not.toHaveAttribute('data-theme', /.+/);
  });

  test('Web Studio page is linked and provides Sign-In, Admin Gifting, Generator, and Play-in-Browser Touch Controller', async ({ page }) => {
    // Mock backend API calls cleanly so tests are deterministic and fast
    await page.route('**/health', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', active_realms: 2 }) }),
    );
    await page.route('**/api/worlds', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          runtime: 'workerd',
          worlds: [
            {
              world_id: 'wld_demo1',
              room_code: 'W96-1001',
              title: 'Sky Citadel Arena',
              cartridge_id: 'template-action-rpg',
              active_players: 2,
              max_players: 8,
              runtime: 'workerd',
            },
          ],
        }),
      }),
    );
    await page.route('**/api/auth/config', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ google_client_id: null, oauth_configured: false, mock_auth_enabled: true }),
      }),
    );
    await page.route('**/api/auth/google', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'test_admin_jwt',
          user: { id: 'usr_admin', email: 'admin@96worlds.gg', name: 'Admin', credits_remaining: 250, is_admin: true },
        }),
      }),
    );
    await page.route('**/api/admin/users', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ users: [{ key: 'usr_admin', credits_remaining: 250 }] }),
      }),
    );
    await page.route('**/api/admin/credits/gift', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, new_balance: 300 }),
      }),
    );
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'usr_admin', email: 'admin@96worlds.gg', name: 'Admin', credits_remaining: 300, is_admin: true }),
      }),
    );

    await page.goto('./');
    const studioLink = page.locator('#nav-studio');
    await expect(studioLink).toBeVisible();
    await expect(studioLink).toHaveAttribute('href', './studio.html');

    await page.goto('./studio.html');
    await expect(page).toHaveTitle(/Web Studio — 96worlds\.gg/i);
    await expect(page.getByRole('heading', { name: 'Web Studio', exact: true })).toBeVisible();
    await expect(page.locator('#world-gen-form')).toBeVisible();
    await expect(page.locator('#gen-cartridge')).toHaveCount(0);
    await expect(page.locator('#google-signin-wrap')).toBeVisible();

    // Sign in as admin creator and verify Admin Credit Gifting console appears
    await page.locator('#auth-email-input').fill('admin@96worlds.gg');
    await page.locator('#btn-creator-signin').click();
    await expect(page.locator('#auth-admin-badge')).toBeVisible();
    await expect(page.locator('#admin-console-panel')).toBeVisible();
    await expect(page.locator('#studio-credits-badge')).toContainText('250');

    // Gift credits
    await page.locator('#btn-admin-gift').click();
    await expect(page.locator('#admin-gift-feedback')).toContainText('Granted 50 credits');

    // Play in Browser + Touch Controller toggle
    const playBtn = page.locator('[data-play-index="0"]');
    await expect(playBtn).toBeVisible();
    await playBtn.click();
    await expect(page.locator('#player-stage-section')).toBeVisible();
    await expect(page.locator('#player-world-title')).toHaveText('Sky Citadel Arena');

    const touchToggle = page.locator('#btn-toggle-touch');
    await expect(touchToggle).toBeVisible();
    if ((await touchToggle.getAttribute('aria-pressed')) !== 'true') {
      await touchToggle.click();
    }
    await expect(page.locator('#touch-controller-overlay')).toBeVisible();
    await expect(page.locator('#virtual-stick')).toBeVisible();
    await expect(page.locator('[data-touch-action="ATTACK"]')).toBeVisible();
    await expect(page.locator('[data-touch-action="JUMP"]')).toBeVisible();
  });

  test('Two mobile touch clients join via shared room link and sync movement and actions live over WebSocket', async ({ browser }) => {
    const relay = await startLocalWsRoomRelay();
    const wsUrl = `ws://127.0.0.1:${relay.port}/ws/worlds/W96-1001`;

    const contextA = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const contextB = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });

    const mockBackend = async (ctx: typeof contextA) => {
      await ctx.route('**/health', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', active_realms: 1 }) }),
      );
      await ctx.route('**/api/auth/config', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            google_client_id: '658050940120-testclient.apps.googleusercontent.com',
            oauth_configured: true,
            mock_auth_enabled: false,
          }),
        }),
      );
      await ctx.route('**/api/worlds', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            runtime: 'cloud-run-ws',
            worlds: [
              {
                world_id: 'wld_sky_citadel',
                room_code: 'W96-1001',
                title: 'Sky Citadel Arena',
                cartridge_id: 'sky-citadel-v1',
                ws_url: wsUrl,
                active_players: 0,
                max_players: 8,
                runtime: 'cloud-run-ws',
                theme: {
                  sky_top_hex: '#0f172a',
                  sky_bottom_hex: '#1e3a8a',
                  grid_tint_hex: '#38bdf8',
                },
              },
            ],
          }),
        }),
      );
      await ctx.route('**/api/rooms/W96-1001', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            room_code: 'W96-1001',
            title: 'Sky Citadel Arena',
            ws_url: wsUrl,
            active_players: 1,
            max_players: 8,
            theme: {
              sky_top_hex: '#0f172a',
              sky_bottom_hex: '#1e3a8a',
              grid_tint_hex: '#38bdf8',
            },
          }),
        }),
      );
    };

    try {
      await mockBackend(contextA);
      await mockBackend(contextB);

      const phoneA = await contextA.newPage();
      const phoneB = await contextB.newPage();

      // Phone A opens Studio, sets a player name, and launches the room
      await phoneA.goto('./studio.html');
      await phoneA.locator('#player-name-input').fill('AlexPhone');
      await phoneA.locator('[data-play-index="0"]').click();

      await expect(phoneA.locator('#player-stage-section')).toBeVisible();
      await expect(phoneA.locator('#player-stage-canvas')).toBeVisible();
      await expect(phoneA.locator('#touch-controller-overlay')).toBeVisible();
      await expect(phoneA.locator('#studio-stage-media')).toHaveAttribute('data-ws-connected', 'true');
      await expect(phoneA.locator('#player-count-badge')).toHaveText('1/8 online');

      // Phone A clicks Share Room Link and obtains the exact ?room=W96-1001 invite URL
      await phoneA.locator('#btn-share-room').click();
      const shareUrl = await phoneA.locator('#player-share-url').inputValue();
      expect(shareUrl).toContain('room=W96-1001');

      // Phone B opens the shared link directly (no sign-in required!)
      await phoneB.goto(shareUrl);
      await expect(phoneB.locator('#player-stage-section')).toBeVisible();
      await expect(phoneB.locator('#player-world-title')).toHaveText('Sky Citadel Arena');
      await expect(phoneB.locator('#touch-controller-overlay')).toBeVisible();
      await expect(phoneB.locator('#studio-stage-media')).toHaveAttribute('data-ws-connected', 'true');

      // Both phones immediately see 2/8 online and each other in the live roster
      await expect(phoneA.locator('#player-count-badge')).toHaveText('2/8 online');
      await expect(phoneB.locator('#player-count-badge')).toHaveText('2/8 online');
      await expect(phoneA.locator('#player-roster .studio-roster-chip')).toHaveCount(2);
      await expect(phoneB.locator('#player-roster')).toContainText('AlexPhone');

      // Phone B drags the virtual thumbstick to move and taps JUMP on touch controls
      await phoneB.locator('#virtual-stick').scrollIntoViewIfNeeded();
      const stickBox = await phoneB.locator('#virtual-stick').boundingBox();
      expect(stickBox).not.toBeNull();
      const cx = stickBox!.x + stickBox!.width / 2;
      const cy = stickBox!.y + stickBox!.height / 2;

      await phoneB.mouse.move(cx, cy);
      await phoneB.mouse.down();
      await phoneB.mouse.move(cx + 34, cy - 18, { steps: 6 });
      await phoneB.waitForTimeout(320);
      await phoneB.mouse.up();
      await phoneB.locator('[data-touch-action="JUMP"]').dispatchEvent('pointerdown', { pointerId: 2 });
      await phoneB.locator('[data-touch-action="JUMP"]').dispatchEvent('pointerup', { pointerId: 2 });

      // Phone A receives Phone B's live moved position and JUMP action over WebSocket
      await expect
        .poll(
          async () => {
            const raw = await phoneA.locator('#studio-stage-media').getAttribute('data-remote-players');
            if (!raw) return { moved: false, action: '' };
            const list = JSON.parse(raw) as Array<{ pos: [number, number, number]; last_action?: string }>;
            if (list.length !== 1) return { moved: false, action: '' };
            const dist = Math.hypot(list[0].pos[0], list[0].pos[2]);
            return { moved: dist > 0.3, action: list[0].last_action || '' };
          },
          { timeout: 5000 },
        )
        .toEqual({ moved: true, action: 'JUMP' });

      // Phone A taps ATTACK and Phone B receives it live
      await phoneA.locator('[data-touch-action="ATTACK"]').dispatchEvent('pointerdown', { pointerId: 3 });
      await phoneA.locator('[data-touch-action="ATTACK"]').dispatchEvent('pointerup', { pointerId: 3 });

      await expect
        .poll(
          async () => {
            const raw = await phoneB.locator('#studio-stage-media').getAttribute('data-remote-players');
            if (!raw) return '';
            const list = JSON.parse(raw) as Array<{ last_action?: string }>;
            return list[0]?.last_action || '';
          },
          { timeout: 5000 },
        )
        .toBe('ATTACK');

      // Zero horizontal overflow on both active mobile phone screens
      for (const p of [phoneA, phoneB]) {
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        expect(overflow).toBeFalsy();
      }

      // Phone B disconnects -> Phone A returns to 1/8 online cleanly
      await phoneB.close();
      await expect(phoneA.locator('#player-count-badge')).toHaveText('1/8 online');
    } finally {
      await contextA.close();
      await contextB.close();
      await relay.close();
    }
  });

  test('Mobile viewports have zero horizontal overflow across showcase and page flow', async ({ page }) => {
    for (const width of [320, 375, 390, 414]) {
      await page.setViewportSize({ width, height: 844 });
      for (const target of ['./', './studio.html']) {
        await page.goto(target);

        const overflow = await page.evaluate(() => {
          const docW = document.documentElement.clientWidth;
          const scrollW = document.documentElement.scrollWidth;
          const bodyScrollW = document.body.scrollWidth;
          return {
            docW,
            scrollW,
            bodyScrollW,
            hasHorizontalScroll: scrollW > docW || bodyScrollW > docW,
          };
        });

        expect(overflow.hasHorizontalScroll, `Horizontal overflow on ${target} at ${width}px: scrollWidth=${overflow.scrollW}, clientWidth=${overflow.docW}`).toBeFalsy();
      }
    }
  });
});
