import { fft } from './vendor/hear-score/drums.js';

const BAND_COUNT = 12;
const FRAME_RATE = 32;
const FFT_SIZE = 2048;
const RELEASE_SECONDS = 0.12;

// Match the built-in levels' logarithmic bands (50 Hz to 10 kHz) and chart cadence.
export function analyzeBands(samples, sampleRate, duration) {
  const edges = Array.from({ length: BAND_COUNT + 1 }, (_, band) =>
    Math.ceil(50 * 200 ** (band / BAND_COUNT) * FFT_SIZE / sampleRate));
  const window = Float32Array.from({ length: FFT_SIZE }, (_, i) =>
    0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT_SIZE));
  const real = new Float32Array(FFT_SIZE);
  const imag = new Float32Array(FFT_SIZE);
  const frames = Array.from({ length: Math.ceil(duration * FRAME_RATE) + 1 }, (_, frame) => {
    const start = Math.round(frame * sampleRate / FRAME_RATE) - FFT_SIZE / 2;
    for (let i = 0; i < FFT_SIZE; i++) real[i] = (samples[start + i] ?? 0) * window[i];
    imag.fill(0);
    fft(real, imag);
    return Array.from({ length: BAND_COUNT }, (_, band) => {
      let sum = 0;
      for (let bin = edges[band]; bin < edges[band + 1]; bin++)
        sum += Math.hypot(real[bin], imag[bin]);
      const mean = sum / (edges[band + 1] - edges[band]) / FFT_SIZE;
      return 20 * Math.log10(mean + 1e-8);
    });
  });

  const decay = Math.exp(-1 / (FRAME_RATE * RELEASE_SECONDS));
  for (let band = 0; band < BAND_COUNT; band++) {
    const sorted = frames.map(frame => frame[band]).sort((a, b) => a - b);
    const peak = sorted[Math.floor((sorted.length - 1) * 0.97)];
    // Keep quiet bands from flashing at full height from tiny changes in noise.
    const floor = Math.max(-75, Math.min(sorted[Math.floor((sorted.length - 1) * 0.1)], peak - 12));
    const range = Math.max(12, peak - floor);
    let previous = 0;
    for (const frame of frames) {
      const level = Math.min(1, Math.max(0, (frame[band] - floor) / range));
      previous = Math.max(level, previous * decay);
      frame[band] = Math.round(previous * 100) / 100;
    }
  }
  return frames;
}