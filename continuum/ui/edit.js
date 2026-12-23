"use strict";
// Everything that changes notes and regions without touching the page, so it can be tested on its own.
// A note is [beat, length, pitch, loudness 0..1], counted from the start of its region. Loudness times 127 is the MIDI velocity.
// A region shows the notes from 0 to its length. Notes outside that stay in the song, hidden, so trimming never loses any.
const Edit = (() => {
  const EPS = 1e-6, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), tidy = v => Math.round(v * 1e5) / 1e5;
  const SCALES = {
    dreamy: [0, 2, 4, 6, 7, 9, 11], warm: [0, 2, 4, 5, 7, 9, 11], lonely: [0, 2, 3, 5, 7, 8, 10], uneasy: [0, 1, 3, 5, 7, 8, 10],
    harmonic: [0, 2, 3, 5, 7, 8, 11], melodic: [0, 2, 3, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], locrian: [0, 1, 3, 5, 6, 8, 10],
    major5: [0, 2, 4, 7, 9], minor5: [0, 3, 5, 7, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  };
  // How far each scale's home lies above the major key that is written the same way, to know whether it is spelled with flats.
  const PARENT = {warm: 0, major5: 0, dreamy: 7, mixolydian: 5, lonely: 3, minor5: 3, harmonic: 3, melodic: 3, uneasy: 8, dorian: 10, locrian: 1, chromatic: 0};
  const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"], FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const spelling = (key, scale) => [1, 3, 5, 8, 10].includes((key + PARENT[scale]) % 12) ? FLAT : SHARP;

  const seen = r => r.notes.filter(n => n[0] > -EPS && n[0] < r.length - EPS);  // the notes a region really plays
  const speed = v => clamp(Math.round(v * 127), 1, 127), loud = v => clamp(Math.round(v), 1, 127) / 127;
  function random(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ---- to the scale

  // In a seven note scale a note goes to the same step, so a third stays a third: F in D minor becomes F# in D major.
  // Other scales take the nearest of their notes; halfway between two, the lower one.
  const STEP = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
  function toScale(p, key, scale) {
    const up = (p - key + 120) % 12, steps = SCALES[scale];
    if (steps.includes(up)) return p;
    if (steps.length === 7) return p + steps[STEP[up]] - up;
    for (const d of [0, -1, 1, -2, 2, -3, 3]) if (steps.includes((up + d + 12) % 12)) return p + d;
    return p;
  }

  // ---- notes. All of these change the notes they are given and leave everything else alone.

  function quantize(notes, grid, {strength = 1, lengths = false} = {}) {
    for (const n of notes) {
      n[0] = tidy(Math.max(0, n[0] + (Math.round(n[0] / grid) * grid - n[0]) * strength));
      if (lengths) n[1] = tidy(Math.max(1 / 96, n[1] + (Math.max(grid, Math.round(n[1] / grid) * grid) - n[1]) * strength));
    }
  }
  // Nobody plays like a machine: up to `amount` of a 32nd note early or late, and a little softer or louder.
  function humanise(notes, amount, seed) {
    const rnd = random(seed);
    for (const n of notes) { n[0] = tidy(Math.max(0, n[0] + (rnd() + rnd() - 1) * .125 * amount)); n[3] = loud(speed(n[3]) + (rnd() + rnd() - 1) * 24 * amount); }
  }
  const span = notes => [Math.min(...notes.map(n => n[0])), Math.max(...notes.map(n => n[0] + n[1]))];
  function reverse(notes) { if (!notes.length) return; const [a, z] = span(notes); for (const n of notes) n[0] = tidy(a + z - n[0] - n[1]); }  // the last note's end becomes the start
  function invert(notes, axis) {  // up becomes down, mirrored around one pitch: the first note's, unless told otherwise
    if (!notes.length) return true;
    axis ??= [...notes].sort((a, b) => a[0] - b[0] || b[2] - a[2])[0][2];
    if (notes.some(n => 2 * axis - n[2] < 0 || 2 * axis - n[2] > 127)) return false;
    for (const n of notes) n[2] = 2 * axis - n[2];
    return true;
  }
  function stretch(notes, by) { if (!notes.length) return; const [a] = span(notes); for (const n of notes) { n[0] = tidy(a + (n[0] - a) * by); n[1] = tidy(Math.max(1 / 96, n[1] * by)); } }
  function legato(notes, end) {  // every note is held until the next one begins
    const starts = [...new Set(notes.map(n => n[0]))].sort((a, b) => a - b);
    for (const n of notes) { const next = starts.find(s => s > n[0] + .02) ?? end; if (next > n[0] + EPS) n[1] = tidy(next - n[0]); }
  }
  function doubles(notes) {  // the notes that only repeat another one: same pitch, same start. The longest stays.
    const best = new Map(), extra = new Set();
    for (const n of notes) { const k = n[2] + "/" + Math.round(n[0] * 48), o = best.get(k); if (!o) best.set(k, n); else if (n[1] > o[1]) { extra.add(o); best.set(k, n); } else extra.add(n); }
    return extra;
  }
  function transpose(notes, by) {  // all or nothing, so a chord never loses its shape
    if (notes.some(n => n[2] + by < 0 || n[2] + by > 127)) return false;
    for (const n of notes) n[2] += by;
    return true;
  }
  function ramp(notes, from, to) {  // from one velocity to another along the time they span
    if (!notes.length) return; const a = Math.min(...notes.map(n => n[0])), z = Math.max(...notes.map(n => n[0]));
    for (const n of notes) n[3] = loud(from + (to - from) * (z > a ? (n[0] - a) / (z - a) : 0));
  }

  // ---- regions

  // One region becomes two. A note that crosses the cut stays with the left part and sounds until the cut; joining brings back all of it.
  function split(r, cut, id) {
    const at = cut - r.start; if (at <= .01 || at >= r.length - .01 || r.span > r.length + EPS) return null;
    const right = {...r, id, start: cut, length: tidy(r.length - at), span: tidy(r.length - at), notes: r.notes.filter(n => n[0] >= at - EPS).map(n => [tidy(n[0] - at), ...n.slice(1)])};
    if (r.pedal) { right.pedal = r.pedal.filter(p => p[1] > at).map(p => p.map(v => tidy(v - at))); r.pedal = r.pedal.filter(p => p[0] < at); }
    r.notes = r.notes.filter(n => n[0] < at - EPS); r.length = r.span = tidy(at);
    return right;
  }
  function flat(r) {  // a repeating region with its repeats written out
    if (r.span <= r.length + EPS) return r;
    const notes = [], pedal = [];
    for (let at = 0; at < r.span - EPS; at += r.length) {
      for (const n of seen(r)) if (at + n[0] < r.span - EPS) notes.push([tidy(at + Math.max(0, n[0])), tidy(Math.min(n[1], r.length - n[0], r.span - at - n[0])), n[2], n[3]]);
      for (const p of r.pedal || []) if (at + p[0] < r.span) pedal.push(p.map(v => tidy(Math.min(at + v, r.span))));
    }
    return {...r, length: r.span, notes, ...(r.pedal ? {pedal} : {})};
  }
  function join(list) {  // several regions become one, from the first start to the last end
    const all = [...list].sort((a, b) => a.start - b.start).map(flat), first = all[0], out = {...first, notes: []}, pedal = [];
    const end = Math.max(...all.map(r => r.start + r.length));
    for (const r of all) { const by = r.start - first.start; for (const n of seen(r)) out.notes.push([tidy(n[0] + by), n[1], n[2], n[3]]); for (const p of r.pedal || []) pedal.push(p.map(v => tidy(v + by))); }
    out.length = out.span = tidy(end - first.start); if (pedal.length) out.pedal = pedal;
    delete out.chords; delete out.fills; delete out.style;
    return out;
  }
  // Moves the front edge. The notes stay where they were in the song.
  function trimStart(r, was, to) {
    const by = clamp(to - was.start, -was.start, was.length - .125);
    r.start = tidy(was.start + by); r.length = tidy(was.length - by); r.span = tidy(was.span - by);
    r.notes = was.notes.map(n => [tidy(n[0] - by), ...n.slice(1)]); if (was.pedal) r.pedal = was.pedal.map(p => p.map(v => tidy(v - by)));
  }

  return {SCALES, SHARP, FLAT, spelling, seen, speed, loud, random, toScale, quantize, humanise, reverse, invert, stretch, legato, doubles, transpose, ramp, split, join, flat, trimStart, span};
})();
if (typeof module !== "undefined") module.exports = Edit;
