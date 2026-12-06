// The blank record's analysis, off the page's thread (a module worker: analyze.js, dsp.js and wav.js sit next to it).
// The page (tavern-ui.js) sends the decoded song once as {type: 'analyze', channels, sampleRate, opts}; it gets
// 'progress' messages and one 'done' with the level's three files as text and the song as WAV bytes, which it hands to
// the game (protocol: godot/scripts/custom_inbox.gd), or one 'error'.
import { analyze } from './analyze.js?v=mandatory-jaws';
import { encodeWav } from './wav.js';

self.onmessage = (e) => {
  const m = e.data;
  if (m.type !== 'analyze') return;
  try {
    const t0 = performance.now();
    const res = analyze(m.channels, m.sampleRate, m.opts, (stage, f) => self.postMessage({ type: 'progress', stage, f }));
    self.postMessage({ type: 'progress', stage: 'wav', f: 1 });
    const wav = encodeWav(m.channels, m.sampleRate);
    const L = res.level;
    self.postMessage({
      type: 'done', json: JSON.stringify(L), midi: JSON.stringify(res.midi), rms: JSON.stringify(res.rms), wav,
      info: { song: L.song, bpm: L.bpm, dur: L.dur, ms: Math.round(performance.now() - t0) },
    }, [wav.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.stack || err) });
  }
};
