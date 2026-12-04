# Dragon wing rig (Blender)

Rebuilds `public/models/red-dragon.glb` from the original Sketchfab download
("Red Dragon" by GadgetHamster, CC-BY-4.0 — see `ATTRIBUTIONS.md`).

The source rig ships its wing-membrane bones (`wingHand.*` and the finger chains) parented to
the root — Blender constraints that glTF does not export — and only single-frame poses.
`wings.py` re-parents the wing hands under the forearms and authors these clips:

- `base`  — whole-body flight pose
- `flap`  — 1 s wing-beat loop (extended downstroke; elbow/wrist flex and finger fan-fold on the upstroke; lagged finger camber)
- `glide` — wings held out with slight dihedral
- `flare` — back-winging brake before touchdown (single frame)
- `stand` — landed stance, wings half open (single frame, from the source's `test` pose)

`complete_clips.py` runs first: the source clips key only some joints, which three.js leaves
at their current pose but Blender evaluates from rest. It adds rest keys for every joint so both
agree. At runtime only `flap` is played by the mixer; `flare` and `stand` are captured once as
poses and blended in by hand (`Dragon.tsx`).

```bash
# 1. Key every joint in every source clip
python3 scripts/blender/complete_clips.py path/to/red_dragon OUT_DIR/dragon-full

# 2. Rig + animation, on the completed copy (renders a review filmstrip into OUT_DIR as flap_*.png)
blender -b --factory-startup --python scripts/blender/wings.py -- OUT_DIR OUT_DIR/dragon-full/scene.gltf OUT_DIR/dragon-wings.glb

# 3. Web optimisation (56 MB → ~2.7 MB)
npx @gltf-transform/cli optimize OUT_DIR/dragon-wings.glb public/models/red-dragon.glb \
  --compress meshopt --texture-compress webp --texture-size 2048 --simplify false --join false --flatten false
```

Import note: the rig must be imported with `guess_original_bind_pose=False`, otherwise Blender
mis-guesses the bind pose of this FBX-converted rig and the mesh shatters.

After replacing the model, bump `?v=` in both `index.html` (preload) and `DRAGON_MODEL_URL` in
`src/app/components/dragon/Dragon.tsx`.

## Jaw roar

`jaw_roar.py` keys a looping roar on the jaw (closed → 38° open at frame 20 → closed, 40 frames)
with a 6° head lift. It first closes the mouth, since the imported poses hold it open: the jaw
turns until the lower teeth touch the upper teeth, then 10° more. The website plays the same roar
procedurally rather than as a baked clip: see `ROAR` in `src/app/components/dragon/choreography.ts`.
The jaw is a pure local-X hinge with the same axis in Blender and in the GLB. If the model changes,
rerun the script and copy the closed angle into `ROAR.closedJawDeg`: add the jaw's bind angle
(−56.1° here) to the Blender pose angle.

## Guardian pose (reared up)

`guard_pose.py` adds a reared-up pose for the landed dragon: hind feet kept on their marks (the
knees and ankles are solved to reach them), tail back on the ground, forelegs bent in front of the
chest, head brought back to its stance angle, wings raised and half folded, everything mirrored.
It writes two clips, `guard` (the held pose) and `guard_idle` (an 80-frame breathing loop), and
keeps the clips already in the file. Run it between steps 2 and 3:

```bash
blender -b --factory-startup --python scripts/blender/guard_pose.py -- OUT_DIR/dragon-wings.glb OUT_DIR/dragon-guard.glb OUT_DIR/guard-preview
```

The last argument is optional: front, side and three-quarter renders for judging the pose, and the
log reports the height gained and whether anything dips below the ground. Pass `-` as the output
to pose and preview without exporting. All angles are in SETTINGS at the top of the script.

# Sung Jinwoo (hero character)

`wanderer.py` builds `public/models/jinwoo.glb` and the poster `src/assets/jinwoo-poster.webp` from
"Shadowblade Wanderer", a textured model generated with Meshy AI (see `ATTRIBUTIONS.md`): one fused
mesh of 850k triangles with a base colour, normal and roughness texture, no rig. The script welds
it and drops crumbs, darkens the creases in the vertex colours (`INK`) so folds still read as drawn
lines under the website's flat cel shading (which multiplies the texture by them), reduces it to
`TARGET_FACES` triangles keeping the UVs, stands it on the floor facing forward, exports a GLB with
only the base colour texture, and renders the poster through the hero camera.

```bash
blender -b --factory-startup --python scripts/blender/wanderer.py -- path/to/wanderer.glb OUT_DIR review
npx @gltf-transform/cli resize --width 1024 --height 1024 OUT_DIR/jinwoo.glb OUT_DIR/a.glb
npx @gltf-transform/cli webp --quality 85 OUT_DIR/a.glb OUT_DIR/b.glb
npx @gltf-transform/cli meshopt OUT_DIR/b.glb public/models/jinwoo.glb
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/jinwoo-poster.png -o src/assets/jinwoo-poster.webp
```

`review` renders four views in the website's look to `OUT_DIR/review/`. Then:

- Copy the `FRAME {...}` line the script prints into `HERO.character.frame`
  (`src/app/components/dragon/hero.ts`). It is the poster's window around the model, and is what
  makes the live model stand exactly where the poster image sits in the page.
- Copy the `EYES {...}` line into `HERO.character.eyes.left` / `.right`: where the eye lights sit,
  in metres from between his feet (`EYES` in the script says where the eyes are on the source model).
- Bump `?v=` in `index.html` (preload) and in `CHARACTER_MODEL_URL`
  (`src/app/components/dragon/Character.tsx`).

The poster keeps the old artwork's proportions (`POSTER_ASPECT`) because the page's layout is
built around that box, and leaves `HEADROOM` above his head for the navigation bar. The look of
the live model (light, shadow tint, sheen, rim, outline) is set in `HERO.character`, not in Blender.
The model has no skeleton, so the website's `idle` and `arise` clips do not play; `Character.tsx`
still plays them from a model that has them.

## Previous character (no longer shipped)

`jinwoo.py` and `jinwoo_rig.py` built the earlier model from the Sketchfab sculpt "Sung Jinwoo"
by pgmugo1998 and a generated head: painted per vertex, rigged, with `idle` and `arise` clips. They
are kept for reference.

<details>
<summary>Original notes</summary>


Two scripts build `public/models/jinwoo.glb` and the poster `src/assets/jinwoo-poster.webp` from
two downloads: the Sketchfab sculpt "Sung Jinwoo" by pgmugo1998 (CC-BY-4.0, see
`ATTRIBUTIONS.md`), one fused mesh with no colours, UVs or rig, and a head generated with Meshy AI
(a GLB of the bust, untextured), which replaces the sculpt's own: that one has no face under its
fringe (the hair is the surface there, and the skin behind it was never finished).

`jinwoo.py` paints the sculpt per vertex: colours grow outward from seed points (`SEEDS`, `BOXES`)
and stop at creases, `LIMITS` fences each colour into a box, and the valleys are darkened so folds
still read as lines. It takes the sculpt's head off (its hair, and the skin above `HEAD['cut']`)
and puts the generated one on (`graft_head`): the bust's collar, shoulders and crumbs are dropped,
the rest reduced to `HEAD['faces']` triangles, painted hair and skin the same way from
`HEAD_SEEDS` (in the bust's own units: about 1.9 tall, eyes near z = 0, facing -y), scaled by
`HEAD['scale']`, set down at `HEAD['at']` (source units) with its chin where the sculpt's was and
its neck reaching into the coat's collar, where skin below `HEAD['neck']` is cut off. Before that
it cuts the arms and hands free of the coat they are sculpted into (`ARM_CUTS`: thin slots along
the joins; `free_hands`: the booleans need the sculpt without the head's shells), and after it
reduces the mesh to `TARGET_FACES`, stands it on the floor facing forward and renders the poster. `jinwoo-web.blend` is written before the export, for a look in Blender.
The eyes' lights (`HERO.character.eyes`) sit where the generated head's eyes stand on the
finished model, in metres.

`jinwoo_rig.py` gives that mesh a skeleton (`BONES`: 45 deforming bones, plus IK controls for
feet and hands), skin weights (bone heat for the body, then corrected: the freed arms follow only
arm bones, the coat's skirt and the hair get their own chains; the generated head, everything not
joined to the body, is rigid on the head bone, its neck blending to the neck bone over
`NECK_BLEND`), and two clips, `idle` and `arise`, and exports the skinned model
Meshopt-compressed.

```bash
blender -b --factory-startup --python scripts/blender/jinwoo.py -- path/to/sung_jinwoo/scene.gltf path/to/head.glb OUT_DIR
blender -b --factory-startup --python scripts/blender/jinwoo_rig.py -- OUT_DIR review
cp OUT_DIR/jinwoo.glb public/models/jinwoo.glb
# OUT_DIR/jinwoo-poster.png -> src/assets/jinwoo-poster.webp (any WebP encoder, keep the alpha channel)
```

`review` renders the rest pose, frames of both clips and four stress poses to `OUT_DIR/review/`:
look at them after any change to the bones, weights or clips. `OUT_DIR/jinwoo-rigged.blend` is the
rig, for opening in Blender. The clips are written as poses in `idle_pose` and `arise_poses`
(degrees about the model's own axes); the hand opens `ARISE_APEX` seconds into `arise`, which is
when the page shows the ARISE word.

The exporter's Meshopt compression keeps animated rotations to 8 bits, which makes the whole figure
tremble, so `jinwoo_rig.py` exports twice and puts the uncompressed keys into the compressed file
(`restore_precision`). Both clips leave the pelvis and legs alone: his legs are almost straight, and
any move of the hips makes the knees jump to keep the feet planted.

The sculpt's fingers are fused to each other, so each hand has one chain for the four fingers and
one for the thumb.

Then:

- Copy the `FRAME {...}` line the script prints into `HERO.character.frame`
  (`src/app/components/dragon/hero.ts`). It is the poster's window around the model, and is what
  makes the live model stand exactly where the poster image sits in the page.
- Bump `?v=` in `index.html` (preload) and in `CHARACTER_MODEL_URL`
  (`src/app/components/dragon/Character.tsx`).

The poster keeps the old artwork's proportions (`POSTER_ASPECT`) because the page's layout is
built around that box, and leaves `HEADROOM` above his head for the navigation bar. Colours are in
`PALETTE`. Seed coordinates are in the source model's units (about 1.9 tall, centred on the
origin). Add `paint` as a fourth argument to stop after painting (the head on); `OUT_DIR/jinwoo-painted.blend`
and `jinwoo-seeds.json` (where each seed landed) are written for review. The look of the live
model (light, shadow tint, sheen, rim, outline) is set in `HERO.character`, not in Blender.

</details>
