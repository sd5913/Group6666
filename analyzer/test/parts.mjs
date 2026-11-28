// Does the level change where the song does? For each generated level folder: its parts (report.json), the 6a / 6b /
// 6d events and the sky, in song time (through the level's warp), and the presses the autoplay made (its "cues" lines)
// per bar in each part. A part with the kick and bass in should ask for more than one without.
//   node test/parts.mjs <level folder> [<level folder> ...]
import fs from 'node:fs';
import path from 'node:path';

const interp = (xs, ys, t) => {
  if (!xs.length) return t;
  if (t <= xs[0]) return t + (ys[0] - xs[0]);
  if (t >= xs[xs.length - 1]) return t + (ys[ys.length - 1] - xs[xs.length - 1]);
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= t) lo = m; else hi = m; }
  return ys[lo] + (ys[hi] - ys[lo]) * (t - xs[lo]) / (xs[hi] - xs[lo]);
};
for (const dir of process.argv.slice(2)) {
  const lv = JSON.parse(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
  const rep = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  const wS = (lv.warp || []).map((p) => p[0]), wL = (lv.warp || []).map((p) => p[1]);
  const song = (t) => interp(wL, wS, t);
  const f = (t) => song(t).toFixed(1);
  const bt = (b) => lv.first_bar_at + b * lv.bar_sec;
  console.log(`${path.basename(dir)}: parts by ${rep.parts?.by}, split ${rep.parts?.split}`);
  console.log('  events (song s): ' + lv.events.filter((e) => ['6a', '6b', '6d', '6e'].includes(e.branch)).map((e) => `${e.branch}@${f(e.t)}`).join(' '));
  if (lv.sky) console.log('  sky: ' + lv.sky.map(([t, w]) => `${w ? 'warm' : 'cool'}@${f(t)}`).join(' '));
  if (lv.sections) console.log('  sections: ' + lv.sections.map((s) => `${s.id} ${f(s.t)}-${f(s.end_t)}`).join(', '));
  const cues = [];
  const ap = path.join(dir, 'autoplay.txt');
  let result = '(no autoplay)';
  if (fs.existsSync(ap)) {
    for (const line of fs.readFileSync(ap, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^cues (\w+): \d+ at \[(.*)\]/);
      if (m) cues.push(...m[2].split(',').map(Number).filter((v) => !isNaN(v)));
      if (line.startsWith('RESULT')) result = line.slice(0, 60);
    }
  }
  console.log('  ' + result);
  for (const r of rep.parts?.runs || []) {
    const a = bt(r.a), b = Math.min(lv.dur, bt(r.b)), n = cues.filter((t) => t >= a && t < b).length;
    console.log(`  ${r.full ? 'full' : 'thin'} ${f(a).padStart(6)}-${f(b).padEnd(6)} ${String(r.b - r.a).padStart(3)} bars  presses ${String(n).padStart(3)}  per bar ${(n / (r.b - r.a)).toFixed(2)}`);
  }
}
