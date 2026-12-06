import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { INTRO, smoothstep } from './choreography';
import type { Director } from './director';
import type { StageRef } from './Ground';
import { computeStage, type StageLayout, type StandMetrics } from './layout';

const NO_DRAGON: StandMetrics = { headHeight: 1, headForward: 0, chestHeight: 0, outline: [new THREE.Vector3()], width: 0 };

/**
 * Stands in for <Dragon> where no dragon is shown (phones): runs the scene clock and fade-in, starts
 * each frame's lightning and camera shake from none, as the dragon starts them from its storm's (the
 * charge and the army, mounted after it, raise them for their moments, and they die away with
 * them), and fits the ground and character to the layout, without downloading the model.
 */
export function StageOnly({
  director,
  stage,
  layout,
  baseCamera,
  onIntroEnd,
}: {
  director: Director;
  stage: StageRef;
  layout: MutableRefObject<StageLayout | null>;
  baseCamera: THREE.PerspectiveCamera;
  onIntroEnd?: () => void;
}) {
  const size = useThree((s) => s.size);
  const key = useRef('');

  useEffect(() => {
    onIntroEnd?.();
  }, [onIntroEnd]);

  useFrame((_, rawDelta) => {
    director.time += Math.min(rawDelta, 1 / 20);
    director.fadeIn = smoothstep(0, INTRO.fadeIn, director.time);
    // Left as the last frame raised them, they would hold at their highest: the lightning lit for
    // good, the camera shaking for good.
    director.flash = 0;
    director.shake = 0;
    const lay = layout.current;
    if (!lay) return;
    const aspect = size.width / Math.max(1, size.height);
    const k = `${aspect.toFixed(4)}|${JSON.stringify(lay)}`;
    if (k === key.current && stage.current) return;
    key.current = k;
    baseCamera.aspect = aspect;
    baseCamera.updateProjectionMatrix();
    baseCamera.updateMatrixWorld(true);
    stage.current = { ...computeStage(baseCamera, lay, NO_DRAGON), dragonVisible: false };
  });

  return null;
}
