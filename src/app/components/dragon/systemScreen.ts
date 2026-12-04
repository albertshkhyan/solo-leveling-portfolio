import * as THREE from 'three';
import { systemStatus, type SystemStatus } from '@/data/systemStatus';

/**
 * The System's status window, drawn on the phone he holds out in his third pose: a canvas, kept as
 * a texture that Character.tsx lays over the phone's screen. It materialises once the sweep of
 * shadow has passed the phone: a scanline flash on black, the header, his profile, then each
 * attribute's bar filling with its number counting up; then it idles with a slow scanline.
 */

/** The canvas: its aspect is the phone screen's (HERO.character.system.screen, less the bezel). */
export const SCREEN_PX = { width: 512, height: 744 } as const;

/** Seconds since the screen came on. */
export const SCREEN_ANIM = {
  /** Black with the flash of a scanline until here. */
  flicker: 0.35,
  /** The header comes from here, over this long. */
  header: 0.3,
  headerS: 0.25,
  /** His profile (picture, name, class...) from here. */
  profile: 0.55,
  profileS: 0.35,
  /** The first bar fills from here, each next one this much later, over this long. */
  bars: 0.85,
  barEvery: 0.12,
  barS: 0.55,
  /** All drawn. */
  done: 2.1,
  /** The idle scanline's period (s). */
  scanS: 5,
} as const;

const CYAN = '#00E0FF';
const BLUE = '#3BA4FF';
const DIM = 'rgba(0, 224, 255, 0.55)';
const TEXT = '#F5F7FA';
const MUTED = '#9BA6B2';
const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
/** The margins: more on the right, where his fingers curl over the phone's edge. */
const LEFT = 34;
const RIGHT = 76;

/** Where the picture of him is cropped from the poster (shares of its width and height: his head). */
const AVATAR_CROP = { x: 0.42, y: 0.19, half: 0.085 };

export interface SystemScreen {
  texture: THREE.CanvasTexture;
  /** Draws the screen as it is `t` seconds after coming on (at most 30 times a second; 10 once done). */
  draw(t: number): void;
  dispose(): void;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function easeOut(x: number): number {
  return 1 - (1 - x) * (1 - x) * (1 - x);
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A canvas of the screen's size, or null where there is no 2D canvas (tests). */
function createCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_PX.width;
  canvas.height = SCREEN_PX.height;
  return canvas.getContext('2d') ? canvas : null;
}

export function createSystemScreen(data: SystemStatus = systemStatus, avatarUrl?: string): SystemScreen {
  const canvas = createCanvas();
  const ctx = canvas?.getContext('2d') ?? null;
  const texture = new THREE.CanvasTexture(canvas ?? document.createElement('canvas'));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;

  let avatar: HTMLImageElement | null = null;
  if (avatarUrl && typeof Image !== 'undefined') {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      avatar = img;
      lastDrawn = -1; // drawn again with the picture
    };
    img.src = avatarUrl;
  }

  let lastDrawn = -1;
  const W = SCREEN_PX.width;
  const H = SCREEN_PX.height;

  function draw(t: number) {
    if (!ctx) return;
    const A = SCREEN_ANIM;
    const settled = t >= A.done;
    const every = settled ? 0.1 : 1 / 30;
    if (lastDrawn >= 0 && t - lastDrawn < every && t >= lastDrawn) return;
    lastDrawn = t;

    // Glass, with a faint grid, inside a cyan frame.
    ctx.globalAlpha = 1;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a1222');
    bg.addColorStop(1, '#05080f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    if (t < A.flicker) {
      // The flash of a scanline, top to bottom, on black.
      const k = t / A.flicker;
      const y = k * H;
      const g = ctx.createLinearGradient(0, y - 40, 0, y + 10);
      g.addColorStop(0, 'rgba(0, 224, 255, 0)');
      g.addColorStop(0.85, 'rgba(0, 224, 255, 0.55)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.9)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y - 40, W, 50);
      ctx.fillStyle = `rgba(0, 224, 255, ${0.05 + 0.05 * Math.sin(t * 90)})`;
      ctx.fillRect(0, 0, W, y);
      texture.needsUpdate = true;
      return;
    }

    ctx.strokeStyle = 'rgba(0, 224, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let y = 0; y < H; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }
    const pulse = settled ? 0.75 + 0.25 * Math.sin(t * 1.6) : 1;
    ctx.strokeStyle = `rgba(0, 224, 255, ${0.9 * pulse})`;
    ctx.lineWidth = 3;
    roundedRect(ctx, 6, 6, W - 12, H - 12, 18);
    ctx.stroke();
    // Corner marks.
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 4;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const x = sx > 0 ? 14 : W - 14;
      const y = sy > 0 ? 14 : H - 14;
      ctx.beginPath();
      ctx.moveTo(x, y + sy * 26);
      ctx.lineTo(x, y);
      ctx.lineTo(x + sx * 26, y);
      ctx.stroke();
    }

    // The header: typed in, jittering sideways as it settles.
    const kh = easeOut(clamp01((t - A.header) / A.headerS));
    if (kh > 0) {
      const title = 'SYSTEM / STATUS';
      const shown = title.slice(0, Math.ceil(title.length * kh));
      const jitter = kh < 1 ? Math.sin(t * 70) * 5 * (1 - kh) : 0;
      ctx.globalAlpha = Math.min(1, kh * 2);
      ctx.fillStyle = CYAN;
      ctx.font = `700 22px ${FONT}`;
      ctx.letterSpacing = '5px';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.shadowColor = CYAN;
      ctx.shadowBlur = 12;
      ctx.fillText(shown, LEFT + jitter, 54);
      ctx.shadowBlur = 0;
      ctx.letterSpacing = '0px';
      ctx.font = `500 26px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText('×', W - RIGHT + 6, 53);
      ctx.strokeStyle = `rgba(0, 224, 255, ${0.5 * kh})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(LEFT - 4, 86);
      ctx.lineTo(LEFT - 4 + (W - LEFT - RIGHT + 8) * kh, 86);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // His profile.
    const kp = easeOut(clamp01((t - A.profile) / A.profileS));
    if (kp > 0) {
      ctx.globalAlpha = kp;
      const rise = (1 - kp) * 14;
      const ax = LEFT;
      const ay = 112 + rise;
      const as = 104;
      ctx.save();
      roundedRect(ctx, ax, ay, as, as, 14);
      ctx.clip();
      ctx.fillStyle = '#101a30';
      ctx.fillRect(ax, ay, as, as);
      if (avatar?.naturalWidth) {
        const cw = avatar.naturalHeight * AVATAR_CROP.half * 2;
        ctx.drawImage(
          avatar,
          avatar.naturalWidth * AVATAR_CROP.x - cw / 2,
          avatar.naturalHeight * AVATAR_CROP.y - cw / 2,
          cw,
          cw,
          ax,
          ay,
          as,
          as
        );
      }
      ctx.restore();
      ctx.strokeStyle = `rgba(0, 224, 255, 0.8)`;
      ctx.lineWidth = 2;
      roundedRect(ctx, ax, ay, as, as, 14);
      ctx.stroke();

      const tx = ax + as + 22;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = TEXT;
      ctx.font = `700 29px ${FONT}`;
      ctx.fillText(data.title, tx, ay + 32);
      ctx.font = `400 17px ${FONT}`;
      const lines: [string, string][] = [
        ['Class', data.class],
        ['Experience', data.experience],
        ['Specialization', data.specialization],
      ];
      lines.forEach(([label, value], i) => {
        const y = ay + 60 + i * 23;
        ctx.fillStyle = DIM;
        ctx.fillText(`${label}: `, tx, y);
        const lw = ctx.measureText(`${label}: `).width;
        ctx.fillStyle = MUTED;
        ctx.fillText(value, tx + lw, y);
      });
      ctx.globalAlpha = 1;
    }

    // The attributes.
    const ka = easeOut(clamp01((t - A.bars + 0.15) / 0.3));
    if (ka > 0) {
      ctx.globalAlpha = ka;
      ctx.fillStyle = CYAN;
      ctx.font = `700 15px ${FONT}`;
      ctx.letterSpacing = '3px';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('TECHNICAL ATTRIBUTES', LEFT, 282);
      ctx.letterSpacing = '0px';
      ctx.strokeStyle = 'rgba(0, 224, 255, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(LEFT, 296);
      ctx.lineTo(W - RIGHT, 296);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    data.attributes.forEach((attr, i) => {
      const k = easeOut(clamp01((t - A.bars - i * A.barEvery) / A.barS));
      if (k <= 0) return;
      const y = 334 + i * 76;
      const x = LEFT;
      const w = W - LEFT - RIGHT;
      ctx.globalAlpha = Math.min(1, k * 3);
      ctx.fillStyle = TEXT;
      ctx.font = `500 19px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(attr.name, x, y);
      ctx.fillStyle = CYAN;
      ctx.font = `700 19px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(attr.level * k)), x + w, y);
      // The track and its fill, glowing.
      ctx.fillStyle = 'rgba(59, 164, 255, 0.18)';
      roundedRect(ctx, x, y + 14, w, 10, 5);
      ctx.fill();
      const fw = Math.max(10, w * (attr.level / 100) * k);
      const g = ctx.createLinearGradient(x, 0, x + fw, 0);
      g.addColorStop(0, BLUE);
      g.addColorStop(1, CYAN);
      ctx.fillStyle = g;
      ctx.shadowColor = CYAN;
      ctx.shadowBlur = 10;
      roundedRect(ctx, x, y + 14, fw, 10, 5);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    });

    // Idle: a faint scanline drifting down.
    if (settled) {
      const y = ((t % A.scanS) / A.scanS) * (H + 80) - 40;
      const g = ctx.createLinearGradient(0, y - 40, 0, y + 40);
      g.addColorStop(0, 'rgba(0, 224, 255, 0)');
      g.addColorStop(0.5, 'rgba(0, 224, 255, 0.07)');
      g.addColorStop(1, 'rgba(0, 224, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y - 40, W, 80);
    }
    texture.needsUpdate = true;
  }

  return {
    texture,
    draw,
    dispose() {
      texture.dispose();
    },
  };
}
