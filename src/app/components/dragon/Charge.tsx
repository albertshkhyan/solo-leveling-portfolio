import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { chargeFlicker, smoothstep } from './choreography';
import type { Director } from './director';
import { HERO } from './hero';

const C = HERO.charge;

/**
 * The charge before the summon (HERO.charge): builds while Summon is charged, dies away when it is
 * let go, and adds its faint lightning to the storm's. Once the summon starts it holds a moment
 * longer, until the summon's own light has taken over, so nothing dips. Mounted after the dragon
 * (or StageOnly), which set the storm's flash each frame. The eyes, the pool and the camera read
 * `director.charge`.
 */
export function ChargeUp({ director, reducedMotion }: { director: Director; reducedMotion: boolean }) {
  const built = useRef(0);
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 20);
    const since = director.summonAt === null ? -1 : director.time - director.summonAt;
    const charging = director.charging || (since >= 0 && since < C.holdS);
    built.current = charging
      ? Math.min(1, built.current + dt / C.riseS)
      : Math.max(0, built.current - dt / C.fallS);
    director.charge = smoothstep(0, 1, built.current);
    if (reducedMotion || director.charge <= 0) return;
    const strike = chargeFlicker(director.time, director.charge, C.every);
    const amount = strike.amount * C.flash * director.fadeIn;
    if (amount > director.flash) {
      director.flash = amount;
      director.flashSeed = 100 + strike.seed;
      director.flashBig = false;
    }
  });
  return null;
}
