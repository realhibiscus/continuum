"use strict";
// Auto chord. Listens to the melody, names a chord for each stretch of time and writes soft notes for it.
//
// A region can carry `chords`, which sit end to end from its start:
//   {start, length, root, type, bass, by, wrote, from}
// `by` says who decides:  "auto"   Continuum picks the chord and writes the notes
//                         "name"   you picked the chord, Continuum writes the notes
//                         "notes"  you changed the notes, so Continuum leaves them alone
const Chords = (() => {
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const TYPES = {
    maj: ["", [0, 4, 7]], maj7: ["maj7", [0, 4, 7, 11]], add9: ["add9", [0, 2, 4, 7]], maj9: ["maj9", [0, 2, 4, 7, 11]], six: ["6", [0, 4, 7, 9]], dom: ["7", [0, 4, 7, 10]],
    min: ["m", [0, 3, 7]], m7: ["m7", [0, 3, 7, 10]], madd9: ["m(add9)", [0, 2, 3, 7]], m9: ["m9", [0, 2, 3, 7, 10]], m6: ["m6", [0, 3, 7, 9]],
    sus2: ["sus2", [0, 2, 7]], sus4: ["sus4", [0, 5, 7]], five: ["(no3)", [0, 7]], dim: ["dim", [0, 3, 6]], none: ["No chord", []],
  };
  const EPS = 1e-6, mod = v => ((v % 12) + 12) % 12, end = c => c.start + c.length;
  const minor = type => ["min", "m7", "madd9", "m9", "m6", "dim"].includes(type);
  const label = c => c.type === "none" ? "–" : NAMES[c.root] + TYPES[c.type][0] + (c.bass != null && c.bass !== c.root ? "/" + NAMES[c.bass] : "");

  // ---- which chord

  // How well each step above the root sits on a major or a minor chord.
  const FIT = [
    [1, -1, .35, -.8, 1, -.5, -.5, .9, -.7, .15, .1, .35],
    [1, -1, .35, 1, -1, .1, -.6, .9, -.5, 0, .35, -.4],
  ];
  // How natural it is for the root to move this far up. Falling fifths lead; semitones and tritones jolt.
  const MOVE = [-.35, -.35, .12, .2, .2, .3, -.6, .25, .2, .2, .12, -.35];

  // What sounds in each slot: the weight of all twelve notes, and the lowest and highest.
  function listen(slots, notes) {
    const heard = slots.map(() => ({w: Array(12).fill(0), low: 127, under: 127, total: 0}));
    for (const [b, l, p, v] of notes) slots.forEach((s, i) => {
      const over = Math.min(b + l, end(s)) - Math.max(b, s.start);
      if (over <= .02) return;
      const first = Math.abs(b - s.start) < .05 ? 1.35 : 1, x = over * (.5 + v) * first, h = heard[i];
      h.w[mod(p)] += x; h.total += x; h.low = Math.min(h.low, p);
    });
    return heard;
  }
  // Which notes belong around here. A song can change key halfway, so this looks a few chords either side.
  function surroundings(heard, i, scale) {
    const h = Array(12).fill(0);
    heard.forEach((x, j) => { const k = Math.exp(-(((j - i) / 3) ** 2)); if (k > .01) x.w.forEach((w, p) => h[p] += w * k); });
    const top = Math.max(...h, EPS), some = h.some(w => w > EPS);
    // The song's key only fills in what the melody leaves open. If it plays F here, F# is out, whatever the key says.
    return h.map((w, p) => {
      if (!some) return scale.has(p) ? 1 : 0;
      if (heard[i].w[p] > EPS) return 1;
      const rival = Math.max(h[mod(p + 1)], h[mod(p - 1)]) > w * 1.5 + top * .02;
      return Math.max(Math.min(1, w / top * 2.5), scale.has(p) ? (rival ? .15 : .5) : 0);
    });
  }
  function local(slots, heard, i, scale) {
    const h = heard[i], near = surroundings(heard, i, scale), sure = Math.min(1, h.total / (slots[i].length * .5));
    const out = [];
    for (let root = 0; root < 12; root++) for (const m of [0, 1]) {
      let s = 0;
      if (h.total > EPS) for (let p = 0; p < 12; p++) s += h.w[p] / h.total * FIT[m][mod(p - root)];
      s *= 3 * sure;
      for (const t of [0, m ? 3 : 4, 7]) s += (near[mod(root + t)] - 1) * 1.1;
      if (h.low < 52) s += mod(h.low) === root ? .7 : mod(h.low - root) === (m ? 3 : 4) || mod(h.low - root) === 7 ? .1 : -.3;
      out.push(s);
    }
    return {out, near};
  }
  const move = (a, b) => MOVE[mod((b >> 1) - (a >> 1))] + (a !== b && a >> 1 === b >> 1 ? -.1 : 0);
  const quality = c => c.type === "none" ? null : c.root * 2 + (minor(c.type) ? 1 : 0);

  // A gentle extra note, if it belongs here and does not rub against the melody.
  function colour(state, h, near) {
    const root = state >> 1, m = state & 1;
    const clash = p => [1, 11].some(d => h.total > EPS && h.w[mod(p + d)] / h.total > .18);
    const free = (d, need) => near[mod(root + d)] >= need && !clash(root + d);
    if (m) return free(10, .45) ? "m7" : free(2, .45) ? "madd9" : "min";
    return free(11, .45) ? "maj7" : free(2, .45) ? "add9" : "maj";
  }

  // Names every "auto" chord, taking the ones you decided as given.
  function harmonise(chords, notes, key, steps) {
    const scale = new Set(steps.map(d => mod(key + d))), heard = listen(chords, notes);
    const looks = chords.map((_, i) => local(chords, heard, i, scale)), n = chords.length;
    const best = [], back = [];
    for (let i = 0; i < n; i++) {
      const c = chords[i], fixed = c.by !== "auto", q = fixed ? quality(c) : null;
      best.push([]); back.push([]);
      for (let s = 0; s < 24; s++) {
        let here = fixed ? (q === null || q === s ? 0 : -1e6) : looks[i].out[s];
        if (!fixed && c.root != null && quality(c) === s) here += .3;  // do not change your mind over nothing
        if (!fixed && (i === 0 || i === n - 1) && s >> 1 === key) here += .35;  // home at both ends
        let top = 0, from = 0;
        if (i) { top = -Infinity; for (let r = 0; r < 24; r++) { const v = best[i - 1][r] + move(r, s); if (v > top) { top = v; from = r; } } }
        best[i].push(here + top); back[i].push(from);
      }
    }
    let s = n ? best[n - 1].indexOf(Math.max(...best[n - 1])) : 0;
    for (let i = n - 1; i >= 0; s = back[i][s], i--) if (chords[i].by === "auto") Object.assign(chords[i], {root: s >> 1, type: colour(s, heard[i], looks[i].near), bass: null});
  }
  // Well-worn paths through a key, as steps of its scale. "b7" and "4m" are borrowed from the other mode.
  const PATHS = {
    "I – V – vi – IV": [0, 4, 5, 3], "vi – IV – I – V": [5, 3, 0, 4], "I – vi – IV – V": [0, 5, 3, 4], "I – IV": [0, 3], "ii – V – I": [1, 4, 0, 0], "I – iii – IV – iv": [0, 2, 3, "4m"],
    "I – bVII – IV": [0, "b7", 3, 0], "i – VI – III – VII": [0, 5, 2, 6], "i – iv": [0, 3], "I – II": [0, 1],
  };
  function path(name, key, steps) {
    const seven = steps.length === 7 ? steps : steps.includes(4) || steps.length === 12 ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
    return PATHS[name].map(s => {
      if (s === "4m") return {root: mod(key + 5), type: "min", bass: null};
      if (s === "b7") return {root: mod(key + 10), type: "maj", bass: null};
      const up = k => seven[(s + k) % 7] + (s + k > 6 ? 12 : 0) - seven[s], third = up(2), fifth = up(4);
      return {root: mod(key + seven[s]), type: third === 3 ? fifth === 6 ? "dim" : "min" : "maj", bass: null};
    });
  }
  // Every chord a semitone or more higher. Chords that follow the melody will find their own way.
  function transpose(r, by) { for (const c of r.chords) { if (c.by !== "auto" && c.root != null) c.root = mod(c.root + by); if (c.bass != null) c.bass = mod(c.bass + by); loose(c); } }
  // Other chords that would work here, best first.
  function suggest(chords, i, notes, key, steps) {
    const scale = new Set(steps.map(d => mod(key + d))), heard = listen(chords, notes), {out, near} = local(chords, heard, i, scale);
    const [a, z] = [chords[i - 1], chords[i + 1]].map(c => c ? quality(c) : null);
    return out.map((v, s) => [v + (a == null ? 0 : move(a, s)) + (z == null ? 0 : move(s, z)), s])
      .filter(([, s]) => [0, s & 1 ? 3 : 4, 7].every(t => near[mod((s >> 1) + t)] >= .3)).sort((x, y) => y[0] - x[0])  // only from notes that belong here
      .map(([, s]) => ({root: s >> 1, type: colour(s, heard[i], near), bass: null})).slice(0, 6);
  }
  // The name of a chord somebody played.
  function recognise(notes) {
    if (!notes.length) return {root: 0, type: "none", bass: null};
    const pcs = new Set(notes.map(n => mod(n[2]))), bass = mod(Math.min(...notes.map(n => n[2])));
    let top = {score: -Infinity};
    for (let root = 0; root < 12; root++) for (const [type, [, tones]] of Object.entries(TYPES)) {
      if (type === "none") continue;
      const want = new Set(tones.map(t => mod(root + t)));
      let score = (root === bass ? .6 : 0) - tones.length * .05;
      for (const p of want) if (!pcs.has(p)) score -= p === mod(root + 7) ? .45 : 1.1;
      for (const p of pcs) if (!want.has(p)) score -= 1.1;
      if (score > top.score + EPS) top = {score, root, type};
    }
    return {root: top.root, type: top.type, bass: top.root === bass ? null : bass};
  }

  // ---- which notes

  // One low root, and three soft notes above it that move as little as they can from the last chord.
  function voices(c, last, roof) {
    const tones = TYPES[c.type][1], low = 36 + mod(c.bass ?? c.root);
    let upper = tones.length > 3 ? tones.filter(t => t && !(tones.length > 4 && t === 7)) : tones.length === 3 ? tones : [0, 7];
    let top = Math.min(72, Math.max(64, roof)), best = {cost: Infinity};
    const put = (k, held) => {
      if (k === upper.length) {
        const v = [...held].sort((a, b) => a - b);
        let cost = Math.abs(v.reduce((a, b) => a + b, 0) / v.length - 60) * .35;
        for (let i = 1; i < v.length; i++) { const gap = v[i] - v[i - 1]; cost += gap < 1 ? 50 : gap === 1 ? 7 : gap > 9 ? 4 : 0; }
        if (v.length > 1 && v[0] < 55 && v[1] - v[0] < 4) cost += 5;  // close notes turn to mud down there
        if (last) v.forEach((p, i) => cost += Math.abs(p - (last[i] ?? last.at(-1))));
        if (cost < best.cost) best = {cost, v};
        return;
      }
      for (let p = 52; p <= top; p++) if (mod(p) === mod(c.root + upper[k])) put(k + 1, [...held, p]);
    };
    put(0, []);
    return {low, upper: best.v || upper.map(t => 60 + mod(c.root + t))};
  }
  const round = v => Math.round(v * 1e4) / 1e4;
  function write(c, last, roof, style, pulse) {
    if (c.type === "none") return {notes: [], upper: last};
    const {low, upper} = voices(c, last, roof), out = [], put = (b, p, v, l = c.length - b) => b < c.length - .05 && out.push([round(c.start + b), round(Math.min(l, c.length - b)), p, v]);
    put(0, low, .42);
    if (style === "broken") {
      const up = upper, order = [up[0], up[1], up.at(-1), up[1]];
      for (let i = 1; i * .5 < c.length - .05; i++) { const p = i % 8 === 0 ? low + 12 : order[(i - 1) % 4]; put(i * .5, p, i * .5 % pulse < .01 ? .36 : .3, Math.max(.5, Math.min(1.5, c.length - i * .5))); }
    } else {
      const at = style === "answer" ? Math.min(pulse, c.length / 2) : 0;
      upper.forEach((p, i) => put(at, p, i === upper.length - 1 ? .38 : .33));
    }
    return {notes: out, upper};
  }

  // ---- keeping a region up to date

  const mark = notes => notes.map(n => n.map(v => +v.toFixed(3)).join(",")).sort().join(" ");
  const own = (r, c) => r.notes.filter(n => n[0] >= c.start - .02 && n[0] < end(c) - .02);

  // Runs after every change. If the notes under a chord are not the ones written for it, somebody changed them: hands off.
  function update(r, {melody, key, steps, bar, pulse}) {
    const kept = new Map();
    for (const c of r.chords) {
      const notes = own(r, c);
      if (c.by !== "notes" && c.wrote != null && mark(notes) !== c.wrote) { c.by = "notes"; c.wrote = c.from = null; }
      if (c.by === "notes") { kept.set(c, notes); Object.assign(c, recognise(notes)); }
    }
    for (let at = r.chords.length ? end(r.chords.at(-1)) : 0; at < r.length - .05;) {  // the region got longer
      const length = Math.min(bar - (at % bar < EPS || bar - at % bar < EPS ? 0 : at % bar), r.length - at);
      r.chords.push({...fresh(), start: round(at), length: round(length)}); at += length;
    }
    r.chords = r.chords.filter(c => c.start < r.length - .05);  // or shorter
    const tail = r.chords.at(-1); if (tail && end(tail) > r.length + EPS) { tail.length = round(r.length - tail.start); loose(tail); }
    harmonise(r.chords, melody, key, steps);
    const all = []; let last = null;
    for (const c of r.chords) {
      if (kept.has(c)) { const up = kept.get(c).map(n => n[2]).sort((a, b) => a - b).slice(1); if (up.length > 1) last = up; all.push(...kept.get(c)); continue; }
      const from = [c.start, c.length, c.root, c.type, c.bass ?? "", r.style || "held", pulse].join();
      const old = c.from === from ? own(r, c) : null;
      if (old) { all.push(...old); const up = [...new Set(old.map(n => n[2]))].sort((a, b) => a - b).slice(1); if (up.length > 1) last = up.slice(0, 3); continue; }
      const under = Math.min(127, ...melody.filter(n => n[0] < end(c) && n[0] + n[1] > c.start && n[2] > 55).map(n => n[2]));
      const made = write(c, last, under - 1, r.style || "held", pulse);
      c.from = from; c.wrote = mark(made.notes); last = made.upper; all.push(...made.notes);
    }
    r.notes = all.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  }

  // Moves the line between chord i and the next one; what it passes over gives way. `was` is the region before the drag.
  function resize(r, was, i, to, least) {
    r.chords = structuredClone(was.chords); r.notes = structuredClone(was.notes); r.length = was.length; r.span = was.span;
    const c = r.chords[i], old = end(c), lastOne = i === r.chords.length - 1;
    to = round(Math.max(c.start + least, lastOne ? to : Math.min(to, end(r.chords.at(-1)))));
    const kept = new Map(r.chords.map(x => [x, own(r, x)]));
    c.length = round(to - c.start);
    if (lastOne) { r.length = to; if (r.span < to || was.span === was.length) r.span = to; }
    else {
      r.chords = r.chords.filter((x, j) => j <= i || end(x) > to + least / 4);
      const next = r.chords[i + 1];
      if (next) { const stop = end(next); next.start = to; next.length = round(stop - to); }
      else { c.length = round(end(was.chords.at(-1)) - c.start); to = end(c); }
    }
    const notes = [];
    for (const x of r.chords) {
      const start = x.start, stop = end(x);
      if (x.by !== "notes") { x.wrote = x.from = null; continue; }
      for (const n of kept.get(x)) {  // your own notes are stretched or trimmed, never replaced
        if (n[0] < start - EPS || n[0] >= stop - .03) continue;
        const reaches = x === c && Math.abs(n[0] + n[1] - old) < .06;
        notes.push([n[0], round(reaches || n[0] + n[1] > stop ? stop - n[0] : n[1]), n[2], n[3]]);
      }
    }
    r.notes = notes;
  }
  function cut(r, i) {  // one chord becomes two
    const c = r.chords[i], half = round(c.length / 2), b = {...structuredClone(c), start: round(c.start + half), length: round(c.length - half), wrote: null, from: null};
    if (c.by === "notes") for (const n of own(r, c)) if (n[0] < b.start - .02 && n[0] + n[1] > b.start) n[1] = round(b.start - n[0]);
    c.length = half; c.wrote = c.from = null; r.chords.splice(i + 1, 0, b);
    return b;
  }
  const loose = c => { if (c.by !== "notes") c.wrote = c.from = null; };
  function later(r, by, bar) {  // the region grew at the front
    for (const c of r.chords) { c.start = round(c.start + by); loose(c); }
    for (let at = by; at > EPS; at -= bar) r.chords.unshift({...fresh(), start: round(Math.max(0, at - bar)), length: round(Math.min(bar, at))});
  }
  function divide(r, right, at) {  // the region is cut in two; its notes have already been shared out
    right.chords = [];
    r.chords = r.chords.filter(c => {
      if (end(c) > at + EPS) { const s = Math.max(c.start, at), b = {...structuredClone(c), start: round(s - at), length: round(end(c) - s)}; loose(b); right.chords.push(b); }
      if (c.start >= at - EPS) return false;
      if (end(c) > at) { c.length = round(at - c.start); loose(c); }
      return true;
    });
    right.style = r.style;
  }
  function join(r, i) {  // the next chord gives its time to this one
    const c = r.chords[i], next = r.chords[i + 1], was = structuredClone(r);
    if (next) resize(r, was, i, end(next), .1);
  }
  // Gives plain notes chord names again, a bar at a time. The notes stay as they are; an empty bar stays empty.
  function read(r, bar) {
    r.chords = [];
    for (let at = 0; at < r.length - .05; at += bar) {
      const c = {...fresh(), start: round(at), length: round(Math.min(bar, r.length - at))}, notes = own(r, c);
      r.chords.push(notes.length ? {...c, by: "notes", ...recognise(notes)} : {...c, by: "name", root: 0, type: "none"});
    }
  }
  // Brings back an auto chord region that lost its names. Bars that sound as auto would write them are automatic again,
  // empty ones too; bars you changed stay yours.
  function restore(r, ear) {
    const bars = [], auto = {...r, notes: [], chords: [], style: r.style = "held"};
    update(auto, ear);
    for (const a of auto.chords) {
      const c = {...fresh(), start: a.start, length: a.length}, notes = own(r, c);
      bars.push(!notes.length || mark(notes) === mark(own(auto, a)) ? c : {...c, by: "notes", ...recognise(notes)});
    }
    r.chords = bars; update(r, ear);
  }
  const fresh = () => ({start: 0, length: 0, root: null, type: "maj", bass: null, by: "auto", wrote: null, from: null});
  return {TYPES, NAMES, PATHS, path, transpose, name: harmonise, label, read, restore, update, suggest, recognise, resize, cut, join, later, divide, own, end, loose};
})();
if (typeof module !== "undefined") module.exports = Chords;
