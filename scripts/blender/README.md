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
  --compress meshopt --texture-compress webp --texture-size 1024 --simplify false --join false --flatten false

# 4. Check it has what the page needs (clips, bones) and is in budget
node scripts/models/validate-figure.mjs public/models/red-dragon.glb --kind dragon
```

The dragon stands far back on the page, so 1024 px textures are enough (2048 shipped 3.2 MB, 1024
ships 2.1 MB). The shipped file was halved from the 2048 build by re-encoding its four WebP images
(normal map at quality 90, the others at 85), with the geometry and clips left untouched.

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

## Landed pose (prowl, on all fours)

`guard_pose.py` writes the landed dragon's held pose, the `guard` clip, which `Dragon.tsx` holds
once the landing ends (the landing already levels out nose-up, so the forefeet come down by
themselves). `STANCE = "prowl"` is a quadruped stance: body near level (`PROWL_PITCH_DEG`), hips
crouched (`PROWL_CROUCH`) and chest lowered (`PROWL_CHEST_DROP`), all four feet planted (the
`hand.*` and `foot.*` bones are root-level IK targets; the legs are solved to them), forelegs under
the shoulders, neck reaching forward with the head a little up (`PROWL_NECK_*`, `PROWL_HEAD_UP_DEG`),
wings folded up along the back (`WING_ELEVATION_DEG`), and the tail straightened back so its tip
sits at `PROWL_TAIL_TIP` of the hips' height. `STANCE = "guard"` keeps the old reared-up pose. The
idle breathing is procedural (`breathPose` in `Dragon.tsx`), so it needs no clip.

```bash
blender -b --factory-startup --python scripts/blender/guard_pose.py -- OUT_DIR/dragon-wings.glb OUT_DIR/dragon-prowl.glb OUT_DIR/guard-preview
# Put just the new clip into the shipped model, without re-encoding its textures:
node scripts/models/graft-clips.mjs public/models/red-dragon.glb OUT_DIR/dragon-prowl.glb public/models/red-dragon.glb guard --drop guard_idle
```

The preview folder is optional: front, side and three-quarter renders, and the log reports what
dips below the ground (a wing fingertip a couple of centimetres under is fine). `graft-clips.mjs`
matches the animated nodes by name and replaces a clip of the same name. Bump `?v=` in
`DRAGON_MODEL_URL` (`Dragon.tsx`) and the preload in `index.html`. The summon scene holds the dragon
in this pose, and the page sizes the dragon by where its head is there: run the scene's `build` again
(below) and copy the new `DRAGON` line.

# Sung Jinwoo (hero character)

`wanderer.py` builds his model, `sources/models/jinwoo.glb`, from "Shadowblade Wanderer", a textured
model generated with Meshy AI (see `ATTRIBUTIONS.md`): one fused mesh of 850k triangles with a base
colour, normal and roughness texture, no rig. The script welds it and drops crumbs, darkens the
creases in the vertex colours (`INK`) so folds still read as drawn lines under the website's flat cel
shading (which multiplies the texture by them), stands it on the floor facing forward, writes into
the vertex colours' alpha how much the wind moves each vertex (`wind`: the hem of his coat and his
hair, found by where they hang; the website's vertex shader sways them by it), reduces it to
`TARGET_FACES` triangles keeping the UVs, exports a GLB with only the base colour texture, and
renders a poster through the hero camera. `sources/models/` holds the two models the website's
character is built from; the website does not serve them.

```bash
blender -b --factory-startup --python scripts/blender/wanderer.py -- path/to/wanderer.glb OUT_DIR review
npx @gltf-transform/cli resize --width 1024 --height 1024 OUT_DIR/jinwoo.glb OUT_DIR/a.glb
npx @gltf-transform/cli webp --quality 85 OUT_DIR/a.glb OUT_DIR/b.glb
npx @gltf-transform/cli meshopt OUT_DIR/b.glb sources/models/jinwoo.glb
```

`review` renders four views in the website's look to `OUT_DIR/review/`, and four of the wind's
weights (`wind-*.png`: white where the wind moves him; the feet and the face must stay black). Then:

- Copy the `FRAME {...}` line the script prints into `HERO.character.frame`
  (`src/app/components/dragon/hero.ts`) and `POSTER_FRAME` (`rig_character.py`). It is the poster's
  window around the model, and is what makes the live model stand exactly where the poster image
  sits in the page.
- Copy the `EYES {...}` line into `HERO.character.eyes.left` / `.right`: where the eye lights sit,
  in metres from between his feet (`EYES` in the script says where the eyes are on the source model).
- Then stand him on both feet and rig him (below): the website shows the rigged character
  (`public/models/jinwoo-rig.glb`), not this model, and its poster is the rigged character's.

## Standing on both feet (`stand_pose.py`)

The sculpt stands mid-step (one heel raised, the other foot lifted behind). `stand_pose.py` stands
him on both feet before shipping: it rigs the legs temporarily (the same bone heat as
`summon_scene.build_character`, with each shoe held rigid on its foot), lowers the hips by
`PELVIS_DROP` so the knees stay a little bent, sets the feet `FEET_APART` with the left `LEFT_BACK`,
solves each leg (two-bone IK; the shin may lengthen up to `MAX_STRETCH` where the sculpt's leg is
short), turns each shoe toes-forward and pitches it so heel and toe touch the floor, then bakes the
pose into the mesh and exports, as `wanderer.py` does:

```bash
blender -b --factory-startup --python scripts/blender/stand_pose.py -- path/to/jinwoo-sculpt.glb OUT_DIR review
node scripts/models/pack-glb.mjs OUT_DIR/jinwoo.glb sources/models/jinwoo.glb
```

The input is the unposed sculpt (the output of `wanderer.py`). `review` renders the legs before and
after to `OUT_DIR/review/`; the log reports each foot's heel and toe height (`STAND_DEBUG=1` traces
the solve). Then copy `FRAME` into `HERO.character.frame` and `POSTER_FRAME`, lower `HERO.eyes` by
the `DROP` it prints, and in `summon_scene.py` set `BODY_DROP` to `DROP` and the `thigh_*`/`shin_*`
entries of `BONES` to its `LEGS` line, so the summon scene's skeleton, which the rigged character
takes for his body, fits the standing model. Then rig him again (below).

The poster keeps the old artwork's proportions (`POSTER_ASPECT`) because the page's layout is
built around that box, and leaves `HEADROOM` above his head for the navigation bar. The look of
the live model (light, shadow tint, sheen, rim, outline) is set in `HERO.character`, not in Blender.
The model has no skeleton: `rig_character.py` (below) gives it one, and the clips the website plays.

## ARISE (`pose.py`)

`pose.py` builds his ARISE pose, `sources/models/jinwoo-arise.glb`, from a further Meshy AI
generation of the same character, "Shadow Summoner" (see `ATTRIBUTIONS.md`): his left arm out
toward the viewer, the hand open, commanding. It takes the same steps as `wanderer.py`, and stands
him on the same spot (`STAND_SOLES`: the `SOLES` line `wanderer.py` prints), so the two models
measure alike. The website does not show it: the rigged character (below) takes its left hand, and
takes its pose on his own skeleton.

```bash
blender -b --factory-startup --python scripts/blender/pose.py -- path/to/generation.glb OUT_DIR arise review
npx @gltf-transform/cli resize --width 1024 --height 1024 OUT_DIR/jinwoo-arise.glb OUT_DIR/a.glb
npx @gltf-transform/cli webp --quality 85 OUT_DIR/a.glb OUT_DIR/b.glb
npx @gltf-transform/cli meshopt OUT_DIR/b.glb sources/models/jinwoo-arise.glb
```

Then rig him again (below).

## One rigged character (`rig_character.py`)

The website shows him as one rigged model, `public/models/jinwoo-rig.glb`: the standing model's
mesh on one skeleton, with the clips he plays. He moves into each pose; no other model of him is
loaded or shown, and the poster shown while he loads is a render of his first frame.

```bash
blender -b --factory-startup --python scripts/blender/audit_character.py -- OUT_DIR sources/models/jinwoo.glb sources/models/jinwoo-arise.glb
blender -b --factory-startup --python scripts/blender/rig_character.py -- sources/models/jinwoo.glb sources/models/jinwoo-arise.glb OUT_DIR review poster
node scripts/models/pack-rig.mjs OUT_DIR/jinwoo.glb public/models/jinwoo-rig.glb
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/jinwoo-poster.png -o src/assets/jinwoo-poster.webp
```

`audit_character.py` measures both models for rigging: to the log, `OUT_DIR/audit.json`, and a sheet
of close views of their left arms, `OUT_DIR/audit.png`. Neither can be rigged as it is. The
standing model is one fused surface: his left upper arm is joined to the coat's side by a thin neck
of surface (about 1.29–1.37 m up), his forearm runs into the coat's pocket and is one surface with
it (the bare forearm is free of the coat for only about 4 cm below the cuff), and inside the pocket
there is no hand. The ARISE model's left hand is whole, with five free fingers, but it is larger
than his, and that model holds no dagger. So `rig_character.py` operates first:

1. the dagger's tip and the coat's hem are cut free of the coat and the trousers, as in the summon
   scene (`summon_scene.free_parts`);
2. the neck between his upper arm and the coat is cut through, and both sides are closed: the
   sleeve's inner side, and the coat's;
3. the forearm is cut off just before it touches the pocket, and the pocket's hole is closed;
4. the ARISE model's open left hand is grafted on, scaled down to a hand of his size (`HAND_LENGTH`:
   by about 0.72), its pixels copied into rows added to his texture, on a new length of forearm
   lofted from his cut. It is placed so that in the ARISE pose it is where the ARISE model's hand is.

Then the skeleton (35 bones: `summon_scene`'s for the body and legs, the left arm fitted to the
mesh, two forearm twist bones, three bones in each finger of the left hand), the weights (bone heat,
then rules: the arm moves apart from the coat, the hand by its finger bones, the dagger rigid in
his right hand), the poses, and the clips, in seconds (`CLIP_TIMES`):

| Clip | s | |
| --- | --- | --- |
| `Idle_Loop` | 4.0 | standing, his left hand in the pocket (`fit_idle` turns the forearm, wrist and fingers until the least of it shows), breathing |
| `Idle_To_Arise` | 1.3 | he pulls the hand out and thrusts it toward the viewer, open at `ARISE_APEX` (1.0) |
| `Arise_Loop` | 3.0 | the ARISE model's pose, held, breathing |
| `Arise_To_System` | 1.2 | the elbow comes down, the forearm stays out and turns until the palm is up, the fingers easing |
| `System_Loop` | 3.0 | his hand held out, palm up, breathing |
| `System_To_Idle` | 1.3 | the hand lowered back into the pocket |

It writes `OUT_DIR/jinwoo.glb` (skinned and uncompressed, about 9.6 MB); `review` renders the poses,
close views and the wind's weights in the website's look to `OUT_DIR/review/` (`poses.png`,
`close.png`, `wind.png`, and `arise-compare.png`: his ARISE beside the ARISE model's), and
`surgery` the surgery too. `poster` renders the website's poster, `OUT_DIR/jinwoo-poster.png`: his
first frame on the page (`Idle_Loop` at 0 s), so the live model takes over from it in the same pose,
in the window the page's layout is built on (`POSTER_FRAME`, which is `HERO.character.frame`; the
log's `FITS` line is the window fitted round this pose, for comparison). Two runs can differ by a
vertex (the log's `LOADED` line), which no render shows: their posters match to 1/255. `pack-rig.mjs` packs it as `pack-glb.mjs` packs the still models
(16-bit positions, 8-bit normals, joints and weights, Meshopt), moves the positions' dequantisation
into the skin's inverse bind matrices, and drops the clips' channels that never leave the rest
pose: about 1.7 MB. Then:

- Copy the `PALM` line the log ends with into `HERO.character.system.palm` / `.facing`: where his
  palm is, and the way it faces, at rest on the `hand_L` bone.
- If `CLIP_TIMES` or `ARISE_APEX` change, change `RIG` in `choreography.ts` to match (`ariseS`,
  `apex`): the summon and the System are timed to them.
- Bump `?v=` in `CHARACTER_MODEL_URL` (`src/app/components/dragon/Character.tsx`) and in the preload
  in `index.html`.

In the idle pose none of the hand shows from in front, his left, above or below; from his right,
15.6° round, about a dozen vertices of the wrist do (the website turns him 12° at most).

On the website `Character.tsx` loads him once and plays the clips with one `AnimationMixer`.
`nextRigState` (`choreography.ts`) chooses what comes next; a gesture (`Idle_To_Arise`,
`Arise_To_System`, `System_To_Idle`) plays once and finishes before the next begins, and each change
blends over `RIG.blendIn` (into a gesture) or `RIG.blendOut` (into a loop). At the summon, on every
screen, he plays `Idle_To_Arise` from the click and holds `Arise_Loop`. As his hand opens on the
word, light bursts from his palm and stays where it went off: two rings and sparks
(`AriseBurst.tsx`, timed by `ariseBurst` in `choreography.ts`, its look in `HERO.character.burst`).
Clicked, he plays `Arise_To_System` (from idle, through
`Idle_To_Arise` first): blue and violet energy gathers over his palm (`PalmEnergy.tsx`, on the
`hand_L` bone at `HERO.character.system.palm`; its look in `.energy`), and the System's profile
window materialises out of it (`SystemProfileWindow.tsx`, from `src/data/systemStatus.ts`; placed
beside the hand by `placeSystemWindow`, `systemDom.ts`), timed from the clip's start by
`SYSTEM_OPEN`. Closed, he plays `System_To_Idle`. The eye lights hang on the `head` bone. With
reduced motion he changes pose without moving: each state is its loop's first frame, held, and
nothing bursts.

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
(`IGRIS_STAND` in `choreography.ts`, `Igris.tsx`): no skeleton is shipped, the rig stays in `OUT_DIR/igris_rig.blend`. Both exports also carry in their vertex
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

- Copy the `kneel` log's `EYES {...}` line into `HERO.igris.kneel.eyes` (`hero.ts`): he rises
  kneeling. `IGRIS_EYES` in `summon.py` (whose axes are Blender's: x, -z, y) is the same, for the
  summon scene's renders.
- Bump `?v=` in `IGRIS_KNEEL_MODEL_URL` and `IGRIS_MODEL_URL` (`src/app/components/dragon/Igris.tsx`).

The look of the living guardian (the hull of shadow-flame, the breathing and sway, the contact
shadow, the wisps, the wind in the plume and cape) is set in `HERO.igris`, not in Blender
(`Igris.tsx`, `ShadowAura.tsx`).

## The summon scene (`summon_scene.py`, `summon.py`)

The page's summon is live on every screen: the rigged character raises his hand in his ARISE clip,
the dragon roars, and Igris rises kneeling out of a pool of shadow, on beats authored at 30 fps
(`IGRIS_RISE` in `choreography.ts`). The page plays no video of it. It once cross-faded to a render
of this scene, which had its own copy of the character; the rigged character replaced it. `summon.py`
can still render the sequence, but the page takes only the lines `build` prints, which place Igris
and the dragon (`SUMMON_OUT_DIR` overrides the work folder, `~/solo-leveling-summon`):

```bash
blender -b --factory-startup --python scripts/blender/summon_scene.py -- OUT_DIR
blender -b --factory-startup OUT_DIR/summon_scene.blend --python scripts/blender/summon.py -- build
```

`summon_scene.py` puts Igris at `IGRIS_LOC` (behind the character, on the camera's side), and
`summon.py` keys his rise (`IGRIS_*`: the pool, the rise, the smoke and sparks, his eyes). `build`
checks that he stays out of the left of the frame kept for the page's text, and prints an
`IGRIS {...}` line: copy it into `HERO.igris.place`, where the page has him rise and kneel. The
scene's skeleton for the character, its cuts and its weight rules are also the rigged character's
(`rig_character.py` imports them): after changing them, rig him again.

### The dragon's place

The dragon stands far back in the middle of the frame (`DRAGON_LOC`, `DRAGON_SCALE`,
`DRAGON_YAW_DEG` in `summon_scene.py`), and the page places its dragon from the scene's. `build`
prints a `DRAGON {...}` line: copy it into `HERO.layout.place` (`src/app/components/dragon/hero.ts`).
The page lays the scene's frame flat over the character image's box, and fits its dragon to two
points on it: the ground under its chest (`x`, `y`) and its head bone (`headY`), at the scene's
depth (`depth`, for the fog). The page's horizon sits lower than this camera's, so the dragon's feet
are 0.8 m under this scene's ground (which only previews show): there they meet the page's. `build`
reports how far left the dragon reaches but does not fail on it: the dragon is drawn under the text
column, so its wings may pass behind the text. Renders leave the dragon out (`VIDEO_DRAGON = False`
in `summon.py`); its rig is still built and posed, for this line and for where the lightning
strikes.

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
- **The model his card shows live**: reduced to `faces` (50k: the card shows him about 300 px tall),
  base colour only (1024² WebP), the inked creases in COLOR_0 and the lit edges in its alpha.
  `model` as the last argument writes this alone, skipping the two renders.

```bash
blender -b --factory-startup --python scripts/blender/shadow.py -- NAME path/to/generation.glb OUT_DIR [review|model]
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/NAME-card.png -o src/assets/soldier-N.webp
cwebp -q 82 -alpha_q 100 -exact OUT_DIR/NAME-portrait.png -o OUT_DIR/NAME-portrait.webp
node scripts/models/pack-glb.mjs OUT_DIR/NAME.glb public/models/army/NAME.glb
```

On the page (`src/app/components/army/SoldierModel.tsx`), a card whose soldier has a `model` rises
with his picture as every card does; his model loads meanwhile and, once he stands, fades in over
the picture. It is drawn in the picture's look, its values copied from `SHADOWS[NAME]['card']`
(the cel step and light of the site's `cel.ts`), and framed as the picture is: the same lens, his
soles on the pool, his whole height in the box. The picture's bloom has no live counterpart, so
what glows is brighter by `CARD.glow` and a CSS halo in his rim's colour surrounds him. While his
card is on screen he turns slowly from side to side by himself (`CARD.sway`), so he reads as a
figure rather than a picture; he turns toward the pointer over his card instead, and a little with
the page as it scrolls; with reduced motion he stands still. Each card has its own canvas, drawn
only on demand: frames while his card is on screen (at most `CARD.touchFps` a second on a touch
screen), none once it is off. Without WebGL, or where the browser asks to
spare data, the card keeps its picture; a model that fails to load leaves the picture too.

`OUT_DIR/NAME-card-raw.png` and `NAME-card-glow.png` are the two renders the card is bloomed from,
for judging the look. Where he stands: the log names each foot it found, and the point between the
soles is midway between them, so one heel standing higher does not pull it to one side. A shadow
who floats (`'ground': 'hem'`) has no soles: his point is under the middle of his whole figure
across, and of his robe's lower part front to back, at his lowest.

| Shadow | Generation | Card | State |
|---|---|---|---|
| `sovereign` | "Voidwing Sovereign" (1.65M triangles, 61 MB) | 1, Frontend Engineering | picture, portrait and live model (0.74 MB); one heel stands 4 cm higher |
| `warlord` | "Frostfire Warlord" (1.67M triangles, 58 MB) | 4, System Architecture | picture, portrait and live model (0.73 MB); his shield and mace make him wider than a card's box at its narrowest, where he fills about 78% of its height |
| `archmage` | "Voidborne Archmage" (1.37M triangles, 50 MB) | 5, Performance & Scalability | picture, portrait and live model (0.69 MB); floats |
| `colossus` | "Frostfang Colossus" (1.25M triangles, 46 MB) | 6, AI Engineering | picture, portrait and live model (0.71 MB); the card is a draft (development builds only) until its content is written |
| `reaper` | "Crimson Winged Reaper" (1.01M triangles, 41 MB) | 2, Mobile Engineering | picture, portrait and live model (0.70 MB); hovers; his wings make him wider than a card's box, where he fills about 70% of its height |
| `voidflame` | "Voidflame Titan" (1.22M triangles, 48 MB) | 7, Testing & Quality | picture, portrait and live model (0.85 MB: his busy fire keeps the texture large); the card is a draft (development builds only) until its content is written; he is its summon in the hero too |
| `knight` | "Azure Shadow Knight" (1.26M triangles, 47 MB) | 3, Backend & APIs | picture, portrait and live model (0.75 MB); in the hero, the card's summon is Igris |

To bring one into the live scene: find its regions with `igris_kneel.py`'s `probe`, write its
`BONES` and poses, and write its wind's weights. On the page, the shadow materials, the aura hull,
the wisps and the contact shadow (`Igris.tsx`, `ShadowAura.tsx`) are what a second shadow would
reuse; the scene's hit test (`DragonScene.tsx`) finds any mesh tagged `userData.actor`.

# Preparing a new figure (any compatible GLB)

`scripts/models/prepare-figure.mjs` takes a textured GLB (one figure with a base colour texture and
no rig: a Meshy AI generation, for example) and prepares it for the hero's figure slots. It runs
the steps above, imported from their scripts rather than copied (`wanderer.load`/`base_colour`/`ink`/
`reduce`, `shadow.stand`/`place`, `igris_kneel.vertex_colours`/`export`/`review_views`/`parts_review`,
`igris.probe_eyes`), then `pack-glb.mjs`, then `validate-figure.mjs`. It works in a work folder and
**never writes into `public/` or `src/`** (it refuses an `--out` there): you choose a candidate and
copy it in by hand.

```bash
# 1. First pass: kneel slot, height matched to the shipped kneel; eyes are estimated
npm run figure:prepare -- --input ~/Downloads/SOURCE.glb --name NAME --pose kneel \
  --match-height public/models/igris-kneel.glb

# 2. Read the eyes off OUT/preview/eyes.png (5 cm grid; report.md gives the pixel-to-metre mapping) and rerun
npm run figure:prepare -- --input ~/Downloads/SOURCE.glb --name NAME --pose kneel \
  --match-height public/models/igris-kneel.glb --eye-left=0.043,0.885 --eye-right=-0.007,0.873

# 3. If the report says the eyes are not at the shipped model's height, run the command it prints
#    (scaling is about the origin, so it scales the eye anchors with him), e.g.
npm run figure:prepare -- --input ~/Downloads/SOURCE.glb --name NAME --pose kneel \
  --height=1.736 --eye-left=0.050,1.030 --eye-right=-0.008,1.016

# Check a kneel/stand pair, or any GLB, on its own
npm run figure:validate -- OUT/NAME.glb --pose kneel --pair public/models/igris.glb
```

Write values that may be negative with `=` (`--eye-right=-0.007,0.873`), or they read as flags.
`OUT` defaults to `~/solo-leveling-summon/figures/NAME`. It holds:

| File | What |
|---|---|
| `NAME.glb` | the candidate: quantised, Meshopt-compressed, WebP base colour (about 1.3 MB at 120k triangles) |
| `NAME.raw.glb` | Blender's uncompressed export (`--skip-blender` re-packs and re-validates it) |
| `report.md`, `report.json` | the checks, the numbers, the eye anchors, and the commands to integrate it |
| `blender-report.json`, `blender.log` | what Blender did: scale, origin, region counts, wind, eyes |
| `preview/` | `front/back/left/right/threequarter.png` in the site's look; `wind-*.png` (white moves: the armour, face and feet must be black); `PARTS_*.png` (yellow steel, blue cape, red plume); `eyes.png` (the head on a 5 cm grid, the anchors in magenta); `sheet.png` (all of them) |

| Option | Default | What |
|---|---|---|
| `--input`, `--name`, `--out` | | source GLB; output name (from the file name); work folder |
| `--pose stand\|kneel` | `stand` | the slot: sets the origin (`soles` / `torso`), the height range checked and the reference |
| `--faces N` | 120000 | triangle budget (the shipped Igris has 120k; the army's cards use 50k) |
| `--scale S` / `--height M` / `--match-height REF` | 1 | metres per source unit, or the height (plume included), or another GLB's height |
| `--up`, `--forward`, `--yaw` | `+z`, `-y`, 0 | the source's axes after Blender's glTF import (a normal glTF needs neither), and a turn |
| `--origin` | `auto` | `soles` (between the feet, as `shadow.stand`), `hem` (floating), `torso` (kneeling), `bounds`, or `X,Y` in source units |
| `--tuck-right=X,K,Z`, `--tuck-left=X,K,Z` | | shorten what trails out to one side near the ground (a cape's tail): everything more than X m out and below Z m is pulled in to K of its reach, no hole cut. The Crimson kneel uses `0.55,0.2,0.3` so he clears the text in the summon scene |
| `--ink A` | 0.45 | how dark the creases are inked into COLOR_0 |
| `--wind on\|off`, `--wind-strength K` | on, 1 | the wind's weights in COLOR_0's alpha |
| `--plume red\|any\|none`, `--plume-above F` | red, 0.6 | the plume: red strands above that share of the body's height |
| `--cape-top`, `--cape-behind`, `--cape-side` | 0.82, 0.07, 0.17 | the cape: below the shoulders, and that far behind or beside the torso (shares of the body's height) |
| `--ground-fade A,B` | 0.04,0.3 | no wind below A metres, full above B (cloth on the ground does not slide) |
| `--eye-left=X,Y`, `--eye-right=X,Y`, `--eye-ahead` | estimate, 0.01 | eye anchors on the front view in metres (x to his left, y up); depth is probed |
| `--texture PX` | 1024 | base colour size; normal and roughness maps are dropped (the cel shader reads only the base colour) |
| `--pair OTHER.glb` | | check that this and OTHER can be swapped by the sweep (same texture size and attributes, kneel 45–90% of the stand, same spot, both in the wind) |
| `--reference REF\|none` | `public/models/igris[-kneel].glb` | compare height, eyes, size and wind with a shipped model |
| `--no-review`, `--skip-blender`, `--blender PATH` | | skip the renders; only re-pack and validate; the Blender binary |

What the cape and plume finder assumes: one figure facing -Y, the plume a saturated red high up
(`--plume any` takes everything above `--plume-above`, `none` turns it off), the cape hanging
behind or out beside the torso below the shoulders, and pale steel (the blade) never in the wind.
Check `PARTS_*.png` and `wind-*.png` on every new source; the shares on the command line move the
boundaries. A model already in the kneeling pose is prepared as a still for the kneel slot as it
is; rigging a standing model into a kneel (as `igris_kneel.py` does for Igris) needs that model's
own `BONES` and `KNEEL`, and is not automated.

To try a candidate (the report prints these with its own values): back up and copy it to
`public/models/igris-kneel.glb` (or `igris.glb` for `--pose stand`), set `HERO.igris.kneel.eyes` (or
`HERO.igris.eyes`) from the report, bump `?v=` in `IGRIS_KNEEL_MODEL_URL` (or `IGRIS_MODEL_URL`) in
`Igris.tsx`, and for the kneel also `IGRIS_EYES` in `summon.py`.

# Environment assets (the world round the dragon, and the army section's art)

```sh
npm run env:prepare -- --src ~/Downloads/enviroment-assets      # [--out DIR] [--only ruins,isles]
```

`scripts/models/prepare-env.mjs` runs every download listed in its `ENV` table through
`scripts/blender/prepare_prop.py`, then checks each result against its size budget and writes
`OUT/report.md` (default `~/solo-leveling-summon/env/`). Like the figure tool, it never writes into
`public/` or `src/`: the report's last column says where each file goes.

- **mesh** (ruins, ridge, isles): every part kept (unlike a figure, loose pieces are the model),
  reduced to its triangle budget, lowest point on the ground, centred, largest dimension 1, base
  colour only at 512–1024 px WebP, then packed by `pack-glb.mjs`. About 150–250 KB each, from 30–50 MB.
- **sprite** (moon, keep, crystals, citadel, floor): unlit, orthographic, on transparency, as WebP.
  For what is only ever seen from one side, far away, or flat on a page. The floor is rendered
  from above and `tile`d: cut inside its chipped rim and mirrored 2 × 2 into a seamless repeat.
  Its embers are painted into the base colour (the download's emission map is black), so the
  ground's shader finds them by colour.

On the page, `HERO.env` (`src/app/components/dragon/hero.ts`) places each piece from where the
dragon lands, in units of its size, and `Environment.tsx` draws them with the dragon's own steps
(lit, dimmed, sunk into the haze at the ground, blended toward the haze colour), so nothing sits in
front of the atmosphere the dragon stands in. Everything is behind the dragon.
Loaded where the dragon is (not on phones), once the character is drawn, fading in.

The Castle download is used only as a far, unnamed silhouette (`keep`); keep its source name off the site.

The Projects section's platform (`reliquary`, mesh, 40k triangles) is prepared the same way:

```sh
npm run env:prepare -- --src DIR_WITH_THE_DOWNLOAD --out ~/solo-leveling-summon/platform/prepared --only reliquary
cp ~/solo-leveling-summon/platform/prepared/reliquary.glb public/models/projects/
```

It keeps more triangles than the scenery: it is seen close, under every card, and turns. Its runes
are painted violet into the base colour (no emission map), so `PlatformStage.tsx` finds them by
their colour and lights them in each project's colour. One canvas draws every card's platform;
the cards are HTML over it (see `src/app/components/projects/platform.ts`). Last run (2026-12-06):
`~/solo-leveling-summon/platform/prepared/`.

The Experience section's path (`island`, `portal`, `ledge`, `vigil`: all mesh) is prepared the same
way, one download at a time, each into a folder of its own:

```sh
npm run env:prepare -- --src DIR_WITH_THE_DOWNLOAD --out ~/solo-leveling-summon/experience/prepared-final/island --only island
# ... and the same for portal, ledge and vigil, then
cp ~/solo-leveling-summon/experience/prepared-final/*/*.glb public/models/experience/
```

The island, the rock and the figure keep a normal map baked from the whole download
(`--bake-normal SIZE`, from each entry's `normal`): a Meshy download's own normal map is nearly flat,
so once reduced to 16–36k faces they look smooth without the detail the reduction took away. The
bake (Cycles, selected to active, tangent space) casts from a little outside the reduced surface to a
little inside it (each entry's `bake`: `--bake-extrusion` and `--bake-ray`, in the model's units, it
being 1 across). Keep both short for thin layers, such as the figure's coat, or one layer's detail is
baked on to the next. None of the four has an emission map: `ExperienceStage.tsx` finds the runes,
the rock's cracks and the gate's light by their colour. One canvas draws the whole path and the cards
are HTML over it (see `src/app/components/experience/path.ts`); bump `?v=` in `MODELS` there when a
model changes. Last run (2026-12-07): `~/solo-leveling-summon/experience/prepared-final/`.

# Devices (the Projects section's cards, and a device brought before the viewer)

```sh
# The pictures, and src/assets/devices/devices.json
blender -b --factory-startup --python scripts/blender/devices.py -- \
    --laptop LAPTOP.glb --phone PHONE.glb --out DIR          # [--width 2000] [--samples 64] [--only laptop,phones,both]
cd DIR && for f in laptop-0 phones-0 phones-1 both-0 both-1; do
  magick $f.png -filter Lanczos -resize 960x960 -quality 84 \
    -define webp:alpha-quality=90 -define webp:method=6 $f.webp
  magick $f-rim.png -filter Lanczos -resize 960x960 -quality 80 \
    -define webp:alpha-quality=75 -define webp:method=6 $f-rim.webp
done                                                        # the .webp and devices.json -> src/assets/devices/

# The live models
blender -b --factory-startup --python scripts/blender/devices.py -- \
    --laptop LAPTOP.glb --phone PHONE.glb --out DIR2 --models
for k in laptop phone; do node scripts/models/pack-glb.mjs DIR2/$k.glb public/models/projects/$k.glb; done
```

A card shows a laptop for a web app, two phones for a mobile app, and the laptop with a phone in
front for a product with both (`deviceSetFor` in `src/app/components/projects/devices.ts`, from each
project's `platforms`). `devices.py` renders each set in EEVEE on transparency one device at a time,
back to front, with a holdout laid over each screen's glass, so each picture has a hole where its
screen is; and each device's edges, as a mask the page lights in the project's colour when the
device is pointed at. The page lays an HTML screen under each hole (`DeviceScreen.tsx`), warped to
its corners with a CSS `matrix3d`, so the device's own frame, and any device in front of it, cover
the screen's edges. The screens are drawn from the project's data (its name, subtitle, colour and
icon), not screenshots.

`devices.json` holds what the page needs to make a picture a live model and back: each set's camera
(in the picture's pixels) and studio (its lights, in the camera's frame, and the sky's turn); for
each device, its screen's corners and its outline in the picture and where it stands before the
camera; for each model, its screen and its bounds. A chosen device's picture is hidden and its live
model drawn in its place, by the same camera, in the same pose and in the same studio, which turns
with it as it flies to the viewer (`FocusStage.tsx`). The lens is long, so the pictures are near
flat and the model's perspective opens up as it comes nearer, never wide-angle.

The cards stay pictures, and one canvas, made when a device is first pointed at, draws only the
chosen device: the page already runs WebGL canvases for the hero, the Skills cards and the
platforms, and a browser allows only about sixteen at once.

Three.js's soft lights are not EEVEE's, and cast no shadows (the laptop's lid no longer keeps the
rims off its keyboard), so `STRENGTH` in `FocusStage.tsx` scales each light of the studio for each
kind of device. It was fitted by measuring the hand-over (the model drawn over its picture) against
the pictures: the lit parts within about ten per cent, most within five. Re-fit it after
re-rendering with other lights or materials.

`--models` reduces the models (`MODELS`: faces and map sizes), clears their custom normals and
shades them as hard surfaces: smooth, edges sharper than 30° kept sharp, the normals weighted by
face area, so their flat faces catch the light evenly. Their base colour, metal and roughness, and
normal maps are written as WebP; `pack-glb.mjs` quantises and Meshopt-compresses them. Bump the
version in their URLs in `devices.ts` (`?v=2`) when they change.

Where a device behind another is chosen (the laptop behind a phone), the picture of the one in front
is drawn over its live model until the model has come nearer than it (`FrontCover` in
`DeviceFocus.tsx`; each device's depth is worked out from `devices.json`).

To move a device or the camera, edit `SETS`; if a different model is used, run with `--probe`
first: it renders each screen straight on, unlit, and logs how its pixels map to the screen plane,
which is where `SCREENS` (the glass to cut out) was measured. The laptop's notch and the phone's
island are drawn by the page, so the cut-out covers the whole glass. Last run (2026-12-07): the
pictures, `~/solo-leveling-summon/devices/v3/`; the models, `~/solo-leveling-summon/devices/v3-models-2/`.

`src/assets/env/crystals-violet.webp` (the Projects section's crystals) is `crystals.webp` with its
cyan crystals turned violet and their saturation eased, leaving the rocks as they are:

```sh
F="kk = (g < 0.12) ? 0 : ((g > 0.3) ? 1 : (g - 0.12) / 0.18); cc = (abs(r - 0.5) < 0.12) ? 1 : 0;"
magick src/assets/env/crystals.webp -colorspace HSL \
  -channel G -fx "$F g * (1 - 0.2 * kk * cc)" -channel R -fx "$F r + 0.225 * kk * cc" +channel \
  -colorspace sRGB -quality 84 -define webp:alpha-quality=90 -define webp:method=6 src/assets/env/crystals-violet.webp
```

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
