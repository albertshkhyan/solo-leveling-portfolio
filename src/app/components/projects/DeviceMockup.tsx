import { memo, useCallback, useEffect, useMemo, useRef, type FocusEvent, type PointerEvent } from 'react';
import type { Project } from '@/types';
import { DEVICE_SETS, SCREEN_SIZE, deviceKey, deviceSetFor, outlinePath, pictureIn, quadIn, quadTransform, type DeviceLayer } from './devices';
import { TILT, useDeviceFocus, type FocusController } from './useFocusController';
import { GLASS_RADIUS, LaptopScreen, PhoneScreen } from './DeviceScreen';
import { sameTarget, type FocusTarget } from './focus';
import type { HoverTilt } from './focusPose';

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Whether an element shows keyboard focus (where the browser can tell). */
function focusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

interface DevicePictureProps {
  project: Project;
  layer: DeviceLayer;
  /** The front device: a phone there shows its app launching, one behind its home screen. */
  front: boolean;
  /** The picture's size (CSS px). */
  width: number;
  height: number;
}

/** One device as its card draws it: its screen, warped to its glass's corners, under its picture's cut-out glass. */
export function DevicePicture({ project, layer, front, width, height }: DevicePictureProps) {
  const size = SCREEN_SIZE[layer.kind];
  return (
    <>
      <div
        className="absolute left-0 top-0"
        style={{ width: size.width, height: size.height, transformOrigin: '0 0', transform: quadTransform(size.width, size.height, quadIn(layer.corners, width, height)) }}
      >
        {/* A little past the glass's edge, under the bezel, so no seam shows along it */}
        <span className="absolute bg-black" style={{ inset: -4, borderRadius: layer.kind === 'phone' ? GLASS_RADIUS + 4 : undefined }} />
        {layer.kind === 'laptop' ? <LaptopScreen project={project} /> : <PhoneScreen project={project} view={front ? 'launch' : 'home'} />}
      </div>
      <img src={layer.image} alt="" draggable={false} decoding="async" className="absolute inset-0 h-full w-full" />
    </>
  );
}

interface LayerProps {
  project: Project;
  layer: DeviceLayer;
  /** Its place in its set (back to front). */
  i: number;
  /** The front device: a phone there shows its app launching, one behind its home screen. */
  front: boolean;
  /**
   * A device like it stands in front (the second of two phones): the same preview, so only the one
   * in front is a stop for the keyboard and screen readers; this one is for the pointer.
   */
  twin: boolean;
  /** The picture's size (CSS px). */
  width: number;
  height: number;
  /** Its project's place in the carousel. */
  place: number;
  interactive: boolean;
  focus: FocusController | null;
}

/**
 * One device: its screen under its picture's cut-out glass, warped to its corners, and its rim, lit
 * in its project's colour when it is pointed at. On the middle card it can be pointed at (it tilts
 * toward the pointer, about its glass's centre, and comes a little nearer) and chosen (it flies to
 * the viewer: DeviceFocus); its button is its outline, so only the device itself takes the pointer.
 */
function Layer({ project, layer, i, front, twin, width, height, place, interactive, focus }: LayerProps) {
  const key = deviceKey(place, i);
  const target = useMemo<FocusTarget>(() => ({ project: place, layer: i }), [place, i]);
  const tiltEl = useRef<HTMLDivElement>(null);
  const tilt = useRef<HoverTilt | undefined>(undefined);

  // What it tilts about: its glass's centre (as the live model turns); where the pointer is measured from: its outline's bounds.
  const pivot = useMemo(() => {
    const c = layer.corners;
    return { x: (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, y: (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4 };
  }, [layer.corners]);
  const bounds = useMemo(() => {
    const xs = layer.outline.map((p) => p[0]);
    const ys = layer.outline.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2, bottom: y1 };
  }, [layer.outline]);
  const points = useMemo(() => layer.outline.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' '), [layer.outline]);

  const state = focus?.state;
  const hovered = !!state && state.phase === 'hovered' && sameTarget(state.target, target);
  const inSession = focus?.session?.key === key;
  const lifted = focus?.lifted === key;
  const still = focus?.reducedMotion ?? true;
  const how = focus?.how;
  const registry = focus?.registry;
  const moveHint = focus?.moveHint;

  /** The hint below the device, where the keyboard has reached it (there is no pointer for it to follow). */
  const placeHint = useCallback(() => {
    const button = registry?.button(key);
    if (!button || !moveHint) return;
    const box = button.getBoundingClientRect();
    moveHint(box.left + bounds.cx * box.width - 84, box.top + bounds.bottom * box.height + 10);
  }, [registry, moveHint, key, bounds]);

  // And kept there as the page scrolls under it.
  useEffect(() => {
    if (!hovered || how !== 'keyboard') return;
    const options = { capture: true, passive: true } as const;
    window.addEventListener('scroll', placeHint, options);
    window.addEventListener('resize', placeHint);
    return () => {
      window.removeEventListener('scroll', placeHint, options);
      window.removeEventListener('resize', placeHint);
    };
  }, [hovered, how, placeHint]);

  // Back to rest once it is neither pointed at nor off its card (it lands tilted as it left, then settles).
  useEffect(() => {
    if (hovered || inSession) return;
    tilt.current = undefined;
    const el = tiltEl.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--tz', '0px');
  }, [hovered, inSession]);

  const lean = (rx: number, ry: number, lift: number) => {
    const el = tiltEl.current;
    if (!el) return;
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--tz', `${lift}px`);
    tilt.current = { x: rx * RAD, y: ry * RAD, lift: lift / TILT.perspective };
  };

  /** Toward the pointer: the side it is over goes back a little, the screen turning to face it. */
  const follow = (e: PointerEvent<HTMLButtonElement>) => {
    if (!focus) return;
    const box = e.currentTarget.getBoundingClientRect();
    const nx = clamp(((e.clientX - box.left) / box.width - bounds.cx) / bounds.hw, -1, 1);
    const ny = clamp(((e.clientY - box.top) / box.height - bounds.cy) / bounds.hh, -1, 1);
    if (still) lean(0, 0, 0);
    else lean(-ny * TILT.most, nx * TILT.most, TILT.lift);
    focus.moveHint(e.clientX + 16, e.clientY + 18);
  };

  const onPointerEnter = (e: PointerEvent<HTMLButtonElement>) => {
    if (!focus || e.pointerType === 'touch') return;
    focus.hover(target, 'pointer');
    follow(e);
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!focus || e.pointerType === 'touch') return;
    // Pointed at again (it has come back under a still pointer).
    if (focus.state.phase === 'idle') focus.hover(target, 'pointer');
    follow(e);
  };
  const onPointerLeave = (e: PointerEvent<HTMLButtonElement>) => {
    if (!focus || e.pointerType === 'touch') return;
    focus.unhover(target);
  };
  const onFocus = (e: FocusEvent<HTMLButtonElement>) => {
    if (!focus || !focusVisible(e.currentTarget)) return;
    focus.hover(target, 'keyboard');
    if (!still) lean(0, 0, TILT.lift);
    placeHint();
  };

  return (
    <div ref={(el) => focus?.registry.setBox(key, el)} className="absolute inset-0">
      <div
        ref={tiltEl}
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          transformOrigin: `${(pivot.x * 100).toFixed(2)}% ${(pivot.y * 100).toFixed(2)}%`,
          transform: `perspective(${TILT.perspective}px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)) translateZ(var(--tz, 0px))`,
          transition: `transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${focus?.fades ? 160 : 0}ms ease-out`,
          opacity: lifted ? 0 : 1,
          willChange: interactive ? 'transform' : undefined,
        }}
      >
        <DevicePicture project={project} layer={layer} front={front} width={width} height={height} />
        {/* Its rim, lit in its project's colour while it is pointed at */}
        <span
          className="absolute inset-0"
          style={{
            background: project.glowColor,
            maskImage: `url(${layer.rim})`,
            WebkitMaskImage: `url(${layer.rim})`,
            maskSize: '100% 100%',
            WebkitMaskSize: '100% 100%',
            mixBlendMode: 'screen',
            opacity: hovered ? 1 : 0,
            transition: 'opacity 240ms ease-out',
          }}
        />
      </div>
      {interactive && focus && (
        <>
          <button
            ref={(el) => focus.registry.setButton(key, el)}
            type="button"
            data-carousel="card"
            aria-haspopup="dialog"
            aria-label={`Explore ${project.name}'s ${layer.kind === 'laptop' ? 'web app' : 'mobile app'} preview`}
            aria-hidden={twin || undefined}
            tabIndex={twin ? -1 : undefined}
            className="peer pointer-events-auto absolute inset-0 cursor-pointer focus:outline-none"
            style={{ clipPath: outlinePath(layer.outline) }}
            onPointerEnter={onPointerEnter}
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeave}
            onFocus={onFocus}
            onBlur={() => focus.unhover(target)}
            onClick={() => focus.select(target, tilt.current)}
          />
          {/* Its outline, for keyboard focus (the button's own ring is clipped away) */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-0 transition-opacity duration-150 peer-focus-visible:opacity-100"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <polygon points={points} fill="none" stroke="#3BA4FF" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        </>
      )}
    </div>
  );
}

interface DeviceMockupProps {
  project: Project;
  /** The box it is drawn in (CSS px): the picture fits inside it, centred, as `object-fit: contain`. */
  width: number;
  height: number;
  /** Its devices can be pointed at and chosen (the middle card's, in a carousel). */
  interactive?: boolean;
  /** Its project's place in the carousel. */
  place?: number;
}

/**
 * The project on its devices: the laptop, the phones, or both, as it was built for, one device to a
 * layer (back to front). Each screen is laid under its picture's cut-out glass and warped to its
 * corners, so the device's own bezel and frame, and anything in front of it, cover its edges.
 */
export const DeviceMockup = memo(function DeviceMockup({ project, width, height, interactive = false, place = -1 }: DeviceMockupProps) {
  const focus = useDeviceFocus();
  const set = DEVICE_SETS[deviceSetFor(project.platforms)];
  const picture = pictureIn(set, width, height);
  const front = set.layers.length - 1;
  const live = interactive && !!focus;
  return (
    <div data-devices="" aria-hidden={live ? undefined : true} className="relative select-none" style={{ width, height }}>
      <div className="absolute" style={picture}>
        {set.layers.map((layer, i) => (
          <Layer
            key={i}
            project={project}
            layer={layer}
            i={i}
            front={i === front}
            twin={set.layers.slice(i + 1).some((other) => other.kind === layer.kind)}
            width={picture.width}
            height={picture.height}
            place={place}
            interactive={live}
            focus={focus}
          />
        ))}
      </div>
    </div>
  );
});
