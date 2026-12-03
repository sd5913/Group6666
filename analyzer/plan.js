// The level's layout from the song alone, no hand-made templates: which mechanic stands on which note.
//
// 1. Layers. Each bar's onsets on the 16th grid in the three layers a listener follows: the low end (kicks, and bass
//    notes where no kick is), the backbeat (claps) and the melody (lead notes, with their pitch and length).
// 2. Bar groups. Bars that sound alike (the same onsets in the same layers, the melody on the same notes) form a group.
//    Every bar of a group gets the group's one layout (one per tier), made from the onsets most of its bars share (a
//    vote), so the same music is always the same level, wherever it comes back. A press that collides with the bar
//    before somewhere is taken out of its layout everywhere (the layout made again without it), not just there.
// 3. A lead layer per group, decided over the 8 bars where the group first plays (so it doesn't flicker bar by bar):
//    the layer busiest there against its own average over the song, the melody a little preferred.
// 4. Mechanics by layer, the way the body follows each: the low end down (slams in the full parts, drums in the thin),
//    the backbeat forward (walls; in the final full part the claps left over become jaws), the melody up (stairs on
//    its short notes, a glide on a long one). Presses go on the layer's own onsets, off the beat where it plays off it.
// 5. How many, by the bar's tier (thin / full / the final full part): 1, 2, or 2 of the lead layer's and 1 of a second
//    layer's. A mechanic's first two bars have only 1 (it is new; the game shows its hint just before).
//
// planLevel() returns the per-mechanic note tracks (level_midi.json) the game builds them from (GLIDE_TRACK,
// STEP_TRACK, WALL_TRACKS, JAW_TRACKS, SLAM_TRACK, DRUM_TRACK), the mechanics in the order they claim time, and a report.

export const PLAN = {
  sim: 0.92,               // two bars are one group when their sound is this alike (shapeSim: 0..1, a song's bars are
                           // rarely under 0.75 to each other; its repeats 0.92 and up)
  weights: { low: 1.0, back: 0.8, mel: 1.2 },
  prior: { low: 0.9, back: 1.0, mel: 1.2 },
  again: 0.6,              // the layer that led the 8 bars before counts this much less for the next 8
  budget: [1, 2, 2],       // the lead layer's presses per bar: thin / full / final full part
  second: [0, 1, 2],       // a second layer's presses per bar on top
  climaxJaws: 2,           // the final full part: this many more presses a bar on the claps still free (jaws)
  dashGap: 0.4,            // seconds between two dashes at least (the dash's cooldown and a little)
  jawDashGap: 0.47,        // 0.30 s dash cooldown + 0.16 s late window + room for millisecond rounding
  floor: 0.3,              // weaker onsets don't count (0..1)
  longSteps: 6,            // a melody note this many 16ths or longer is a glide
  teachBars: 2,            // a mechanic's first bars, with 1 press each
  jawAccent: 0.75,         // a strong detected clap or snare can become a closing pillar in a full bar
  jawSpacingBars: 2,       // extra jaws stay at least this far from another jaw bar
};

const LAYERS = ['low', 'back', 'mel'];
// What each mechanic takes around its press, in seconds before and after: nothing else may stand there (the game's own
// checks, a little wider). `gap`: at least this long from the last of the same kind. Stairs: a beat of run-up before
// the first tread; after a jump about 0.8 s in the air and STEP_EXIT_BEATS (0.75) of flat ground; the game merges a
// tread closer than STEP_SPACING (1.75 beats) or a long fall's air to the one before.
const room = (beat) => ({
  slam: { pre: 0.75, post: 2 * beat, gap: 0 },
  drums: { pre: 0.35, post: 2 * beat, gap: 0 },
  walls: { pre: 0.45, post: 0.5, gap: 2 * beat },
  jaws: { pre: 0.4, post: 0.1, gap: 0.35 },
  steps: { pre: beat + 0.1, post: 0.9 + 0.75 * beat, gap: Math.max(1.75 * beat, 0.9) },
  glide: { pre: 0.45, post: 0.7, gap: 0 },          // (+ the note's length)
});
export const ORDER = ['glide', 'slam', 'drums', 'steps', 'walls', 'jaws', 'stars'];   // who claims time first
const TRACK = { glide: 'g_glide', slam: 'g_slam', drums: 'g_drums', steps: 'g_steps', walls: 'g_walls', jaws: 'g_jaws' };

const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const r3 = (v) => Math.round(v * 1000) / 1000;

// Per bar, per layer: Map(16th step -> {v, len?, midi?}).
export function barLayers(drums, lead, bass, bars) {
  const out = Array.from({ length: bars }, () => ({ low: new Map(), back: new Map(), mel: new Map() }));
  const put = (layer, r, val) => {
    const b = Math.floor(r / 16);
    if (b < 0 || b >= bars || val.v < PLAN.floor) return;
    const s = r - b * 16, m = out[b][layer];
    if (!m.has(s) || m.get(s).v < val.v) m.set(s, val);
  };
  const kickR = new Set(drums.kick.map((h) => h.r));
  for (const h of drums.kick) put('low', h.r, { v: h.v, dev: h.dev });
  for (const q of bass) if (!kickR.has(q.r) && !kickR.has(q.r - 1) && !kickR.has(q.r + 1)) put('low', q.r, { v: 0.4, dev: q.dev });
  for (const h of drums.clap) put('back', h.r, { v: h.v, dev: h.dev, short: h.short });
  for (const q of lead) put('mel', q.r, { v: Math.min(1, 0.5 + 0.06 * q.len), len: q.len, midi: q.midi, dev: q.dev });
  return out;
}

// How alike two bars are (0..1): per layer the onsets both have (weighted by strength, a neighbouring 16th half
// counts; the melody's on another pitch counts less) over those either has; the layers neither has are left out.
export function barSim(A, B) {
  let num = 0, den = 0;
  for (const layer of LAYERS) {
    const a = A[layer], b = B[layer];
    if (!a.size && !b.size) continue;
    let both = 0, either = 0;
    const seen = new Set();
    for (const [s, x] of a) {
      let y = b.get(s), k = 1;
      if (!y) { y = b.get(s - 1) || b.get(s + 1); k = 0.5; }
      if (y && layer === 'mel' && Math.abs(x.midi - y.midi) > 1) k *= 0.4;
      both += y ? k * Math.min(x.v, y.v) : 0;
      either += y ? Math.max(x.v, y.v) : x.v;
      if (y) seen.add(b.get(s) ? s : (b.get(s - 1) ? s - 1 : s + 1));
    }
    for (const [s, y] of b) if (!seen.has(s)) either += y.v;
    num += PLAN.weights[layer] * (either ? both / either : 1);
    den += PLAN.weights[layer];
  }
  return den ? num / den : 1;
}

// How alike two bars sound, from the audio itself (analyze.js barShape: chroma per beat, drum envelopes per 16th, each
// of length 1): half the one's cosine, half the other's. Far steadier than the transcribed onsets (barSim), whose
// melody especially comes out a little different every time.
export function shapeSim(a, b) {
  let c = 0, r = 0;
  for (let i = 0; i < a.ch.length; i++) c += a.ch[i] * b.ch[i];
  for (let i = 0; i < a.rh.length; i++) r += a.rh[i] * b.rh[i];
  return 0.5 * c + 0.5 * r;
}

// Groups of bars that sound alike, in order of first appearance (a bar joins the group it is most like, against up to
// 6 of its bars; none alike enough: a new group). Bars with nothing in them: group -1.
export function groupBars(lay, shape) {
  const groups = [], of = new Array(lay.length).fill(-1);
  for (let b = 0; b < lay.length; b++) {
    if (!lay[b].low.size && !lay[b].back.size && !lay[b].mel.size) continue;
    let best = -1, bs = PLAN.sim;
    for (let g = 0; g < groups.length; g++) {
      const some = groups[g].slice(0, 6);
      const s = mean(some.map((m) => shapeSim(shape[b], shape[m])));
      if (s >= bs) { bs = s; best = g; }
    }
    if (best < 0) { groups.push([b]); of[b] = groups.length - 1; } else { groups[best].push(b); of[b] = best; }
  }
  return { groups, of };
}

// A group's shared onsets in one layer: the steps at least half its bars have (a neighbouring 16th half counts), their
// strength the mean, a melody note's length and pitch the median.
export function vote(lay, members, layer) {
  const need = members.length / 2 - 1e-9;
  const out = [];
  for (let s = 0; s < 16; s++) {
    const xs = [];
    let n = 0;
    for (const b of members) {
      const x = lay[b][layer].get(s);
      if (x) { xs.push(x); n += 1; } else if (lay[b][layer].get(s - 1) || lay[b][layer].get(s + 1)) n += 0.5;
    }
    if (xs.length && n >= need) {
      const o = { s, v: mean(xs.map((x) => x.v)) };
      if (layer === 'mel') { o.len = median(xs.map((x) => x.len)); o.midi = median(xs.map((x) => x.midi)); }
      out.push(o);
    }
  }
  return out;
}

// The layout: per mechanic, its notes [t, dur, midi, vel] in level time.
export function planLevel({ drums, lead, bass, bars, tier, phraseStarts, beat, step, tOf, dur, shape }) {
  const lay = barLayers(drums, lead, bass, bars);
  const { groups, of } = groupBars(lay, shape);
  // each layer's average onset strength per bar, over the bars it plays in (what "busy" is measured against)
  const norm = {};
  for (const layer of LAYERS) {
    const per = lay.map((B) => [...B[layer].values()].reduce((a, x) => a + x.v, 0)).filter((v) => v > 0);
    norm[layer] = mean(per) || 1;
  }
  const busy = (b, layer) => [...lay[b][layer].values()].reduce((a, x) => a + x.v, 0) / norm[layer];
  // the 8-bar block a bar is in (from the phrase grid)
  const p0 = phraseStarts.length > 1 ? phraseStarts[1] % 8 : 0;
  const blockOf = (b) => Math.floor((b - p0 + 8) / 8);
  const votes = groups.map((mem) => Object.fromEntries(LAYERS.map((layer) => [layer, vote(lay, mem, layer)])));
  // each 8-bar block's layers in order: the busiest (against its own average) first, the one that led the block before
  // held back (PLAN.again), so the lead moves between the layers as the song goes on
  const nBlocks = blockOf(bars - 1) + 1;
  const blockRank = [];
  for (let k = 0; k < nBlocks; k++) {
    const inBlk = [];
    for (let b = 0; b < bars; b++) if (blockOf(b) === k) inBlk.push(b);
    const before = blockRank[k - 1]?.[0];
    blockRank.push(LAYERS.map((layer) => ({ layer, v: PLAN.prior[layer] * mean(inBlk.map((b) => busy(b, layer))) * (layer === before ? PLAN.again : 1) }))
      .filter((x) => x.v > 0).sort((x, y) => y.v - x.v).map((x) => x.layer));
  }
  // a group's lead and second layer: its first block's, among the layers its vote kept anything in (it keeps them
  // wherever it comes back)
  const lead2 = groups.map((mem, g) => {
    const order = [...blockRank[blockOf(mem[0])], ...LAYERS].filter((layer, i, a) => a.indexOf(layer) === i && votes[g][layer].length);
    return [order[0] || null, order[1] || null];
  });

  // What stands in the way of a press among `list` (null: room for it). A jaw only lays over flat ground (none of the
  // others in the air around it, nothing standing just there, a dash's cooldown from the last dash), and nothing else
  // may put the player in the air over a jaw that is there; a stairs' treads go on from each other (one string); the
  // others keep clear of each other's whole spans.
  const RM = room(beat);
  const DASH = new Set(['walls', 'jaws']);
  const span = (mech, t, len) => ({ a: t - RM[mech].pre, b: t + RM[mech].post + (len || 0) });
  const overJaw = (jawT, p) => (p.mech === 'walls' ? jawT > p.t - 0.2 && jawT < p.t + 0.6 : jawT + 0.05 > p.a && jawT - 0.4 < p.b);
  const blocker = (mech, t, len, list) => {
    const me = { mech, t, ...span(mech, t, len) };
    for (const p of list) {
      if (DASH.has(mech) && DASH.has(p.mech)) {
        const gap = mech === 'jaws' || p.mech === 'jaws' ? PLAN.jawDashGap : PLAN.dashGap;
        if (Math.abs(t - p.t) < gap) return p;
      }
      if (p.mech === mech && Math.abs(t - p.t) < RM[mech].gap - 1e-6) return p;
      if (mech === 'jaws') { if (p.mech !== 'jaws' && overJaw(t, p)) return p; }
      else if (p.mech === 'jaws') { if (overJaw(p.t, me)) return p; }
      else if (!(mech === 'steps' && p.mech === 'steps') && me.a < p.b && me.b > p.a) return p;
    }
    return null;
  };
  const mechOf = (layer, o, t) => {
    if (layer === 'low') return t === 0 ? 'drums' : 'slam';
    if (layer === 'back') return 'walls';
    return o.len >= PLAN.longSteps ? 'glide' : 'steps';
  };
  const tierOf = (b) => tier[Math.min(tier.length - 1, b)] ?? 1;

  // A group's layout for one tier, made once and laid on every bar of the group in that tier (times from bar b0):
  // the lead layer's strongest onsets (the melody's long notes first: a glide is its biggest move), then the second
  // layer's, then in the final full part the claps still free as jaws over whatever else is there; each where it has
  // room among the ones before it. `ban`: presses this layout may not have (they collide with a neighbouring bar's).
  const build = (g, t, b0, ban) => {
    const [L1, L2] = lead2[g];
    const picks = [];
    const add = (mech, o, layer) => {
      if (ban.has(`${mech}@${o.s}`)) return false;
      const at = tOf(b0 * 16 + o.s), len = mech === 'glide' ? o.len * step : 0;
      if (blocker(mech, at, len, picks)) return false;
      picks.push({ mech, t: at, ...span(mech, at, len), s: o.s, n16: o.len || 0, midi: o.midi ?? 60, v: o.v, layer });
      return true;
    };
    for (const [layer, n, second] of [[L1, PLAN.budget[t], false], [L2, PLAN.second[t], true]]) {
      if (!layer || !n) continue;
      const cand = [...votes[g][layer]].sort((x, y) => (layer === 'mel' ? (y.len >= PLAN.longSteps) - (x.len >= PLAN.longSteps) : 0) || y.v - x.v || x.s - y.s);
      let took = 0;
      for (const o of cand) {
        if (took >= n) break;
        const mech = second && layer === 'back' ? 'jaws' : mechOf(layer, o, t);   // (claps as the second layer: jaws)
        if (add(mech, o, layer)) took++;
      }
    }
    if (t === 2 && votes[g].back.length) {
      let took = 0;
      for (const o of [...votes[g].back].sort((x, y) => y.v - x.v || x.s - y.s)) {
        if (took >= PLAN.climaxJaws) break;
        if (add('jaws', o, 'back')) took++;
      }
    }
    return picks.sort((x, y) => x.s - y.s);
  };

  // Lay every bar's layout in order. Where one of a layout's presses has no room after the bar before (or in a bar
  // whose tempo has drifted), it is taken out of that layout everywhere and the layout made again (its next onset may
  // fit), until none collide: the same music keeps the same level. (The song's first and last second stay empty, and
  // a new mechanic's first bars have only one of it: those two are left out of the layout just there.)
  const banned = new Map();
  const banOf = (k) => banned.get(k) || banned.set(k, new Set()).get(k);
  const layOut = (strict) => {
    const tpl = new Map(), placed = [], firstBars = {};
    for (let b = 0; b < bars; b++) {
      const g = of[b];
      if (g < 0) continue;
      const t = tierOf(b), k = `${g}:${t}`;
      if (!tpl.has(k)) tpl.set(k, build(g, t, b, banOf(k)));
      const here = {};
      for (const q of tpl.get(k)) {
        if (firstBars[q.mech] !== undefined && b - firstBars[q.mech] < PLAN.teachBars && here[q.mech]) continue;
        const at = tOf(b * 16 + q.s), len = q.mech === 'glide' ? q.n16 * step : 0, sp = span(q.mech, at, len);
        if (at < 1.0 || sp.b > dur - 1.0) continue;
        if (blocker(q.mech, at, len, placed)) {
          if (strict) return { hit: { k, id: `${q.mech}@${q.s}` } };
          continue;
        }
        if (firstBars[q.mech] === undefined) firstBars[q.mech] = b;
        here[q.mech] = (here[q.mech] || 0) + 1;
        placed.push({ mech: q.mech, t: at, ...sp, len, midi: q.midi, v: q.v, s: q.s, bar: b, group: g, layer: q.layer });
      }
    }
    return { placed, firstBars, keys: tpl.size };
  };
  let res = null, rounds = 0;
  for (; rounds < 800; rounds++) {
    res = layOut(true);
    if (!res.hit) break;
    banOf(res.hit.k).add(res.hit.id);
  }
  if (res.hit) res = layOut(false);   // (not settled: the rest just left out where they collide)
  // A repeated bar proposes a pattern, but only a note actually heard in this bar
  // can trigger it. Repeat the clearance check after applying its measured timing.
  const placed = [];
  const localPick = (bar, layer, s, mech) => {
    const note = lay[bar][layer].get(s);
    if (!note || (mech === 'glide' && note.len < PLAN.longSteps)) return null;
    const t = tOf(bar * 16 + s) + (note.dev || 0);
    const len = mech === 'glide' ? note.len * step : 0;
    const bounds = span(mech, t, len);
    if (t < 1 || bounds.b > dur - 1) return null;
    return { mech, t, ...bounds, len, midi: note.midi ?? 60, v: note.v, s, bar, group: of[bar], layer };
  };
  const putLocal = (bar, layer, s, mech) => {
    const pick = localPick(bar, layer, s, mech);
    if (!pick || blocker(mech, pick.t, pick.len, placed)) return false;
    placed.push(pick);
    return true;
  };
  for (const q of res.placed) putLocal(q.bar, q.layer, q.s, q.mech);
  // Add at most one local accent in a full bar. Prefer a layer not already played
  // here, so a drum fill can answer a melody, or a snare can answer a bass hit.
  for (let b = 0; b < bars; b++) {
    const t = tierOf(b);
    if (t === 0) continue;
    const used = new Set(placed.filter(p => p.bar === b).map(p => p.layer));
    const accents = [];
    for (const layer of LAYERS) {
      if (used.has(layer)) continue;
      for (const [s, note] of lay[b][layer]) {
        if (note.v >= 0.75) accents.push({ layer, s, note });
      }
    }
    accents.sort((a, b) => b.note.v - a.note.v || a.s - b.s);
    for (const { layer, s, note } of accents) {
      const mech = layer === 'back' && t === 2 ? 'jaws' : mechOf(layer, note, t);
      if (putLocal(b, layer, s, mech)) break;
    }
  }
  // Prefer short claps and snares for closing pillars, even in a sparse bar.
  // A wall on the same hit can become a jaw while keeping the player's Shift timing.
  for (let b = 0; b < bars; b++) {
    if (placed.some(p => p.mech === 'jaws' && Math.abs(p.bar - b) < PLAN.jawSpacingBars)) continue;
    const full = tierOf(b) > 0;
    const accents = [...lay[b].back].filter(([, note]) => note.short || (full && note.v >= PLAN.jawAccent))
      .sort((a, b) => Number(Boolean(b[1].short)) - Number(Boolean(a[1].short)) || b[1].v - a[1].v || a[0] - b[0]);
    const hasWall = placed.some(p => p.bar === b && p.mech === 'walls');
    for (const [s, note] of accents) {
      const wallIndex = placed.findIndex(p => p.bar === b && p.s === s && p.mech === 'walls');
      if (!note.short && wallIndex === -1 && hasWall) continue;
      const pick = localPick(b, 'back', s, 'jaws');
      if (!pick) continue;
      const remaining = wallIndex === -1 ? placed : placed.filter((_, i) => i !== wallIndex);
      if (blocker(pick.mech, pick.t, pick.len, remaining)) continue;
      if (wallIndex === -1) placed.push(pick);
      else placed[wallIndex] = pick;
      break;
    }
  }
  placed.sort((x, y) => x.t - y.t);
  const firstBars = {};
  for (const p of placed) firstBars[p.mech] ??= p.bar;

  // the tracks: a stairs' notes run on to the next one of its string when nothing else comes between (the game splits
  // a string at a beat's rest; a string of one is a hop over a gap, STEP_MIN_JUMPS 1)
  const tracks = {};
  for (const mech of Object.keys(TRACK)) tracks[TRACK[mech]] = [];
  const vel = (v) => Math.max(1, Math.min(127, Math.round(40 + 87 * Math.max(0, Math.min(1, v)))));
  placed.forEach((p, i) => {
    let d = step;
    if (p.mech === 'glide') d = p.len;
    if (p.mech === 'steps') {
      const next = placed[i + 1];
      d = next?.mech === 'steps' && next.t - p.t <= 4 * beat ? next.t - p.t - 0.01 : step;
    }
    tracks[TRACK[p.mech]].push([r3(p.t), r3(d), p.midi, vel(p.v)]);
  });
  const used = ORDER.filter((m) => m === 'stars' || tracks[TRACK[m]]?.length);
  const letters = groups.map((_, g) => g < 26 ? String.fromCharCode(65 + g) : '#' + g);
  return {
    tracks, mechanics: used, placed,
    report: {
      groupOf: of, lead2, groups: groups.length, sequence: of.map((g) => (g < 0 ? '.' : letters[g])).join(''),
      leads: lead2.map(([a, b2], g) => `${letters[g]}:${a || '-'}${b2 ? '/' + b2 : ''}`).join(' '),
      counts: Object.fromEntries(Object.keys(TRACK).map((m) => [m, tracks[TRACK[m]].length])),
      firstBars, tier: Array.from({ length: bars }, (_, b) => tierOf(b)), layouts: res.keys, rounds,
      taken: [...banned.values()].reduce((a, s) => a + s.size, 0),
    },
  };
}
