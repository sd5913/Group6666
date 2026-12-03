// Song in, Midi Runner level out. Every number in the level comes from the audio by the rules below; nothing is placed
// by hand. The output has the shapes the game already reads: data/levels/levelN.json (+ "custom" fields), its
// _midi.json (notes per track) and _rms.json (loudness for the sound effects).
//
//   beat grid   onset envelopes -> Fourier tempogram (tempo, constant through the song) -> beat phase -> bar phase
//   drums       harmonic / percussive split (median filters) -> band onsets: kick 35-150 Hz, clap/snare 1-5 kHz,
//               hat 6-10.5 kHz -> peaks snapped to the 16th grid
//   notes       harmonic-sum pitch salience: lead (G3-C7), arp (second voice), bass (E1-G3, from a finer low spectrum)
//   harmony     chroma -> key (Krumhansl) and one chord per half bar (triads, smoothed)
//   structure   loudness per bar -> phrases, section changes, climax, end; the parts (kick and bass in or out)
//   events      the game's branches 1a..6e from all of the above (definitions in godot/design/音乐事件_关卡元素映射表.xlsx)
//   layout      plan.js: bars that sound alike get one layout; each group's lead layer (low end, backbeat, melody) picks
//               the mechanics and their notes (per-mechanic tracks in _midi.json, named in the level's "tuning")

import { planLevel } from './plan.js?v=mandatory-jaws';
import { stft, decimate, resample, smallMedian, movingMedian, movingMean, percentile, interpAt, peaks } from './dsp.js';

export const VERSION = 6;
export const SR = 22050, NFFT = 2048, HOP = 256, FPS = SR / HOP;
const BIN_HZ = SR / NFFT;
const LOUD_DT = 1 / 32;

// Detector constants. They describe the detector, not a song: the same values are used for every input.
export const CAL = {
  lag: 0.033,            // seconds from an onset-envelope peak to the sound's start (centred 93 ms frames peak early;
                         // measured on the built-in songs' transcriptions: -30 to -39 ms on kick, clap and hat)
  bpmLo: 84, bpmHi: 168, // the tempo octave the game is tuned for (its levels are 120-125 BPM)
  snap: 0.42,            // a drum peak counts for a 16th step if it is within this part of a step from it
  // a peak is a hit when over floor x the envelope's 95th percentile (and mul x its running median): on the built-in
  // songs the transcribed hits sit at 1.3-2.8, the bass notes and bleed that fired the kick band at 0.4-0.8
  kick: { floor: 1.0, mul: 1.6 }, clap: { floor: 1.0, mul: 1.6 }, hat: { floor: 0.8, mul: 1.4 },
  voice: 0.5,            // a frame has a pitch when its salience is over this part of the song's 95th percentile
  leadLo: 60, leadHi: 96, arpLo: 48, arpHi: 79, bassLo: 28, bassHi: 55,
  longBeats: 1.5,        // 4a: a lead note at least this long
  leap: 9,               // 4c / 4d: semitones between neighbouring lead notes
  sectionZ: 1.0,         // 6a / 6b: intensity (loudness + drum hits, in the song's standard deviations) rising /
                         // falling this much at a phrase start
  // the tempo followed (followTempo): smoothed over +-sig s (a local line, or a quadratic with quad); each window's
  // phase again without the peaks more than trim of a period off it
  flow: { sig: 6, quad: false, trim: 0.25 },
  // the song's parts (songParts): bars split "full" / "thin" by their sub band when its two groups are at least
  // partsDb apart (else by intensity)
  partsDb: 6,
  // the hits a level is built on, per bar: at most this many in a thin part / a full part / the final full part
  // (the climax), the strongest first, each at least floor strong (0.25..1; 1 = the song's 90th percentile hit)
  budget: { kick: [1, 4, 4], clap: [1, 2, 3], pulse: [1, 2, 3], floor: [0.6, 0.35, 0.25] },
};

const PC_NAME = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_NAME = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (m) => NOTE_NAME[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// channels: Float32Array per channel; sampleRate: theirs (44100 in the browser and the tests).
// opts: {title, author, audioPath}. progress(stage, fraction).
export function analyze(channels, sampleRate, opts = {}, progress = () => {}) {
  const clock = Date.now(), timing = {};
  const mark = (name) => { timing[name] = Date.now() - clock; };
  const title = opts.title || 'Custom song';
  const LOOK = 5;   // the game's column (config/tuning.csv) a generated level starts from: the final level's look and feel

  // ---- mono at 22050 Hz
  progress('resample', 0.02);
  const n = channels[0].length, audioDur = n / sampleRate;
  const mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i] / channels.length;
  const x = sampleRate === 44100 ? decimate(mono, 2) : sampleRate === 22050 ? mono
    : sampleRate === 88200 ? decimate(mono, 4) : resample(mono, sampleRate, SR);
  mark('resample');

  // ---- spectrum, loudness, visualizer bands
  progress('spectrum', 0.08);
  const S = stft(x, NFFT, HOP);
  const frames = S.frames, bins = S.bins;
  const rms = frameRms(x, frames);
  const db = rms.map((v) => 20 * Math.log10(v + 1e-6));
  mark('stft');

  progress('separate', 0.2);
  const sep = hpssAndFlux(S.mag, frames, bins);
  mark('hpss');

  // ---- tempo and beat phase
  progress('tempo', 0.42);
  const nk = normBy(sep.kick, 95), ns = normBy(sep.snare, 95), na = normBy(sep.all, 95), nh = normBy(sep.hat, 95);
  const envT = new Float32Array(frames), envKS = new Float32Array(frames);
  for (let k = 0; k < frames; k++) { envT[k] = nk[k] + ns[k] + 0.5 * na[k] + 0.3 * nh[k]; envKS[k] = nk[k] + ns[k] + 0.25 * na[k]; }
  const tempo = estimateTempo(detrend(envT), detrend(envKS));
  const bpm = Math.round(tempo.bpm * 10000) / 10000;
  const beat = 60 / bpm, bar = 4 * beat, step = bar / 16;
  const pkAll = onsetPeaks(sep.all, { floor: 0.5, mul: 1.5 });
  const pkDrum = { kick: onsetPeaks(sep.kick, CAL.kick), clap: onsetPeaks(sep.snare, CAL.clap), hat: onsetPeaks(sep.hat, CAL.hat) };
  for (const hit of pkDrum.clap) hit.short = isShortClap(hit.t, sep.snareEnergy);
  const pkGrid = [...pkDrum.kick, ...pkDrum.clap, ...pkDrum.hat, ...pkAll];
  const grid = gridPhase(pkGrid, tempo.phase + CAL.lag, beat);
  // the tempo as played: level time (where the beat is constant) from song time and back
  const flow = followTempo([...pkDrum.kick, ...pkDrum.clap], pkGrid, beat, grid.beat0, audioDur);
  const W = flow.toLevel, Wi = flow.toSong, levelDur = W(audioDur);
  mark('tempo');

  // ---- harmonic content: chroma, then the bar phase
  progress('harmony', 0.5);
  const chroma = chromaFrames(sep.Lh, frames, sep.HB);
  const beat0 = grid.beat0;
  const start = musicStart(pkAll, db);
  const beatsL = [];
  for (let t = beat0 - Math.floor((beat0 + 0.25 * beat) / beat) * beat; Wi(t) < audioDur; t += beat) beatsL.push(t);
  const down = downbeatPhase(beatsL.map(Wi), beat, audioDur, { kick: nk, snare: ns, bass: normBy(sep.bassOn, 95), chroma, db, start });
  down.t = beatsL[down.p];
  let fba = ((down.t % bar) + bar) % bar;
  if (fba > bar - 0.02) fba -= bar;
  fba = Math.max(0, fba);
  const rOf = (t) => (W(t) - fba) / step;   // song time -> 16th steps of the level's grid
  const tOf = (r) => fba + r * step;         // 16th steps -> level time
  mark('downbeat');

  // ---- drums on the 16th grid
  progress('drums', 0.56);
  const drums = {}, rawPeaks = {};
  for (const name of ['kick', 'clap', 'hat']) {
    const pk = pkDrum[name];
    rawPeaks[name] = pk.map((p) => [r3(p.t), r3(p.v)]);
    drums[name] = snapHits(pk, rOf, step);
  }
  dedupeCrossTalk(drums);
  mark('drums');

  // ---- notes
  progress('notes', 0.64);
  const sal = salience(sep.Lh, frames, sep.HB, CAL.arpLo, CAL.leadHi, 6);
  const leadPitch = pitchTrack(sal, frames, CAL.leadLo, CAL.leadHi, null);
  const arpPitch = pitchTrack(sal, frames, CAL.arpLo, CAL.arpHi, leadPitch.pitch);
  const bassSal = bassSalience(x, frames);
  const bassPitch = pitchTrack(bassSal, frames, CAL.bassLo, CAL.bassHi, null);
  const lead = keepRegister(quantizeNotes(segment(leadPitch), rOf, tOf, step));
  const arp = quantizeNotes(segment(arpPitch), rOf, tOf, step);
  const bass = quantizeNotes(segment(bassPitch), rOf, tOf, step);
  mark('notes');

  // ---- key and chords
  progress('chords', 0.76);
  const key = estimateKey(chroma, bassPitch.pitch);
  const chords = chordTrack(chroma, bassPitch.pitch, fba, bar, levelDur, key, Wi);
  mark('chords');

  // ---- structure
  progress('structure', 0.82);
  const nbAll = Math.max(1, Math.floor((levelDur - fba) / bar));
  const barDb = [];
  for (let b = 0; b < nbAll; b++) barDb.push(meanRange(db, Wi(fba + b * bar) * FPS, Wi(fba + (b + 1) * bar) * FPS));
  const peakDb = Math.max(...barDb);
  let lastBar = nbAll - 1;
  while (lastBar > 4 && barDb[lastBar] < peakDb - 24) lastBar--;
  const bars = lastBar + 1;
  const dur = r3(Math.min(levelDur, fba + bars * bar));
  const phrasePhase = phrasePhaseOf(barDb, drums, bars);
  const feat = barFeatures(S.mag, frames, bins, db, drums, fba, bar, bars, Wi);
  mark('structure');

  // the parts a listener hears (the kick and bass coming in and dropping out) and each bar's tier in them
  const parts = songParts(feat, bars);
  const tier = parts.tier;
  // ---- events
  progress('events', 0.86);
  const events = [];
  const ev = (r, kind, branch, extra = {}) => {
    const t = tOf(r);
    if (t < 0 || t >= dur) return;
    events.push({ t: r3(t), kind, branch, bar: Math.floor(r / 16) + 1, step: ((r % 16) + 16) % 16, ...extra });
  };
  // the hits the level is built on: per bar only the strongest few, fewer in the thin parts (budget)
  const kept = { kick: keepHits(drums.kick, tier, 'kick', bars), clap: keepHits(drums.clap, tier, 'clap', bars) };
  // drums: 1a downbeat kick, 1b kick on an off half-beat, 1c kick on the bar's last half-beat (lands on the next 1)
  for (const h of kept.kick) {
    const s = ((h.r % 16) + 16) % 16;
    if (s === 0) ev(h.r, 'E02', '1a');
    else if (s === 14 || s === 15) ev(h.r, s === 15 ? 'E01' : 'E03', '1c', { src: s === 15 ? 'E01' : 'E03' });
    else if (s === 2 || s === 6 || s === 10) ev(h.r, 'E03', '1b');
  }
  // 2a backbeat clap
  for (const h of kept.clap) { const s = ((h.r % 16) + 16) % 16; if (s === 4 || s === 12) ev(h.r, 'E04', '2a'); }
  // 2b accents: a strong onset where the loudness jumps to near its top
  for (const r of accents(sep.all, db, rOf, step)) if (tier[Math.max(0, Math.min(bars - 1, Math.floor(r / 16)))] > 0) ev(r, 'E11', '2b');   // (not in a thin part)
  // 2c fills: 4+ consecutive 16ths with a kick or clap
  const hitR = new Set([...drums.kick, ...drums.clap].map((h) => h.r));
  const sortedR = [...hitR].sort((a, b) => a - b);
  for (let i = 0; i < sortedR.length;) {
    let j = i;
    while (j + 1 < sortedR.length && sortedR[j + 1] === sortedR[j] + 1) j++;
    if (j - i + 1 >= 4) ev(sortedR[i], 'E10', '2c', { steps: j - i + 1 });
    i = j + 1;
  }
  // 3a groove bars: 7 of the 8 eighths have a drum
  const anyR = new Set([...drums.kick, ...drums.clap, ...drums.hat].map((h) => h.r));
  for (let b = 0; b < bars; b++) {
    let c = 0;
    for (let e = 0; e < 8; e++) if (anyR.has(b * 16 + e * 2)) c++;
    if (c >= 7) ev(b * 16, 'E05', '3a');
  }
  // 3b / 3c rests: a beat or more without a new kick, clap, lead or bass note (a steady hat or pad doesn't fill it)
  const onsetsR = [...new Set([...hitR, ...lead.map((q) => q.r), ...bass.map((q) => q.r)])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < onsetsR.length; i++) {
    const a = onsetsR[i] + 1, gapBeats = (onsetsR[i + 1] - a) / 4;
    if (gapBeats >= 1) {
      const beats = Math.floor(gapBeats * 4) / 4;
      ev(a, 'E06', beats >= 2 ? '3c' : '3b', { beats });
    }
  }
  // melody: 4a long notes, 4b each phrase's highest note, 4c / 4d big leaps
  for (const q of lead) {
    const beats = q.len / 4;
    if (beats >= CAL.longBeats) ev(q.r, 'E07', '4a', { beats, note: noteName(q.midi), midi: q.midi });
  }
  const phraseStarts = [0];
  for (let b = phrasePhase; b < bars; b += 4) if (b > 0) phraseStarts.push(b);
  for (let i = 0; i < phraseStarts.length; i++) {
    const a = phraseStarts[i] * 16, e = (i + 1 < phraseStarts.length ? phraseStarts[i + 1] : bars) * 16;
    let top = null;
    for (const q of lead) if (q.r >= a && q.r < e && (top === null || q.midi > top.midi)) top = q;
    if (top) ev(top.r, 'E08', '4b', { note: noteName(top.midi), midi: top.midi });
  }
  for (let i = 1; i < lead.length; i++) {
    const p = lead[i - 1], q = lead[i], d = q.midi - p.midi;
    if (q.r - (p.r + p.len) <= 4 && Math.abs(d) >= CAL.leap) {
      ev(q.r, 'E09', d > 0 ? '4c' : '4d', { frm: noteName(p.midi), to: noteName(q.midi), to_midi: q.midi });
    }
  }
  // harmony: 5b back to the tonic chord, 5c away from it
  for (let i = 1; i < chords.length; i++) ev(Math.round((chords[i].t - fba) / step), 'E12', chords[i].tonic ? '5b' : '5c', { chord: chords[i].chord });
  // structure: 5a phrase starts, 6a / 6b / 6c section changes, 6d climax, 6e end
  for (const b of phraseStarts) ev(b * 16, 'E14', '5a');
  // a bar's intensity: its loudness and how many drum hits it has, each against the song's own spread (a master
  // that is equally loud all through still gets stronger and weaker by its drums)
  const pattern = (b) => { const s = []; for (let i = 0; i < 16; i++) s.push(hitR.has(b * 16 + i) ? 1 : 0); return s; };
  const perBar = new Array(bars).fill(0);
  for (const h of [...drums.kick, ...drums.clap, ...drums.hat]) { const b = Math.floor(h.r / 16); if (b >= 0 && b < bars) perBar[b]++; }
  const z = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length, s = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) || 1; return a.map((v) => (v - m) / s); };
  const zDb = z(barDb.slice(0, bars)), zHits = z(perBar), intensity = zDb.map((v, i) => v + zHits[i]);
  const changes = [];
  for (const b of phraseStarts) {
    if (b < 2 || b + 2 > bars) continue;
    const d = (intensity[b] + intensity[b + 1]) / 2 - (intensity[b - 2] + intensity[b - 1]) / 2;
    const dDb = (barDb[b] + barDb[b + 1]) / 2 - (barDb[b - 2] + barDb[b - 1]) / 2;
    changes.push({ b, d, tag: (dDb >= 0 ? '+' : '-') + Math.abs(Math.round(dDb)) + ' dB',
      pat: patternChange(pattern(b - 2), pattern(b - 1), pattern(b), pattern(b + 1)) });
  }
  // 6a where the kick and bass come in, 6b where they drop out; 6c a drum pattern change at a phrase start away from
  // those; without parts (a song with no clear ones), by intensity at phrase starts as before
  const near = (b) => parts.edges.some((e) => Math.abs(e.b - b) <= 2);
  if (parts.edges.length) {
    for (const e of parts.edges) ev(e.b * 16, 'E13', e.up ? '6a' : '6b', { change: e.tag });
    for (const c of changes) if (c.pat > 0.5 && !near(c.b)) ev(c.b * 16, 'E13', '6c', { change: c.tag });
  } else {
    const strongest = changes.reduce((m, c) => (c.d > (m?.d ?? 0.3) ? c : m), null);  // at least one 6a when anything rises
    for (const c of changes) {
      if (c.d >= CAL.sectionZ || c === strongest) ev(c.b * 16, 'E13', '6a', { change: c.tag });
      else if (c.d <= -CAL.sectionZ) ev(c.b * 16, 'E13', '6b', { change: c.tag });
      else if (c.pat > 0.5) ev(c.b * 16, 'E13', '6c', { change: c.tag });
    }
  }
  // 6d: the final full part's start, held to the end (track.CLIMAX_HOLD); without parts the loudest two bars
  let climax = parts.climax;
  if (climax < 0) {
    let best = -Infinity; climax = 1;
    for (let b = 1; b + 1 < bars - 1; b++) { const v = barDb[b] + barDb[b + 1]; if (v > best + 1e-9) { best = v; climax = b; } }
  }
  ev(climax * 16, 'E15', '6d', { bars: parts.climax >= 0 ? bars - parts.climax : 2 });
  ev((bars - 1) * 16, 'E16', '6e');
  events.sort((a, b) => a.t - b.t || a.branch.localeCompare(b.branch));
  mark('events');

  // ---- the layout: which mechanic on which note (plan.js)
  const shape = barShape(chroma, [nk, ns, nh], fba, bar, bars, Wi);
  const plan = planLevel({ drums, lead, bass, bars, tier, phraseStarts, beat, step, tOf, dur, shape });
  mark('layout');

  // ---- the level file and its two companions
  progress('write', 0.92);
  const ts = []; for (let t = 0; t < dur - 1e-9; t += LOUD_DT) ts.push(t);
  const tsSong = ts.map(Wi);   // (the curves are the song's, read at the level's times)
  const energy = barEnergy(db, fba, bar, bars, x.length / SR, Wi);
  const loud = loudCurve(db, tsSong);
  const bands = visualBands(S.mag, frames, bins, tsSong);
  // A sustained bass can keep all three low bands at a plateau. Keep its body, but reserve
  // headroom for a short attack at each measured kick (or a bass note between kicks).
  const kickSteps = new Set(drums.kick.map(h => h.r));
  const attacks = [...drums.kick, ...bass.filter(q => ![q.r - 1, q.r, q.r + 1].some(r => kickSteps.has(r)))
    .map(q => ({ ...q, v: 0.55 }))];
  const pulse = new Float32Array(bands.length);
  for (const h of attacks) {
    const onset = tOf(h.r) + h.dev;
    const decay = Math.min(0.16, beat * 0.28);
    for (let i = Math.max(0, Math.round(onset / LOUD_DT)); i < pulse.length && ts[i] < onset + 3 * decay; i++) {
      pulse[i] = Math.max(pulse[i], h.v * Math.exp(-Math.max(0, ts[i] - onset) / decay));
    }
  }
  if (attacks.length) bands.forEach((row, i) => {
    for (let k = 0; k < 3; k++) row[k] = r3(0.60 * row[k] + 0.40 * pulse[i]);
  });
  // the sky: warm while the kick and bass play, cool where they drop out (no parts: the chords' 5b / 5c as before)
  const sky = parts.runs.length > 1 ? parts.runs.filter((r) => tOf(r.a * 16) < dur).map((r, i) => [i ? r3(tOf(r.a * 16)) : 0, r.full]) : undefined;
  const kicks = drums.kick.filter((h) => h.r >= 0 && tOf(h.r) < dur).map((h) => ({ t: r3(tOf(h.r)), step: ((h.r % 16) + 16) % 16, v: Math.round(h.v * 100) / 100 }));
  const noteOut = (list) => list.filter((q) => tOf(q.r) >= 0 && tOf(q.r) < dur).map((q) => ({ t: r3(tOf(q.r)), dur: r3(q.len * step), midi: q.midi }));
  const per = Math.round(0.125 / LOUD_DT), farLoud = [];
  for (let i = 0; i < loud.length; i += per) { const s = loud.slice(i, i + per); farLoud.push(r3(s.reduce((a, b) => a + b, 0) / s.length)); }
  const level = {
    level: LOOK, custom: true, letter: (title.match(/[A-Za-z0-9]/)?.[0] || 'X').toUpperCase(), song: title,
    author: opts.author || 'your record', section: 'custom', final: false, key: key.name, bpm, beat_sec: r6(beat), bar_sec: r6(bar),
    first_bar_at: r6(fba), bars, dur, audio: opts.audioPath || 'song.wav',
    energy, loud_dt: LOUD_DT, loud, bands, events, chords: chords.filter((c) => c.t < dur), lead: noteOut(lead), arp: noteOut(arp), bass: noteOut(bass), kicks,
    // the final level's column with its hand-set parts off (sections, rests, stars' times, terraces, the beat lock: a
    // generated level's presses may be off the beat) and every mechanic on its own track from the layout; the climax
    // held to the end when it is a part's start; a glide's note at least 1.4 beats, a ribbon two bars at most
    tuning: {
      bar_height: '3.3', pump_height: '1.55',
      MECHANICS: plan.mechanics.join(','), MECHANIC_SECTIONS: '', GRID_LOCK: '0', STAR_T: '', REST_SPANS: '',
      TERRACE_PER_ST: '0', TERRACE_SECTIONS: '', CONTOUR_SECTIONS: '', HOPS_FROM_EVENT: '', SLIDE_COMBO_FROM: '',
      ...(parts.climax >= 0 ? { 'track.CLIMAX_HOLD': '1' } : {}),
      GLIDE_TRACK: 'g_glide', GLIDE_FILL_TRACKS: '', GLIDE_FROM_PHRASE: '1', GLIDE_MIN_NOTE: String(r3(1.4 * beat)), GLIDE_MAX_BEATS: '8',
      STEP_TRACK: 'g_steps', STEP_MIN_NOTES: '1', STEP_FROM_PHRASE: '1', STEP_MIN_JUMPS: '1',
      WALL_TRACKS: 'g_walls', JAW_TRACKS: 'g_jaws',
      SLAM_TRACK: 'g_slam', SLAM_FROM_T: '0',
      DRUM_TRACK: 'g_drums', DRUM_MIN_GAP: '0', DRUM_TEACH: 'B', DRUM_MIX: 'B', DRUM_PRESS: '1',
    },
    ...(sky ? { sky } : {}),
    far_loud: farLoud,
    warp: flow.table,   // [[song t, level t]]: the game runs its clock through this (the song's tempo drifts)
    analysis: { version: VERSION, tempo_strength: r3(tempo.strength), downbeat_margin: r3(down.margin), audio_dur: r3(audioDur),
      slide_ms: flow.rangeMs, slide_fine_ms: flow.corrMs },
  };
  const vel = (v) => Math.max(1, Math.min(127, Math.round(40 + 87 * clamp01(v))));
  const track = (hits, pitch) => hits.filter((h) => tOf(h.r) >= 0).map((h) => [r3(tOf(h.r)), r3(step), pitch, vel(h.v)]);
  const notes = (list, v) => list.filter((q) => tOf(q.r) >= 0).map((q) => [r3(tOf(q.r)), r3(q.len * step), q.midi, v]);
  const midi = {
    source: 'analyzer v' + VERSION + ' (' + title + ')',
    tracks: { kick: track(kept.kick, 36), clap: track(kept.clap, 39), hat: track(drums.hat, 42), pulse: track(pulseOf(kept.clap, kept.kick, tier), 37),
      bass: notes(bass, 90), arp: notes(arp, 70), lead: notes(lead, 95), ...plan.tracks },
  };
  const rmsSong = stereoRms(channels, sampleRate), rmsLevel = [];
  for (let k = 0; k * LOUD_DT <= levelDur; k++) rmsLevel.push(rmsSong[Math.max(0, Math.min(rmsSong.length - 1, Math.round(Wi(k * LOUD_DT) / LOUD_DT)))]);
  const rmsOut = { dt: LOUD_DT, win: 0.5, rms_db: rmsLevel };
  mark('write');
  progress('done', 1);

  const counts = {};
  for (const e of events) counts[e.branch] = (counts[e.branch] || 0) + 1;
  return {
    level, midi, rms: rmsOut, debug: { drums, lead, bass, bars, tier, phraseStarts, shape, plan },
    report: {
      bpm, beat, bar, fba, bars, dur, audioDur, key: key.name, keyChroma: key.tot, tempo, downbeat: down, phrasePhase, counts, timing,
      plan: plan.report, barDb, parts: { runs: parts.runs, edges: parts.edges, climax: parts.climax, split: parts.split, by: parts.by },
      kept: { kick: kept.kick.length, clap: kept.clap.length }, feat: feat.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Math.round(v * 10) / 10]))), flow: flow.raw, drums: { kick: drums.kick.length, clap: drums.clap.length, hat: drums.hat.length }, rawPeaks,
      hits: Object.fromEntries(Object.entries(drums).map(([k, v]) => [k, v.map((h) => [r3(tOf(h.r) + h.dev), r3(h.v)])])),
      leadNotes: lead.map((q) => [r3(tOf(q.r)), q.len, q.midi]),
      notes: { lead: lead.length, arp: arp.length, bass: bass.length }, chords: chords.length,
      envelope: downsample(envT, 4), envFps: FPS / 4,
    },
  };
}

const r6 = (v) => Math.round(v * 1e6) / 1e6;

function normBy(x, q) { const p = percentile(x, q) || 1; return x.map((v) => v / p); }

function detrend(env) {
  const m = movingMean(env, Math.round(FPS));
  return env.map((v, i) => Math.max(0, v - m[i]));
}

function downsample(x, f) { const out = []; for (let i = 0; i < x.length; i += f) out.push(r3(x[i])); return out; }

function meanRange(y, a, b) {
  const i0 = Math.max(0, Math.floor(a)), i1 = Math.min(y.length, Math.max(i0 + 1, Math.floor(b)));
  let s = 0; for (let i = i0; i < i1; i++) s += y[i];
  return s / Math.max(1, i1 - i0);
}

// librosa.feature.rms(frame_length=2048, hop_length=256), centred, zero padded.
function frameRms(x, frames) {
  const cs = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) cs[i + 1] = cs[i] + x[i] * x[i];
  const out = new Float32Array(frames);
  for (let k = 0; k < frames; k++) {
    const a = Math.max(0, k * HOP - NFFT / 2), b = Math.min(x.length, k * HOP + NFFT / 2);
    out[k] = Math.sqrt(Math.max(0, (cs[b] - cs[a]) / NFFT));
  }
  return out;
}

// Harmonic / percussive split by median filtering (17 frames along time, 17 bins along frequency) below 5 kHz; above
// it everything counts as percussive. Returns the compressed harmonic spectrum and the onset envelopes.
function hpssAndFlux(S, frames, bins) {
  const HB = Math.min(bins, Math.ceil(5000 / BIN_HZ) + 1), W = 17, half = 8;
  const fmax = new Float32Array(frames);
  for (let k = 0; k < frames; k++) { let m = 0; for (let b = 0; b < bins; b++) m = Math.max(m, S[k * bins + b]); fmax[k] = m; }
  const G = 1000 / (percentile(fmax, 95) || 1);
  const Hm = new Float32Array(frames * HB), buf = new Float64Array(W);
  for (let b = 0; b < HB; b++) {
    for (let k = 0; k < frames; k++) {
      const a = Math.max(0, k - half), e = Math.min(frames - 1, k + half);
      let c = 0; for (let j = a; j <= e; j++) buf[c++] = S[j * bins + b];
      Hm[k * HB + b] = smallMedian(buf, c);
    }
  }
  const band = (lo, hi) => [Math.max(1, Math.round(lo / BIN_HZ)), Math.min(bins - 1, Math.round(hi / BIN_HZ))];
  const [k0, k1] = band(35, 150), [s0, s1] = band(1000, 5000), [h0, h1] = band(6000, 10500), [a0, a1] = band(30, 10500);
  const [m0, m1] = band(150, 4000), [l0, l1] = band(40, 250);
  const Lh = new Float32Array(frames * HB);
  const out = { kick: new Float32Array(frames), snare: new Float32Array(frames), hat: new Float32Array(frames),
    snareEnergy: new Float32Array(frames),
    all: new Float32Array(frames), harm: new Float32Array(frames), bassOn: new Float32Array(frames) };
  let prevP = new Float32Array(bins), prevA = new Float32Array(bins), prevH = new Float32Array(HB);
  let curP = new Float32Array(bins), curA = new Float32Array(bins);
  for (let k = 0; k < frames; k++) {
    const o = k * bins;
    for (let b = 0; b < bins; b++) curA[b] = Math.log1p(G * S[o + b]);
    for (let b = 0; b < HB; b++) {
      const a = Math.max(0, b - half), e = Math.min(HB - 1, b + half);
      let c = 0; for (let j = a; j <= e; j++) buf[c++] = S[o + j];
      const p = smallMedian(buf, c), h = Hm[k * HB + b], s = S[o + b];
      const mh = (h * h) / (h * h + p * p + 1e-12);
      Lh[k * HB + b] = Math.log1p(G * s * mh);
      curP[b] = Math.log1p(G * s * (1 - mh));
    }
    for (let b = HB; b < bins; b++) curP[b] = curA[b];
    let snareEnergy = 0;
    for (let b = s0; b <= s1; b++) snareEnergy += curP[b];
    out.snareEnergy[k] = snareEnergy / (s1 - s0 + 1);
    if (k > 0) {
      const flux = (cur, prev, lo, hi, wide) => {
        let s = 0;
        for (let b = lo; b <= hi; b++) {
          const ref = wide ? Math.max(prev[b - 1] ?? 0, prev[b], prev[b + 1] ?? 0) : prev[b];
          s += Math.max(0, cur[b] - ref);
        }
        return s / (hi - lo + 1);
      };
      out.kick[k] = flux(curP, prevP, k0, k1, false);
      out.snare[k] = flux(curP, prevP, s0, s1, false);
      out.hat[k] = flux(curP, prevP, h0, h1, false);
      out.all[k] = flux(curA, prevA, a0, a1, true);
      const lh = Lh.subarray(k * HB, (k + 1) * HB);
      out.harm[k] = flux(lh, prevH, m0, Math.min(m1, HB - 2), true);
      out.bassOn[k] = flux(lh, prevH, l0, l1, true);
      prevH = Float32Array.from(lh);
    } else {
      prevH = Float32Array.from(Lh.subarray(0, HB));
    }
    [prevP, curP] = [curP, prevP];
    [prevA, curA] = [curA, prevA];
  }
  return { ...out, Lh, HB };
}

// Fourier tempogram: the strength of the envelope's periodicity at the beat, its 8ths and 16ths. The tempo is held
// constant through the song, so the whole song votes for one exact value and one phase.
function estimateTempo(env, envPhase) {
  const dft = (y, f) => {
    const w = 2 * Math.PI * f / FPS, cw = Math.cos(w), sw = Math.sin(w);
    let c = 1, s = 0, re = 0, im = 0;
    for (let k = 0; k < y.length; k++) {
      re += y[k] * c; im -= y[k] * s;
      const c2 = c * cw - s * sw; s = s * cw + c * sw; c = c2;
      if ((k & 1023) === 1023) { const m = Math.hypot(c, s); c /= m; s /= m; }
    }
    return [re, im];
  };
  const mag = (y, f) => Math.hypot(...dft(y, f));
  const score = (bpm) => { const f = bpm / 60; return mag(env, f) + 0.5 * mag(env, 2 * f) + 0.25 * mag(env, 4 * f); };
  const curve = [];
  let bestBpm = 120, bestScore = -1;
  for (let bpm = 60; bpm <= 200; bpm += 0.25) {
    const sc = score(bpm);
    curve.push([bpm, sc]);
    if (sc > bestScore) { bestScore = sc; bestBpm = bpm; }
  }
  // fold to the game's tempo octave; between two octaves in range, the stronger one
  const cands = [];
  for (const m of [0.5, 2 / 3, 1, 1.5, 2]) {
    const b = bestBpm * m;
    if (b >= CAL.bpmLo && b < CAL.bpmHi) cands.push(b);
  }
  if (cands.length === 0) cands.push(bestBpm < CAL.bpmLo ? bestBpm * 2 : bestBpm / 2);
  let coarse = cands[0], cs = -1;
  for (const b of cands) { const sc = score(b) * (b === bestBpm ? 1.05 : 1); if (sc > cs) { cs = sc; coarse = b; } }
  // refine: 0.01 BPM steps, then 0.0005
  let fine = coarse, fs = -1;
  for (let b = coarse - 1.5; b <= coarse + 1.5; b += 0.01) { const sc = score(b); if (sc > fs) { fs = sc; fine = b; } }
  const c2 = fine;
  for (let b = c2 - 0.012; b <= c2 + 0.012; b += 0.0005) { const sc = score(b); if (sc > fs) { fs = sc; fine = b; } }
  const f = fine / 60, [re, im] = dft(envPhase, f);
  const period = 60 / fine;
  const phase = (((-Math.atan2(im, re)) / (2 * Math.PI * f)) % period + period) % period;
  const mean = curve.reduce((a, c) => a + c[1], 0) / curve.length;
  return { bpm: fine, phase, strength: fs / (mean || 1), peakBpm: bestBpm, curve: curve.filter((_, i) => i % 4 === 0).map(([b, s]) => [b, r3(s)]) };
}

// Which beat is the 1: kicks on 1 (and 3), claps on 2 and 4, chords and bass notes change on 1. beats: the song times
// of the level's beats (the tempo followed). Returns {p: which of the first four is a 1, scores, margin}.
function downbeatPhase(beats, beat, dur, f) {
  const feats = { kick: [], snare: [], bass: [], harm: [] };
  const win = Math.round(0.04 * FPS);
  const maxNear = (y, t) => { const c = Math.round(t * FPS); let m = 0; for (let k = c - win; k <= c + win; k++) if (k >= 0 && k < y.length) m = Math.max(m, y[k]); return m; };
  const chromaMean = (t0, t1) => {
    const v = new Float64Array(12); let c = 0;
    for (let k = Math.max(0, Math.floor(t0 * FPS)); k < Math.min(f.chroma.length, Math.floor(t1 * FPS)); k++) { for (let i = 0; i < 12; i++) v[i] += f.chroma[k][i]; c++; }
    return c ? v.map((x) => x / c) : v;
  };
  const cosd = (a, b) => { let d = 0, na = 0, nb = 0; for (let i = 0; i < 12; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return 1 - d / (Math.sqrt(na * nb) || 1); };
  for (const t of beats) {
    feats.kick.push(maxNear(f.kick, t)); feats.snare.push(maxNear(f.snare, t)); feats.bass.push(maxNear(f.bass, t));
    feats.harm.push(t - beat >= 0 && t + beat <= dur ? cosd(chromaMean(t - beat, t), chromaMean(t, t + beat)) : 0);
  }
  // novelty: how much louder or quieter the two bars after a beat are than the two before (sections turn on a 1)
  const dbMean = (t0, t1) => meanRange(f.db, t0 * FPS, t1 * FPS);
  feats.nov = beats.map((t) => (t - 8 * beat >= 0 && t + 8 * beat <= dur ? Math.abs(dbMean(t, t + 8 * beat) - dbMean(t - 8 * beat, t)) : 0));
  const norm = (a) => { const m = a.reduce((x, y) => x + y, 0) / (a.length || 1) || 1; return a.map((v) => v / m); };
  for (const k in feats) feats[k] = norm(feats[k]);
  const scores = [];
  for (let p = 0; p < 4; p++) {
    const m = { kick: [0, 0, 0, 0], snare: [0, 0, 0, 0], bass: [0, 0, 0, 0], harm: [0, 0, 0, 0], nov: [0, 0, 0, 0] }, c = [0, 0, 0, 0];
    beats.forEach((_, n) => { const j = (((n - p) % 4) + 4) % 4; c[j]++; for (const k in m) m[k][j] += feats[k][n]; });
    for (const k in m) m[k] = m[k].map((v, j) => v / (c[j] || 1));
    const rest = (a) => (a[1] + a[2] + a[3]) / 3;
    // the music's first onset is most often on a 1 (a pickup loses this vote and wins on the others)
    const first = beats.findIndex((t) => t >= f.start - 0.3 * beat);
    const startVote = first >= 0 && (((first - p) % 4) + 4) % 4 === 0 ? 0.75 : 0;
    const s = (m.kick[0] - (m.kick[1] + m.kick[3]) / 2) + ((m.snare[1] + m.snare[3]) / 2 - (m.snare[0] + m.snare[2]) / 2)
      + (m.harm[0] - rest(m.harm)) + 0.5 * (m.bass[0] - rest(m.bass)) + 0.5 * (m.nov[0] - rest(m.nov)) + startVote;
    scores.push(r3(s));
  }
  let p = 0; for (let i = 1; i < 4; i++) if (scores[i] > scores[p]) p = i;
  const sorted = [...scores].sort((a, b) => b - a);
  return { p, scores, margin: sorted[0] - sorted[1] };
}

// The tempo as the band plays it. A constant grid drifts off a song whose tempo creeps (Bubblegum Boing goes from about
// 128.5 to 132.3 BPM: four beats off by its end). How far the music is from the grid ("slide"), in 8 s windows a second
// apart: the kick and clap peaks' phase at the 8th (a 16th lets swung notes slip it a 16th at a time; each window's
// phase again without the peaks far off it), unwrapped from the most coherent window outwards (each window the copy of
// its phase, give or take whole 8ths, nearest the last clear one), shifted whole 8ths to the global grid's mean, a
// weighted local line over +-6 s. Then one fine correction for the whole song: the median of every onset's 16th phase
// (unbiased by syncopation, which tilts the 8th) against that curve. Level time = song time - slide: on it the beat is
// constant, every rule of the level builder works as before, and the game runs its clock through the table. A steady
// song gets a flat slide near 0. pk: the kick and clap peaks; fine: every onset peak. Returns {toLevel, toSong, table:
// [[song t, level t]], rangeMs, raw}.
function followTempo(pk, fine, beat, beat0, dur) {
  const p8 = beat / 2, p16 = beat / 4, HALF = 4, STEP = 1, SIG = CAL.flow.sig, TRIM = CAL.flow.trim;
  const byT = (list) => [...list].sort((x, y) => x.t - y.t);
  const shape = byT(pk), all = byT(fine);
  const centres = []; for (let c = 0; c <= dur + STEP - 1e-9; c += STEP) centres.push(c);
  // a window's phase (seconds, in (-per/2, per/2]) and weight at a period: twice, the second time without peaks far off
  const phaseOf = (list, c, per) => {
    let off = 0, wt = 0;
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].t < c - HALF) lo = m + 1; else hi = m; }
    for (let pass = 0; pass < (TRIM > 0 ? 2 : 1); pass++) {
      let re = 0, im = 0;
      for (let i = lo; i < list.length && list[i].t < c + HALF; i++) {
        const p = list[i], w = p.v * (0.5 + 0.5 * Math.cos(Math.PI * (p.t - c) / HALF));
        let dev = ((p.t - beat0 - off) % per + per) % per; if (dev > per / 2) dev -= per;
        if (pass > 0 && Math.abs(dev) > TRIM * per) continue;
        const a = 2 * Math.PI * (p.t - beat0) / per;
        re += w * Math.cos(a); im += w * Math.sin(a);
      }
      off = Math.atan2(im, re) / (2 * Math.PI) * per; wt = Math.hypot(re, im);
    }
    return { off, w: wt };
  };
  const per = p8;
  const win = centres.map((c) => ({ c, ...phaseOf(shape, c, p8) }));
  const clear = percentile(win.map((x) => x.w), 50) * 0.5;
  let a = 0; win.forEach((x, i) => { if (x.w > win[a].w) a = i; });
  const un = new Array(win.length);
  un[a] = win[a].off;
  for (const dir of [1, -1]) {
    let ref = un[a];
    for (let i = a + dir; i >= 0 && i < win.length; i += dir) {
      un[i] = win[i].off + Math.round((ref - win[i].off) / per) * per;
      if (win[i].w >= clear) ref = un[i];
    }
  }
  // the whole curve may sit whole 8ths off: the shift that brings its weighted mean nearest the global grid (which
  // fits the song as a whole best)
  let sw = 0, sm = 0; win.forEach((x, i) => { sw += x.w; sm += x.w * un[i]; });
  const shift = -Math.round(sm / (sw || 1) / per) * per;
  // weighted local quadratic (a tempo that keeps changing bends the slide; a line would lag behind it)
  const slide = win.map((x) => {
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], v = [0, 0, 0];
    for (let j = 0; j < win.length; j++) {
      const d = (win[j].c - x.c) / SIG;
      if (Math.abs(d) > 3) continue;
      const w = win[j].w * Math.exp(-0.5 * d * d), y = un[j] + shift, b = [1, d, CAL.flow.quad ? d * d : 0];
      for (let r = 0; r < 3; r++) { v[r] += w * b[r] * y; for (let c = 0; c < 3; c++) m[r][c] += w * b[r] * b[c]; }
    }
    const det3 = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
    const D = det3(m);
    if (!CAL.flow.quad) { const d2 = m[0][0] * m[1][1] - m[0][1] * m[1][0]; return Math.abs(d2) > 1e-12 * m[0][0] ** 2 ? (v[0] * m[1][1] - v[1] * m[0][1]) / d2 : (m[0][0] ? v[0] / m[0][0] : 0); }
    if (!(Math.abs(D) > 1e-12 * m[0][0] ** 3)) return m[0][0] ? v[0] / m[0][0] : 0;
    return det3([[v[0], m[0][1], m[0][2]], [v[1], m[1][1], m[1][2]], [v[2], m[2][1], m[2][2]]]) / D;   // (Cramer: the constant term)
  });
  // a steady song (the curve within half a 16th) keeps the constant grid: the global fit is closer than any window's
  const steady = Math.max(...slide) - Math.min(...slide) < 0.5 * p16;
  if (steady) for (let i = 0; i < slide.length; i++) slide[i] = 0;
  // the fine correction: every onset's offset from the curve's 16th grid, their circular mean at the 16th (the grid fit
  // a steady song gets, with the drift taken out)
  const at = (t) => { const f = Math.max(0, Math.min(slide.length - 1, t / STEP)), i = Math.min(slide.length - 2, Math.floor(f)); return slide.length > 1 ? slide[i] + (slide[i + 1] - slide[i]) * (f - i) : slide[0]; };
  let corr = 0;
  if (!steady) {
    let cre = 0, cim = 0;
    for (const p of all) { const ang = 2 * Math.PI * (p.t - at(p.t) - beat0) / p16; cre += p.v * Math.cos(ang); cim += p.v * Math.sin(ang); }
    corr = Math.atan2(cim, cre) / (2 * Math.PI) * p16;
    for (let i = 0; i < slide.length; i++) slide[i] += corr;
    // which 16th is the beat: where the kicks and claps are (their circular mean at the beat, in level time); then
    // whole beats so the level starts with the song (level time = song time at 0)
    let bre = 0, bim = 0;
    for (const p of shape) { const ang = 2 * Math.PI * (p.t - at(p.t) - beat0) / beat; bre += p.v * Math.cos(ang); bim += p.v * Math.sin(ang); }
    const q = Math.round(Math.atan2(bim, bre) / (2 * Math.PI) * 4) * p16;   // the 16th (of four) the beat is on
    const whole = Math.round((slide[0] + q) / beat) * beat;
    for (let i = 0; i < slide.length; i++) slide[i] += q - whole;
  }
  const ts = win.map((x) => x.c), ls = ts.map((t, i) => t - slide[i]);
  for (let i = 1; i < ls.length; i++) ls[i] = Math.max(ls[i], ls[i - 1] + 0.5 * STEP);  // (never backwards)
  const lerp = (xs, ys, v) => {
    if (v <= xs[0]) return v + (ys[0] - xs[0]);
    const n = xs.length - 1;
    if (v >= xs[n]) return v + (ys[n] - xs[n]);
    let i = Math.min(n - 1, Math.max(0, Math.floor((v - xs[0]) / STEP)));
    while (i > 0 && xs[i] > v) i--;
    while (i < n - 1 && xs[i + 1] <= v) i++;
    return ys[i] + (ys[i + 1] - ys[i]) * (v - xs[i]) / (xs[i + 1] - xs[i]);
  };
  return {
    toLevel: (t) => lerp(ts, ls, t), toSong: (l) => lerp(ls, ts, l),
    table: ts.map((t, i) => [r3(t), r3(ls[i])]),
    rangeMs: [Math.round(Math.min(...slide) * 1000), Math.round(Math.max(...slide) * 1000)],
    raw: win.map((x, i) => [x.c, Math.round((un[i] + shift) * 1000), r3(x.w)]),   // (the report's: each window's own slide, ms, and weight)
    corrMs: Math.round(corr * 1000),
  };
}

// Peaks of an onset envelope over max(floor x 95th percentile, mul x running median). t in seconds, v relative.
function onsetPeaks(env, { floor, mul }) {
  const med = movingMedian(env, 43), p95 = percentile(env, 95) || 1;
  return peaks(env, (k) => Math.max(floor * p95, mul * med[k]), 3).map(({ p, v }) => ({ t: p / FPS + CAL.lag, v: v / p95 }));
}

// A clap has a fast rise in the mid-band percussive energy and a short tail.
// Checking the energy as well as its rise keeps sustained sounds out of this class.
function isShortClap(t, energy) {
  if (t < 0.11 || (t + 0.18) * FPS >= energy.length) return false;
  const average = (a, b) => meanRange(energy, (t + a) * FPS, (t + b) * FPS);
  const before = average(-0.11, -0.055);
  const attack = average(-0.015, 0.055);
  const tail = average(0.105, 0.18);
  const rise = attack - before;
  return rise > Math.max(0.02, before * 0.25) && tail - before <= rise * 0.5;
}

// Onset peaks to 16th steps: one hit per step (the strongest), v scaled to 0..1 by the 90th percentile of the hits.
function snapHits(pk, rOf, step) {
  const byR = new Map();
  for (const h of pk) {
    const rf = rOf(h.t), r = Math.round(rf);
    if (Math.abs(rf - r) > CAL.snap) continue;
    if (!byR.has(r) || byR.get(r).v < h.v) byR.set(r, { r, v: h.v, dev: (rf - r) * step, short: h.short });
  }
  const hits = [...byR.values()].sort((a, b) => a.r - b.r);
  const p90 = percentile(hits.map((h) => h.v), 90) || 1;
  for (const h of hits) h.v = clamp01(0.25 + 0.75 * h.v / p90);
  return hits;
}

// The final level's walls and jaws share one sparse rhythm track ("pulse": the Theme's had about three hits a bar, on
// 8ths). Here: the kept claps and kicks on 8ths, one a step, at most the bar's tier's budget: the backbeat claps first,
// then the kicks on the 1, the other beats, the strongest (a chorus whose claps thin out still gets its kicks).
function pulseOf(claps, kicks, tier) {
  const byBar = new Map();
  for (const [h, clap] of [...claps.map((h) => [h, true]), ...kicks.map((h) => [h, false])]) {
    const s = ((h.r % 16) + 16) % 16;
    if (s % 2) continue;
    const score = h.v + (clap && (s === 4 || s === 12) ? 0.3 : 0) + (s === 0 ? 0.2 : 0) + (s % 4 === 0 ? 0.1 : 0);
    const b = Math.floor(h.r / 16);
    if (!byBar.has(b)) byBar.set(b, new Map());
    const m = byBar.get(b);
    if (!m.has(h.r) || m.get(h.r).score < score) m.set(h.r, { ...h, score });
  }
  const out = [];
  for (const [b, m] of byBar) {
    const list = [...m.values()].sort((x, y) => y.score - x.score);
    out.push(...list.slice(0, CAL.budget.pulse[tier[Math.max(0, Math.min(tier.length - 1, b))] ?? 1]));
  }
  return out.sort((a, b) => a.r - b.r);
}

// A kick also shows a little in the clap band and a clap in the hat band: drop the weaker copy on the same step.
function dedupeCrossTalk(d) {
  const kick = new Map(d.kick.map((h) => [h.r, h])), clap = new Map(d.clap.map((h) => [h.r, h]));
  d.clap = d.clap.filter((h) => !(kick.has(h.r) && h.v < 0.45 * kick.get(h.r).v));
  d.hat = d.hat.filter((h) => !(clap.has(h.r) && h.v < 0.45 * clap.get(h.r).v));
}

// Chroma per frame from the harmonic spectrum (80 Hz - 1.5 kHz, square-root magnitude: the log of the onset
// envelopes would lift the upper harmonics and pull the key a fifth up), each frame summing to 1.
// What a bar sounds like, for telling where it repeats (plan.js): its chroma per beat (48 values) and its kick, snare and
// hat onset envelopes' peak per 16th (48), each scaled to length 1, so bars are compared by shape, not loudness.
function barShape(chroma, envs, fba, bar, bars, song) {
  const unit = (v) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return v.map((x) => x / n); };
  const fr = (t) => Math.max(0, Math.round(song(t) * FPS));
  const out = [];
  for (let b = 0; b < bars; b++) {
    const t0 = fba + b * bar, ch = new Float32Array(48), rh = new Float32Array(48);
    for (let q = 0; q < 4; q++) {
      const a = fr(t0 + q * bar / 4), e = Math.max(a + 1, fr(t0 + (q + 1) * bar / 4));
      for (let k = a; k < e && k < chroma.length; k++) for (let i = 0; i < 12; i++) ch[q * 12 + i] += chroma[k][i];
    }
    for (let st = 0; st < 16; st++) {
      const a = fr(t0 + st * bar / 16), e = Math.max(a + 1, fr(t0 + (st + 1) * bar / 16));
      envs.forEach((x, j) => { let m = 0; for (let k = a; k < e && k < x.length; k++) m = Math.max(m, x[k]); rh[j * 16 + st] = m; });
    }
    out.push({ ch: unit(ch), rh: unit(rh) });
  }
  return out;
}

function chromaFrames(Lh, frames, HB) {
  const lo = Math.round(80 / BIN_HZ), hi = Math.min(HB - 1, Math.round(1500 / BIN_HZ));
  const pcOf = [], wOf = [];
  for (let b = lo; b <= hi; b++) {
    const m = 12 * Math.log2(b * BIN_HZ / 440) + 69, rm = Math.round(m);
    pcOf.push(((rm % 12) + 12) % 12); wOf.push(1 - 2 * Math.abs(m - rm));
  }
  const out = new Array(frames);
  for (let k = 0; k < frames; k++) {
    const v = new Float32Array(12); let s = 0;
    for (let i = 0; i < pcOf.length; i++) { const a = Math.sqrt(Math.expm1(Lh[k * HB + lo + i])) * wOf[i]; v[pcOf[i]] += a; s += a; }
    if (s > 0) for (let i = 0; i < 12; i++) v[i] /= s;
    out[k] = v;
  }
  return out;
}

// Harmonic-sum salience for every MIDI pitch in [lo, hi]: sal[k * span + (m - lo)].
function salience(Lh, frames, HB, lo, hi, H) {
  const span = hi - lo + 1, ranges = [];
  for (let m = lo; m <= hi; m++) {
    const f0 = 440 * Math.pow(2, (m - 69) / 12), rs = [];
    for (let h = 1; h <= H; h++) {
      const c = f0 * h / BIN_HZ, w = Math.max(0.6, c * (Math.pow(2, 0.4 / 12) - 1));
      const a = Math.max(1, Math.floor(c - w)), b = Math.min(HB - 1, Math.ceil(c + w));
      if (a <= b) rs.push([a, b, Math.pow(0.8, h - 1)]);
    }
    ranges.push(rs);
  }
  const sal = new Float32Array(frames * span);
  for (let k = 0; k < frames; k++) {
    const o = k * HB;
    for (let i = 0; i < span; i++) sal[k * span + i] = harmonicSum(Lh, o, ranges[i]);
  }
  return { sal, lo, hi, span };
}

// Sum of the harmonics' peaks, each counted at most as strong as the fundamental: a pitch whose own fundamental is
// missing (an octave, a twelfth or two octaves under the real note) can't collect the real note's harmonics.
function harmonicSum(L, o, rs) {
  let s = 0, f0 = 0;
  rs.forEach(([a, b, w], h) => {
    let mx = 0; for (let j = a; j <= b; j++) mx = Math.max(mx, L[o + j]);
    if (h === 0) f0 = mx;
    s += w * Math.min(mx, f0);
  });
  return s;
}

// The bass's own salience from a finer low spectrum (5512.5 Hz, 1024-point frames: 5.4 Hz a bin), on the same frame
// clock as the main spectrum.
function bassSalience(x, frames) {
  const y = decimate(x, 4), sr = SR / 4, nfft = 1024, hop = HOP / 4, binHz = sr / nfft;
  const maxBin = Math.ceil(800 / binHz);
  const L = stft(y, nfft, hop, maxBin);
  const B = L.bins, Fr = Math.min(frames, L.frames);
  const fm = new Float32Array(Fr);
  for (let k = 0; k < Fr; k++) { let m = 0; for (let b = 0; b < B; b++) m = Math.max(m, L.mag[k * B + b]); fm[k] = m; }
  const G = 1000 / (percentile(fm, 95) || 1), buf = new Float64Array(9);
  const H = new Float32Array(frames * B);
  for (let b = 0; b < B; b++) {
    for (let k = 0; k < Fr; k++) {
      let c = 0; for (let j = Math.max(0, k - 4); j <= Math.min(Fr - 1, k + 4); j++) buf[c++] = L.mag[j * B + b];
      H[k * B + b] = Math.log1p(G * smallMedian(buf, c));
    }
  }
  const lo = CAL.bassLo, hi = CAL.bassHi, span = hi - lo + 1, W = [1, 0.6, 0.4, 0.3], ranges = [];
  for (let m = lo; m <= hi; m++) {
    const f0 = 440 * Math.pow(2, (m - 69) / 12), rs = [];
    W.forEach((w, h) => {
      const c = f0 * (h + 1) / binHz, d = Math.max(0.6, c * (Math.pow(2, 0.4 / 12) - 1));
      const a = Math.max(1, Math.floor(c - d)), b = Math.min(B - 1, Math.ceil(c + d));
      if (a <= b) rs.push([a, b, w]);
    });
    ranges.push(rs);
  }
  const sal = new Float32Array(frames * span);
  for (let k = 0; k < Fr; k++) {
    for (let i = 0; i < span; i++) sal[k * span + i] = harmonicSum(H, k * B, ranges[i]);
  }
  return { sal, lo, hi, span };
}

// The 16th grid's offset from the onsets (each peak pulls the circular mean at the 16th: syncopation doesn't bias it),
// then which of the four 16ths is the beat: the one nearest the tempogram's beat phase (kicks and claps on the beat).
function gridPhase(all, beatPhase, beat) {
  const step = beat / 4;
  let re = 0, im = 0;
  for (const { t, v } of all) { const a = 2 * Math.PI * t / step; re += v * Math.cos(a); im += v * Math.sin(a); }
  const off = ((Math.atan2(im, re) / (2 * Math.PI)) * step % step + step) % step;
  let q = 0, bd = Infinity;
  for (let i = 0; i < 4; i++) {
    let d = ((off + i * step - beatPhase) % beat + beat) % beat;
    if (d > beat / 2) d = beat - d;
    if (d < bd) { bd = d; q = i; }
  }
  return { beat0: off + q * step, off, fromTempogramMs: Math.round(bd * 1000) };
}

// Where the music starts: the first clear onset once the loudness is within 30 dB of its top.
function musicStart(pkAll, db) {
  const top = percentile(db, 99);
  let k0 = 0; while (k0 < db.length && db[k0] < top - 30) k0++;
  const p = pkAll.find((q) => q.t >= k0 / FPS - 0.05 && q.v >= 0.5);
  return p ? p.t : k0 / FPS;
}

// One pitch per frame (or -1) in [lo, hi] from a salience; `avoid` (another track) keeps this one off its pitch class.
// The path through the frames is the best one overall (Viterbi): each frame earns its pitch's salience (silence earns
// the voicing threshold), changing pitch costs CHANGE plus a little per semitone, starting or stopping costs VOICE.
// So a held note wavering between neighbouring pitches stays one note. Returns {pitch, val}.
function pitchTrack(S, frames, lo, hi, avoid) {
  const M = hi - lo + 1, U = M, CHANGE = 0.35, PER_ST = 0.02, VOICE = 0.25;
  const best = new Float32Array(frames);
  const ok = (k, m) => { if (!avoid || avoid[k] < 0) return true; const d = ((m - avoid[k]) % 12 + 12) % 12; return d !== 0 && d !== 1 && d !== 11; };
  for (let k = 0; k < frames; k++) {
    let bv = 0;
    for (let m = lo; m <= hi; m++) if (ok(k, m)) bv = Math.max(bv, S.sal[k * S.span + (m - S.lo)]);
    best[k] = bv;
  }
  const ref = percentile(best, 95) || 1;
  const em = (k, j) => (j === U ? CAL.voice : ok(k, lo + j) ? S.sal[k * S.span + (lo + j - S.lo)] / ref : -1e9);
  let prev = new Float64Array(M + 1), cur = new Float64Array(M + 1);
  const back = new Uint8Array(frames * (M + 1));
  for (let j = 0; j <= M; j++) prev[j] = em(0, j);
  for (let k = 1; k < frames; k++) {
    // the best voiced predecessor for a change, with its per-semitone cost: two passes (from below and from above)
    const up = new Float64Array(M), upI = new Int16Array(M), dn = new Float64Array(M), dnI = new Int16Array(M);
    for (let j = 0; j < M; j++) {
      const a = j > 0 ? up[j - 1] - PER_ST : -Infinity, b = prev[j];
      if (b >= a) { up[j] = b; upI[j] = j; } else { up[j] = a; upI[j] = upI[j - 1]; }
    }
    for (let j = M - 1; j >= 0; j--) {
      const a = j < M - 1 ? dn[j + 1] - PER_ST : -Infinity, b = prev[j];
      if (b >= a) { dn[j] = b; dnI[j] = j; } else { dn[j] = a; dnI[j] = dnI[j + 1]; }
    }
    let bestV = -Infinity, bestVI = 0;
    for (let j = 0; j < M; j++) if (prev[j] > bestV) { bestV = prev[j]; bestVI = j; }
    for (let j = 0; j < M; j++) {
      let v = prev[j], from = j;
      const c1 = (j > 0 ? up[j - 1] - PER_ST : -Infinity) - CHANGE, c2 = (j < M - 1 ? dn[j + 1] - PER_ST : -Infinity) - CHANGE;
      if (c1 > v) { v = c1; from = upI[j - 1]; }
      if (c2 > v) { v = c2; from = dnI[j + 1]; }
      if (prev[U] - VOICE > v) { v = prev[U] - VOICE; from = U; }
      cur[j] = v + em(k, j); back[k * (M + 1) + j] = from;
    }
    if (prev[U] >= bestV - VOICE) { cur[U] = prev[U] + em(k, U); back[k * (M + 1) + U] = U; }
    else { cur[U] = bestV - VOICE + em(k, U); back[k * (M + 1) + U] = bestVI; }
    [prev, cur] = [cur, prev];
  }
  const out = new Int16Array(frames).fill(-1);
  let j = 0; for (let i = 1; i <= M; i++) if (prev[i] > prev[j]) j = i;
  for (let k = frames - 1; k >= 0; k--) { out[k] = j === U ? -1 : lo + j; j = back[k * (M + 1) + j]; }
  const val = new Float32Array(frames);
  for (let k = 0; k < frames; k++) if (out[k] >= 0) val[k] = S.sal[k * S.span + (out[k] - S.lo)];
  return { pitch: out, val };
}

// Frame pitches to notes [{a, b (frames), midi}]: a run of one pitch at least 5 frames (58 ms) long, split where its
// own salience dips (the same note struck again) and rises again.
function segment({ pitch: p, val }) {
  const notes = [];
  let a = -1, peak = 0, dipped = false;
  const close = (k) => { if (a >= 0 && k - a >= 5) notes.push({ a, b: k, midi: p[a] }); a = -1; };
  for (let k = 0; k <= p.length; k++) {
    const cur = k < p.length ? p[k] : -2;
    if (a >= 0 && cur !== p[a]) close(k);
    else if (a >= 0) {
      if (val[k] < 0.6 * peak) dipped = true;
      else if (dipped && val[k] > 0.85 * peak && k - a >= 5) { close(k); }
      if (a >= 0) peak = Math.max(peak, val[k]);
    }
    if (a < 0 && cur >= 0) { a = k; peak = val[k]; dipped = false; }
  }
  return notes;
}

// A lead note more than 9 semitones from the median of its eight neighbours is taken an octave the other way: an
// octave slip of the pitch tracker would otherwise read as two big leaps.
function keepRegister(notes) {
  const src = notes.map((q) => q.midi);
  return notes.map((q, i) => {
    const near = src.slice(Math.max(0, i - 4), i).concat(src.slice(i + 1, i + 5)).sort((a, b) => a - b);
    if (near.length < 4) return q;
    const med = near[near.length >> 1];
    let m = q.midi;
    while (m - med > 9 && m - 12 >= CAL.leadLo - 12) m -= 12;
    while (med - m > 9) m += 12;
    return { ...q, midi: m };
  });
}

// Notes to 16th steps [{r, len, midi}], one note per step, none overlapping the next.
function quantizeNotes(notes, rOf, tOf, step) {
  const out = [];
  for (const q of notes) {
    const onset = rOf(q.a / FPS + CAL.lag);
    const r = Math.round(onset), e = Math.round(rOf(q.b / FPS + CAL.lag));
    const len = Math.max(1, e - r);
    const note = { r, len, midi: q.midi, dev: (onset - r) * step };
    if (out.length && out[out.length - 1].r === r) { if (len > out[out.length - 1].len) out[out.length - 1] = note; continue; }
    out.push(note);
  }
  for (let i = 0; i + 1 < out.length; i++) out[i].len = Math.max(1, Math.min(out[i].len, out[i + 1].r - out[i].r));
  return out;
}

const KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function estimateKey(chroma, bassPitch) {
  const tot = new Float64Array(12);
  for (const v of chroma) for (let i = 0; i < 12; i++) tot[i] += v[i];
  for (const m of bassPitch) if (m >= 0) tot[m % 12] += 0.3 / 12;
  const corr = (a, b) => {
    const ma = a.reduce((x, y) => x + y, 0) / 12, mb = b.reduce((x, y) => x + y, 0) / 12;
    let s = 0, sa = 0, sb = 0;
    for (let i = 0; i < 12; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
    return s / (Math.sqrt(sa * sb) || 1);
  };
  let best = { r: -2 };
  for (let t = 0; t < 12; t++) {
    for (const [prof, mode] of [[KK_MAJ, 'major'], [KK_MIN, 'minor']]) {
      const rot = prof.map((_, i) => prof[((i - t) % 12 + 12) % 12]);
      const r = corr(tot, rot);
      if (r > best.r) best = { r, tonic: t, mode };
    }
  }
  return { ...best, name: PC_NAME[best.tonic] + " " + best.mode, tot: Array.from(tot, (v) => Math.round(v)) };
}

// One triad per half bar from the mean chroma (and the bass), smoothed so a chord only changes when the new one fits
// clearly better. Returns [{t, chord, tonic}] at each change.
function chordTrack(chroma, bassPitch, fba, bar, dur, key, song) {
  const T = [];
  for (let root = 0; root < 12; root++) for (const [q, third] of [['', 4], ['m', 3]]) T.push({ root, name: PC_NAME[root] + q, pcs: [root, (root + third) % 12, (root + 7) % 12] });
  const halves = [];
  for (let t = fba; t + bar / 2 <= dur + 1e-6; t += bar / 2) halves.push(t);
  const scores = halves.map((t) => {
    const v = new Float64Array(12), bc = new Float64Array(12);
    const k0 = Math.max(0, Math.floor(song(t) * FPS)), k1 = Math.min(chroma.length, Math.floor(song(t + bar / 2) * FPS));
    for (let k = k0; k < k1; k++) { for (let i = 0; i < 12; i++) v[i] += chroma[k][i]; if (bassPitch[k] >= 0) bc[bassPitch[k] % 12]++; }
    const nv = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1, bt = bc.reduce((a, b) => a + b, 0) || 1;
    return T.map((c) => c.pcs.reduce((a, pc) => a + v[pc], 0) / (nv * Math.sqrt(3)) + 0.15 * bc[c.root] / bt);
  });
  // Viterbi: staying costs nothing, changing costs 0.04
  const N = T.length, cost = halves.map(() => new Float64Array(N)), back = halves.map(() => new Int16Array(N));
  for (let i = 0; i < halves.length; i++) {
    for (let j = 0; j < N; j++) {
      if (i === 0) { cost[0][j] = -scores[0][j]; continue; }
      let bc = Infinity, bj = 0;
      for (let p = 0; p < N; p++) { const c = cost[i - 1][p] + (p === j ? 0 : 0.04); if (c < bc) { bc = c; bj = p; } }
      cost[i][j] = bc - scores[i][j]; back[i][j] = bj;
    }
  }
  const path = new Array(halves.length);
  if (halves.length) {
    let j = 0; for (let p = 1; p < N; p++) if (cost[halves.length - 1][p] < cost[halves.length - 1][j]) j = p;
    for (let i = halves.length - 1; i >= 0; i--) { path[i] = j; j = back[i][j]; }
  }
  const out = [];
  path.forEach((j, i) => { if (i === 0 || j !== path[i - 1]) out.push({ t: r3(halves[i]), chord: T[j].name, tonic: T[j].root === key.tonic }); });
  return out;
}

// Phrases are four bars; which bar (0-3) starts them is where loudness and the drum pattern change most.
function phrasePhaseOf(barDb, drums, bars) {
  const hits = new Set([...drums.kick, ...drums.clap].map((h) => h.r));
  const pat = (b) => { const s = []; for (let i = 0; i < 16; i++) s.push(hits.has(b * 16 + i) ? 1 : 0); return s; };
  const score = [0, 0, 0, 0];
  for (let b = 1; b < bars; b++) {
    const nov = Math.abs(barDb[b] - barDb[b - 1]) / 3 + patternChange(pat(b - 1), pat(b - 1), pat(b), pat(b));
    score[b % 4] += nov;
  }
  let p = 0; for (let i = 1; i < 4; i++) if (score[i] > score[p]) p = i;
  return p;
}

// 0 (same drum pattern) .. 1 (nothing in common) between two bars before and two after.
function patternChange(a1, a2, b1, b2) {
  let inter = 0, uni = 0;
  for (let i = 0; i < 16; i++) { const a = a1[i] | a2[i], b = b1[i] | b2[i]; inter += a & b; uni += a | b; }
  return uni ? 1 - inter / uni : 0;
}

// Strong onsets where the loudness jumps to within 3 dB of the song's top: one per beat at most, on 8th steps.
function accents(all, db, rOf, step) {
  const pk = onsetPeaks(all, { floor: 0.5, mul: 2.0 });
  const top = percentile(db, 97);
  const vs = pk.map((p) => p.v), strong = percentile(vs, 70);
  const out = new Map();
  for (const p of pk) {
    if (p.v < strong) continue;
    const k = Math.round(p.t * FPS);
    const after = Math.max(...Array.from({ length: 6 }, (_, i) => db[Math.min(db.length - 1, k + i)]));
    const before = db[Math.max(0, k - 9)];
    if (after < top - 3 || after - before < 3) continue;
    const r = Math.round(rOf(p.t) / 2) * 2;
    const beatI = Math.floor(r / 4);
    if (!out.has(beatI) || out.get(beatI).v < p.v) out.set(beatI, { r, v: p.v });
  }
  return [...out.values()].map((a) => a.r).sort((a, b) => a - b);
}

// export_godot.py's per-bar loudness (0..1).
function barEnergy(db, fba, bar, bars, len, song) {
  const ref = percentile(db, 98), out = [];
  for (let b = 0; b < bars; b++) {
    const a = Math.max(0, song(fba + b * bar)), e = Math.min(len, song(fba + (b + 1) * bar));
    if (e > a) out.push(r3(clamp01((meanRange(db, a * FPS, e * FPS) - ref + 30) / 30)));
  }
  return out;
}

// What a listener hears change from bar to bar: per bar of the level (its song-time span), the loudness, the sub band
// (30-120 Hz: kick and bass, in dB), the top band (5-10 kHz: hats, cymbals, air) and the drum hits' summed strength.
function barFeatures(S, frames, bins, db, drums, fba, bar, bars, song) {
  const band = (f0, f1) => {
    const lo = Math.max(1, Math.round(f0 / BIN_HZ)), hi = Math.min(bins - 1, Math.round(f1 / BIN_HZ)), out = new Float32Array(frames);
    for (let k = 0; k < frames; k++) { let s = 0; for (let b = lo; b <= hi; b++) s += S[k * bins + b] ** 2; out[k] = 10 * Math.log10(s / (hi - lo + 1) + 1e-12); }
    return out;
  };
  const sub = band(30, 120), top = band(5000, 10000);
  const out = [];
  for (let b = 0; b < bars; b++) {
    const a = Math.max(0, song(fba + b * bar)) * FPS, e = song(fba + (b + 1) * bar) * FPS;
    const hit = (list) => list.filter((h) => Math.floor(h.r / 16) === b).reduce((m, h) => m + h.v, 0);
    out.push({ db: meanRange(db, a, e), sub: meanRange(sub, a, e), top: meanRange(top, a, e), kick: hit(drums.kick), clap: hit(drums.clap), hat: hit(drums.hat) });
  }
  return out;
}

// export_godot.py's loudness curve: 0.12 s moving average of the frame dB, 5th..98th percentile to 0..1.
function loudCurve(db, ts) {
  const w = Math.max(1, Math.floor(0.12 * FPS)), sm = movingMean(db, w);
  const lo = percentile(sm, 5), hi = percentile(sm, 98);
  return ts.map((t) => r3(clamp01((interpAt(sm, t * FPS) - lo) / Math.max(1e-6, hi - lo))));
}

// export_godot.py's visualizer bands: 12 log-spaced bands 50 Hz - 10 kHz, each 10th..97th percentile to 0..1, fast
// attack / slow release, every 1/32 s.
function visualBands(S, frames, bins, ts) {
  const NB = 12, edges = [];
  for (let i = 0; i <= NB; i++) edges.push(50 * Math.pow(10000 / 50, i / NB));
  const rel = Math.exp(-(HOP / SR) / 0.12), rows = [];
  for (let i = 0; i < NB; i++) {
    const sel = [];
    for (let b = 0; b < bins; b++) { const f = b * BIN_HZ; if (f >= edges[i] && f < edges[i + 1]) sel.push(b); }
    const bdb = new Float32Array(frames);
    for (let k = 0; k < frames; k++) { let s = 0; for (const b of sel) s += S[k * bins + b]; bdb[k] = 20 * Math.log10(s / Math.max(1, sel.length) + 1e-6); }
    const lo = percentile(bdb, 10), hi = percentile(bdb, 97);
    const v = bdb.map((d) => clamp01((d - lo) / Math.max(1e-6, hi - lo)));
    for (let k = 1; k < v.length; k++) v[k] = Math.max(v[k], v[k - 1] * rel);
    rows.push(v);
  }
  return ts.map((t) => rows.map((v) => Math.round(interpAt(v, t * FPS) * 100) / 100));
}

// music_rms.py: RMS in dBFS of both channels over 0.5 s around every 1/32 s.
function stereoRms(channels, sr) {
  const n = channels[0].length, cs = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { let s = 0; for (const ch of channels) s += ch[i] * ch[i]; cs[i + 1] = cs[i] + s / channels.length; }
  const half = Math.floor(0.5 * sr / 2), out = [];
  for (let k = 0; k <= Math.floor(n / sr / LOUD_DT); k++) {
    const c = Math.floor(k * LOUD_DT * sr), a = Math.max(0, c - half), b = Math.min(n, c + half);
    const ms = (cs[b] - cs[a]) / Math.max(1, b - a);
    out.push(Math.round(10 * Math.log10(Math.max(ms, 1e-12)) * 10) / 10);
  }
  return out;
}

// The sectioned template (level 5's mechanics, each family in its part): intro, A, B1, B2, outro on phrase starts.
// Intro: the first phrase, and the next while it stays quiet; outro: the last phrase, and the one before while quiet;
// the middle split in three by phrase count.
function makeSections(barDb, phraseStarts, bars, fba, bar, dur) {
  let ph = phraseStarts.map((b, i) => [b, i + 1 < phraseStarts.length ? phraseStarts[i + 1] : bars]);
  // a short first or last piece (less than four bars) goes with its neighbour
  if (ph.length > 2 && ph[0][1] - ph[0][0] < 4) ph = [[ph[0][0], ph[1][1]], ...ph.slice(2)];
  if (ph.length > 2 && ph[ph.length - 1][1] - ph[ph.length - 1][0] < 4) ph = [...ph.slice(0, -2), [ph[ph.length - 2][0], ph[ph.length - 1][1]]];
  const lvl = ph.map(([a, b]) => barDb.slice(a, b).reduce((x, y) => x + y, 0) / Math.max(1, b - a));
  const med = [...lvl].sort((a, b) => a - b)[Math.floor(lvl.length / 2)];
  let i0 = 1; while (i0 < ph.length - 4 && i0 < 3 && lvl[i0] < med - 4) i0++;
  let i1 = ph.length - 1; while (i1 > i0 + 3 && lvl[i1 - 1] < med - 4) i1--;
  const mid = i1 - i0, a = Math.ceil(mid / 3), b = Math.ceil((mid - a) / 2);
  const cuts = [0, i0, i0 + a, i0 + a + b, i1, ph.length];
  const tAt = (i) => (i >= ph.length ? dur : r3(fba + ph[i][0] * bar));
  const ids = ['intro', 'A', 'B1', 'B2', 'outro'], out = [];
  if (fba > 0.2) out.push({ id: 'pickup', t: 0, end_t: r3(fba) });
  for (let s = 0; s < 5; s++) if (cuts[s + 1] > cuts[s]) out.push({ id: ids[s], t: tAt(cuts[s]), end_t: tAt(cuts[s + 1]) });
  return out;
}

// The parts of the song a listener hears: where the kick and bass (the sub band) come in and drop out. Each bar is
// full or thin by the best two-group split of its sub-band level (when the groups are under CAL.partsDb apart: of its
// intensity, loudness and drum hits); a lone bar takes its neighbours' state (a fill, a one-bar stop), and so does a
// two-bar run between longer ones. Returns runs [{a, b, full}], edges [{b, up, tag}] (inner state changes), tier per bar
// (0 thin, 1 full, 2 the final full run when the song has two or more), climax (that run's first bar, or -1), split, by.
function songParts(feat, bars) {
  const f = feat.slice(0, bars);
  const none = { runs: [], edges: [], tier: new Array(bars).fill(1), climax: -1, split: null, by: 'none' };
  if (bars < 12) return none;
  const twoMeans = (v) => {
    const sv = [...v].sort((a, b) => a - b);
    let best = null;
    for (let i = 2; i <= sv.length - 2; i++) {
      const lo = sv.slice(0, i), hi = sv.slice(i);
      const m = (a) => a.reduce((x, y) => x + y, 0) / a.length;
      const ml = m(lo), mh = m(hi);
      const cost = lo.reduce((x, y) => x + (y - ml) ** 2, 0) + hi.reduce((x, y) => x + (y - mh) ** 2, 0);
      if (!best || cost < best.cost) best = { cost, thr: (sv[i - 1] + sv[i]) / 2, gap: mh - ml };
    }
    return best;
  };
  const z = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length, sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) || 1; return a.map((v) => (v - m) / sd); };
  let val = f.map((x) => x.sub), by = 'sub';
  let sp = twoMeans(val);
  if (!sp || sp.gap < CAL.partsDb) {
    const zd = z(f.map((x) => x.db)), zh = z(f.map((x) => x.kick + x.clap));
    val = zd.map((v, i) => v + zh[i]); by = 'intensity';
    sp = twoMeans(val);
    if (!sp || sp.gap < 1.5) return { ...none, by };
  }
  const full = val.map((v) => v > sp.thr);
  const runsOf = () => { const r = []; for (let b = 0; b < bars; b++) { if (!r.length || r[r.length - 1].full !== full[b]) r.push({ a: b, b: b + 1, full: full[b] }); else r[r.length - 1].b = b + 1; } return r; };
  // lone bars, then two-bar runs between runs of four or more, take their neighbours' state (the first and last run
  // keep theirs: an intro or ending bar may be short)
  for (const len of [1, 2]) {
    let changed = true;
    while (changed) {
      changed = false;
      const r = runsOf();
      for (let i = 1; i + 1 < r.length; i++) {
        if (r[i].b - r[i].a !== len) continue;
        if (len === 2 && (r[i - 1].b - r[i - 1].a < 4 || r[i + 1].b - r[i + 1].a < 4)) continue;
        for (let b = r[i].a; b < r[i].b; b++) full[b] = !full[b];
        changed = true; break;
      }
    }
  }
  // a lone first or last bar goes with its neighbour
  if (bars > 2 && full[0] !== full[1]) full[0] = full[1];
  if (bars > 2 && full[bars - 1] !== full[bars - 2]) full[bars - 1] = full[bars - 2];
  const runs = runsOf();
  if (runs.length < 2) return { ...none, by, split: Math.round(sp.thr * 10) / 10 };
  const edges = runs.slice(1).map((r, i) => {
    const before = f.slice(Math.max(runs[i].a, r.a - 2), r.a), after = f.slice(r.a, Math.min(r.b, r.a + 2));
    const m = (a) => a.reduce((x, y) => x + y.sub, 0) / Math.max(1, a.length);
    const d = m(after) - m(before);
    return { b: r.a, up: r.full, tag: 'sub ' + (d >= 0 ? '+' : '-') + Math.abs(Math.round(d)) + ' dB' };
  });
  const fulls = runs.filter((r) => r.full);
  const last = fulls.length >= 2 ? fulls[fulls.length - 1] : null;
  const tier = full.map((v, b) => (!v ? 0 : last && b >= last.a && b < last.b ? 2 : 1));
  return { runs, edges, tier, climax: last && last.a > 0 ? last.a : -1, split: Math.round(sp.thr * 10) / 10, by };
}

// The sectioned template's parts from the song's: intro = the thin start, outro = the thin end, or the bars at the end
// whose kicks and claps are under a third of a full bar's (at least the last bar);
// between them A from the first full run, B2 from the thin run before the last full run (the breakdown and the final
// part), B1 the runs between (with only two full runs: B1 from the thin run between them, B2 from the second's middle
// four-bar line). null when any of them would be under four bars (makeSections then).
function partSections(parts, feat, bars, fba, bar, dur) {
  const runs = parts.runs;
  if (runs.length < 2) return null;
  const introEnd = runs[0].full ? 0 : runs[0].b;
  let outroAt = runs[runs.length - 1].full ? bars - 1 : runs[runs.length - 1].a;
  const drum = (b) => feat[b].kick + feat[b].clap;
  const fullDrum = percentile(feat.slice(0, bars).filter((x, b) => parts.tier[b] > 0).map((x) => x.kick + x.clap), 50);
  while (outroAt > 1 && runs[runs.length - 1].full && drum(outroAt - 1) < fullDrum / 3) outroAt--;
  const inner = runs.filter((r) => r.a >= introEnd && r.a < outroAt);
  const fulls = inner.filter((r) => r.full);
  let b1, b2;
  if (fulls.length >= 3) {
    b1 = fulls[1].a;
    const lastThin = inner.filter((r) => !r.full && r.b <= fulls[fulls.length - 1].a).pop();
    b2 = lastThin ? lastThin.a : fulls[fulls.length - 1].a;
  } else if (fulls.length === 2) {
    const thin = inner.find((r) => !r.full && r.a >= fulls[0].b);
    b1 = thin ? thin.a : fulls[1].a;
    b2 = fulls[1].a + 4 * Math.round((fulls[1].b - fulls[1].a) / 8);
  } else return null;
  const at = [introEnd, b1, b2, outroAt];
  if (at[1] - at[0] < 4 || at[2] - at[1] < 4 || at[3] - at[2] < 4) return null;
  const tAt = (b) => (b >= bars ? dur : Math.round((fba + b * bar) * 1000) / 1000);
  const out = [];
  if (fba > 0.2) out.push({ id: 'pickup', t: 0, end_t: Math.round(fba * 1000) / 1000 });
  if (introEnd > 0) out.push({ id: 'intro', t: tAt(0), end_t: tAt(introEnd) });
  out.push({ id: 'A', t: tAt(introEnd), end_t: tAt(b1) }, { id: 'B1', t: tAt(b1), end_t: tAt(b2) }, { id: 'B2', t: tAt(b2), end_t: tAt(outroAt) });
  out.push({ id: 'outro', t: tAt(outroAt), end_t: dur });
  return out;
}

// The hits a level is built on: per bar at most the bar's tier's budget of them (CAL.budget), at least its floor strong,
// the strongest first with a little for being on the beat (more on the 1 and, for claps, the backbeats).
function keepHits(hits, tier, kind, bars) {
  const byBar = new Map();
  for (const h of hits) {
    const b = Math.floor(h.r / 16);
    if (!byBar.has(b)) byBar.set(b, []);
    byBar.get(b).push(h);
  }
  const out = [];
  for (const [b, list] of byBar) {
    const t = tier[Math.max(0, Math.min(bars - 1, b))] ?? 1;
    const s = (h) => { const st = ((h.r % 16) + 16) % 16; return h.v + (st % 4 === 0 ? 0.2 : 0) + (st === 0 || (kind === 'clap' && (st === 4 || st === 12)) ? 0.1 : 0); };
    const ok = list.filter((h) => h.v >= CAL.budget.floor[t]).sort((x, y) => s(y) - s(x));
    out.push(...ok.slice(0, CAL.budget[kind][t]));
  }
  return out.sort((a, b) => a.r - b.r);
}
