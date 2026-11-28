import { analyzeDrums } from './vendor/hear-score/drums.js';
import { SAMPLE_RATE } from './vendor/hear-score/audio.js';
import { planCustomRecord } from './custom-record-planner.js?v=2';
import { analyzeBands } from './custom-record-bands.js';

self.onmessage = ({ data: { samples, duration } }) => {
  try {
    const result = analyzeDrums(samples, 2, fraction => {
      self.postMessage({ type: 'progress', fraction });
    });
    const plan = planCustomRecord(result.hits, samples, duration, SAMPLE_RATE);
    const bands = analyzeBands(samples, SAMPLE_RATE, duration);
    self.postMessage({ type: 'done', ...plan, bands });
  } catch {
    self.postMessage({ type: 'error' });
  }
};