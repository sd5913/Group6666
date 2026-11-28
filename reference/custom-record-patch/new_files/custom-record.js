import { SAMPLE_RATE } from './vendor/hear-score/audio.js';

export async function analyzeSong(file, signal, onStatus) {
  const format = file.name.match(/\.(mp3|wav)$/i)?.[1].toLowerCase();
  if (!format) throw new Error('Choose an MP3 or WAV file.');
  if (file.size === 0 || file.size > 50 * 1024 * 1024) {
    throw new Error('Choose a non-empty file up to 50 MB.');
  }
  const decoder = new AudioContext();
  let audio;
  try {
    audio = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('Could not decode this song. Try a different MP3 or WAV.');
  } finally {
    await decoder.close();
  }
  signal.throwIfAborted();
  if (audio.duration < 5) throw new Error('Choose a song at least 5 seconds long.');
  const duration = Math.min(60, audio.duration);
  const mix = new OfflineAudioContext(1, Math.ceil(duration * SAMPLE_RATE), SAMPLE_RATE);
  const player = mix.createBufferSource();
  player.buffer = audio;
  player.connect(mix.destination);
  player.start(0);
  const mono = await mix.startRendering();
  signal.throwIfAborted();
  onStatus('Planning musical obstacles…');
  const plan = await planSong(mono.getChannelData(0), duration, signal, onStatus);
  if (!plan.kicks.length && !plan.snares.length && !plan.glides.length && !plan.flips.length) {
    throw new Error('No clear musical cues found in this excerpt. Try a song with a stronger beat.');
  }
  return {
    file,
    format,
    title: file.name.replace(/\.(mp3|wav)$/i, ''),
    duration,
    ...plan,
  };
}

function planSong(samples, duration, signal, onStatus) {
  const worker = new Worker(new URL('./custom-record-worker.js?v=3', import.meta.url), { type: 'module' });
  let abort;
  const result = new Promise((resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        onStatus(`Planning musical obstacles… ${Math.min(99, Math.round(data.fraction * 100))}%`);
      } else if (data.type === 'done') {
        const { kicks, snares, glides, flips, bands, snareCandidates } = data;
        resolve({ kicks, snares, glides, flips, bands, snareCandidates });
      } else if (data.type === 'error') {
        reject(new Error('Could not analyze this song. Try a shorter excerpt.'));
      }
    };
    worker.onerror = () => reject(new Error('The song analyzer could not start.'));
    worker.postMessage({ samples, duration }, [samples.buffer]);
  });
  return result.finally(() => {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  });
}