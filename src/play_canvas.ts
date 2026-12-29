/**
 * 96worlds Interactive Browser Multiplayer Touch Client (Canvas 2.5D/3D-projected)
 *
 * - Runs at 60 FPS on phones (iOS Safari / Android Chrome) and desktop browsers with zero external deps.
 * - Connects live over WebSocket (`/ws/worlds/<ROOM_CODE>`) speaking the shared 96worlds / workerd protocol.
 * - Renders the world's bespoke sky/grid palette, seeded landmarks, local player controlled by
 *   virtual thumbstick or WASD + JUMP/ATTACK/USE actions, and all remote players in the room live.
 */

export interface WorldTheme {
  sky_top_hex?: string;
  sky_bottom_hex?: string;
  grid_tint_hex?: string;
  boss_name?: string;
  zone_title?: string;
}

export interface PlayableWorldConfig {
  roomCode: string;
  title: string;
  wsUrl: string;
  playerName: string;
  theme?: WorldTheme;
  onStatusChange?: (info: {
    connected: boolean;
    roomCode: string;
    peerId: string;
    activePlayers: number;
    maxPlayers: number;
    players: Array<{ peer_id: string; name: string; color: string; pos: [number, number, number]; last_action?: string }>;
    localPos: [number, number, number];
    lastAction: string;
    rotatedTo?: string;
  }) => void;
}

interface EntityState {
  peer_id: string;
  name: string;
  color: string;
  pos: [number, number, number];
  targetPos: [number, number, number];
  rot_y: number;
  jumpY: number;
  jumpVy: number;
  actionFlash: number;
  lastAction: string;
}

interface Landmark {
  x: number;
  z: number;
  radius: number;
  height: number;
  kind: 'pillar' | 'shrine' | 'arch' | 'beacon';
  color: string;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class InteractiveBrowserClient {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private config: PlayableWorldConfig;
  private ws: WebSocket | null = null;
  private rafId: number | null = null;
  private destroyed = false;
  private connected = false;
  private reconnectTimer: number | null = null;

  private peerId = `local_${Math.random().toString(36).slice(2, 8)}`;
  private maxPlayers = 8;
  private localPlayer: EntityState;
  private remotePlayers: Map<string, EntityState> = new Map();
  private landmarks: Landmark[] = [];

  private stickInput = { x: 0, y: 0 };
  private keysDown: Set<string> = new Set();
  private lastTickMs = 0;
  private lastNetSendMs = 0;
  private lastSentPos: [number, number, number] = [0, 0, 0];
  private paused = false;
  private rotatedTo?: string;

  constructor(canvas: HTMLCanvasElement, config: PlayableWorldConfig) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable');
    }
    this.ctx = ctx;
    this.config = config;

    this.localPlayer = {
      peer_id: this.peerId,
      name: config.playerName || 'Player',
      color: '#38bdf8',
      pos: [0, 0, 0],
      targetPos: [0, 0, 0],
      rot_y: 0,
      jumpY: 0,
      jumpVy: 0,
      actionFlash: 0,
      lastAction: 'idle',
    };

    this.landmarks = this.buildLandmarks(`${config.roomCode}:${config.title}`);
    this.connectWebSocket();
    this.lastTickMs = performance.now();
    this.loop(this.lastTickMs);
    this.emitStatus();
  }

  private buildLandmarks(seedStr: string): Landmark[] {
    const rng = mulberry32(hashSeed(seedStr));
    const accent = this.config.theme?.grid_tint_hex || '#38bdf8';
    const items: Landmark[] = [
      { x: 0, z: -10, radius: 2.2, height: 4.8, kind: 'beacon', color: '#f59e0b' },
    ];
    const kinds: Landmark['kind'][] = ['pillar', 'shrine', 'arch'];
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const dist = 12 + rng() * 34;
      items.push({
        x: Math.cos(angle) * dist,
        z: Math.sin(angle) * dist,
        radius: 1.1 + rng() * 1.3,
        height: 2.4 + rng() * 3.8,
        kind: kinds[i % kinds.length],
        color: i % 3 === 0 ? accent : '#64748b',
      });
    }
    return items;
  }

  private connectWebSocket(): void {
    if (this.destroyed || !this.config.wsUrl) return;
    try {
      const sep = this.config.wsUrl.includes('?') ? '&' : '?';
      const url = `${this.config.wsUrl}${sep}player_id=${encodeURIComponent(this.peerId)}&name=${encodeURIComponent(this.localPlayer.name)}`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.connected = true;
        this.emitStatus();
      });

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          this.handleWsMessage(msg);
        } catch {
          // ignore malformed frames
        }
      });

      ws.addEventListener('close', () => {
        this.connected = false;
        this.emitStatus();
        if (!this.destroyed) {
          this.reconnectTimer = window.setTimeout(() => this.connectWebSocket(), 2500);
        }
      });

      ws.addEventListener('error', () => {
        this.connected = false;
        this.emitStatus();
      });
    } catch {
      this.connected = false;
      this.emitStatus();
    }
  }

  private handleWsMessage(msg: Record<string, unknown>): void {
    const t = String(msg.t || '');
    if (t === 'welcome') {
      if (typeof msg.peer_id === 'string' && msg.peer_id) {
        this.peerId = msg.peer_id;
        this.localPlayer.peer_id = msg.peer_id;
      }
      if (typeof msg.max_players === 'number') {
        this.maxPlayers = msg.max_players;
      }
      const players = Array.isArray(msg.players) ? (msg.players as Array<Record<string, unknown>>) : [];
      this.remotePlayers.clear();
      for (const p of players) {
        const pid = String(p.peer_id || '');
        if (!pid) continue;
        const posArr = Array.isArray(p.pos) ? (p.pos as number[]) : [0, 0, 0];
        const pos: [number, number, number] = [Number(posArr[0] || 0), Number(posArr[1] || 0), Number(posArr[2] || 0)];
        if (pid === this.peerId) {
          this.localPlayer.color = String(p.color || this.localPlayer.color);
          this.localPlayer.pos = [...pos];
          this.localPlayer.targetPos = [...pos];
        } else {
          this.remotePlayers.set(pid, {
            peer_id: pid,
            name: String(p.name || 'Player'),
            color: String(p.color || '#f97316'),
            pos: [...pos],
            targetPos: [...pos],
            rot_y: Number(p.rot_y || 0),
            jumpY: 0,
            jumpVy: 0,
            actionFlash: 0,
            lastAction: String(p.last_action || 'idle'),
          });
        }
      }
      this.emitStatus();
    } else if (t === 'player_joined') {
      const pid = String(msg.peer_id || '');
      if (!pid || pid === this.peerId) return;
      const posArr = Array.isArray(msg.pos) ? (msg.pos as number[]) : [0, 0, 0];
      const pos: [number, number, number] = [Number(posArr[0] || 0), Number(posArr[1] || 0), Number(posArr[2] || 0)];
      this.remotePlayers.set(pid, {
        peer_id: pid,
        name: String(msg.name || 'Player'),
        color: String(msg.color || '#f97316'),
        pos: [...pos],
        targetPos: [...pos],
        rot_y: Number(msg.rot_y || 0),
        jumpY: 0,
        jumpVy: 0,
        actionFlash: 0.6,
        lastAction: 'joined',
      });
      this.emitStatus();
    } else if (t === 'state') {
      const pid = String(msg.peer_id || '');
      if (!pid || pid === this.peerId) return;
      const posArr = Array.isArray(msg.pos) ? (msg.pos as number[]) : [0, 0, 0];
      const pos: [number, number, number] = [Number(posArr[0] || 0), Number(posArr[1] || 0), Number(posArr[2] || 0)];
      const existing = this.remotePlayers.get(pid);
      if (existing) {
        existing.targetPos = pos;
        existing.rot_y = Number(msg.rot_y || existing.rot_y);
      } else {
        this.remotePlayers.set(pid, {
          peer_id: pid,
          name: 'Player',
          color: '#f97316',
          pos: [...pos],
          targetPos: [...pos],
          rot_y: Number(msg.rot_y || 0),
          jumpY: 0,
          jumpVy: 0,
          actionFlash: 0,
          lastAction: 'move',
        });
      }
      this.emitStatus();
    } else if (t === 'ability') {
      const pid = String(msg.peer_id || '');
      const act = String(msg.name || 'ACT');
      if (pid && pid !== this.peerId) {
        const rp = this.remotePlayers.get(pid);
        if (rp) {
          rp.lastAction = act;
          rp.actionFlash = 1.0;
          if (act === 'JUMP' && rp.jumpY <= 0.01) {
            rp.jumpVy = 9.0;
          }
          this.emitStatus();
        }
      }
    } else if (t === 'player_left') {
      const pid = String(msg.peer_id || '');
      if (pid) {
        this.remotePlayers.delete(pid);
        this.emitStatus();
      }
    } else if (t === 'room_rotated') {
      const nextCode = String(msg.new_room_code || '').trim();
      if (nextCode) {
        this.rotatedTo = nextCode;
        this.emitStatus();
      }
    }
  }

  public aimTowardCanvasCoords(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width * 0.5);
    const dy = clientY - (rect.top + rect.height * 0.54);
    if (Math.hypot(dx, dy) > 8) {
      this.localPlayer.rot_y = Math.atan2(dx, dy);
    }
  }

  public setStick(x: number, y: number): void {
    this.stickInput.x = Math.max(-1, Math.min(1, x));
    this.stickInput.y = Math.max(-1, Math.min(1, y));
  }

  public setKey(key: string, down: boolean): void {
    const k = key.toLowerCase();
    if (down) this.keysDown.add(k);
    else this.keysDown.delete(k);
  }

  public triggerAction(action: string): void {
    const act = action.toUpperCase();
    if (act === 'PAUSE') {
      this.paused = !this.paused;
    }
    if (act === 'JUMP' && this.localPlayer.jumpY <= 0.01) {
      this.localPlayer.jumpVy = 9.0;
    }
    this.localPlayer.lastAction = act;
    this.localPlayer.actionFlash = 1.0;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'ability', name: act, pos: this.localPlayer.pos }));
    }
    this.emitStatus();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private emitStatus(): void {
    if (!this.config.onStatusChange) return;
    const players = [
      {
        peer_id: this.localPlayer.peer_id,
        name: this.localPlayer.name,
        color: this.localPlayer.color,
        pos: [
          Number(this.localPlayer.pos[0].toFixed(2)),
          Number(this.localPlayer.pos[1].toFixed(2)),
          Number(this.localPlayer.pos[2].toFixed(2)),
        ] as [number, number, number],
        last_action: this.localPlayer.lastAction,
      },
      ...Array.from(this.remotePlayers.values()).map((r) => ({
        peer_id: r.peer_id,
        name: r.name,
        color: r.color,
        pos: [
          Number(r.targetPos[0].toFixed(2)),
          Number(r.targetPos[1].toFixed(2)),
          Number(r.targetPos[2].toFixed(2)),
        ] as [number, number, number],
        last_action: r.lastAction,
      })),
    ];
    this.config.onStatusChange({
      connected: this.connected,
      roomCode: this.config.roomCode,
      peerId: this.peerId,
      activePlayers: players.length,
      maxPlayers: this.maxPlayers,
      players,
      localPos: players[0].pos,
      lastAction: this.localPlayer.lastAction,
      rotatedTo: this.rotatedTo,
    });
  }

  private loop = (now: number): void => {
    if (this.destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTickMs) / 1000));
    this.lastTickMs = now;

    if (!this.paused) {
      this.updateSimulation(dt, now);
    }
    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private updateSimulation(dt: number, now: number): void {
    let ix = this.stickInput.x;
    let iz = this.stickInput.y;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) ix -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) ix += 1;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) iz -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) iz += 1;

    const mag = Math.hypot(ix, iz);
    if (mag > 0.05) {
      const nx = ix / Math.max(1, mag);
      const nz = iz / Math.max(1, mag);
      const speed = 11.0;
      this.localPlayer.pos[0] = Math.max(-180, Math.min(180, this.localPlayer.pos[0] + nx * speed * dt));
      this.localPlayer.pos[2] = Math.max(-180, Math.min(180, this.localPlayer.pos[2] + nz * speed * dt));
      this.localPlayer.rot_y = Math.atan2(nx, nz);
    }

    // Jump physics
    if (this.localPlayer.jumpY > 0 || this.localPlayer.jumpVy > 0) {
      this.localPlayer.jumpY += this.localPlayer.jumpVy * dt;
      this.localPlayer.jumpVy -= 26.0 * dt;
      if (this.localPlayer.jumpY <= 0) {
        this.localPlayer.jumpY = 0;
        this.localPlayer.jumpVy = 0;
      }
      this.localPlayer.pos[1] = this.localPlayer.jumpY;
    }
    if (this.localPlayer.actionFlash > 0) {
      this.localPlayer.actionFlash = Math.max(0, this.localPlayer.actionFlash - dt * 2.2);
    }

    // Interpolate remote players
    for (const rp of this.remotePlayers.values()) {
      const k = Math.min(1, dt * 12);
      rp.pos[0] += (rp.targetPos[0] - rp.pos[0]) * k;
      rp.pos[2] += (rp.targetPos[2] - rp.pos[2]) * k;
      if (rp.jumpY > 0 || rp.jumpVy > 0) {
        rp.jumpY += rp.jumpVy * dt;
        rp.jumpVy -= 26.0 * dt;
        if (rp.jumpY <= 0) {
          rp.jumpY = 0;
          rp.jumpVy = 0;
        }
      }
      if (rp.actionFlash > 0) {
        rp.actionFlash = Math.max(0, rp.actionFlash - dt * 2.2);
      }
    }

    // Send throttled position updates (~20 Hz when moved)
    const movedDist = Math.hypot(
      this.localPlayer.pos[0] - this.lastSentPos[0],
      this.localPlayer.pos[2] - this.lastSentPos[2],
      this.localPlayer.pos[1] - this.lastSentPos[1],
    );
    if (movedDist > 0.04 && now - this.lastNetSendMs >= 50) {
      this.lastNetSendMs = now;
      this.lastSentPos = [...this.localPlayer.pos];
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            t: 'move',
            pos: [
              Number(this.localPlayer.pos[0].toFixed(2)),
              Number(this.localPlayer.pos[1].toFixed(2)),
              Number(this.localPlayer.pos[2].toFixed(2)),
            ],
            rot_y: Number(this.localPlayer.rot_y.toFixed(2)),
          }),
        );
      }
      this.emitStatus();
    }
  }

  private render(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(180, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    const skyTop = this.config.theme?.sky_top_hex || '#0f172a';
    const skyBottom = this.config.theme?.sky_bottom_hex || '#1e293b';
    const gridTint = this.config.theme?.grid_tint_hex || '#38bdf8';

    // Sky horizon gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, skyTop);
    skyGrad.addColorStop(0.55, skyBottom);
    skyGrad.addColorStop(1, '#0b1120');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    const camX = this.localPlayer.pos[0];
    const camZ = this.localPlayer.pos[2];
    const scale = Math.min(w, h) / 26;
    const project = (wx: number, wy: number, wz: number) => {
      const dx = wx - camX;
      const dz = wz - camZ;
      return {
        sx: w * 0.5 + dx * scale,
        sy: h * 0.54 + dz * scale * 0.68 - wy * scale * 0.9,
      };
    };

    // Scrolling world ground tile grid
    ctx.strokeStyle = `${gridTint}33`;
    ctx.lineWidth = 1;
    const tile = 4;
    const minX = Math.floor((camX - 36) / tile) * tile;
    const maxX = Math.ceil((camX + 36) / tile) * tile;
    const minZ = Math.floor((camZ - 32) / tile) * tile;
    const maxZ = Math.ceil((camZ + 32) / tile) * tile;
    ctx.beginPath();
    for (let gx = minX; gx <= maxX; gx += tile) {
      const a = project(gx, 0, minZ);
      const b = project(gx, 0, maxZ);
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
    }
    for (let gz = minZ; gz <= maxZ; gz += tile) {
      const a = project(minX, 0, gz);
      const b = project(maxX, 0, gz);
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
    }
    ctx.stroke();

    // Depth-sorted draw list (landmarks + all players)
    type DrawItem = { z: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const lm of this.landmarks) {
      drawList.push({
        z: lm.z,
        draw: () => {
          const base = project(lm.x, 0, lm.z);
          if (base.sx < -80 || base.sx > w + 80 || base.sy < -80 || base.sy > h + 80) return;
          const r = lm.radius * scale * 0.55;
          const pillarH = lm.height * scale * 0.6;
          // Shadow
          ctx.fillStyle = 'rgba(0,0,0,0.34)';
          ctx.beginPath();
          ctx.ellipse(base.sx, base.sy, r * 1.1, r * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
          // Body
          ctx.fillStyle = lm.color;
          ctx.fillRect(base.sx - r * 0.65, base.sy - pillarH, r * 1.3, pillarH);
          // Glowing beacon orb
          if (lm.kind === 'beacon' || lm.kind === 'shrine') {
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.arc(base.sx, base.sy - pillarH - r * 0.35, r * 0.45, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      });
    }

    const allEntities: Array<{ ent: EntityState; isLocal: boolean }> = [
      { ent: this.localPlayer, isLocal: true },
      ...Array.from(this.remotePlayers.values()).map((ent) => ({ ent, isLocal: false })),
    ];

    for (const { ent, isLocal } of allEntities) {
      drawList.push({
        z: ent.pos[2],
        draw: () => {
          const ground = project(ent.pos[0], 0, ent.pos[2]);
          const body = project(ent.pos[0], ent.jumpY, ent.pos[2]);
          const r = Math.max(10, scale * 0.62);

          // Action shockwave ring (ATTACK / USE / JUMP)
          if (ent.actionFlash > 0) {
            const ringR = r * (1.2 + (1 - ent.actionFlash) * 2.6);
            ctx.strokeStyle = ent.lastAction === 'ATTACK' ? '#f43f5e' : '#facc15';
            ctx.lineWidth = 3;
            ctx.globalAlpha = ent.actionFlash;
            ctx.beginPath();
            ctx.ellipse(ground.sx, ground.sy, ringR, ringR * 0.65, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }

          // Ground shadow
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.beginPath();
          ctx.ellipse(ground.sx, ground.sy + 2, r * 0.9, r * 0.48, 0, 0, Math.PI * 2);
          ctx.fill();

          // Avatar body
          ctx.fillStyle = ent.color;
          ctx.beginPath();
          ctx.arc(body.sx, body.sy - r * 0.8, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = isLocal ? '#ffffff' : '#0f172a';
          ctx.lineWidth = isLocal ? 2.5 : 1.5;
          ctx.stroke();

          // Facing indicator
          const fx = body.sx + Math.sin(ent.rot_y) * r * 0.95;
          const fy = body.sy - r * 0.8 + Math.cos(ent.rot_y) * r * 0.65;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
          ctx.fill();

          // Nameplate
          ctx.font = '700 11px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          const label = isLocal ? `${ent.name} (You)` : ent.name;
          const tw = ctx.measureText(label).width + 10;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          ctx.fillRect(body.sx - tw / 2, body.sy - r * 2.55, tw, 16);
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(label, body.sx, body.sy - r * 2.55 + 12);
        },
      });
    }

    drawList.sort((a, b) => a.z - b.z);
    for (const item of drawList) item.draw();

    if (this.paused) {
      ctx.fillStyle = 'rgba(10, 14, 22, 0.55)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED · Tap PAUSE to resume', w * 0.5, h * 0.5);
    }

    ctx.restore();
  }
}
