// Turn detected audio features into a small, playable set of level cues.
// These are decided before the song starts; Godot does the final geometry checks.
export function planCustomRecord(hits, samples, duration, sampleRate = 22050) {
  const kicks = spacedHits(hits, 'kick', 0.30, 1.5, duration, 1.5, 1.25);
  const snares = spacedHits(hits, 'snare', 0.50, 2.4, duration, 1.5, 1.0)
    .filter(([time]) => kicks.every(([kick]) => Math.abs(time - kick) > 0.7));
  const flips = flipPairs(kicks, duration);
  const glides = sustainedPassages(samples, sampleRate, duration, hits, kicks, snares, flips);
  const snareCandidates = hits
    .filter(hit => hit.kind === 'snare' && hit.strength >= 0.4
      && hit.time >= 1.5 && hit.time <= duration - 1)
    .map(hit => [hit.time, hit.strength]);
  return { kicks, snares, glides, flips, snareCandidates };
}

function spacedHits(hits, kind, strength, gap, duration, start, endMargin) {
  const ranked = hits.filter(hit => hit.kind === kind && hit.strength >= strength
    && hit.time >= start && hit.time <= duration - endMargin)
    .sort((a, b) => b.strength - a.strength || a.time - b.time);
  const selected = [];
  for (const hit of ranked) {
    if (selected.every(([time]) => Math.abs(time - hit.time) >= gap))
      selected.push([hit.time, hit.strength]);
  }
  return selected.sort((a, b) => a[0] - b[0]);
}

function flipPairs(kicks, duration) {
  const pairs = [];
  const maxPairs = Math.max(1, Math.floor(duration / 20));
  // A pair always returns the runner to the lower row. Leave room around it
  // for the takeoff, landing, and the next mechanic.
  for (let from = 8; from < duration - 5; from += 16) {
    let best = null;
    for (const [a, sa] of kicks) {
      if (sa < 0.65) continue;
      if (a < from || a >= from + 10 || a > duration - 5) continue;
      for (const [b, sb] of kicks) {
        if (sb < 0.65) continue;
        const gap = b - a;
        if (gap < 2.0 || gap > 4.0 || b > duration - 2.0) continue;
        if (pairs.some(([x, y]) => a < y + 2.0 && b > x - 2.0)) continue;
        const score = sa + sb - Math.abs(gap - 3.0) * 0.1;
        if (!best || score > best.score) best = { a, b, score };
      }
    }
    if (best) pairs.push([best.a, best.b]);
    if (pairs.length >= maxPairs) break;
  }
  return pairs;
}

function sustainedPassages(samples, sampleRate, duration, hits, kicks, snares, flips) {
  const step = Math.max(1, Math.round(sampleRate * 0.1));
  const rms = [];
  for (let i = 0; i < samples.length; i += step) {
    let power = 0;
    const end = Math.min(samples.length, i + step);
    for (let j = i; j < end; j++) power += samples[j] * samples[j];
    rms.push(Math.sqrt(power / (end - i)));
  }
  const sorted = rms.slice().sort((a, b) => a - b);
  const reference = sorted[Math.floor(sorted.length * 0.8)] || 0;
  if (reference < 0.006) return [];
  const length = 1.5;
  const candidates = [];
  for (let t = 2.2; t <= duration - length - 1.5; t += 0.2) {
    const a = Math.floor(t * sampleRate / step);
    const b = Math.min(rms.length, Math.floor((t + length) * sampleRate / step));
    const values = rms.slice(a, b);
    if (values.length < 10 || Math.min(...values) < reference * 0.12) continue;
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    if (average < Math.max(0.006, reference * 0.3)) continue;
    // A glide needs one sustained stretch rather than a rapid run of attacks.
    if (hits.some(hit => hit.strength >= 0.5 && hit.time > t - 0.2 && hit.time < t + length + 0.2)) continue;
    if (kicks.some(([time]) => time > t - 0.7 && time < t + length + 0.8)) continue;
    if (snares.some(([time]) => time > t - 0.6 && time < t + length + 0.8)) continue;
    if (flips.some(([x, y]) => t < y + 1.0 && t + length > x - 1.0)) continue;
    candidates.push([t, length, average]);
  }
  const chosen = [];
  for (const candidate of candidates.sort((a, b) => b[2] - a[2])) {
    if (chosen.every(([time]) => Math.abs(time - candidate[0]) >= 8.0))
      chosen.push(candidate);
    if (chosen.length >= Math.max(1, Math.floor(duration / 20))) break;
  }
  return chosen.sort((a, b) => a[0] - b[0]).map(([time, seconds]) => [time, seconds]);
}