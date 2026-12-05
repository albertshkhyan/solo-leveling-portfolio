import { createElement, type ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { LucideProps } from 'lucide-react';
import * as THREE from 'three';
import { SYMBOL_CELLS, SYMBOL_ICONS } from './symbolIcons';

export { SYMBOL_CELLS };

/**
 * The circles' symbols: the page's own icons (symbolIcons.ts), drawn once into a texture atlas of
 * 4 × 2 cells (white strokes on nothing, so the shaders tint them). Cell 7 is the character's own (a crown).
 */
const ICONS = SYMBOL_ICONS as Record<keyof typeof SYMBOL_CELLS, ComponentType<LucideProps>>;

const CELL = 128;

/** The icon's SVG markup, rendered by React (the same component the page draws it with). */
function iconMarkup(Icon: ComponentType<LucideProps>): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Icon, { size: CELL, color: '#ffffff', strokeWidth: 1.75, absoluteStrokeWidth: false })));
  const markup = host.innerHTML;
  root.unmount();
  return markup.includes('xmlns') ? markup : markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
}

/** The atlas texture: blank until the icons are drawn into it (a frame or two later). Dispose of it when done. */
export function createSymbolAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 4;
  canvas.height = CELL * 2;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  const ctx = canvas.getContext('2d');
  if (!ctx) return texture;
  // Outside any React render or commit (the icons are rendered by a root of their own).
  window.setTimeout(() => {
    (Object.keys(ICONS) as (keyof typeof ICONS)[]).forEach((name) => {
      const cell = SYMBOL_CELLS[name];
      const img = new Image();
      img.onload = () => {
        const pad = CELL * 0.08;
        ctx.drawImage(img, (cell % 4) * CELL + pad, Math.floor(cell / 4) * CELL + pad, CELL - pad * 2, CELL - pad * 2);
        texture.needsUpdate = true;
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconMarkup(ICONS[name]))}`;
    });
  }, 0);
  return texture;
}
