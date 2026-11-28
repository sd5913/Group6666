// Bar by bar, what the layout put where: the bar's group and tier, its lead layer, and each press (mechanic@16th).
//   node test/bars.mjs <audio>
import { decode } from './run.mjs';
import { analyze } from '../analyze.js';

const res = analyze(decode(process.argv[2]), 44100, { title: 'x' });
const { plan, tier, bars } = res.debug;
const gOf = plan.report.groupOf, L2 = plan.report.lead2;
const name = (g) => (g < 0 ? '.' : g < 26 ? String.fromCharCode(65 + g) : String.fromCharCode(97 + g - 26));
const byBar = new Map();
for (const p of plan.placed) { if (!byBar.has(p.bar)) byBar.set(p.bar, []); byBar.get(p.bar).push(`${p.mech}@${p.s}`); }
const stepsOn = { on: 0, off: 0 };
for (const p of plan.placed) (p.s % 4 === 0 ? stepsOn.on++ : stepsOn.off++);
for (let b = 0; b < bars; b++) {
  const g = gOf[b], ld = g < 0 ? '' : `${L2[g][0] || '-'}/${L2[g][1] || '-'}`;
  console.log(`${String(b).padStart(3)} ${'TFC'[tier[b]] || '?'} ${name(g)} ${ld.padEnd(10)} ${(byBar.get(b) || []).join(' ')}`);
}
console.log('presses', plan.placed.length, 'on quarter beats', stepsOn.on, 'off', stepsOn.off, JSON.stringify(plan.report.counts));
