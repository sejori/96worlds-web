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

test.describe('Lemony Land (檸地) App Suite', () => {
  test('Homepage carries Lemony Land branding, 檸地 icon, join code input, truncated demo prompt, and guide link', async ({ page }) => {
    await page.goto('./');
    await expect(page).toHaveTitle(/Lemony Land/i);
    await expect(page.locator('.site-header .wordmark')).toHaveText('lemony land');
    await expect(page.locator('.site-header .hanko')).toContainText('檸地');
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', './favicon.svg');

    // Truncated demo prompt placeholder
    const promptInput = page.locator('#home-prompt-input');
    const placeholder = await promptInput.getAttribute('placeholder');
    expect(placeholder).toContain('Procedurally generated cubic voxel world');
    expect(placeholder?.endsWith('...')).toBeTruthy();

    // Logged-out CTA reads "Login to create a room" and opens menu login popover
    const createBtn = page.locator('#btn-home-create');
    await expect(createBtn).toHaveText('Login to create a room');
    await createBtn.click();
    await expect(page.locator('#account-menu-popover')).toBeVisible();
    await page.locator('#btn-close-account-menu').click();
    await expect(page.locator('#account-menu-popover')).toBeHidden();

    // Link underneath prompt navigates to Guide page
    const learnLink = page.locator('#link-learn-build');
    await expect(learnLink).toContainText('Learn how to build your own world');
    await learnLink.click();
    await expect(page).toHaveURL(/guide\.html/);
    await expect(page.locator('h1')).toContainText('Learn how to build your own world');

    // Join room code input on homepage takes user straight to Web Player
    await page.goto('./');
    await page.locator('#home-room-code').fill('pub-voxel');
    await page.locator('#btn-home-join').click();
    await expect(page).toHaveURL(/play\.html\?room=PUB-VOXEL/);
    await expect(page.locator('#player-stage-section')).toBeVisible();
  });

  test('Menu-based auth login & admin credit gifting work from header popover', async ({ page }) => {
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
          user: { id: 'usr_admin', email: 'admin@lemonyland.gg', name: 'Admin', credits_remaining: 250, is_admin: true },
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
        body: JSON.stringify({ id: 'usr_admin', email: 'admin@lemonyland.gg', name: 'Admin', credits_remaining: 300, is_admin: true }),
      }),
    );

    await page.goto('./');
    await expect(page.locator('#btn-home-create')).toHaveText('Login to create a room');
    await page.locator('#btn-account-menu').click();
    await expect(page.locator('#account-menu-popover')).toBeVisible();

    await page.locator('#auth-email-input').fill('admin@lemonyland.gg');
    await page.locator('#btn-creator-signin').click();

    await expect(page.locator('#auth-admin-badge')).toBeVisible();
    await expect(page.locator('#admin-console-panel')).toBeVisible();
    await expect(page.locator('#studio-credits-badge')).toContainText('250');
    await expect(page.locator('#btn-home-create')).toHaveText('Create a room');

    await page.locator('#btn-admin-gift').click();
    await expect(page.locator('#admin-gift-feedback')).toContainText('Granted 50 credits');
  });

  test('Showcase page lists public rooms with videos, prompts, room codes, and direct Join Room links', async ({ page }) => {
    await page.route('**/api/worlds', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ worlds: [] }) }),
    );
    await page.goto('./showcase.html');
    await expect(page).toHaveTitle(/Public Showcase — Lemony Land/i);

    const cards = page.locator('.showcase-room-card');
    await expect(cards).toHaveCount(5);

    const expectedCodes = ['PUB-VOXEL', 'PUB-RACE', 'PUB-DOCK7', 'PUB-HEARTH', 'PUB-OLYM'];
    for (let i = 0; i < expectedCodes.length; i++) {
      const card = cards.nth(i);
      await expect(card).toHaveAttribute('data-room-code', expectedCodes[i]);
      const mp4Src = await card.locator('source[type="video/mp4"]').getAttribute('src');
      expect(mp4Src?.startsWith('./showcase/')).toBeTruthy();
      await expect(card.locator('.showcase-card-prompt')).not.toBeEmpty();
    }

    await cards.nth(1).getByRole('link', { name: 'Join Room' }).click();
    await expect(page).toHaveURL(/play\.html\?room=PUB-RACE/);
    await expect(page.locator('#player-world-title')).toHaveText('Turbo Treads: Bedroom GP');
  });

  test('My Worlds page generates preview video, rotates room codes, and saves follow-up prompts', async ({ page }) => {
    let roomCode = 'LMN-1001';
    const followUps: Array<{ id: string; prompt: string; created_at: string; status: string }> = [];

    await page.route('**/api/auth/config', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google_client_id: null, oauth_configured: false }) }),
    );
    await page.route('**/api/auth/google', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'owner_jwt',
          user: { id: 'usr_owner', email: 'owner@lemonyland.gg', name: 'Owner', credits_remaining: 50, is_admin: false },
        }),
      }),
    );
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'usr_owner', email: 'owner@lemonyland.gg', name: 'Owner', credits_remaining: 47, is_admin: false }),
      }),
    );
    await page.route('**/api/my/worlds', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          worlds: [
            {
              world_id: 'bld_test01',
              room_code: roomCode,
              title: 'Citrus Sky Citadel',
              prompt: 'Floating citrus islands with rope bridges and wind shrines',
              status: 'COMPLETED',
              video_status: 'READY',
              video_url: './showcase/voxel-night-defense.mp4',
              poster_url: './showcase/voxel-night-defense-poster.jpg',
              follow_up_prompts: followUps,
            },
          ],
          count: 1,
        }),
      }),
    );
    await page.route('**/api/builds', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          build_id: 'bld_test01',
          preview_room_code: roomCode,
          status: 'COMPLETED',
          video_status: 'READY',
          downloads: {
            video_url: './showcase/voxel-night-defense.mp4',
            poster_url: './showcase/voxel-night-defense-poster.jpg',
          },
          config_bundle: {
            zone_title: 'Citrus Sky Citadel',
            estimated_cost_usd: 0.42,
            total_tokens_used: 12000,
            total_agent_turns: 14,
          },
        }),
      }),
    );
    await page.route('**/api/worlds/bld_test01/rotate-code', (route) => {
      roomCode = 'LMN-9999';
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ world_id: 'bld_test01', old_room_code: 'LMN-1001', room_code: roomCode }),
      });
    });
    await page.route('**/api/worlds/bld_test01/follow-up', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}') as { prompt?: string };
      const entry = {
        id: 'fup_1',
        prompt: body.prompt || '',
        created_at: new Date().toISOString(),
        status: 'QUEUED_FOR_ITERATION',
      };
      followUps.push(entry);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, world_id: 'bld_test01', entry, follow_up_prompts: followUps }),
      });
    });

    await page.goto('./worlds.html');
    await expect(page.locator('#btn-generate-world')).toHaveText('Login to create a room');

    // Sign in through menu
    await page.locator('#btn-account-menu').click();
    await page.locator('#auth-email-input').fill('owner@lemonyland.gg');
    await page.locator('#btn-creator-signin').click();
    await page.locator('#btn-close-account-menu').click();

    await expect(page.locator('#btn-generate-world')).toContainText('Create a room');
    await page.locator('#gen-prompt').fill('Floating citrus islands with rope bridges and wind shrines');
    await page.locator('#btn-generate-world').click();

    // Immediate generated preview video rendered before entering room
    await expect(page.locator('#generated-preview-card')).toBeVisible();
    await expect(page.locator('#generated-preview-card video')).toBeVisible();

    // Rotate room code
    const card = page.locator('.world-manage-card[data-world-id="bld_test01"]');
    await expect(card.locator('[data-world-room-code]')).toHaveText('LMN-1001');
    await card.locator('[data-rotate-world]').click();
    await expect(card.locator('[data-world-room-code]')).toHaveText('LMN-9999');

    // Queue follow-up prompt
    await card.locator('.world-followup-form input').fill('Add glowing lantern towers at sunset');
    await card.locator('.world-followup-form button[type="submit"]').click();
    await expect(card.locator('.world-followup-list')).toContainText('Add glowing lantern towers at sunset');
    await expect(card.locator('.world-followup-list')).toContainText('QUEUED_FOR_ITERATION');
  });

  test('Desktop player auto-selects Mouse & Keyboard mode with touch overlay hidden', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false });
    const page = await context.newPage();
    try {
      await page.goto('./play.html?room=PUB-VOXEL');
      await expect(page.locator('#player-stage-section')).toBeVisible();
      await expect(page.locator('#studio-stage-media')).toHaveAttribute('data-input-mode', 'mouse-keyboard');
      await expect(page.locator('#touch-controller-overlay')).toBeHidden();
      await expect(page.locator('#player-input-mode-pill')).toContainText('Mouse & Keyboard');

      await page.locator('#player-stage-canvas').click();
      await expect(page.locator('#touch-readout')).toContainText('ATTACK');
    } finally {
      await context.close();
    }
  });

  test('Two mobile touch clients join via shared room link and sync movement and actions live over WebSocket', async ({ browser }) => {
    const relay = await startLocalWsRoomRelay();
    const wsUrl = `ws://127.0.0.1:${relay.port}/ws/worlds/W96-1001`;

    const contextA = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const contextB = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });

    const mockBackend = async (ctx: typeof contextA) => {
      await ctx.route('**/api/auth/config', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google_client_id: null, oauth_configured: false }) }),
      );
      await ctx.route('**/api/rooms/W96-1001', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            found: true,
            room_code: 'W96-1001',
            title: 'Sky Citadel Arena',
            ws_url: wsUrl,
            active_players: 0,
            max_players: 8,
            theme: { sky_top_hex: '#0f172a', sky_bottom_hex: '#1e3a8a', grid_tint_hex: '#38bdf8' },
          }),
        }),
      );
    };

    try {
      await mockBackend(contextA);
      await mockBackend(contextB);

      const phoneA = await contextA.newPage();
      const phoneB = await contextB.newPage();

      await phoneA.goto('./play.html?room=W96-1001');
      await expect(phoneA.locator('#studio-stage-media')).toHaveAttribute('data-input-mode', 'touch');
      await expect(phoneA.locator('#touch-controller-overlay')).toBeVisible();
      await expect(phoneA.locator('#studio-stage-media')).toHaveAttribute('data-ws-connected', 'true');
      await expect(phoneA.locator('#player-count-badge')).toHaveText('1/8 online');

      await phoneA.locator('#btn-share-room').click();
      const shareUrl = await phoneA.locator('#player-share-url').inputValue();
      expect(shareUrl).toContain('room=W96-1001');

      // Phone B opens the shared link directly (no sign-in required!)
      await phoneB.goto(shareUrl);
      await expect(phoneB.locator('#player-world-title')).toHaveText('Sky Citadel Arena');
      await expect(phoneB.locator('#touch-controller-overlay')).toBeVisible();
      await expect(phoneB.locator('#studio-stage-media')).toHaveAttribute('data-ws-connected', 'true');

      await expect(phoneA.locator('#player-count-badge')).toHaveText('2/8 online');
      await expect(phoneB.locator('#player-count-badge')).toHaveText('2/8 online');
      await expect(phoneA.locator('#player-roster .studio-roster-chip')).toHaveCount(2);

      // Phone B drags thumbstick & taps JUMP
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

      await expect
        .poll(
          async () => {
            const raw = await phoneA.locator('#studio-stage-media').getAttribute('data-remote-players');
            if (!raw) return { moved: false, action: '' };
            const list = JSON.parse(raw) as Array<{ pos: [number, number, number]; last_action?: string }>;
            if (list.length !== 1) return { moved: false, action: '' };
            return { moved: Math.hypot(list[0].pos[0], list[0].pos[2]) > 0.3, action: list[0].last_action || '' };
          },
          { timeout: 5000 },
        )
        .toEqual({ moved: true, action: 'JUMP' });

      // Phone A taps ATTACK -> Phone B receives ATTACK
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

      await phoneB.close();
      await expect(phoneA.locator('#player-count-badge')).toHaveText('1/8 online');
    } finally {
      await contextA.close();
      await contextB.close();
      await relay.close();
    }
  });

  test('Defaults to system theme and toggles user override', async ({ page }) => {
    await page.goto('./');
    const htmlEl = page.locator('html');
    await expect(htmlEl).not.toHaveAttribute('data-theme', /.+/);

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('.theme-to-light')).toBeVisible();

    await page.locator('#theme-toggle').click();
    await expect(htmlEl).toHaveAttribute('data-theme', 'light');

    await page.locator('#theme-toggle').click();
    await expect(htmlEl).not.toHaveAttribute('data-theme', /.+/);
  });

  test('Mobile viewports have zero horizontal overflow across all Lemony Land pages', async ({ page }) => {
    const pages = ['./', './showcase.html', './worlds.html', './guide.html', './play.html?room=PUB-VOXEL'];
    for (const width of [320, 375, 390, 414]) {
      await page.setViewportSize({ width, height: 844 });
      for (const target of pages) {
        await page.goto(target);
        const overflow = await page.evaluate(() => ({
          docW: document.documentElement.clientWidth,
          scrollW: document.documentElement.scrollWidth,
          bodyScrollW: document.body.scrollWidth,
          hasOverflow:
            document.documentElement.scrollWidth > document.documentElement.clientWidth ||
            document.body.scrollWidth > document.documentElement.clientWidth,
        }));
        expect(
          overflow.hasOverflow,
          `Horizontal overflow on ${target} at ${width}px: scrollWidth=${overflow.scrollW}, clientWidth=${overflow.docW}`,
        ).toBeFalsy();
      }
    }
  });

  test('Desktop and mobile viewports have zero overlapping sections, zero header spill, and crisp single-line hero/badges', async ({ page }) => {
    await page.route('**/api/auth/config', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google_client_id: null }) }),
    );
    await page.route('**/api/worlds', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ worlds: [] }) }),
    );

    const viewports = [
      { width: 1440, height: 900 },
      { width: 834, height: 1112 },
      { width: 390, height: 844 },
    ];
    const pages = ['./', './showcase.html', './worlds.html', './guide.html', './play.html?room=PUB-VOXEL'];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const target of pages) {
        await page.goto(target);
        const issues = await page.evaluate(() => {
          const found: string[] = [];
          const docW = document.documentElement.clientWidth;
          const isVisible = (el: Element) => {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0.5 && r.height > 0.5;
          };
          const overlaps = (a: DOMRect, b: DOMRect, pad = 2) =>
            !(a.right <= b.left + pad || b.right <= a.left + pad || a.bottom <= b.top + pad || b.bottom <= a.top + pad);

          const header = document.querySelector('header.site-header');
          if (header && isVisible(header)) {
            const hr = header.getBoundingClientRect();
            const nav = header.querySelector('.app-nav');
            if (nav && isVisible(nav)) {
              const nr = nav.getBoundingClientRect();
              if (nr.bottom > hr.bottom + 2) found.push(`header nav spilled below header (${nr.bottom} > ${hr.bottom})`);
            }
            const firstContent = document.querySelector('main h1, main .eyebrow');
            if (firstContent && isVisible(firstContent)) {
              const fr = firstContent.getBoundingClientRect();
              if (fr.top < hr.bottom - 1) found.push(`header overlaps main content (${hr.bottom} > ${fr.top})`);
            }
          }

          const emblem = document.querySelector('.hero-lemniscate-float, .hero-emblem-card');
          const heroTitle = document.querySelector('.app-hero-title');
          if (emblem && heroTitle && isVisible(emblem) && isVisible(heroTitle)) {
            if (overlaps(emblem.getBoundingClientRect(), heroTitle.getBoundingClientRect(), 2)) {
              found.push('hero emblem card overlaps hero title');
            }
          }

          if (docW >= 768) {
            document.querySelectorAll('.app-hero-title .hero-line').forEach((line) => {
              if (isVisible(line) && line.getClientRects().length > 1) {
                found.push(`hero line wrapped: ${line.textContent?.trim()}`);
              }
            });
          }

          document.querySelectorAll('.studio-badge, .studio-room-code, .room-pill-link').forEach((el) => {
            if (isVisible(el) && el.getBoundingClientRect().height > 36) {
              found.push(`badge wrapped or stretched: ${el.textContent?.trim()}`);
            }
          });

          const grids = document.querySelectorAll(
            '.home-app-grid, .home-featured-grid, .showcase-cards-grid, .my-worlds-grid, .guide-grid, .guide-two-col',
          );
          grids.forEach((grid) => {
            const kids = Array.from(grid.children).filter(isVisible);
            for (let i = 0; i < kids.length; i++) {
              for (let j = i + 1; j < kids.length; j++) {
                if (overlaps(kids[i].getBoundingClientRect(), kids[j].getBoundingClientRect(), 1)) {
                  found.push(`grid overlap in .${grid.className}`);
                }
              }
            }
          });

          return found;
        });

        expect(issues, `Layout issues on ${target} at ${vp.width}px: ${issues.join('; ')}`).toEqual([]);
      }
    }
  });

  test('Zest prompt chips populate homepage composer and Play Preview activates showcase video', async ({ page }) => {
    await page.goto('./');
    await page.locator('.zest-chip').first().click();
    const val = await page.locator('#home-prompt-input').inputValue();
    expect(val.length).toBeGreaterThan(20);

    await page.route('**/api/worlds', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ worlds: [] }) }),
    );
    await page.goto('./showcase.html');
    const firstCard = page.locator('.showcase-room-card').first();
    const playTrigger = firstCard.locator('[data-play-video]');
    await expect(playTrigger).toBeVisible();
    await playTrigger.click();
    await expect(firstCard.locator('video')).toHaveAttribute('controls', '');
  });
});
