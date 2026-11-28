// Does the same music get the same level? For each generated level folder (after its autoplay): every press the game
// actually made (autoplay.txt "cues" lines) per bar as mechanic@16th, and for each group of alike bars (report.json
// plan.groupOf, 2+ bars) in one tier (plan.tier) how many of its bars have the group's most common layout. Also: presses per bar by tier,
// and the share off the quarter beats.
//   node test/layout.mjs <level folder> [<level folder> ...]
import fs from 'node:fs';
import path from 'node:path';

for (const dir of process.argv.slice(2)) {
  const lv = JSON.parse(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
  const rep = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  const ap = fs.readFileSync(path.join(dir, 'autoplay.txt'), 'utf8');
  const step = lv.bar_sec / 16, fba = lv.first_bar_at;
  const result = (ap.match(/^RESULT.*$/m) || ['(no RESULT)'])[0].slice(0, 40);
  const byBar = new Map();
  let presses = 0, off = 0;
  for (const line of ap.split(/\r?\n/)) {
    const m = line.match(/^cues (\w+): \d+ at \[(.*)\]/);
    if (!m) continue;
    for (const v of m[2].split(',').map(Number).filter((x) => !isNaN(x))) {
      const r = Math.round((v - fba) / step), b = Math.floor(r / 16), s = ((r % 16) + 16) % 16;
      if (!byBar.has(b)) byBar.set(b, []);
      byBar.get(b).push(`${m[1]}@${s}`);
      presses++;
      if (s % 4) off++;
    }
  }
  // groups of alike bars, each in one tier (plan.tier: thin / full / the final full part, which may add to it); in
  // brackets below the same over the groups whatever the tier
  const of = rep.plan?.groupOf || [], tierOf = rep.plan?.tier;
  const alike = (byTier) => {
    const gs = new Map();
    of.forEach((g, b) => { if (g >= 0) { const k = byTier && tierOf ? `${g}:${tierOf[b]}` : String(g); if (!gs.has(k)) gs.set(k, []); gs.get(k).push(b); } });
    return gs;
  };
  const sameOf = (gs) => {
    let s = 0, n = 0;
    for (const mem of gs.values()) {
      if (mem.length < 2) continue;
      const cnt = new Map();
      for (const b of mem) { const k = (byBar.get(b) || []).sort().join(' '); cnt.set(k, (cnt.get(k) || 0) + 1); }
      s += Math.max(...cnt.values()); n += mem.length;
    }
    return n ? `${Math.round(100 * s / n)}%` : '-';
  };
  const anyTier = sameOf(alike(false));
  const groups = alike(true);
  let same = 0, total = 0, worst = [];
  for (const [g, mem] of groups) {
    if (mem.length < 2) continue;
    const keys = mem.map((b) => (byBar.get(b) || []).sort().join(' '));
    const cnt = new Map(); for (const k of keys) cnt.set(k, (cnt.get(k) || 0) + 1);
    const top = Math.max(...cnt.values());
    same += top; total += mem.length;
    if (top < mem.length) worst.push(`${g}:${top}/${mem.length}`);
  }
  const tier = rep.parts?.runs ? (() => { const t = new Array(lv.bars).fill(1); for (const r of rep.parts.runs) for (let b = r.a; b < r.b; b++) t[b] = r.full ? 1 : 0; if (rep.parts.climax >= 0) for (let b = rep.parts.climax; b < lv.bars; b++) t[b] = 2; return t; })() : null;
  const perTier = [0, 1, 2].map((k) => {
    const bs = tier ? tier.map((x, b) => (x === k ? b : -1)).filter((b) => b >= 0) : [];
    const n = bs.reduce((a, b) => a + (byBar.get(b) || []).length, 0);
    return bs.length ? (n / bs.length).toFixed(2) : '-';
  });
  console.log(`${path.basename(dir)}: ${result}  presses ${presses}  off the beat ${Math.round(100 * off / Math.max(1, presses))}%  ` +
    `per bar thin/full/final ${perTier.join('/')}  groups ${groups.size} (${[...groups.values()].filter((m) => m.length > 1).length} repeat)  ` +
    `same layout ${total ? Math.round(100 * same / total) : '-'}% of ${total} repeated bars (any tier ${anyTier})  mechanics ${lv.tuning?.MECHANICS}`);
  if (worst.length) console.log('   groups not all alike (most common / bars): ' + worst.slice(0, 12).join(' '));
}
