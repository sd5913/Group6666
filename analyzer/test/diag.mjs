// Diagnostics on the built-in songs: drum peak strengths that match the transcription vs those that don't, and the
// pitch difference of matched lead notes.   node test/diag.mjs <project dir> [levels]
import fs from 'node:fs';
import path from 'node:path';
import { analyze } from '../analyze.js';
import { decode } from './run.mjs';

const proj = process.argv[2] || 'C:/Users/admin/Documents/thatgamejam';
const which = (process.argv[3] || '1,2,3,4,5').split(',').map(Number);
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q / 100 * s.length))] : NaN; };
for (const n of which) {
  const T = JSON.parse(fs.readFileSync(path.join(proj, 'data/levels', `level${n}.json`), 'utf8'));
  const M = JSON.parse(fs.readFileSync(path.join(proj, 'data/levels', `level${n}_midi.json`), 'utf8')).tracks;
  const res = analyze(decode(path.join(proj, T.audio.replace('res://', ''))), 44100, { title: T.song, template: n });
  const R = res.report;
  const line = [];
  for (const k of ['kick', 'clap', 'hat']) {
    const truth = (M[k] || []).map((x) => x[0]).filter((t) => t < T.dur);
    if (!truth.length) continue;
    const first = truth[0], last = truth[truth.length - 1];
    const pk = R.rawPeaks[k].filter(([t]) => t >= first - 0.1 && t <= last + 0.1);
    const mv = [], uv = [];
    for (const [t, v] of pk) (truth.some((u) => Math.abs(u - t) < 0.05) ? mv : uv).push(v);
    line.push(`${k}: matched ${mv.length} v p10/50/90 ${[10, 50, 90].map((q) => pct(mv, q).toFixed(2)).join('/')}  other ${uv.length} ${[10, 50, 90].map((q) => pct(uv, q).toFixed(2)).join('/')}`);
  }
  const hist = {};
  for (const q of (M.lead || [])) {
    const m = R.leadNotes.find((x) => Math.abs(x[0] - q[0]) <= 0.07);
    if (m) { const d = m[2] - q[2]; hist[d] = (hist[d] || 0) + 1; }
  }
  const top = Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([d, c]) => `${d}:${c}`).join(' ');
  const tl = (M.lead || []).map((x) => x[2]);
  console.log(`L${n}  ${line.join('  |  ')}\n    lead pitch diff (mine-truth) ${top}   truth lead range ${Math.min(...tl)}-${Math.max(...tl)} median ${pct(tl, 50)}`);
}
