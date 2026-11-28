// 16-bit PCM WAV from Float32 channels (the game plays exactly the samples the analysis heard).
export function encodeWav(channels, sampleRate) {
  const nch = channels.length, n = channels[0].length, bytes = n * nch * 2;
  const buf = new ArrayBuffer(44 + bytes), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nch * 2, true); v.setUint16(32, nch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);
  const out = new Int16Array(buf, 44, n * nch);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      out[i * nch + c] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
  }
  return new Uint8Array(buf);
}
