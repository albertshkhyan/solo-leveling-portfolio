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
lines under the website's flat cel shading (which multiplies the texture by them), stands it on the
floor facing forward, writes into the vertex colours' alpha how much the wind moves each vertex
(`wind`: the hem of his coat and his hair, found by where they hang; the website's vertex shader
sways them by it), reduces it to `TARGET_FACES` triangles keeping the UVs, exports a GLB with only
the base colour texture, and renders the poster through the hero camera.

```bash
blender -b --factory-startup --python scripts/blender/wanderer.py -- path/to/wanderer.glb OUT_DIR review
npx @gltf-transform/cli resize --width 1024 --height 1024 OUT_DIR/jinwoo.glb OUT_DIR/a.glb
npx @gltf-transform/cli webp --quality 85 OUT_DIR/a.glb OUT_DIR/b.glb
npx @gltf-transform/cli meshopt OUT_DIR/b.glb public/models/jinwoo.glb
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/jinwoo-poster.png -o src/assets/jinwoo-poster.webp
```

`review` renders four views in the website's look to `OUT_DIR/review/`, and four of the wind's
weights (`wind-*.png`: white where the wind moves him; the feet and the face must stay black). Then:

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
still plays them from a model that has them. Instead, ARISE is a second model (below).

## The other poses: ARISE and the System

`pose.py` builds his other poses from further Meshy AI generations of the same character (see
`ATTRIBUTIONS.md`), with the same steps as `wanderer.py`, each stood on the same spot
(`STAND_SOLES`: the `SOLES` line `wanderer.py` prints) so the website can change one into the
next in place: a sweep of shadow passes up him and behind it he is in the next pose
(`poseSweep` in `choreography.ts`; the look of the sweep in `HERO.character.arise`).

- `arise` — `public/models/jinwoo-arise.glb` from "Shadow Summoner": his arm out, commanding.
  Shown at the summon (`ARISE_POSE`), kept until he is clicked.
- `system` — `public/models/jinwoo-system.glb` from "Shadow Developer": holding his phone out.
  Shown when he is clicked after ARISE (`SYSTEM_POSE`), and kept. The website draws the System's
  status window over the phone's screen (`systemScreen.ts`, from `src/data/systemStatus.ts`),
  so the generation's own screen is never seen.

```bash
blender -b --factory-startup --python scripts/blender/pose.py -- path/to/generation.glb OUT_DIR POSE review
npx @gltf-transform/cli resize --width 1024 --height 1024 OUT_DIR/jinwoo-POSE.glb OUT_DIR/a.glb
npx @gltf-transform/cli webp --quality 85 OUT_DIR/a.glb OUT_DIR/b.glb
npx @gltf-transform/cli meshopt OUT_DIR/b.glb public/models/jinwoo-POSE.glb
```

The log ends with `HEAD`, where his head and face are: set the pose's `eyes` in `POSES` from it
(about 0.03 m above the nose and 0.03 m either side; check on `review/front.png`), then probe
their depth on the written file:

```bash
blender -b --factory-startup --python scripts/blender/pose.py -- OUT_DIR/jinwoo-POSE.glb OUT_DIR POSE probe
```

Copy the `EYES` line into `HERO.character.<pose>.eyes` (the eye lights move there with the sweep),
and for `system` the `SCREEN` line into `HERO.character.system.screen`: the phone's screen, found
as the flat face toward the viewer out in front of him (`PHONE_REGION`). Then bump the pose's
`?v=` in `ARISE_MODEL_URL` or `SYSTEM_MODEL_URL` (`src/app/components/dragon/Character.tsx`).

# Igris (the shadow knight who rises at ARISE)

`igris.py` builds `public/models/igris.glb` from "Azure Dreadknight", a textured model generated with
Meshy AI (see `ATTRIBUTIONS.md`): one fused mesh of 1.45M triangles with a base colour, normal and
roughness texture, no rig. It runs the same steps as `wanderer.py` (weld, drop crumbs, ink the creases,
reduce to `TARGET_FACES`, keep only the base colour), but stands him with the point between his soles
at the origin (his sword and cape sweep out to his left, so the middle of his bounds is not where he
stands) and scales him by `SCALE`, a head taller than the character.

```bash
blender -b --factory-startup --python scripts/blender/igris.py -- path/to/dreadknight.glb OUT_DIR review
npx @gltf-transform/cli resize --width 1024 --height 1024 OUT_DIR/igris.glb OUT_DIR/a.glb
npx @gltf-transform/cli webp --quality 85 OUT_DIR/a.glb OUT_DIR/b.glb
npx @gltf-transform/cli meshopt OUT_DIR/b.glb public/models/igris.glb
```

Copy the `EYES {...}` line it prints into `HERO.igris.eyes.left` / `.right`
(`src/app/components/dragon/hero.ts`): where the standing model's eye lights sit. Then give him his
kneel (below), which also rewrites `igris.glb` with the wind's weights.

## Kneeling, standing, and the wind (the shadow guardian)

`igris_kneel.py` gives that model a skeleton (`BONES`: bone-heat weights on a welded copy, corrected
by region: the sword rigid in his left hand, the cape and the plume on their own chains, the legs
never following the cape), poses it kneeling, and exports a second still model,
`public/models/igris-kneel.glb`. The website changes one still into the other with a sweep of shadow
(`IGRIS_STAND` in `choreography.ts`, `Igris.tsx`), as it does for the character's poses: no skeleton
is shipped, the rig stays in `OUT_DIR/igris_rig.blend`. Both exports also carry in their vertex
colours' alpha how much the wind moves each vertex (the plume and the cape; nothing of the armour),
as `wanderer.py` does for the character.

```bash
blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR probe         # where his parts are: PARTS_*.png
blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR rig review    # skeleton and weights: igris_rig.blend, stress poses in rig_review/
blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR kneel review  # igris-kneel.glb, views in kneel_review/
blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR stand         # igris-stand.glb (with the wind's weights) and igris-portrait.png
node scripts/models/pack-glb.mjs OUT_DIR/igris-kneel.glb public/models/igris-kneel.glb
node scripts/models/pack-glb.mjs OUT_DIR/igris-stand.glb public/models/igris.glb
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/igris-portrait.png -o src/assets/igris-portrait.webp
```

The exports are uncompressed; `pack-glb.mjs` quantises and Meshopt-compresses them as
`gltf-transform meshopt` would, with the meshoptimizer the site already depends on (no network
install). The shipped `igris.glb` is the `stand` output, so the two stills have the same
proportions, texture and placement, and the sweep between them shows no seam.

The kneel is a knight's: the left knee up, the right knee, the right foot and the sword's point on
the ground, the head bowed. The model's arms are short for its torso, so a fist on the ground would
lay his chest on his knee; the right fist rests on the raised knee instead (`KNEEL`, with the heights
aimed for in `GROUND_AIM`; the log's `GROUND` line says what touches the ground, and the right shin
dips a few centimetres below it, which the page hides under the pool). Then:

- Copy the `kneel` log's `EYES {...}` line into `HERO.igris.kneel.eyes` (`hero.ts`) and into
  `IGRIS_EYES` in `summon.py` (whose axes are Blender's: x, -z, y): he rises kneeling, in the video
  and on the page.
- Bump `?v=` in `IGRIS_KNEEL_MODEL_URL` and `IGRIS_MODEL_URL` (`src/app/components/dragon/Igris.tsx`).
- Re-render the summon video (below): `summon_scene.py` puts `igris-kneel.glb` in it when the file
  exists, and `igris.glb` otherwise.

The look of the living guardian (the hull of shadow-flame, the breathing and sway, the contact
shadow, the wisps, the wind in the plume and cape) is set in `HERO.igris`, not in Blender
(`Igris.tsx`, `ShadowAura.tsx`).

He rises in the summon video, kneeling: `summon_scene.py` puts him at `IGRIS_LOC` (behind the
character, on the camera's side), and `summon.py` keys the rise (`IGRIS_*`: the pool, the rise, the smoke and sparks,
his eyes). After changing either, rebuild and re-render the video (`SUMMON_OUT_DIR` overrides the work
folder, `~/solo-leveling-summon`):

```bash
blender -b --factory-startup --python scripts/blender/summon_scene.py -- OUT_DIR
blender -b --factory-startup OUT_DIR/summon_scene.blend --python scripts/blender/summon.py -- build
blender -b --factory-startup OUT_DIR/summon.blend --python scripts/blender/summon.py -- render
cp OUT_DIR/summon.webm OUT_DIR/summon.mov public/video/
```

`build` checks that he stays out of the left of the frame kept for the page's text, and prints an
`IGRIS {...}` line: copy it into `HERO.igris.place`. It is where the video leaves him, which is where
the page keeps him kneeling once the video has played, and where he rises when the live scene plays
the summon instead (the timings are the same frames, `IGRIS_RISE` in `choreography.ts`). Bump `?v=`
in `SUMMON_VIDEO` (`src/app/components/summonVideo.ts`) after a new render.

## More shadows: the army's cards

`shadow.py` builds the rest of the shadow army from further Meshy AI generations (see
`ATTRIBUTIONS.md`), one entry of `SHADOWS` each. It takes Igris's steps (weld, drop crumbs, ink the
creases, stand between the soles, scale), then renders from the full-resolution mesh:

- **The Skills card's picture**: straight on through a long lens, his feet (or his robe's lowest
  tendril) on the bottom edge, the pool's surface on the card; transparent. The log warns if he is
  wider than `CARD_MAX_ASPECT`, past which the card's box shrinks him to fit its width rather than
  its height. The look is the cards' painted one in the site's cel manner: the texture darkened to
  near black with a hard step to a deep violet shadow (`body`, `shade`), its lightest parts glowing
  (`lift`, `bright`, by bands of the texture's linear luminance), the armour's sharp edges drawn as
  lines of light (`edge`, from `RIDGE`), and a thin rim. A second render of the glowing parts alone
  is blurred at `BLOOM_PX` and screened over the first (screened, not added: what is already bright,
  a mask or a collar of skulls, keeps its detail rather than burning to white), so the light also
  spills past his outline as a soft halo in the picture's alpha.
- **His portrait** for the System's window, square, bloomed the same way.
- **The model for the live scene**: reduced to `faces`, base colour only (1024² WebP), no wind yet.
  It is not on the page until the shadows stand there live.

```bash
blender -b --factory-startup --python scripts/blender/shadow.py -- NAME path/to/generation.glb OUT_DIR [review]
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/NAME-card.png -o src/assets/soldier-N.webp
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/NAME-portrait.png -o OUT_DIR/NAME-portrait.webp
node scripts/models/pack-glb.mjs OUT_DIR/NAME.glb OUT_DIR/NAME-packed.glb
```

`OUT_DIR/NAME-card-raw.png` and `NAME-card-glow.png` are the two renders the card is bloomed from,
for judging the look. Where he stands: the log names each foot it found, and the point between the
soles is midway between them, so one heel standing higher does not pull it to one side. A shadow
who floats (`'ground': 'hem'`) has no soles: his point is under the middle of his whole figure
across, and of his robe's lower part front to back, at his lowest.

| Shadow | Generation | Card | State |
|---|---|---|---|
| `sovereign` | "Voidwing Sovereign" (1.65M triangles, 61 MB) | 1, Frontend Engineering | card and portrait done; one heel stands 4 cm higher |
| `archmage` | "Voidborne Archmage" (1.37M triangles, 50 MB) | 5, Performance & Scalability | card and portrait done; floats |
| `beru` | "Abyssal Frost Monarch" (1.13M triangles, 43 MB) | 6, AI Engineering | card and portrait done; the card is a draft (development builds only) until its content is written |

To bring one into the live scene: find its regions with `igris_kneel.py`'s `probe`, write its
`BONES` and poses, and write its wind's weights. On the page, the shadow materials, the aura hull,
the wisps and the contact shadow (`Igris.tsx`, `ShadowAura.tsx`) are what a second shadow would
reuse; the scene's hit test (`DragonScene.tsx`) finds any mesh tagged `userData.actor`.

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
