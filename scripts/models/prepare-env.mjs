#!/usr/bin/env node
/* global process, console */
/**
 * Prepares the environment assets (Meshy GLB downloads) for the website, every one listed in ENV
 * below, in a work folder:
 *
 *   mesh    Blender (scripts/blender/prepare_prop.py --mode mesh): joined, reduced to a triangle
 *           budget, grounded, largest dimension 1, base colour only as WebP; then packed like the
 *           other models (scripts/models/pack-glb.mjs: quantised, Meshopt-compressed).
 *   sprite  Blender (--mode sprite): an unlit orthographic picture on transparency, converted to
 *           WebP with ImageMagick (`tile`: cut inside its rim and mirrored into a seamless repeat).
 *
 * Then checks each file against its size budget and writes OUT/report.md. It never writes into
 * public/ or src/: copy what you choose by hand (the README lists where each one goes).
 *
 *   node scripts/models/prepare-env.mjs --src DIR [--out DIR] [--only a,b] [--blender PATH]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * What is made of each download: `match` finds the source file in --src (its name contains it).
 * `kb` is the budget for the finished file.
 */
export const ENV = [
  { name: 'ruins', match: 'Midnight_Ruins', mode: 'mesh', faces: 16000, texture: 1024, kb: 900, use: 'public/models/env/ruins.glb: the hero, behind the dragon' },
  { name: 'ridge', match: 'Snowspire_Range', mode: 'mesh', faces: 8000, texture: 512, kb: 400, use: 'public/models/env/ridge.glb: the hero, the far horizon' },
  { name: 'isles', match: 'Floating_Stone_Isles', mode: 'mesh', faces: 12000, texture: 1024, kb: 800, use: 'public/models/env/isles.glb: the hero, drifting in the sky' },
  // Its glowing cracks are painted into the base colour (the emission map is black): the ground's
  // shader finds them by their colour. `tile`: the chipped rim cut off and mirrored into a seamless repeat.
  { name: 'floor', match: 'stage6_ground_tile', mode: 'sprite', view: 'top', size: 1024, tile: true, kb: 450, use: 'public/textures/env/floor.webp: the hero ground, tiled' },
  { name: 'moon', match: 'Moon_Sphere', mode: 'sprite', view: 'front', size: 512, kb: 80, use: 'public/textures/env/moon.webp: the sky after the summon' },
  { name: 'keep', match: 'Castle_Ravenloft', mode: 'sprite', view: 'front', size: 768, kb: 160, use: 'public/textures/env/keep.webp: a far silhouette after the summon' },
  { name: 'crystals', match: 'aether_crystal_cluster', mode: 'sprite', view: 'front', size: 640, kb: 140, use: 'src/assets/env/crystals.webp: the Skills section' },
  { name: 'citadel', match: 'Moonlit_Arcane_Citadel', mode: 'sprite', view: 'front', size: 1024, kb: 200, use: 'src/assets/env/citadel.webp: the shadow army section' },
  // Its runes glow in the base colour (there is no emission map): the platform's shader finds them by their colour.
  { name: 'reliquary', match: 'Runestone_Reliquary', mode: 'mesh', faces: 40000, texture: 1024, kb: 1200, use: 'public/models/projects/reliquary.glb: the Projects section, the platform under each card' },
  // The Experience section's path (none has an emission map: the stage's shaders find their glow by colour).
  // The "Sky Citadel" download is a floating island with a rune on its front: one under each role.
  { name: 'island', match: 'Violet_Sky_Citadel', mode: 'mesh', faces: 24000, texture: 1024, normal: 1024, bake: [0.004, 0.012], kb: 800, use: 'public/models/experience/island.glb: the Experience section, the island under each role' },
  { name: 'portal', match: 'Violet_Dominion_Portal', mode: 'mesh', faces: 40000, texture: 1024, kb: 1000, use: 'public/models/experience/portal.glb: the Experience section, the gate at the top of the path' },
  { name: 'ledge', match: 'Violet_Rift_Mountain', mode: 'mesh', faces: 16000, texture: 1024, normal: 1024, kb: 700, use: 'public/models/experience/ledge.glb: the Experience section, the rock the figure stands on' },
  { name: 'vigil', match: 'Shadowbound_Vigil', mode: 'mesh', faces: 36000, texture: 1024, normal: 1024, bake: [0.002, 0.006], kb: 900, use: 'public/models/experience/vigil.glb: the Experience section, the figure at the foot of the path' },
];

function args() {
  const a = { src: null, out: join(homedir(), 'solo-leveling-summon', 'env'), only: null, blender: '/opt/homebrew/bin/blender' };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--/, '');
    if (k === 'help') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
      process.exit(0);
    }
    if (!(k in a)) throw new Error('unknown option ' + v[i]);
    a[k] = v[++i];
  }
  if (!a.src) throw new Error('--src DIR is required (the folder of downloads)');
  a.src = resolve(a.src);
  a.out = resolve(a.out);
  a.only = a.only ? a.only.split(',') : null;
  return a;
}

function refuseRepoOutput(out) {
  mkdirSync(out, { recursive: true });
  const real = realpathSync(out);
  for (const dir of ['public', 'src']) {
    const guard = realpathSync(join(REPO, dir));
    if (real === guard || real.startsWith(guard + sep)) throw new Error(`refusing to write into ${relative(REPO, guard)}/: choose --out elsewhere`);
  }
}

function run(cmd, argv) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status}):\n${(r.stdout || '').slice(-2000)}\n${(r.stderr || '').slice(-2000)}`);
  return r.stdout;
}

function main() {
  const a = args();
  refuseRepoOutput(a.out);
  const files = readdirSync(a.src).filter((f) => f.toLowerCase().endsWith('.glb'));
  const rows = [];
  for (const item of ENV) {
    if (a.only && !a.only.includes(item.name)) continue;
    const src = files.find((f) => f.includes(item.match));
    if (!src) {
      rows.push({ ...item, status: 'missing', note: `no .glb containing "${item.match}" in ${a.src}` });
      continue;
    }
    const t0 = Date.now();
    const py = ['-b', '--factory-startup', '--python', join(REPO, 'scripts', 'blender', 'prepare_prop.py'), '--',
      '--input', join(a.src, src), '--out', a.out, '--name', item.name, '--mode', item.mode];
    if (item.faces) py.push('--faces', String(item.faces));
    if (item.texture) py.push('--texture', String(item.texture));
    if (item.normal) py.push('--bake-normal', String(item.normal));
    if (item.bake) py.push('--bake-extrusion', String(item.bake[0]), '--bake-ray', String(item.bake[1]));
    if (item.view) py.push('--view', item.view);
    if (item.size) py.push('--size', String(item.size));
    if (item.channel) py.push('--channel', item.channel);
    console.log(`→ ${item.name} (${src})`);
    run(a.blender, py);
    const info = JSON.parse(readFileSync(join(a.out, item.name + '.json'), 'utf8'));
    let file;
    if (item.mode === 'mesh') {
      file = join(a.out, item.name + '.glb');
      run(process.execPath, [join(REPO, 'scripts', 'models', 'pack-glb.mjs'), join(a.out, item.name + '.raw.glb'), file]);
    } else {
      file = join(a.out, item.name + '.webp');
      const png = join(a.out, item.name + '.png');
      if (item.tile) {
        // the middle 80 % (inside the chipped rim), half size, then mirrored 2 × 2: every edge meets its twin
        const half = String(item.size / 2);
        run('magick', [png, '-gravity', 'center', '-crop', '80%x80%+0+0', '+repage', '-resize', `${half}x${half}!`, '-alpha', 'off',
          '(', '+clone', '-flop', ')', '+append', '(', '+clone', '-flip', ')', '-append', '-quality', '80', file]);
      } else {
        run('magick', [png, '-quality', '80', '-define', 'webp:alpha-quality=90', file]);
      }
    }
    const kb = Math.round(statSync(file).size / 1024);
    rows.push({ ...item, src, file, kb, info, seconds: Math.round((Date.now() - t0) / 1000), status: kb <= item.kb ? 'pass' : 'over budget' });
    console.log(`  ${kb} KB (budget ${item.kb}) ${rows.at(-1).status}`);
  }
  const md = ['# Environment assets', '', `Source: ${a.src}`, '', '| name | from | result | size | budget | status | goes to |', '|---|---|---|---|---|---|---|'];
  for (const r of rows) {
    const normal = r.info?.normal ? `, baked normal map ${r.info.normal.join('×')}` : '';
    const what = r.info ? (r.mode === 'mesh' ? `${r.info.faces_source} → ${r.info.faces} triangles, texture ${r.info.texture.join('×')}${normal}, size ${r.info.size.join(' × ')}` : `${r.info.pixels.join('×')} px`) : r.note;
    const budget = ENV.find((e) => e.name === r.name).kb;
    md.push(`| ${r.name} | ${r.src ?? '-'} | ${what} | ${r.file ? r.kb + ' KB' : '-'} | ${budget} KB | ${r.status} | ${r.use} |`);
  }
  writeFileSync(join(a.out, 'report.md'), md.join('\n') + '\n');
  writeFileSync(join(a.out, 'report.json'), JSON.stringify(rows, null, 2));
  console.log('report', join(a.out, 'report.md'));
  if (rows.some((r) => r.status !== 'pass')) process.exitCode = 1;
}

if (existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
