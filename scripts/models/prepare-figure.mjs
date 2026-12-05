#!/usr/bin/env node
/* global process, console */
/**
 * Prepares a third-party GLB figure for the hero's character system, end to end, in a work folder:
 *
 *   1. Blender (scripts/blender/prepare_figure.py): orient, scale, ground, ink the creases into
 *      COLOR_0, find the cape and plume and write the wind's weights into its alpha, reduce to the
 *      triangle budget, keep only the base colour texture, probe the eye anchors, render previews.
 *   2. Pack (scripts/models/pack-glb.mjs): quantise and Meshopt-compress, as the shipped models are.
 *   3. Validate (scripts/models/validate-figure.mjs): structure, budget, ground, wind, eyes; with
 *      --pair, that a kneeling and a standing model can be swapped; against a production reference.
 *   4. Report: OUT/report.md and OUT/report.json, with the commands to integrate it by hand.
 *
 * It never writes into public/ or src/ (it refuses an --out there): choosing and copying a model
 * into the site is left to you.
 *
 *   node scripts/models/prepare-figure.mjs --input SOURCE.glb [--name NAME] [--pose stand|kneel]
 *        [--out DIR] [--faces 120000] [--scale S | --height M | --match-height REF.glb]
 *        [--up +z] [--forward -y] [--yaw 0] [--origin auto|soles|hem|torso|bounds|X,Y]
 *        [--eye-left X,Y --eye-right X,Y] [--ink 0.45] [--wind on|off] [--wind-strength 1]
 *        [--plume red|any|none] [--texture 1024] [--pair OTHER.glb] [--reference REF.glb|none]
 *        [--no-review] [--skip-blender] [--blender PATH]
 *
 * Run with --help for every option.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ICON, checkFigure, checkPair, compareReference, inspect, productionEyes } from './validate-figure.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BLENDER_SCRIPT = join(REPO, 'scripts', 'blender', 'prepare_figure.py');
const PACK = join(REPO, 'scripts', 'models', 'pack-glb.mjs');
const PRODUCTION = { stand: join(REPO, 'public/models/igris.glb'), kneel: join(REPO, 'public/models/igris-kneel.glb') };

/** Options passed straight through to prepare_figure.py. */
const PASS = ['tuck-right', 'tuck-left', 'faces', 'scale', 'height', 'up', 'forward', 'yaw', 'origin', 'torso-band', 'ink', 'wind', 'wind-strength', 'plume',
  'plume-above', 'cape-top', 'cape-behind', 'cape-side', 'ground-fade', 'eye-left', 'eye-right', 'eye-ahead', 'texture'];

const HELP = `Prepare a GLB figure for the hero scene (nothing is written into public/ or src/).

  node scripts/models/prepare-figure.mjs --input SOURCE.glb [options]

Input and output
  --input PATH          source GLB (required)
  --name NAME           output name (default: from the input file name)
  --out DIR             work folder (default: ~/solo-leveling-summon/figures/NAME)
  --pose stand|kneel    which slot it is for (default stand); sets the origin and the checks

Geometry
  --faces N             triangle budget (default 120000, as the shipped Igris)
  --scale S             metres per source unit
  --height M            height in metres, plume included
  --match-height REF    the height of REF.glb (e.g. public/models/igris-kneel.glb)
  --up AXIS             source up after import: +x -x +y -y +z -z (default +z)
  --forward AXIS        where the source faces after import (default -y, a normal glTF)
  --yaw DEG             extra turn about up, + toward his left
  --origin MODE         auto | soles | hem | torso | bounds | X,Y  (auto: soles standing, torso kneeling)
  --torso-band LO,HI    share of body height that is the torso (origin and cape axis)

Trimming
  --tuck-right=X,K,Z    pull what lies more than X m to his right (below Z m) in to K of its reach:
                        shortens a trailing cape tail without cutting it (e.g. 0.55,0.2,0.3)
  --tuck-left=X,K,Z     the same on his left

Shading and wind
  --ink A               crease ink strength into COLOR_0 (default 0.45)
  --wind on|off         write wind weights into COLOR_0's alpha (default on)
  --wind-strength K     scale the weights (default 1)
  --plume red|any|none  how the plume is found (default red: by colour, high up)
  --plume-above F       share of body height above which the plume may be (default 0.6)
  --cape-top F          share of body height the cape hangs from (default 0.82)
  --cape-behind F       share of body height behind the torso where cape starts (default 0.07)
  --cape-side F         share of body height beside the torso where cape starts (default 0.17)
  --ground-fade A,B     metres: no wind below A, full above B (default 0.04,0.3)

Eyes
  --eye-left=X,Y        his left eye on the front view, metres (website axes: x to his left, y up);
                        write it with = so a negative x is not read as a flag
  --eye-right=X,Y       his right eye; depth is probed. Without them an estimate is used: read
                        the real positions off preview/eyes.png and rerun with both flags
  --eye-ahead M         metres in front of the surface (default 0.01)

Material
  --texture PX          base colour size (default 1024); only the base colour is kept

Validation
  --pair OTHER.glb      check kneel/stand compatibility against OTHER (its pose is the other one)
  --reference REF|none  compare with a production model (default: public/models/igris[-kneel].glb)

Run
  --no-review           skip the preview renders
  --skip-blender        reuse OUT/NAME.raw.glb, only pack, validate and report
  --blender PATH        Blender binary (default: $BLENDER, /opt/homebrew/bin/blender, or blender on PATH)
`;

function fail(message) {
  console.error(`prepare-figure: ${message}`);
  process.exit(2);
}

function inside(path, dir) {
  const rel = relative(dir, path);
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && rel !== '..');
}

function realish(p) {
  // The folder may not exist yet: resolve its nearest existing parent.
  let probe = resolve(p);
  const rest = [];
  while (!existsSync(probe)) {
    rest.unshift(basename(probe));
    probe = dirname(probe);
  }
  return join(realpathSync(probe), ...rest);
}

function run(cmd, args, logFile) {
  return new Promise((done, reject) => {
    const log = logFile ? createWriteStream(logFile) : null;
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const pipe = (stream, out) =>
      stream.on('data', (d) => {
        log?.write(d);
        // Blender's render progress is noise on the terminal; it stays in the log.
        for (const line of d.toString().split('\n')) if (line && !/^(Fra:|Saved:| Time:|\s*$)/.test(line)) out.write(line + '\n');
      });
    pipe(child.stdout, process.stdout);
    pipe(child.stderr, process.stderr);
    child.on('error', reject);
    child.on('close', (code) => {
      log?.end();
      if (code === 0) done();
      else reject(new Error(`${basename(cmd)} exited with ${code}${logFile ? ` (see ${logFile})` : ''}`));
    });
  });
}

function findBlender(given) {
  const candidates = [given, process.env.BLENDER, '/opt/homebrew/bin/blender', '/Applications/Blender.app/Contents/MacOS/Blender'].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  return 'blender';
}

async function main() {
  const { values: v } = parseArgs({
    options: {
      input: { type: 'string' }, name: { type: 'string' }, out: { type: 'string' }, pose: { type: 'string', default: 'stand' },
      faces: { type: 'string', default: '120000' }, scale: { type: 'string' }, height: { type: 'string' }, 'match-height': { type: 'string' },
      up: { type: 'string' }, forward: { type: 'string' }, yaw: { type: 'string' }, origin: { type: 'string' }, 'torso-band': { type: 'string' },
      ink: { type: 'string' }, 'tuck-right': { type: 'string' }, 'tuck-left': { type: 'string' }, wind: { type: 'string' }, 'wind-strength': { type: 'string' }, plume: { type: 'string' },
      'plume-above': { type: 'string' }, 'cape-top': { type: 'string' }, 'cape-behind': { type: 'string' }, 'cape-side': { type: 'string' },
      'ground-fade': { type: 'string' }, 'eye-left': { type: 'string' }, 'eye-right': { type: 'string' }, 'eye-ahead': { type: 'string' },
      texture: { type: 'string' }, pair: { type: 'string' }, reference: { type: 'string' },
      'no-review': { type: 'boolean' }, 'skip-blender': { type: 'boolean' }, blender: { type: 'string' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (v.help) {
    console.log(HELP);
    return;
  }
  if (!v.input) fail('--input is required (see --help)');
  const input = resolve(v.input);
  if (!existsSync(input)) fail(`no such file: ${input}`);
  if (!['stand', 'kneel'].includes(v.pose)) fail('--pose must be stand or kneel');
  if ([v.scale, v.height, v['match-height']].filter(Boolean).length > 1) fail('give one of --scale, --height, --match-height');
  if (Boolean(v['eye-left']) !== Boolean(v['eye-right'])) fail('give both --eye-left and --eye-right');
  const name = (v.name || basename(input, '.glb')).replace(/[^A-Za-z0-9_-]+/g, '-').toLowerCase();
  const out = realish(v.out || join(homedir(), 'solo-leveling-summon', 'figures', name));
  const repoReal = realish(REPO);
  for (const dir of ['public', 'src']) if (inside(out, join(repoReal, dir))) fail(`refusing to write into ${dir}/: production assets are copied in by hand (pick another --out)`);
  mkdirSync(out, { recursive: true });

  if (v['match-height']) {
    const ref = await inspect(v['match-height']);
    v.height = String(ref.top);
    console.log(`matching the height of ${v['match-height']}: ${ref.top} m`);
  }

  const raw = join(out, `${name}.raw.glb`);
  const packed = join(out, `${name}.glb`);
  if (!v['skip-blender']) {
    const args = ['-b', '--factory-startup', '--python', BLENDER_SCRIPT, '--', '--input', input, '--out', out, '--name', name, '--pose', v.pose];
    for (const k of PASS) if (v[k] !== undefined) args.push(`--${k}=${v[k]}`); // = keeps negative values (-0.1,0.9) from reading as flags
    if (v['no-review']) args.push('--no-review');
    const blender = findBlender(v.blender);
    console.log(`\n== Blender (${blender})`);
    await run(blender, args, join(out, 'blender.log'));
  } else if (!existsSync(raw)) fail(`--skip-blender: ${raw} does not exist yet`);

  console.log('\n== Pack');
  await run(process.execPath, [PACK, raw, packed]);

  console.log('\n== Validate');
  const blenderReport = existsSync(join(out, 'blender-report.json')) ? JSON.parse(readFileSync(join(out, 'blender-report.json'), 'utf8')) : {};
  const eyes = blenderReport.eyes ?? null;
  const info = await inspect(packed);
  const rawInfo = await inspect(raw);
  const checks = checkFigure(info, { pose: v.pose, faces: +v.faces, eyes });
  // The raw export must say the same as the packed one (pack-glb.mjs keeps everything that matters).
  checks.push({ id: 'pack-lossless', level: rawInfo.triangles === info.triangles && Math.abs(rawInfo.top - info.top) < 0.005 ? 'pass' : 'fail',
    message: `packed ${info.triangles} triangles, ${info.top} m; raw ${rawInfo.triangles}, ${rawInfo.top} m` });
  const prodEyes = productionEyes();
  let pairInfo = null;
  if (v.pair) {
    pairInfo = await inspect(v.pair);
    const otherPose = v.pose === 'kneel' ? 'stand' : 'kneel';
    // A pair prepared by this tool has its eyes in its report; a production model has them in hero.ts.
    const pairReport = join(dirname(resolve(v.pair)), 'blender-report.json');
    const otherEyes = existsSync(pairReport) ? JSON.parse(readFileSync(pairReport, 'utf8')).eyes : prodEyes[otherPose];
    const [k, s, ke, se] = v.pose === 'kneel' ? [info, pairInfo, eyes, otherEyes] : [pairInfo, info, otherEyes, eyes];
    checks.push(...checkPair(k, s, { kneelEyes: ke, standEyes: se }));
  }
  let refInfo = null;
  const refPath = v.reference === 'none' ? null : v.reference || PRODUCTION[v.pose];
  if (refPath && existsSync(refPath)) {
    refInfo = await inspect(refPath);
    checks.push(...compareReference(info, refInfo, { eyes, refEyes: prodEyes[v.pose] }));
  }
  // Scaling is about the origin on the ground, so the eyes scale with the figure: the height and the
  // eye anchors that put his eyes where the production model's are, for a rerun.
  const refEye = prodEyes[v.pose]?.left?.[1];
  let rescale = null;
  if (refEye && eyes?.left && eyes?.right) {
    const k = refEye / ((eyes.left[1] + eyes.right[1]) / 2);
    if (Math.abs(k - 1) > 0.04) {
      const xy = (e) => `${(e[0] * k).toFixed(3)},${(e[1] * k).toFixed(3)}`;
      rescale = { factor: +k.toFixed(4), height: +(info.top * k).toFixed(3), eyeLeft: xy(eyes.left), eyeRight: xy(eyes.right) };
      checks.push({ id: 'eye-height', level: 'warn', message: `his eyes are at ${(100 / k).toFixed(0)}% of the production ${v.pose} eye height (${refEye} m): to match them, rerun with --height=${rescale.height} --eye-left=${rescale.eyeLeft} --eye-right=${rescale.eyeRight}` });
    }
  }
  if (blenderReport.eyes_source === 'estimate') checks.push({ id: 'eyes-estimated', level: 'warn', message: 'eye anchors are an estimate: read them off preview/eyes.png and rerun with --eye-left/--eye-right' });
  for (const w of blenderReport.warnings || []) checks.push({ id: 'blender', level: 'warn', message: w });
  for (const c of checks) console.log(`${ICON[c.level]} ${c.id.padEnd(16)} ${c.message}`);

  const report = { name, pose: v.pose, input, out, packed, raw, generatedAt: new Date().toISOString(), blender: blenderReport, info, reference: refInfo && { path: refPath, info: refInfo }, rescale, pair: pairInfo && { path: resolve(v.pair), info: pairInfo }, checks };
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(out, 'report.md'), markdown(report));
  const failed = checks.filter((c) => c.level === 'fail').length;
  const warned = checks.filter((c) => c.level === 'warn').length;
  console.log(`\n${failed ? `${failed} failed, ` : ''}${warned} warning(s). Report: ${join(out, 'report.md')}`);
  console.log(`Previews: ${join(out, 'preview', 'sheet.png')}`);
  process.exit(failed ? 1 : 0);
}

function markdown(r) {
  const b = r.blender || {};
  const slot = r.pose === 'kneel' ? { file: 'igris-kneel.glb', url: 'IGRIS_KNEEL_MODEL_URL', eyes: 'HERO.igris.kneel.eyes' } : { file: 'igris.glb', url: 'IGRIS_MODEL_URL', eyes: 'HERO.igris.eyes' };
  const fmt = (e) => (e ? `[${e.map((x) => (x === null ? 'null' : x)).join(', ')}] as [number, number, number]` : '—');
  const lines = [
    `# Figure report: ${r.name} (${r.pose})`,
    '',
    `Generated ${r.generatedAt}. Source: \`${r.input}\`.`,
    '',
    '## Result',
    '',
    '| | |',
    '|---|---|',
    `| Packed model | \`${r.packed}\` (${r.info.megabytes} MB) |`,
    `| Triangles / vertices | ${r.info.triangles} / ${r.info.vertices} |`,
    `| Height | ${r.info.top} m (lowest point ${r.info.ground.lowest} m) |`,
    `| Bounds (m) | x ${r.info.bounds.min[0]}…${r.info.bounds.max[0]}, z ${r.info.bounds.min[2]}…${r.info.bounds.max[2]} |`,
    `| Texture | ${r.info.baseColour?.mimeType} ${r.info.baseColour?.width}×${r.info.baseColour?.height} (source ${b.texture?.source?.join('×') ?? '?'}) |`,
    `| Scale / origin | ${b.ground?.scale ?? '?'} m per unit, origin \`${b.ground?.origin ?? '?'}\` |`,
    `| Wind | ${b.wind?.in_wind ?? '?'} of ${b.wind?.of ?? '?'} full-res vertices (cape ${b.wind?.cape_vertices ?? 0}, plume ${b.wind?.plume_vertices ?? 0}); ${(100 * (r.info.colour?.windShare ?? 0)).toFixed(1)}% of shipped vertices |`,
    `| Eyes (${b.eyes_source ?? '?'}) | left ${fmt(b.eyes?.left)}, right ${fmt(b.eyes?.right)} |`,
    '',
    '## Checks',
    '',
    ...r.checks.map((c) => `- ${ICON[c.level]} **${c.id}**: ${c.message}`),
    '',
    '## Previews',
    '',
    '`preview/sheet.png` gathers them. Front, back, left, right and three-quarter in the site\'s cel look; `wind-*.png` (white = moves in the wind: the feet, face and armour must be black); `PARTS_*.png` (yellow steel, blue cape, red plume, grey the rest); `eyes.png` (the head with a 5 cm grid, magenta dots at the anchors).',
    '',
    ...(b.eyes_preview
      ? [`Reading \`eyes.png\` (900 px square): x = ${b.eyes_preview.x_range_m[0]} + col × ${((b.eyes_preview.x_range_m[1] - b.eyes_preview.x_range_m[0]) / 900).toFixed(6)} m, y = ${b.eyes_preview.y_range_m[1]} − row × ${((b.eyes_preview.y_range_m[1] - b.eyes_preview.y_range_m[0]) / 900).toFixed(6)} m (row 0 at the top). The screen's right is his left (+x).`, '']
      : []),
    '![sheet](preview/sheet.png)',
    '',
    ...(r.rescale
      ? ['## Matching the production eye height', '', `His eyes are at ${(100 / r.rescale.factor).toFixed(0)}% of the production model's eye height. Scaling is about the origin, so the eyes scale with him; this rerun puts them level:`, '', '```bash',
        `node scripts/models/prepare-figure.mjs --input "${r.input}" --name ${r.name} --pose ${r.pose} --height=${r.rescale.height} --eye-left=${r.rescale.eyeLeft} --eye-right=${r.rescale.eyeRight}`, '```', '']
      : []),
    '## Integrating it (by hand)',
    '',
    `Nothing below has been done. To try it in the **${r.pose}** slot (backs up the current model first):`,
    '',
    '```bash',
    `cp public/models/${slot.file} ~/solo-leveling-summon/figures/${slot.file}.bak`,
    `cp "${r.packed}" public/models/${slot.file}`,
    '```',
    '',
    `Then in \`src/app/components/dragon/hero.ts\` set \`${slot.eyes}\`:`,
    '',
    '```ts',
    `left: ${fmt(b.eyes?.left)},`,
    `right: ${fmt(b.eyes?.right)},`,
    '```',
    '',
    `and bump \`?v=\` in \`${slot.url}\` (\`src/app/components/dragon/Igris.tsx\`).`,
    r.pose === 'kneel'
      ? 'He rises kneeling in the summon video too: copy the eyes into `IGRIS_EYES` in `scripts/blender/summon.py` (Blender axes: x, -z, y) and re-render the video (scripts/blender/README.md), or the video and the live scene will differ. `HERO.igris.contact.kneel` sizes his ground shadow.'
      : 'If he is much taller or shorter than the current model, `HERO.igris.place.scale` and the click box (`HIT_BOX` in Igris.tsx) may need adjusting.',
    '',
    `Validate the pair once both slots are filled: \`node scripts/models/validate-figure.mjs public/models/igris-kneel.glb --pose kneel --pair public/models/igris.glb\`.`,
    '',
  ];
  return lines.join('\n');
}

main().catch((e) => {
  console.error(`prepare-figure: ${e.message || e}`);
  process.exit(1);
});
