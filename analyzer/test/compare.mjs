// The analyzer on the game's five songs, against the data the levels were built from (data/levels/levelN.json and
// levelN_midi.json: MIDI transcriptions and an offline analysis). Truth here is that data, which has its own errors.
//   node test/compare.mjs <project dir> [levels, e.g. 1,2,3]
import fs from 'node:fs';
import path from 'node:path';
import { analyze } from '../analyze.js';
import { decode } from './run.mjs';

const proj = process.argv[2] || 'C:/Users/admin/Documents/thatgamejam';
const which = (process.argv[3] || '1,2,3,4,5').split(',').map(Number);
const BR = ['1a', '1b', '1c', '2a', '2b', '2c', '3a', '3b', '3c', '4a', '4b', '4c', '4d', '5a', '5b', '5c', '6a', '6b', '6c', '6d', '6e'];

function match(mine, truth, tol) {
  const used = new Set(), offs = [];
  let tp = 0;
  for (const t of truth) {
    let bj = -1, bd = tol;
    mine.forEach((m, j) => { const d = Math.abs(m - t); if (!used.has(j) && d <= bd) { bd = d; bj = j; } });
    if (bj >= 0) { used.add(bj); tp++; offs.push(mine[bj] - t); }
  }
  const p = mine.length ? tp / mine.length : 0, r = truth.length ? tp / truth.length : 0;
  offs.sort((a, b) => a - b);
  return { n: mine.length, truth: truth.length, P: +p.toFixed(2), R: +r.toFixed(2), F: +(p + r ? 2 * p * r / (p + r) : 0).toFixed(2),
    medOffMs: offs.length ? Math.round(offs[offs.length >> 1] * 1000) : null };
}

const rows = [];
for (const n of which) {
  const T = JSON.parse(fs.readFileSync(path.join(proj, 'data/levels', `level${n}.json`), 'utf8'));
  const M = JSON.parse(fs.readFileSync(path.join(proj, 'data/levels', `level${n}_midi.json`), 'utf8')).tracks;
  const audio = path.join(proj, T.audio.replace('res://', ''));
  const res = analyze(decode(audio), 44100, { title: T.song, template: n });
  const R = res.report, L = res.level;
  // the analyzer's times are level times (its tempo followed): back to song time through its warp table
  const wS = L.warp.map((p) => p[0]), wL = L.warp.map((p) => p[1]);
  const song = (t) => { if (t <= wL[0]) return t + wS[0] - wL[0]; for (let i = 1; i < wL.length; i++) if (t <= wL[i]) return wS[i - 1] + (wS[i] - wS[i - 1]) * (t - wL[i - 1]) / (wL[i] - wL[i - 1]); return t + wS[wS.length - 1] - wL[wL.length - 1]; };
  R.fba = song(R.fba);
  for (const k in R.hits) R.hits[k] = R.hits[k].map(([t, v]) => [song(t), v]);
  R.leadNotes = R.leadNotes.map(([t, ...rest]) => [song(t), ...rest]);
  const beat = 60 / T.bpm, bar = 4 * beat, dur = T.dur;
  const wrap = (d, p) => { let x = ((d % p) + p) % p; if (x > p / 2) x -= p; return x; };
  const phaseMs = Math.round(wrap(R.fba - T.first_bar_at, beat) * 1000);
  const barOk = Math.abs(wrap(R.fba - T.first_bar_at, bar)) < 0.08;
  const inDur = (a) => a.filter((t) => t >= 0 && t < dur);
  const drum = {};
  for (const k of ['kick', 'clap', 'hat']) {
    const truth = inDur((M[k] || []).map((x) => x[0]));
    drum[k] = { raw: match(inDur(R.rawPeaks[k].map((x) => x[0])), truth, 0.05), snapped: match(inDur(R.hits[k].map((x) => x[0])), truth, 0.05) };
  }
  const tl = (M.lead || []).filter((x) => x[0] < dur), ml = R.leadNotes.filter((x) => x[0] < dur);
  const on = match(ml.map((x) => x[0]), tl.map((x) => x[0]), 0.07);
  let pe = 0, pc = 0, cnt = 0;
  for (const q of tl) {
    const m = ml.find((x) => Math.abs(x[0] - q[0]) <= 0.07);
    if (m) { cnt++; if (m[2] === q[2]) pe++; if ((m[2] - q[2]) % 12 === 0) pc++; }
  }
  const tc = {}; for (const e of T.events) tc[e.branch] = (tc[e.branch] || 0) + 1;
  rows.push({ n, song: T.song, slide: L.analysis.slide_ms, bpm: [T.bpm, R.bpm], fba: [T.first_bar_at, +R.fba.toFixed(3)], phaseMs, barOk,
    downbeat: R.downbeat.scores, key: [T.key, R.key], bars: [T.bars, R.bars], drum, lead: { onset: on, pitchExact: cnt ? +(pe / cnt).toFixed(2) : 0, octaveOk: cnt ? +(pc / cnt).toFixed(2) : 0 },
    counts: Object.fromEntries(BR.map((b) => [b, `${tc[b] || 0}/${R.counts[b] || 0}`])) });
}
for (const r of rows) {
  console.log(`L${r.n} ${r.song}: bpm ${r.bpm.join(' / ')}  fba ${r.fba.join(' / ')}  beat phase ${r.phaseMs} ms  bar ${r.barOk ? 'ok' : 'WRONG'}  downbeat ${r.downbeat.join(',')}  key ${r.key.join(' / ')}  bars ${r.bars.join('/')}  slide ${r.slide.join('..')} ms`);
  for (const k of ['kick', 'clap', 'hat']) {
    const d = r.drum[k];
    console.log(`   ${k.padEnd(4)} truth ${d.raw.truth}  raw n=${d.raw.n} P${d.raw.P} R${d.raw.R} F${d.raw.F} off ${d.raw.medOffMs}ms | snapped n=${d.snapped.n} P${d.snapped.P} R${d.snapped.R} F${d.snapped.F}`);
  }
  console.log(`   lead onsets truth ${r.lead.onset.truth} mine ${r.lead.onset.n} P${r.lead.onset.P} R${r.lead.onset.R} F${r.lead.onset.F} off ${r.lead.onset.medOffMs}ms  pitch exact ${r.lead.pitchExact} octave-free ${r.lead.octaveOk}`);
  console.log('   events truth/mine ' + Object.entries(r.counts).map(([b, v]) => `${b} ${v}`).join('  '));
}
