// The finish of the whole song while you listen. continuum/effects.py does the same sums for an export.
class Finish extends AudioWorkletProcessor {
  constructor() { super(); this.set = {glue: 0, warmth: 0, width: 0, level: 0}; this.slow = 0; this.gain = 1; this.port.onmessage = e => { this.set = e.data; }; }
  process([input], [output]) {
    if (!input.length) return true;
    const L = input[0], R = input[1] || L, l = output[0], r = output[1], n = L.length, {glue, warmth, width} = this.set, level = this.set.level || 0;
    let sum = 0;
    for (let i = 0; i < n; i++) { const m = (L[i] + R[i]) / 2, s = (L[i] - R[i]) / 2 * (1 + width); l[i] = m + s; r[i] = m - s; sum += l[i] * l[i] + r[i] * r[i]; }
    const p = sum / n / 2, fs = globalThis.sampleRate;
    this.slow = p + (this.slow - p) * Math.exp(-n / fs / (p > this.slow ? .03 : .35));
    const over = Math.max(0, 10 * Math.log10(this.slow + 1e-12) + 30), to = 10 ** (-over * .5 * glue / 20), from = this.gain, up = 10 ** ((4 * glue + level) / 20), k = 1 + 2.5 * warmth, back = (1 + .25 * warmth) / k;
    for (let i = 0; i < n; i++) { const g = (from + (to - from) * i / n) * up; l[i] *= g; r[i] *= g; if (warmth) { l[i] = Math.tanh(l[i] * k) * back; r[i] = Math.tanh(r[i] * k) * back; } }
    if (level > 0) for (const c of [l, r]) for (let i = 0; i < n; i++) { const a = Math.abs(c[i]); if (a > .7) c[i] = Math.sign(c[i]) * (.7 + .19 * Math.tanh((a - .7) / .19)); }
    this.gain = to; return true;
  }
}
registerProcessor("finish", Finish);
