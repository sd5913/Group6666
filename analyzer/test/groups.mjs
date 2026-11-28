// How alike the song's bars are, the numbers plan.js groups them by: per bar its best match among the earlier bars
// (overall and per layer), and the match 8 and 16 bars back (where pop songs repeat).
//   node test/groups.mjs <audio>
import { decode } from './run.mjs';
import { analyze } from '../analyze.js';
import { barLayers, barSim } from '../plan.js';

const audio = process.argv[2];
const res = analyze(decode(audio), 44100, { title: 'x' });
const dbg = res.debug;
const lay = barLayers(dbg.drums, dbg.lead, dbg.bass, dbg.bars);
const one = (A, B, layer) => barSim({ low: new Map(), back: new Map(), mel: new Map(), [layer]: A[layer] },
  { low: new Map(), back: new Map(), mel: new Map(), [layer]: B[layer] });
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2) : '-'; };
const best = [], back8 = [], back16 = [], per = { low: [], back: [], mel: [] };
for (let b = 1; b < lay.length; b++) {
  let m = 0;
  for (let c = 0; c < b; c++) m = Math.max(m, barSim(lay[b], lay[c]));
  best.push(m);
  if (b >= 8) back8.push(barSim(lay[b], lay[b - 8]));
  if (b >= 16) back16.push(barSim(lay[b], lay[b - 16]));
  for (const layer of Object.keys(per)) {
    if (!lay[b][layer].size) continue;
    let ml = 0;
    for (let c = 0; c < b; c++) if (lay[c][layer].size) ml = Math.max(ml, one(lay[b], lay[c], layer));
    per[layer].push(ml);
  }
}
const row = (name, a) => console.log(`${name.padEnd(16)} n ${String(a.length).padStart(3)}  p10 ${q(a, 0.1)}  p25 ${q(a, 0.25)}  median ${q(a, 0.5)}  p75 ${q(a, 0.75)}`);
row('best earlier', best);
row('8 bars back', back8);
row('16 bars back', back16);
for (const layer of Object.keys(per)) row(`best ${layer}`, per[layer]);
const sizes = lay.map((B) => `${B.low.size}/${B.back.size}/${B.mel.size}`);
console.log('onsets per bar low/back/mel (first 24 bars):', sizes.slice(0, 24).join(' '));

// the audio's own shape (barShape): chroma per beat, drum envelopes per 16th
const sh = dbg.shape;
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const ssim = (a, b, w = 0.5) => w * dot(a.ch, b.ch) + (1 - w) * dot(a.rh, b.rh);
for (const [name, f] of [['shape', (a, b) => ssim(a, b)], ['chroma', (a, b) => dot(a.ch, b.ch)], ['rhythm', (a, b) => dot(a.rh, b.rh)]]) {
  const bestS = [], b8 = [], b16 = [], b1 = [];
  for (let b = 1; b < sh.length; b++) {
    let m = 0;
    for (let c = 0; c < b; c++) m = Math.max(m, f(sh[b], sh[c]));
    bestS.push(m); b1.push(f(sh[b], sh[b - 1]));
    if (b >= 8) b8.push(f(sh[b], sh[b - 8]));
    if (b >= 16) b16.push(f(sh[b], sh[b - 16]));
  }
  row(`${name} best`, bestS); row(`${name} 1 back`, b1); row(`${name} 8 back`, b8); row(`${name} 16 back`, b16);
}
// the shape matrix, bars 0-47, as characters: # >= .92, + >= .85, - >= .75
const ch = (v) => (v >= 0.92 ? '#' : v >= 0.85 ? '+' : v >= 0.75 ? '-' : ' ');
for (let b = 0; b < Math.min(sh.length, 48); b++) {
  let line = '';
  for (let c = 0; c < Math.min(sh.length, 88); c++) line += c === b ? 'o' : ch(ssim(sh[b], sh[c]));
  console.log(String(b).padStart(3) + ' ' + line);
}
