// The approved two-note preview uses this envelope at 48 kHz.
export function createRequestChime(context: BaseAudioContext): AudioBuffer {
  const rate = 48_000;
  const buffer = context.createBuffer(1, Math.round(0.355 * rate), rate);
  const samples = buffer.getChannelData(0);
  let peak = 0;
  for (const [start, duration, frequency] of [[0, 0.135, 587.33], [0.160, 0.195, 783.99]]) {
    const offset = Math.round(start * rate);
    for (let i = 0; i < Math.round(duration * rate); i++) {
      const t = i / rate;
      const attack = 1 - Math.exp(-t / 0.004);
      const release = Math.min(1, (duration - t) / 0.025) ** 2;
      const value = Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t / 0.090) * attack * release;
      samples[offset + i] = value;
      peak = Math.max(peak, Math.abs(value));
    }
  }
  for (let i = 0; i < samples.length; i++) samples[i] *= 0.08 / peak;
  return buffer;
}
