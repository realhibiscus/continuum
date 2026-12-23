"use strict";
// Where a beat falls in time. continuum/tempo.py does the same sums for the sound itself.
const Tempo = (() => {
  const PIECES = 48;
  function ease([x1, y1, x2, y2], x) {
    let low = 0, high = 1, t;
    for (let i = 0; i < 30; i++) { t = (low + high) / 2; if (3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3 < x) low = t; else high = t; }
    t = (low + high) / 2;
    return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3;
  }
  const points = song => song.tempo?.on ? song.tempo.points : [];
  let last = null;
  function map(song) {
    const key = JSON.stringify([song.bpm, points(song)]);
    if (last?.key === key) return last;
    const starts = [0], bpms = [song.bpm], seconds = [0]; let at = 0, bpm = song.bpm;
    const add = (b, v) => { const i = starts.length - 1; seconds.push(seconds[i] + (b - starts[i]) * 60 / bpms[i]); starts.push(b); bpms.push(v); };
    for (const p of points(song)) {
      if (p.ease) for (let i = 0; i < PIECES; i++) add(at + i * (p.at - at) / PIECES, bpm + (p.bpm - bpm) * ease(p.ease, (i + .5) / PIECES));
      ({at, bpm} = p); add(at, bpm);
    }
    const find = (list, v) => { let a = 0, z = list.length; while (z - a > 1) { const m = (a + z) >> 1; if (list[m] <= v) a = m; else z = m; } return a; };
    return last = {key,
      time: b => { const i = find(starts, b); return seconds[i] + (b - starts[i]) * 60 / bpms[i]; },
      beat: s => { const i = find(seconds, s); return starts[i] + (s - seconds[i]) * bpms[i] / 60; }};
  }
  function at(song, beat) {  // the tempo at one place
    let from = 0, bpm = song.bpm;
    for (const p of points(song)) {
      if (beat < p.at) return p.ease ? bpm + (p.bpm - bpm) * ease(p.ease, (beat - from) / (p.at - from)) : bpm;
      from = p.at; bpm = p.bpm;
    }
    return bpm;
  }
  function along(points, beat, usual = 1) {  // a track's curve at one place, the same as in continuum/effects.py
    let before = null;
    for (const p of points) {
      if (beat < p.at) return !before ? p.v : p.ease ? before.v + (p.v - before.v) * ease(p.ease, (beat - before.at) / (p.at - before.at)) : before.v;
      before = p;
    }
    return before ? before.v : usual;
  }
  return {map, at, ease, along};
})();
if (typeof module !== "undefined") module.exports = Tempo;
