// Generate each test song with the analyzer and autoplay it in the game, one at a time (all custom levels share
// user://custom, so never two at once on one computer), then print the layout check of all of them.
//   set GODOT=<Godot 4.7.2 console exe>   (Bubblegum: the repo's "Bubblegum Boing.mp3", or BUBBLEGUM=<path>)
//   node analyzer/test/regen.mjs [name=audio ...]      (default: Bubblegum if set, and the game's five level songs)
// The game runs from a copy (analyzer/test/out/game, refreshed every run) so godot/ never gets a .godot cache.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const GODOT = process.env.GODOT;
if (!GODOT || !fs.existsSync(GODOT)) { console.error('set GODOT to the Godot 4.7.2 console exe'); process.exit(1); }
const out = path.join(here, 'out'), game = path.join(out, 'game');
fs.mkdirSync(game, { recursive: true });
for (const e of fs.readdirSync(path.join(repo, 'godot'))) {
  if (e !== '.godot') fs.cpSync(path.join(repo, 'godot', e), path.join(game, e), { recursive: true, force: true });
}
if (!fs.existsSync(path.join(game, '.godot'))) spawnSync(GODOT, ['--headless', '--path', game, '--import'], { stdio: 'ignore', timeout: 600000 });

const M = path.join(repo, 'godot/assets/music/levels');
const songs = process.argv.length > 2 ? process.argv.slice(2) : [
  ...[process.env.BUBBLEGUM || path.join(repo, 'Bubblegum Boing.mp3')].filter((f) => fs.existsSync(f)).map((f) => `bubblegum=${f}`),
  `tuesday=${M}/level1_intro_oga_tuesday_morning.ogg`, `hypnotic=${M}/level2_A_oga_hypnotic_chill.ogg`,
  `aprils=${M}/level3_B1_oga_aprils_finale_electronic.ogg`, `moon=${M}/level4_B2_oga_the_moon_synth.ogg`,
  `theme=${M}/level5_theme.ogg`];
const dirs = [];
for (const pair of songs) {
  const name = pair.slice(0, pair.indexOf('=')), src = pair.slice(pair.indexOf('=') + 1);
  const dir = path.join(out, `gen_${name}`);
  const gen = spawnSync(process.execPath, [path.join(here, 'run.mjs'), src, dir, '5', name], { encoding: 'utf8', maxBuffer: 1 << 26 });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}.run.json`, (gen.stdout || '') + (gen.stderr || ''));
  if (gen.status !== 0) { console.log(`${name}: analyze failed\n${(gen.stderr || '').slice(-600)}`); continue; }
  const ap = spawnSync(GODOT, ['--headless', '--path', game, '--script', 'tools/autoplay_check.gd', '--', `--custom=${dir}`],
    { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 900000 });
  const txt = (ap.stdout || '') + (ap.stderr || '');
  fs.writeFileSync(path.join(dir, 'autoplay.txt'), txt);
  console.log(`${name}: ${(txt.match(/^RESULT.*$/m) || ['(no RESULT)'])[0].slice(0, 110)}`);
  const errs = [...new Set(txt.split(/\r?\n/).filter((l) => /SCRIPT ERROR|ERROR:/.test(l)))].slice(0, 5);
  if (errs.length) console.log('   ' + errs.join('\n   '));
  dirs.push(dir);
}
if (dirs.length) spawnSync(process.execPath, [path.join(here, 'layout.mjs'), ...dirs], { stdio: 'inherit' });
