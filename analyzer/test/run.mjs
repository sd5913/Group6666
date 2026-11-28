// Analyze one audio file the way the web page does and write the level files.
//   node test/run.mjs <audio> <out dir> [template 1-5] [title]
// Decoding: ffmpeg to 44.1 kHz stereo float (the page decodes to 44.1 kHz with the browser's decoder).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { analyze } from '../analyze.js';
import { encodeWav } from '../wav.js';

export function decode(file) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', '44100', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const f = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
  const n = f.length / 2, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
  return [L, R];
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const [, , audio, outDir, template = '5', title] = process.argv;
  const ch = decode(audio);
  const name = title || path.basename(audio).replace(/\.[^.]+$/, '');
  const t0 = Date.now();
  const res = analyze(ch, 44100, { title: name, template: +template, audioPath: process.env.MR_AUDIO_PATH || 'song.wav' });
  const ms = Date.now() - t0;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'level.json'), JSON.stringify(res.level));
  fs.writeFileSync(path.join(outDir, 'level_midi.json'), JSON.stringify(res.midi));
  fs.writeFileSync(path.join(outDir, 'level_rms.json'), JSON.stringify(res.rms));
  fs.writeFileSync(path.join(outDir, 'song.wav'), encodeWav(ch, 44100));
  const { tempo, ...rep } = res.report;
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ ...rep, tempo: { ...tempo, curve: undefined } }, null, 1));
  console.log(JSON.stringify({ ms, bpm: rep.bpm, fba: rep.fba, bars: rep.bars, dur: rep.dur, key: rep.key, phrasePhase: rep.phrasePhase,
    downbeat: rep.downbeat, tempoStrength: tempo.strength, peakBpm: tempo.peakBpm, drums: rep.drums, notes: rep.notes, chords: rep.chords,
    sections: rep.sections, counts: rep.counts, timing: rep.timing }));
}
