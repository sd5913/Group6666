// Signal helpers for the analyzer: FFT, STFT, decimation, medians, percentiles. No dependencies; runs in a browser
// worker and in Node.

export function makeFFT(n) {
  const levels = Math.round(Math.log2(n));
  if (1 << levels !== n) throw new Error('fft size must be a power of two');
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) { let x = i, r = 0; for (let j = 0; j < levels; j++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
  return function fft(re, im) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cos[k] + im[l] * sin[k];
          const tim = im[l] * cos[k] - re[l] * sin[k];
          re[l] = re[j] - tre; im[l] = im[j] - tim;
          re[j] += tre; im[j] += tim;
        }
      }
    }
  };
}

// Periodic Hann window (as scipy's get_window('hann', n, fftbins=True), librosa's default).
export function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
  return w;
}

// Magnitude STFT, frames centred on k * hop (zero padded at the ends, like librosa's center=True). Only bins below
// maxBin are kept when given. Returns {mag: Float32Array(frames * bins), frames, bins}.
export function stft(x, nfft, hop, maxBin = nfft / 2 + 1) {
  const bins = Math.min(nfft / 2 + 1, maxBin);
  const frames = 1 + Math.floor(x.length / hop);
  const mag = new Float32Array(frames * bins);
  const win = hann(nfft), fft = makeFFT(nfft);
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  for (let k = 0; k < frames; k++) {
    const start = k * hop - nfft / 2;
    for (let i = 0; i < nfft; i++) {
      const j = start + i;
      re[i] = (j >= 0 && j < x.length ? x[j] : 0) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    const o = k * bins;
    for (let b = 0; b < bins; b++) mag[o + b] = Math.hypot(re[b], im[b]);
  }
  return { mag, frames, bins };
}

// Windowed-sinc low-pass FIR (Blackman), cutoff as a fraction of the sample rate.
function lowpass(taps, cutoff) {
  const h = new Float64Array(taps), m = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - m;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (taps - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

// Keep every `factor`-th sample after a linear-phase low-pass (no time shift: the filter is centred).
export function decimate(x, factor) {
  if (factor === 1) return Float32Array.from(x);
  const taps = 32 * factor + 1, h = lowpass(taps, 0.45 / factor), m = (taps - 1) / 2;
  const n = Math.floor(x.length / factor), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i * factor;
    let s = 0;
    const a = Math.max(0, c - m), b = Math.min(x.length - 1, c + m);
    for (let j = a; j <= b; j++) s += h[j - c + m] * x[j];
    y[i] = s;
  }
  return y;
}

// Any rate to `to`: low-pass then linear interpolation (only used when the input isn't 44100 or 22050).
export function resample(x, from, to) {
  if (from === to) return Float32Array.from(x);
  const pre = from > to ? decimateSmooth(x, from / to) : x;
  const n = Math.floor(x.length * to / from), y = new Float32Array(n), r = from / to;
  for (let i = 0; i < n; i++) {
    const p = i * r, j = Math.floor(p), f = p - j;
    y[i] = (pre[j] ?? 0) * (1 - f) + (pre[j + 1] ?? pre[j] ?? 0) * f;
  }
  return y;
}

function decimateSmooth(x, ratio) {
  const taps = Math.max(31, Math.round(16 * ratio) * 2 + 1), h = lowpass(taps, 0.45 / ratio), m = (taps - 1) / 2;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    const a = Math.max(0, i - m), b = Math.min(x.length - 1, i + m);
    for (let j = a; j <= b; j++) s += h[j - i + m] * x[j];
    y[i] = s;
  }
  return y;
}

// Median of the first n values of `buf` (insertion sort: n is small).
export function smallMedian(buf, n) {
  for (let i = 1; i < n; i++) {
    const v = buf[i];
    let j = i - 1;
    while (j >= 0 && buf[j] > v) { buf[j + 1] = buf[j]; j--; }
    buf[j + 1] = v;
  }
  return n % 2 ? buf[(n - 1) >> 1] : 0.5 * (buf[n / 2 - 1] + buf[n / 2]);
}

// Running median of a 1-D array over a centred window of `w` values (edges use what is there).
export function movingMedian(x, w) {
  const half = w >> 1, out = new Float32Array(x.length), buf = new Float64Array(w);
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - half), b = Math.min(x.length - 1, i + half);
    let n = 0;
    for (let j = a; j <= b; j++) buf[n++] = x[j];
    out[i] = smallMedian(buf, n);
  }
  return out;
}

export function movingMean(x, w) {
  const half = w >> 1, out = new Float32Array(x.length);
  const cs = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) cs[i + 1] = cs[i] + x[i];
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - half), b = Math.min(x.length, i + half + 1);
    out[i] = (cs[b] - cs[a]) / (b - a);
  }
  return out;
}

// numpy-style linear percentile (q in 0..100).
export function percentile(x, q) {
  const a = Float64Array.from(x).sort();
  if (a.length === 0) return 0;
  const p = (a.length - 1) * q / 100, i = Math.floor(p), f = p - i;
  return i + 1 < a.length ? a[i] * (1 - f) + a[i + 1] * f : a[i];
}

// Linear interpolation of y sampled at integer positions, at fractional position p.
export function interpAt(y, p) {
  if (p <= 0) return y[0];
  if (p >= y.length - 1) return y[y.length - 1];
  const i = Math.floor(p), f = p - i;
  return y[i] * (1 - f) + y[i + 1] * f;
}

// Local maxima of env above `thr(k)`, at least `gap` frames apart (the larger wins). Returns [{k, v, p}] with p the
// parabolic sub-frame position.
export function peaks(env, thr, gap) {
  const out = [];
  for (let k = 1; k < env.length - 1; k++) {
    const v = env[k];
    if (!(v > thr(k)) || v < env[k - 1] || v < env[k + 1]) continue;
    let ok = true;
    for (let j = Math.max(0, k - gap); j <= Math.min(env.length - 1, k + gap); j++) {
      if (env[j] > v || (env[j] === v && j < k)) { ok = false; break; }
    }
    if (!ok) continue;
    const a = env[k - 1], c = env[k + 1], d = a - 2 * v + c;
    const off = d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0;
    out.push({ k, v, p: k + off });
  }
  return out;
}
