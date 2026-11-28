// Where a repeated group's bars come out different: for each group of alike bars whose bars don't all play the same,
// each bar's planned layout (the g_* tracks in level_midi.json) next to what the game made of it (autoplay.txt cues).
//   node test/layout_diff.mjs <level folder> [max groups]
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2], maxG = Number(process.argv[3] || 8);
const lv = JSON.parse(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
const rep = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
const midi = JSON.parse(fs.readFileSync(path.join(dir, 'level_midi.json'), 'utf8')).tracks;
const apPath = path.join(dir, 'autoplay.txt');
const ap = fs.existsSync(apPath) ? fs.readFileSync(apPath, 'utf8') : '';   // (none yet: the plan alone)
const step = lv.bar_sec / 16, fba = lv.first_bar_at;
const where = (t) => { const r = Math.round((t - fba) / step); return [Math.floor(r / 16), ((r % 16) + 16) % 16]; };
const planned = new Map(), played = new Map();
const add = (m, b, k) => { if (!m.has(b)) m.set(b, []); m.get(b).push(k); };
for (const [name, notes] of Object.entries(midi)) {
  if (!name.startsWith('g_')) continue;
  for (const n of notes) { const [b, s] = where(n[0]); add(planned, b, `${name.slice(2)}@${s}`); }
}
for (const line of ap.split(/\r?\n/)) {
  const m = line.match(/^cues (\w+): \d+ at \[(.*)\]/);
  if (!m) continue;
  for (const v of m[2].split(',').map(Number).filter((x) => !isNaN(x))) { const [b, s] = where(v); add(played, b, `${m[1]}@${s}`); }
}
const key = (m, b) => (m.get(b) || []).sort().join(' ') || '-';
const groups = new Map();
const tierOf = rep.plan?.tier;   // (a group in each tier on its own: the final full part may add to it)
(rep.plan?.groupOf || []).forEach((g, b) => { if (g >= 0) { const k = tierOf ? `${g}:${tierOf[b]}` : g; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); } });
let shown = 0, planSame = 0, playSame = 0, total = 0;
for (const [g, mem] of groups) {
  if (mem.length < 2) continue;
  const top = (m) => { const c = new Map(); for (const b of mem) { const k = key(m, b); c.set(k, (c.get(k) || 0) + 1); } return Math.max(...c.values()); };
  const tp = top(planned), tg = top(played);
  planSame += tp; playSame += tg; total += mem.length;
  if (tg === mem.length || shown >= maxG) continue;
  shown++;
  console.log(`group ${g}: planned alike ${tp}/${mem.length}, played alike ${tg}/${mem.length}`);
  for (const b of mem) {
    const p = key(planned, b), q = key(played, b);
    console.log(`  bar ${String(b).padStart(3)} lead ${rep.plan.leads?.[b] ?? '?'}  plan: ${p.padEnd(40)} ${p === q ? '' : 'played: ' + q}`);
  }
}
console.log(`same layout: planned ${Math.round(100 * planSame / total)}%  played ${Math.round(100 * playSame / total)}% of ${total} repeated bars`);
