"use strict";
// Each track's EQ. `track.eq` is {by, bands}: "auto" works itself out from the notes, "you" stays as you set it, "off" does nothing.
// A band is [kind, Hz, dB, width in octaves]; "low" removes everything under Hz, "high" lifts or lowers everything over it, "bell" one area.
const Eq = (() => {
  const N = 4096, DELAY = N / 2;  // samples; every track passes through, so they stay together
  const near = (v, list) => list.reduce((a, b) => Math.abs(Math.log(b / v)) < Math.abs(Math.log(a / v)) ? b : a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hz = p => 440 * 2 ** ((p - 69) / 12);

  // What part each track plays: `track.role` if you said so, otherwise a guess from its notes and its instrument.
  function parts(tracks, inst = () => null) {
    const out = new Map();
    for (const t of tracks) if (t.kind === "notes") {
      let total = 0, sum = 0, under = 0, low = 127; const starts = new Set(); let count = 0;
      for (const r of t.regions) for (const [b, l, p] of r.notes) { total += l; sum += l * p; if (p < 60) under += l; low = Math.min(low, p); count++; starts.add(r.id + Math.round((r.start + b) * 8)); }
      const i = t.plugin ? null : inst(t.instrument);
      if (total) out.set(t.id, {middle: sum / total, under: under / total, low, thick: count / starts.size, group: i?.group, held: i?.held, id: t.plugin ? null : t.instrument, role: t.role || null, chords: t.regions.some(r => r.chords)});
    }
    const free = [...out.values()].filter(p => !p.role);
    for (const p of free) if (p.chords) p.role = "chords"; else if (out.size > 1 && (/^bass/.test(p.id) || p.middle < 46)) p.role = "bass";
    if (![...out.values()].some(p => p.role === "lead")) { const best = free.filter(p => !p.role).sort((a, b) => (a.thick > 2.2) - (b.thick > 2.2) || b.middle - a.middle)[0]; if (best) best.role = "lead"; }
    for (const p of free) p.role ||= p.thick > 2.2 ? "chords" : "support";
    return out;
  }
  const DARK = ["felt", "distant", "worn"];  // already soft on top

  // What an engineer would do to make soft parts sit together: by the part a track plays, then by its instrument.
  function auto(tracks, inst) {
    const all = parts(tracks, inst), lead = [...all].find(([, p]) => p.role === "lead");
    for (const t of tracks) {
      if (typeof t.eq !== "object" || !t.eq) t.eq = {by: t.eq === false ? "off" : "auto", bands: []};
      if (t.eq.by !== "auto") continue;
      const p = all.get(t.id), bands = t.eq.bands = [], bell = (at, db, wide) => bands.push(["bell", at, db, wide]);
      if (t.kind === "ambience") { bands.push(["low", 120, 0, 0]); if (all.size) bell(700, -3, 1.4); continue; }
      if (!p) continue;
      // The low cut sits just under the lowest note, so only rumble goes. 300 Hz is where low notes pile up into mud.
      bands.push(["low", clamp(Math.round(hz(p.low) * .07) * 10, 30, p.role === "bass" ? 40 : 250), 0, 0]);
      if (p.role !== "bass" && p.group !== "Bells and mallets") bell(300, -(1 + Math.round(p.under * 4) / 2) * (p.role === "lead" ? .5 : 1), .9);
      if (p.group === "Pads" || p.group === "Organ") bell(420, -1.5, .7);
      if (lead && lead[0] !== t.id && p.role !== "bass") {  // room for the melody
        const at = near(hz(lead[1].middle), [350, 500, 700, 1000, 1400]), less = p.role === "chords" ? -3 : -2, mud = bands.find(b => b[1] === 300);
        if (at === 350 && mud) mud[2] = Math.max(-4, mud[2] + less / 2); else bell(at, less, .8);  // one dip there is enough
      }
      if (p.group === "Voices and winds") bell(900, -1.5, .5);
      if (p.group === "Bells and mallets") bell(3500, -2, .7);
      if (p.group === "Strings" && p.held && p.role !== "bass") bell(2800, p.role === "lead" ? -1 : -2, .7);
      else if (p.role === "lead" && p.group !== "Bells and mallets") bell(2200, 1.5, .8);
      if (p.role === "bass") bands.push(["high", 2500, -5, 0]);
      else if (!DARK.includes(p.id)) bands.push(["high", 6500, {lead: -1.5, support: -3, chords: -4}[p.role], 0]);
    }
  }
  const active = t => !t?.eq || t.eq.by === "off" ? [] : t.eq.bands || [];
  function db(bands, f) {
    let v = 0;
    for (const [kind, at, gain, wide] of bands) {
      const r = Math.max(f, 1) / at;
      v += kind === "low" ? 20 * Math.log10(r * r / Math.sqrt(1 + r ** 4)) : kind === "high" ? gain / (1 + r ** -2) : gain * Math.exp(-((Math.log2(r) / wide) ** 2));
    }
    return v;
  }
  const peak = bands => { let top = 0; for (let f = 25; f < 18000; f *= 1.12) top = Math.max(top, db(bands, f)); return 10 ** (top / 20); };

  // The curve as a short sound to filter with: no shift in timing between low and high.
  function impulse(bands, rate) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k <= N / 2; k++) { const g = bands.length ? 10 ** (db(bands, k * rate / N) / 20) : 1; re[k] = g; if (k && k < N / 2) re[N - k] = g; }
    for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
    for (let size = 2; size <= N; size *= 2) for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(2 * Math.PI * k / size), s = Math.sin(2 * Math.PI * k / size);
      for (let i = k; i < N; i += size) { const j = i + size / 2, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; }
    }
    return Float32Array.from({length: N}, (_, i) => re[(i + N / 2) % N] / N * (.5 - .5 * Math.cos(2 * Math.PI * i / N)));
  }
  return {auto, parts, active, db, peak, impulse, DELAY};
})();
if (typeof module !== "undefined") module.exports = Eq;
