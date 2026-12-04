import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { INTRO, smoothstep } from './choreography';
import type { Director } from './director';
import type { StageRef } from './Ground';
import { computeStage, type StageLayout, type StandMetrics } from './layout';

const NO_DRAGON: StandMetrics = { headHeight: 1, headForward: 0, chestHeight: 0, outline: [new THREE.Vector3()], width: 0 };

/**
 * Stands in for <Dragon> where no dragon is shown (phones): runs the scene clock and fade-in and
 * fits the ground and character to the layout, without downloading the model.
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
