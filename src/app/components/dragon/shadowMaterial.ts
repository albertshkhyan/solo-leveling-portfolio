import * as THREE from 'three';

/**
 * Patches the dragon's glTF MeshStandardMaterial with:
 *  - a fresnel rim light (the dragon reads as a silhouette against the dark hero),
 *  - a reveal factor (body starts as a near-black silhouette, lightning reveals it),
 *  - "shadow extraction": a ragged front sweeps from the tail and wingtips to the
 *    head, turning red scales to obsidian with a glowing blue edge; the eyes ignite
 *    blue last and the rim becomes a flickering shadow flame.
 */

/** Uniforms shared by every part of the dragon (driven per frame). */
export interface DragonUniforms {
  uShadow: { value: number };
  uReveal: { value: number };
  uRimStrength: { value: number };
  uRimColor: { value: THREE.Color };
  uShadowRimColor: { value: THREE.Color };
  uShadowEyeColor: { value: THREE.Color };
  uTime: { value: number };
  /** View-space direction from the surface toward the main back light (for membrane translucency). */
  uBackLightDir: { value: THREE.Vector3 };
  uBackLightColor: { value: THREE.Color };
  /** World height of the ground, and how far above it the body fades into the dark (world units). */
  uGroundY: { value: number };
  uGroundFade: { value: number };
  /** Keeps the dragon behind the character visually: 0..1 desaturation and an overall dim. */
  uDesaturate: { value: number };
  uDim: { value: number };
  /** 0..1 blend toward the haze colour: lower contrast, reads as further away. */
  uHaze: { value: number };
  uHazeColor: { value: THREE.Color };
  /** 0..1 how much of the haze the edge glow and the light through the wings take as well (less
   *  while lightning strikes, so the edges still flare then). */
  uRimHaze: { value: number };
  /** Brightness multiplier for the edge glow and the light through the wings: the body's dim while
   *  it stands back, lifted toward 1 as lightning strikes. Without it they are added at full
   *  strength over a dimmed body, and the wings glow apart from the torso. */
  uAddDim: { value: number };
  /** Multiplier on the emissive eyes (blink, smoulder). */
  uEyeGlow: { value: number };
  /** Extra rim on edges facing the back light. */
  uBackRim: { value: number };
  /** Cel shading: 0..1 amount, the light level that counts as fully lit, and the three tone levels. */
  uToon: { value: number };
  uToonRange: { value: number };
  uToonTones: { value: THREE.Vector3 };
  /** Lava glow between the chest scales: brightness (pulses with the breath) and colour. */
  uLava: { value: number };
  uLavaColor: { value: THREE.Color };
}

export function createDragonUniforms(): DragonUniforms {
  return {
    uShadow: { value: 0 },
    uReveal: { value: 0 },
    uRimStrength: { value: 0.45 },
    uRimColor: { value: new THREE.Color('#ff3b1f') },
    uShadowRimColor: { value: new THREE.Color('#4f7dff') },
    uShadowEyeColor: { value: new THREE.Color('#5fc8ff') },
    uTime: { value: 0 },
    uBackLightDir: { value: new THREE.Vector3(0, 0, -1) },
    uBackLightColor: { value: new THREE.Color('#ff6a3d') },
    uGroundY: { value: -1e4 },
    uGroundFade: { value: 1 },
    uDesaturate: { value: 0 },
    uDim: { value: 1 },
    uHaze: { value: 0 },
    uHazeColor: { value: new THREE.Color() },
    uRimHaze: { value: 0 },
    uAddDim: { value: 1 },
    uEyeGlow: { value: 1 },
    uBackRim: { value: 0 },
    uToon: { value: 0 },
    uToonRange: { value: 1 },
    uToonTones: { value: new THREE.Vector3(0.2, 0.55, 1) },
    uLava: { value: 0 },
    uLavaColor: { value: new THREE.Color('#ff6a1a') },
  };
}

/**
 * Per-mesh sweep setup. `bounds` is the mesh's geometry bounding box (in the same
 * — possibly quantised — space the vertex shader sees). Pass `fixedSweep` for parts
 * that should convert at a fixed point of the sweep instead (eyes, teeth: 0 = last).
 */
export interface SweepOptions {
  bounds?: THREE.Box3;
  fixedSweep?: number;
}

const VERTEX_HEADER = /* glsl */ `
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform float uSweepFixed;
attribute float membrane;
attribute float chestGlow;
varying float vChest;
varying float vSweep;
varying float vSweepNoise;
varying float vMembrane;
varying float vWorldY;
`;

const FRAGMENT_HEADER = /* glsl */ `
uniform float uShadow;
uniform float uReveal;
uniform float uRimStrength;
uniform vec3 uRimColor;
uniform vec3 uShadowRimColor;
uniform vec3 uShadowEyeColor;
uniform float uTime;
uniform vec3 uBackLightDir;
uniform vec3 uBackLightColor;
uniform float uGroundY;
uniform float uGroundFade;
uniform float uDesaturate;
uniform float uDim;
uniform float uHaze;
uniform float uEyeGlow;
uniform float uBackRim;
uniform vec3 uHazeColor;
uniform float uRimHaze;
uniform float uAddDim;
uniform float uToon;
uniform float uToonRange;
uniform vec3 uToonTones;
uniform float uLava;
uniform vec3 uLavaColor;
varying float vChest;
varying float vWorldY;
varying float vSweep;
varying float vSweepNoise;
varying float vMembrane;
float shadowAmount() {
  // Front travels from 1 (tail/wingtips) to 0 (head) as uShadow goes 0 → 1.
  float front = 1.12 - uShadow * 1.25;
  return smoothstep(front - 0.05, front + 0.05, vSweep + (vSweepNoise - 0.5) * 0.14);
}
`;

export function patchDragonMaterial(
  material: THREE.MeshStandardMaterial,
  uniforms: DragonUniforms,
  { bounds, fixedSweep }: SweepOptions
): void {
  const perMesh = {
    uBoundsMin: { value: bounds ? bounds.min.clone() : new THREE.Vector3(-1, -1, -1) },
    uBoundsMax: { value: bounds ? bounds.max.clone() : new THREE.Vector3(1, 1, 1) },
    uSweepFixed: { value: fixedSweep ?? -1 },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, perMesh);

    shader.vertexShader = VERTEX_HEADER + shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      {
        // Bind-pose coordinates: the source model faces -Z, so z runs head (0) → tail (1).
        vec3 nb = (position - uBoundsMin) / max(uBoundsMax - uBoundsMin, vec3(1e-4));
        float wingSpan = abs(nb.x - 0.5) * 2.0;
        vSweep = uSweepFixed >= 0.0 ? uSweepFixed : clamp(nb.z * 0.7 + wingSpan * 0.3, 0.0, 1.0);
        vSweepNoise = fract(sin(dot(position.xyz * 37.0, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
        vMembrane = membrane; // 0 on body, 1 on wing webbing (missing attribute reads as 0)
        vChest = chestGlow;
      }`
    ).replace(
      '#include <project_vertex>',
      /* glsl */ `#include <project_vertex>
      vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;`
    );

    shader.fragmentShader = FRAGMENT_HEADER + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `#include <map_fragment>
      float shadowLocal = shadowAmount();
      vec3 albedo = diffuseColor.rgb;
      {
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 obsidian = vec3(lum) * vec3(0.035, 0.04, 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, obsidian, shadowLocal);
        diffuseColor.rgb *= mix(0.04, 1.0, uReveal);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      /* glsl */ `#include <emissivemap_fragment>
      {
        totalEmissiveRadiance *= uEyeGlow;
        // Lava between the chest scales: the dark grooves of the skin texture glow, the plates don't.
        float albedoLum = dot(albedo, vec3(0.299, 0.587, 0.114));
        float groove = 1.0 - smoothstep(0.04, 0.3, albedoLum);
        totalEmissiveRadiance += uLavaColor * (groove * vChest * uLava * uReveal);
        float eyeLum = dot(totalEmissiveRadiance, vec3(0.299, 0.587, 0.114));
        totalEmissiveRadiance = mix(totalEmissiveRadiance, uShadowEyeColor * eyeLum * 2.2, shadowLocal);
        // Glowing seam where red turns to shadow.
        float seam = shadowLocal * (1.0 - shadowLocal) * 4.0;
        totalEmissiveRadiance += vec3(0.45, 0.75, 1.0) * seam * seam * 3.0 * step(0.001, uShadow) * step(uShadow, 0.999);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `{
        // Sit back behind the character: a little darker and less saturated, sinking into the
        // dark toward the ground. Applied before the rim so the back light stays vivid.
        // Cel shading: the light on the surface snaps to three flat tones (the skin texture and its
        // bump detail stay, so the scales still read), like the inked shading on the character.
        {
          vec3 base = max(outgoingLight - totalEmissiveRadiance, vec3(0.0));
          float light = dot(base, vec3(0.299, 0.587, 0.114)) / max(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.02);
          float q = clamp(light / uToonRange, 0.0, 1.0);
          float tone = mix(uToonTones.x, uToonTones.y, smoothstep(0.30, 0.34, q));
          tone = mix(tone, uToonTones.z, smoothstep(0.66, 0.70, q));
          outgoingLight = mix(outgoingLight, diffuseColor.rgb * (tone * uToonRange) + totalEmissiveRadiance, uToon);
        }
        float lit = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight = mix(outgoingLight, vec3(lit), uDesaturate) * uDim;
        // Toward the ground it sinks into the haze (not into black, which the haze would then lift
        // to a flat wash).
        outgoingLight = mix(uHazeColor, outgoingLight, mix(0.25, 1.0, smoothstep(uGroundY, uGroundY + uGroundFade, vWorldY)));
        outgoingLight = mix(outgoingLight, uHazeColor, uHaze);
        // What is added below (edge glow, light through the wings) is hazed too, or a hazed body
        // keeps fully bright edges and reads as a see-through outline.
        float clear = (1.0 - uRimHaze) * uAddDim;

        vec3 viewDir = normalize(vViewPosition);
        float facing = 1.0 - clamp(abs(dot(normal, viewDir)), 0.0, 1.0);
        float fresnel = pow(facing, mix(2.6, 4.8, shadowLocal));
        float breathe = 0.85 + 0.15 * sin(uTime * 2.2);
        float flame = 0.7 + 0.3 * sin(uTime * 3.1 + vSweep * 24.0) * sin(uTime * 1.7 + vSweepNoise * 6.0);
        vec3 rim = mix(uRimColor * breathe, uShadowRimColor * flame * 0.85, shadowLocal);
        // Thin webbing: a soft rim (it's mostly edge-on) instead of a hard glowing outline.
        // Edges turned toward the sun behind burn hotter than the rest of the outline.
        float behind = pow(clamp(dot(viewDir, -uBackLightDir), 0.0, 1.0), 1.6);
        outgoingLight += rim * fresnel * uRimStrength * mix(1.0, 0.45, vMembrane) * (1.0 + uBackRim * behind) * clear;

        // Translucency: light behind the membrane scatters through it toward the camera,
        // tinted by the skin (veins read darker). Strongest when the light is straight behind.
        float wrap = 0.35 + 0.65 * facing;
        // Only where the light really is behind this side of the membrane (the side facing the
        // viewer faces away from the light): otherwise, far off, where the view direction hardly
        // changes, every part of the wing glows alike, a flat sheet apart from the body.
        float through = clamp(-dot(normal, uBackLightDir), 0.0, 1.0);
        vec3 scatter = mix(diffuseColor.rgb * uBackLightColor * 1.8, uShadowRimColor * 0.35, shadowLocal);
        outgoingLight += scatter * behind * wrap * through * vMembrane * uReveal * clear;
      }
      #include <opaque_fragment>`
    );
  };
  material.customProgramCacheKey = () => `dragon-shadow-v11-${fixedSweep ?? 'sweep'}`;
  material.needsUpdate = true;
}


/**
 * The ink line: the body drawn again slightly inflated, back faces only, in one flat dark colour,
 * so a thin outline shows all round the silhouette (the classic "inverted hull" of cel shading).
 * `thickness` is in the mesh's own units; the wing webbing gets none, it is too thin to inflate.
 */
export function createOutlineMaterial(thickness: number, color: THREE.ColorRepresentation): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, fog: false });
  material.polygonOffset = true;
  material.polygonOffsetFactor = 1;
  material.polygonOffsetUnits = 1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThickness = { value: thickness };
    shader.vertexShader = ('uniform float uThickness;\nattribute float membrane;\n' + shader.vertexShader).replace(
      '#include <begin_vertex>',
      'vec3 transformed = position + normalize(normal) * uThickness * (1.0 - membrane);'
    );
  };
  material.customProgramCacheKey = () => 'dragon-outline-v1';
  return material;
}
