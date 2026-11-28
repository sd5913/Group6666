// Are the presses on sounds? For each generated level folder: every press time the autoplay lists (its "cues" lines)
// and every note of the drum tracks, taken back to song time through the level's warp table, against the strongest
// onset within 90 ms in an independent onset envelope (finer STFT than the analyzer's, four bands). Random times are
// the control. After Fable's proxy.mjs.
//   node test/sync.mjs <audio> <level folder> [<level folder> ...] [--ranges=0,12,44,62,114,162]
import fs from 'node:fs';
import path from 'node:path';
import { stft } from '../dsp.js';
import { decode } from './run.mjs';

const args = process.argv.slice(2);
const audio = args[0], dirs = args.slice(1).filter((a) => !a.startsWith('--'));
const rArg = args.find((a) => a.startsWith('--ranges='));

// onset envelope: log-magnitude flux in four bands at 22050 Hz, 1024 / 128 (5.8 ms frames), each over its 95th
// percentile, summed, minus its 2 s running mean
const [L, R] = decode(audio);
const SR = 22050, NFFT = 1024, HOP = 128, FPS = SR / HOP, BIN = SR / NFFT;
const x = new Float32Array(Math.floor(L.length / 2));
for (let i = 0; i < x.length; i++) x[i] = 0.25 * (L[2 * i] + L[2 * i + 1] + R[2 * i] + R[2 * i + 1]);
const { mag, frames, bins } = stft(x, NFFT, HOP);
const BANDS = [[30, 110], [2000, 5000], [6000, 10500], [30, 10500]];
const flux = BANDS.map(() => new Float32Array(frames));
let prev = new Float32Array(bins);
for (let f = 0; f < frames; f++) {
  const cur = new Float32Array(bins);
  for (let b = 0; b < bins; b++) cur[b] = Math.log1p(100 * mag[f * bins + b]);
  BANDS.forEach(([lo, hi], k) => {
    const a = Math.max(1, Math.round(lo / BIN)), e = Math.min(bins - 1, Math.round(hi / BIN));
    let s = 0; for (let b = a; b <= e; b++) s += Math.max(0, cur[b] - prev[b]);
    flux[k][f] = s / (e - a + 1);
  });
  prev = cur;
}
const p95 = (y) => { const s = Array.from(y).sort((a, b) => a - b); return s[Math.floor(s.length * 0.95)] || 1; };
const sum = new Float32Array(frames);
for (const y of flux) { const p = p95(y); for (let i = 0; i < frames; i++) sum[i] += y[i] / p; }
const W = Math.round(FPS), cs = new Float64Array(frames + 1);
for (let i = 0; i < frames; i++) cs[i + 1] = cs[i] + sum[i];
const env = new Float32Array(frames);
for (let i = 0; i < frames; i++) { const a = Math.max(0, i - W), b = Math.min(frames, i + W); env[i] = Math.max(0, sum[i] - (cs[b] - cs[a]) / (b - a)); }
const LAG = 0.02;   // an onset-envelope peak comes this much before the sound's start (frames are centred)
const pk = [];
for (let i = 6; i < frames - 6; i++) { let ok = env[i] > 0.3; for (let j = i - 6; ok && j <= i + 6; j++) if (env[j] > env[i]) ok = false; if (ok) pk.push([i / FPS + LAG, env[i]]); }
const dur = x.length / SR;
const ranges = rArg ? (() => { const v = rArg.slice(9).split(',').map(Number); return v.slice(1).map((b, i) => [v[i], b]); })() : [[0, dur]];

const interp = (xs, ys, t) => {
  if (!xs.length) return t;
  if (t <= xs[0]) return t + (ys[0] - xs[0]);
  if (t >= xs[xs.length - 1]) return t + (ys[ys.length - 1] - xs[xs.length - 1]);
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= t) lo = m; else hi = m; }
  return ys[lo] + (ys[hi] - ys[lo]) * (t - xs[lo]) / (xs[hi] - xs[lo]);
};
const q = (a, f) => { const s = [...a].sort((u, v) => u - v); return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : NaN; };
function measure(name, times) {
  const rows = [];
  for (const [a, b] of [[0, dur], ...(ranges.length > 1 ? ranges : [])]) {
    const offs = []; let n = 0;
    for (const t of times) {
      if (t < a || t >= b) continue;
      n++;
      let best = null;
      for (const [pt, v] of pk) { const d = pt - t; if (Math.abs(d) <= 0.09 && (!best || v > best[1])) best = [d, v]; }
      offs.push(best ? Math.abs(best[0]) : 0.09);
    }
    if (!n) continue;
    rows.push(`${(a.toFixed(0) + '-' + b.toFixed(0)).padStart(7)}: n ${String(n).padStart(4)} med ${String(Math.round(q(offs, 0.5) * 1000)).padStart(3)} ms  ≤25ms ${String(Math.round(100 * offs.filter((v) => v <= 0.025).length / n)).padStart(3)}%`);
  }
  console.log(name.padEnd(16) + rows.join('  |'));
}
let s = 12345;
const rnd = Array.from({ length: 1500 }, () => { s = (s * 1103515245 + 12345) % 2147483648; return dur * s / 2147483648; });
measure('random times', rnd);
for (const dir of dirs) {
  const lv = JSON.parse(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
  const wS = (lv.warp || []).map((p) => p[0]), wL = (lv.warp || []).map((p) => p[1]);
  const song = (t) => interp(wL, wS, t);   // level time -> song time
  const name = path.basename(dir);
  const M = JSON.parse(fs.readFileSync(path.join(dir, 'level_midi.json'), 'utf8')).tracks;
  for (const k of ['kick', 'clap', 'pulse']) if (M[k]) measure(`${name.slice(-3)} ${k}`, M[k].map((n) => song(n[0])));
  const ap = path.join(dir, 'autoplay.txt');
  if (fs.existsSync(ap)) {
    const cues = [];
    for (const line of fs.readFileSync(ap, 'utf8').split(/\r?\n/)) { const m = line.match(/^cues (\w+): \d+ at \[(.*)\]/); if (m) cues.push(...m[2].split(',').map(Number).filter((v) => !isNaN(v))); }
    measure(`${name.slice(-3)} presses`, cues.map(song));
  }
}
