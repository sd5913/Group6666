// The level's layout from the song alone, no hand-made templates: which mechanic stands on which note.
//
// 1. Layers. Each bar's onsets on the 16th grid in the three layers a listener follows: the low end (kicks, and bass
//    notes where no kick is), the backbeat (claps) and the melody (lead notes, with their pitch and length).
// 2. Bar groups. Bars that sound alike (the same onsets in the same layers, the melody on the same notes) form a group.
//    Every bar of a group gets the group's one layout (one per tier), made from the onsets most of its bars share (a
//    vote). Actual notes, recent actions and room at each occurrence decide which cues survive or change form.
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
  floor: 0.3,              // weaker onsets don't count (0..1)
  longSteps: 6,            // a melody note this many 16ths or longer is a glide
  teachBars: 2,            // a mechanic's first bars, with 1 press each
  jawAccent: 0.75,         // a strong detected clap or snare can become a closing pillar in a full bar
  jawSpacingBars: 2,       // extra jaws stay at least this far from another jaw bar
};

const LAYERS = ['low', 'back', 'mel'];
const ACCENT = 0.72;
const RECOVERY_GAP = 2.5;
const COMBO_GAP = 5.0;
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
  slide: { pre: 0.22, post: 0.7, gap: 0 },
  air_jaw: { pre: 0.26, post: 0.18, gap: 0.4 },
  air_glide: { pre: 0.10, post: 0.85, gap: 0 },
  glide: { pre: 0.45, post: 0.7, gap: 0 },          // (+ the note's length)
});
export const ORDER = ['glide', 'slam', 'drums', 'steps', 'walls', 'jaws', 'slide', 'plunge', 'stars'];   // who claims time first
const TRACK = { glide: 'g_glide', slam: 'g_slam', drums: 'g_drums', steps: 'g_steps', walls: 'g_walls', jaws: 'g_jaws', slide: 'g_slide', plunge: 'g_plunge', air_jaw: 'g_air_jaw', air_glide: 'g_air_glide' };

const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const r3 = (v) => Math.round(v * 1000) / 1000;

// Per bar, per layer: Map(16th step -> {v, len?, midi?}).
export function barLayers(drums, lead, bass, bars, arp = []) {
  const out = Array.from({ length: bars }, () => ({ low: new Map(), back: new Map(), mel: new Map() }));
  const put = (layer, r, val) => {
    const b = Math.floor(r / 16);
    if (b < 0 || b >= bars || val.v < PLAN.floor) return;
    const s = r - b * 16, m = out[b][layer];
    if (!m.has(s) || m.get(s).v < val.v) m.set(s, val);
  };
  const kickR = new Set(drums.kick.map((h) => h.r));
  for (const h of drums.kick) put('low', h.r, { v: h.v, dev: h.dev, sound: 'kick' });
  for (const q of bass) if (!kickR.has(q.r) && !kickR.has(q.r - 1) && !kickR.has(q.r + 1))
    put('low', q.r, { v: 0.4, dev: q.dev, sound: 'bass' });
  for (const h of drums.clap) put('back', h.r, { v: h.v, dev: h.dev, sound: 'clap' });
  for (const q of lead) put('mel', q.r, { v: Math.min(1, 0.5 + 0.06 * q.len), len: q.len, midi: q.midi, dev: q.dev, sound: 'lead' });
  for (const q of arp) put('mel', q.r, { v: 0.47, len: Math.min(q.len, PLAN.longSteps - 1), midi: q.midi, dev: q.dev, sound: 'arp' });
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
export function planLevel({ drums, lead, bass, arp = [], bars, tier, phraseStarts, beat, step, tOf, dur, shape, climax = -1, climaxBars = 0 }) {
  const lay = barLayers(drums, lead, bass, bars, arp);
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
  const DASH = new Set(['walls', 'jaws', 'air_jaw']);
  const span = (mech, t, len) => ({ a: t - RM[mech].pre, b: t + RM[mech].post + (len || 0) });
  const overJaw = (jawT, p) => (p.mech === 'walls' ? jawT > p.t - 0.2 && jawT < p.t + 0.6 : jawT + 0.05 > p.a && jawT - 0.4 < p.b);
  const blocker = (mech, t, len, list) => {
    const me = { mech, t, ...span(mech, t, len) };
    for (const p of list) {
      if (DASH.has(mech) && DASH.has(p.mech) && Math.abs(t - p.t) < PLAN.dashGap) return p;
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
  // layer's, then in the final full part the claps still free as jaws over whatever else is there.
  const build = (g, t, b0) => {
    const [L1, L2] = lead2[g];
    const picks = [];
    const add = (mech, o, layer) => {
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

  // Reuse a group's cue positions. Resolve conflicts in the actual bar only, so a
  // collision at one transition cannot erase the same cue from every repeat.
  const layouts = new Map();
  const placementsByKind = new Map();
  const placed = [];
  const localPick = (bar, layer, s, mech) => {
    const note = lay[bar][layer].get(s);
    if (!note || ((mech === 'glide' || mech === 'air_glide') && note.len < PLAN.longSteps)) return null;
    const t = tOf(bar * 16 + s) + (note.dev || 0);
    const len = mech === 'glide' || mech === 'air_glide' ? note.len * step : 0;
    const bounds = span(mech, t, len);
    if (t < 1 || bounds.b > dur - 1) return null;
    return { mech, t, ...bounds, len, midi: note.midi ?? 60, v: note.v, s, bar, group: of[bar], layer, sound: note.sound };
  };
  const putLocal = (bar, layer, s, mech) => {
    const pick = localPick(bar, layer, s, mech);
    if (!pick || blocker(mech, pick.t, pick.len, placed)) return false;
    const first = placementsByKind.get(mech);
    if (first !== undefined && bar >= first && bar < first + PLAN.teachBars && placed.some(p => p.bar === bar && p.mech === mech)) return false;
    if (first === undefined || bar < first) placementsByKind.set(mech, bar);
    placed.push(pick);
    return true;
  };
  const localMechanic = (bar, layer, s, preferred) => {
    const note = lay[bar][layer].get(s);
    if (!note) return preferred;
    if (layer === 'mel') return mechOf(layer, note, tierOf(bar));
    if (layer !== 'low') return preferred;
    if (tierOf(bar) === 0 || note.sound === 'bass' || note.v < 0.60 || s % 4 !== 0) return 'drums';
    const at = tOf(bar * 16 + s);
    const recent = placed.filter(p => p.layer === 'low' && p.bar >= bar - 4 && p.t < at - 0.05)
      .sort((a, b) => a.t - b.t).slice(-2);
    if (recent.length === 2 && recent.every(p => p.mech === 'slam')) return 'drums';
    return preferred;
  };
  // Leave one strong kick room in each full phrase before the more numerous
  // backbeats and short melody notes claim all of its run-up and landing space.
  let featured = 0;
  for (let i = 0; i < phraseStarts.length; i++) {
    const start = phraseStarts[i], end = phraseStarts[i + 1] ?? bars;
    const candidates = [];
    for (let b = start; b < end; b++) {
      if (tierOf(b) === 0) continue;
      for (const [s, note] of lay[b].low) {
        if (note.sound !== 'kick' || note.v < 0.82 || s % 4 !== 0) continue;
        candidates.push({ b, s, score: note.v + (s === 0 ? 0.12 : 0) - (b - start) * 0.02 });
      }
    }
    candidates.sort((a, b) => b.score - a.score || a.b - b.b);
    const kind = featured % 3 === 1 ? 'slam' : 'drums';
    if (candidates.some(({ b, s }) => putLocal(b, 'low', s, kind))) featured++;
  }
  for (let b = 0; b < bars; b++) {
    const g = of[b];
    if (g < 0) continue;
    const tier = tierOf(b), key = `${g}:${tier}`;
    if (!layouts.has(key)) layouts.set(key, build(g, tier, b));
    for (const { s, layer, mech } of layouts.get(key)) {
      putLocal(b, layer, s, localMechanic(b, layer, s, mech));
    }
  }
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
      const kind = layer === 'back' && t === 2 ? 'jaws' : mechOf(layer, note, t);
      const mech = localMechanic(b, layer, s, kind);
      if (putLocal(b, layer, s, mech)) break;
    }
  }
  // Give closing pillars a share of backbeats in full sections. A wall on the
  // same clap can become a jaw while keeping the player's Shift timing.
  for (let b = 0; b < bars; b++) {
    if (tierOf(b) === 0 || placed.some(p => p.mech === 'jaws' && Math.abs(p.bar - b) < PLAN.jawSpacingBars)) continue;
    const accents = [...lay[b].back].filter(([, note]) => note.v >= PLAN.jawAccent)
      .sort((a, b) => b[1].v - a[1].v || a[0] - b[0]);
    const hasWall = placed.some(p => p.bar === b && p.mech === 'walls');
    for (const [s] of accents) {
      const wallIndex = placed.findIndex(p => p.bar === b && p.s === s && p.mech === 'walls');
      if (wallIndex === -1 && hasWall) continue;
      const pick = localPick(b, 'back', s, 'jaws');
      if (!pick) continue;
      const remaining = wallIndex === -1 ? placed : placed.filter((_, i) => i !== wallIndex);
      if (blocker(pick.mech, pick.t, pick.len, remaining)) continue;
      if (wallIndex === -1) placed.push(pick);
      else placed[wallIndex] = pick;
      break;
    }
  }
  // Backfill the longest active gaps using a real local note and the same clearance checks.
  const gaps = placed.slice().sort((x, y) => x.t - y.t);
  const gapEdges = [0, ...gaps.map(p => p.t), dur];
  for (let i = 1; i < gapEdges.length; i++) {
    const from = gapEdges[i - 1], to = gapEdges[i];
    if (to - from <= RECOVERY_GAP) continue;
    const mid = (from + to) * 0.5;
    const candidates = [];
    for (let b = Math.max(0, Math.floor((from - tOf(0)) / (16 * step))); b < bars && tOf(b * 16) < to; b++) {
      if (!tierOf(b)) continue;
      for (const layer of LAYERS) for (const [s, note] of lay[b][layer]) {
        const t = tOf(b * 16 + s) + (note.dev || 0);
        if (t < from + 0.5 || t > to - 0.45 || note.v < 0.52) continue;
        candidates.push({ b, s, layer, note, score: note.v - 0.18 * Math.abs(t - mid) });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    for (const { b, s, layer, note } of candidates) {
      const preferred = layer === 'low' ? 'drums' : mechOf(layer, note, tierOf(b));
      if (putLocal(b, layer, s, localMechanic(b, layer, s, preferred))) break;
    }
  }

  const kickAt = drums.kick.filter(h => h.v >= ACCENT).map(h => tOf(h.r) + (h.dev || 0));
  // A chain owns one continuous flight and reserves recovery before its next action.
  // All transitions still come from notes in the local bar.
  const airCombos = [];
  const boosters = placed.filter(p => p.sound === 'kick' && p.v >= ACCENT && tierOf(p.bar) > 0
    && (p.mech === 'drums' || p.mech === 'slam'));
  const slamStarts = [];
  for (let b = 0; b < bars; b++) {
    if (!tierOf(b)) continue;
    for (const [s, note] of lay[b].low) {
      if (note.sound !== 'kick' || note.v < ACCENT || (s % 4 && note.v < 0.85)) continue;
      const pick = localPick(b, 'low', s, 'slam');
      if (pick && pick.t >= 5 && !boosters.some(p => p.mech === 'slam' && Math.abs(p.t - pick.t) < 0.012)) {
        slamStarts.push({ ...pick, promoted: true });
      }
    }
  }
  const isStrongPart = b => tierOf(b) === 2
    || (climax >= 0 && b >= climax && b < climax + climaxBars)
    || [1, 2, 3].some(back => b >= back && tierOf(b - back) === 0);
  // Reserve the more selective kick-to-sustained-note pairing before filling
  // the rest of the song with midair dash candidates.
  const starts = [...boosters.filter(p => p.mech === 'slam'), ...slamStarts]
    .sort((a, b) => Number(isStrongPart(b.bar)) - Number(isStrongPart(a.bar)) || a.t - b.t)
    .concat(boosters.filter(p => p.mech === 'drums').sort((a, b) => a.t - b.t));
  let promoted = 0;
  for (const start of starts) {
    if (start.promoted && promoted >= Math.ceil(bars / 24)) continue;
    if ((!start.promoted && !placed.includes(start)) || airCombos.some(c => Math.abs(start.t - c.start) < COMBO_GAP)) continue;
    const onDrum = start.mech === 'drums';
    const layer = onDrum ? 'back' : 'mel';
    const kind = onDrum ? 'air_jaw' : 'air_glide';
    const candidates = [];
    for (let b = start.bar; b < Math.min(bars, start.bar + 2); b++) {
      for (const [s, n] of lay[b][layer]) {
        if (n.v < 0.62 || (!onDrum && n.sound !== 'lead')) continue;
        const cue = localPick(b, layer, s, kind);
        if (!cue) continue;
        const delay = cue.t - start.t;
        const min = onDrum ? 0.57 : 0.43;
        const max = onDrum ? Math.min(1.10, 2.15 * beat) : Math.min(0.76, 2 * beat - 0.18);
        if (delay < min || delay > max || (!onDrum && cue.len < 0.70)) continue;
        const land = onDrum ? Math.max(start.t + 2 * beat, cue.t + Math.max(0.27, 0.55 * beat)) : cue.b;
        const end = land + (onDrum ? 0.15 : 0.0);
        if (end > dur - 1) continue;
        const conflicts = placed.filter(p => p !== start && start.a < p.b + 0.07 && end > p.a - 0.07);
        // A nearby ordinary action may give way to the chain. Keep a
        // different long ribbon or a previously reserved chain intact.
        if (conflicts.length > (start.promoted ? 2 : 1)
          || conflicts.some(p => p.combo || (!start.promoted && p.layer !== layer && p.v > cue.v - 0.08)
            || (start.promoted && p.layer === 'mel' && p.mech === 'glide' && Math.abs(p.t - cue.t) > 0.02))) continue;
        candidates.push({ cue, land, end, conflicts, score: n.v - 0.12 * conflicts.length });
      }
    }
    candidates.sort((a, b) => b.score - a.score || a.cue.t - b.cue.t);
    if (!candidates.length) continue;
    const { cue, land, end, conflicts } = candidates[0];
    for (const p of conflicts) placed.splice(placed.indexOf(p), 1);
    if (start.promoted) {
      placed.push(start);
      promoted++;
    }
    const combo = { kind, start: r3(start.t), cue: r3(cue.t), land: r3(land) };
    start.combo = true;
    start.b = end;
    cue.combo = true;
    placed.push(cue);
    airCombos.push(combo);

    // Further steps are selected from the landing by composeChains below.
  }
  airCombos.sort((a, b) => a.start - b.start);

  const rhythmDrops = [];
  let lastDrop = -Infinity;
  const jumpDrums = placed.filter(p => p.mech === 'drums').sort((a, b) => a.t - b.t);
  for (const drum of jumpDrums.slice(1)) {
    if (tierOf(drum.bar) === 0 || drum.sound !== 'kick' || drum.v < ACCENT || drum.t < lastDrop + COMBO_GAP) continue;
    const landings = [];
    for (let b = Math.max(0, drum.bar - 1); b <= drum.bar; b++) {
      for (const layer of ['back', 'mel']) for (const [s, note] of lay[b][layer]) {
        const land = tOf(b * 16 + s) + (note.dev || 0);
        const gap = drum.t - land;
        if (gap < 0.36 || gap > 0.64 || note.v < 0.55) continue;
        const height = Math.min(1.4, 0.42 + drum.v * 0.7);
        const start = land - Math.sqrt(2 * height / 22) - 0.16;
        if (placed.some(p => p !== drum && start < p.b + 0.05 && drum.t - 0.09 > p.a - 0.05)) continue;
        landings.push({ t: r3(land), height: r3(height), drum: r3(drum.t), sound: note.sound, v: note.v, midi: note.midi ?? 60 });
      }
    }
    landings.sort((a, b) => b.v - a.v || a.t - b.t);
    if (landings.length) {
      rhythmDrops.push(landings[0]);
      lastDrop = drum.t;
    }
  }

  const { chains, slideLinks } = composeChains({
    placed, airCombos, rhythmDrops, lay, beat, tierOf, isStrongPart, tOf, localPick, blocker, kickAt,
    isClimax: b => tierOf(b) === 2 || (climax >= 0 && b >= climax && b < climax + climaxBars),
  });
  const wallRises = placed.filter(p => p.mech === 'walls').flatMap(wall => {
    const min = Math.max(0.25, 0.6 * beat);
    const max = Math.max(0.8, 1.6 * beat);
    const rise = kickAt.filter(t => wall.t - t >= min && wall.t - t <= max).at(-1);
    return rise === undefined ? [] : [[r3(wall.t), r3(rise)]];
  });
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
    if (p.mech === 'glide' || p.mech === 'air_glide') d = p.len;
    if (p.mech === 'steps') {
      const next = placed[i + 1];
      d = next?.mech === 'steps' && next.t - p.t <= 4 * beat ? next.t - p.t - 0.01 : step;
    }
    tracks[TRACK[p.mech]].push([r3(p.t), r3(d), p.midi, vel(p.v)]);
  });
  for (const drop of rhythmDrops) tracks.g_plunge.push([drop.t, r3(step), drop.midi, vel(drop.v)]);
  const sources = placed.map(p => [TRACK[p.mech], r3(p.t), p.sound])
    .concat(rhythmDrops.map(d => ['g_plunge', d.t, d.sound]));
  const used = ORDER.filter(m => m === 'stars' || tracks[TRACK[m]]?.length
    || (m === 'jaws' && tracks.g_air_jaw.length) || (m === 'glide' && tracks.g_air_glide.length));
  const letters = groups.map((_, g) => g < 26 ? String.fromCharCode(65 + g) : '#' + g);
  return {
    tracks, mechanics: used, placed, rhythmDrops, wallRises, sources, airCombos, chains, slideLinks,
    report: {
      groupOf: of, lead2, groups: groups.length, sequence: of.map((g) => (g < 0 ? '.' : letters[g])).join(''),
      leads: lead2.map(([a, b2], g) => `${letters[g]}:${a || '-'}${b2 ? '/' + b2 : ''}`).join(' '),
      counts: Object.fromEntries(Object.keys(TRACK).map((m) => [m, tracks[TRACK[m]].length])),
      firstBars, tier: Array.from({ length: bars }, (_, b) => tierOf(b)), layouts: layouts.size,
      wallWarnings: wallRises.length, airCombos, chains,
    },
  };
}


// Airborne techniques decide how we reach the next landing. On the ground
// any compatible note can lead into a different action; intensity limits how
// many times the chain may continue before giving the player a reset.
function composeChains({ placed, airCombos, rhythmDrops, lay, beat, tierOf, isStrongPart, isClimax,
    tOf, localPick, blocker, kickAt }) {
  const chains = [], slideLinks = [], recent = [];
  const find = (kind, at) => placed.find(p => p.mech === kind && r3(p.t) === at);
  const landings = new Map();
  for (const combo of airCombos) {
    const from = combo.kind === 'air_jaw' ? 'drums' : 'slam';
    const start = find(from, combo.start);
    const cue = find(combo.kind, combo.cue);
    landings.set(start, { cue, ready: start.b, landing: combo.kind === 'air_jaw'
      ? ['drums', combo.start] : ['glide', combo.cue] });
  }
  const starters = placed.filter(p => ['drums', 'slam', 'glide', 'steps', 'walls', 'jaws'].includes(p.mech))
    .sort((a, b) => a.t - b.t);
  // Musically anchored midair transitions are reserved before ordinary ground chains.
  const ordered = [...starters.filter(p => landings.has(p)), ...starters.filter(p => !p.combo)];
  const barAt = t => Math.max(0, Math.floor((t - tOf(0)) / (4 * beat)));
  const landingOf = p => ['drums', 'slam', 'glide'].includes(p.mech) ? [p.mech, r3(p.t)] : null;
  const readyAt = p => p.b + (p.mech === 'glide' ? 0.12 : 0);
  for (const start of ordered) {
    const flight = landings.get(start);
    if (!placed.includes(start) || (!flight && (start.combo || tierOf(start.bar) === 0
      || recent.some(chain => Math.abs(start.t - chain.start) < COMBO_GAP)))) continue;
    const drop = start.mech === 'drums' && rhythmDrops.find(d => d.drum === r3(start.t));
    const steps = drop ? [{ mech: 'plunge', t: drop.t }, start] : [start];
    if (flight) steps.push(flight.cue);
    const limit = isClimax(start.bar) ? 4 : isStrongPart(start.bar) || flight ? 3 : 2;
    let tail = steps.at(-1);
    let ready = flight?.ready ?? readyAt(tail);
    let landing = flight?.landing ?? landingOf(tail);
    while (steps.length < limit) {
      const first = barAt(ready), last = Math.min(lay.length - 1, barAt(ready + 1.35));
      const options = [];
      for (let b = first; b <= last; b++) {
        if (!tierOf(b)) continue;
        for (const layer of LAYERS) for (const [s, note] of lay[b][layer]) {
          const kinds = layer === 'back' ? (landing ? ['slide', 'walls', 'jaws'] : ['walls', 'jaws'])
            : layer === 'low' ? (note.sound === 'kick' ? ['drums'] : [])
              : [note.len >= PLAN.longSteps ? 'glide' : 'steps'];
          for (const kind of kinds) {
            if (steps.some(p => p.mech === kind) || note.v < (kind === 'steps' ? 0.47 : 0.66)) continue;
            const pick = localPick(b, layer, s, kind);
            if (!pick || pick.a < ready + 0.055 || pick.t > ready + 1.35) continue;
            if (kind === 'slide' && kickAt.some(t => Math.abs(t - pick.t) < 0.06)) continue;
            const sameNote = placed.find(p => p.layer === layer && Math.abs(p.t - pick.t) < 0.012);
            if (sameNote?.combo) continue;
            const reuse = sameNote?.mech === kind;
            const replace = kind === 'slide' && (sameNote?.mech === 'walls' || sameNote?.mech === 'jaws');
            if (sameNote && !reuse && !replace) continue;
            if (blocker(kind, pick.t, pick.len, placed.filter(p => p !== sameNote))) continue;
            const signature = steps.map(p => p.mech).concat(kind).join(',');
            const repeats = recent.filter(c => c.signature.startsWith(signature) && Math.abs(start.t - c.start) < 20).length;
            const score = note.v + (reuse ? 0.12 : 0) + (kind === 'slide' ? 0.16 : 0)
              - (pick.t - ready) * 0.16 - repeats * 0.34;
            options.push({ pick: reuse ? sameNote : pick, remove: replace ? sameNote : null, reuse, score });
          }
        }
      }
      options.sort((a, b) => b.score - a.score || a.pick.t - b.pick.t);
      if (!options.length) break;
      const { pick, remove, reuse } = options[0];
      if (remove) placed.splice(placed.indexOf(remove), 1);
      if (!reuse) placed.push(pick);
      if (pick.mech === 'slide') slideLinks.push({ t: r3(pick.t), from: landing[0], start: landing[1] });
      pick.combo = true;
      steps.push(pick);
      tail = pick;
      ready = readyAt(tail);
      landing = landingOf(tail);
    }
    if (steps.length < 2) continue;
    start.combo = true;
    recent.push({ start: start.t, signature: steps.map(p => p.mech).join(',') });
    chains.push(steps.map(p => [TRACK[p.mech], r3(p.t)]));
  }
  return { chains: chains.sort((a, b) => a[0][1] - b[0][1]), slideLinks };
}
