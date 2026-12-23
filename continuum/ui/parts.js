"use strict";
// Suggest a part. Listens to a passage, finds a chord for every bar and writes one kind of accompaniment from those chords.
// The same settings and the same seed always give the same notes. It never changes what it listened to.
const Parts = (() => {
  const E_ = typeof require !== "undefined" ? require("./edit.js") : Edit, C_ = typeof require !== "undefined" ? require("./chords.js") : Chords;
  const EPS = 1e-6, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mod = v => ((v % 12) + 12) % 12, tidy = v => Math.round(v * 1e4) / 1e4;
  // The instrument each kind starts with, and the pitches it feels at home in.
  const KINDS = {
    held: {name: "Held strings", text: "Long chords that move as little as they can", instrument: "slow", low: 48, high: 79},
    block: {name: "Block chords", text: "Whole chords on the beat", instrument: "soft", low: 48, high: 76},
    broken: {name: "Broken chords", text: "The chord one note at a time, up and down", instrument: "soft", low: 48, high: 84},
    low: {name: "Low foundation", text: "Roots deep down, for a cello or a bass", instrument: "cello", low: 28, high: 52},
    counter: {name: "Second melody", text: "Moves when your melody rests, and answers it", instrument: "cello", low: 50, high: 79},
    drone: {name: "Drone", text: "Home and its fifth, hardly moving", instrument: "slow", low: 36, high: 67},
    pulse: {name: "Soft pulse", text: "One quiet repeated note per chord", instrument: "soft", low: 55, high: 76},
  };

  function harmony({notes, chords, length, bar, key, steps}) {
    if (chords?.length) return chords.filter(c => c.start < length - .05 && c.start + c.length > .05).map(c => ({...c, start: Math.max(0, c.start), length: Math.min(length, c.start + c.length) - Math.max(0, c.start)}));
    const out = []; for (let at = 0; at < length - .05; at += bar) out.push({start: tidy(at), length: tidy(Math.min(bar, length - at)), root: null, type: "maj", bass: null, by: "auto"});
    if (notes.length) C_.name(out, notes, key, steps);
    else { const home = steps.includes(3) ? "min" : "maj"; for (const c of out) Object.assign(c, {root: key, type: home}); }
    return out;
  }
  // What the harmony may use: `rich` 0 is bare fifths and triads, 1 adds sevenths and ninths that belong to the key.
  function tones(c, rich, scale) {
    const all = C_.TYPES[c.type][1]; if (!all.length) return [];
    let t = all.length > 3 && rich < .5 ? all.filter(d => [0, 3, 4, 7, 6].includes(d) || (all.length === 3)) : [...all];
    if (rich < .15) t = t.filter(d => d === 0 || d === 7);
    if (rich > .75) for (const d of [2, 9]) if (t.length < 5 && scale.has(mod(c.root + d)) && !t.some(x => Math.abs(x - d) === 1)) { t.push(d); break; }
    return t.length ? t : [0];
  }
  // Up to `count` pitches for a chord inside low..high, each as near as it can be to the voice it follows.
  function voice(c, want, count, last, low, high) {
    const pcs = want.map(d => mod(c.root + d)), out = [], middle = (low + high) / 2;
    const near = last.length ? last : Array.from({length: count}, (_, i) => middle + (i - (count - 1) / 2) * 5);
    for (let i = 0; i < count; i++) {
      const goal = near[i] ?? near.at(-1) + 5 * (i - near.length + 1); let best = null, cost = Infinity;
      for (let p = low; p <= high; p++) {
        const k = pcs.indexOf(mod(p)); if (k < 0 || out.some(q => Math.abs(q - p) < (low < 48 ? 3 : 2))) continue;
        const x = Math.abs(p - goal) + (out.some(q => mod(q) === mod(p)) ? 4 : 0) + (k === 0 || want[k] === 3 || want[k] === 4 ? 0 : .6) + Math.abs(p - middle) * .06; if (x < cost) { cost = x; best = p; }
      }
      if (best !== null) out.push(best);
    }
    return out.sort((a, b) => a - b);
  }

  // notes: what to listen to, counted from the start of the passage. density, rich and move go from 0 to 1.
  function make({kind, notes, chords, length, bar, pulse, key, steps, density = .5, rich = .5, move = .5, register = 0, seed = 1}) {
    const K = KINDS[kind], low = clamp(K.low + register * 12, 21, 96), high = clamp(K.high + register * 12, 33, 108), scale = new Set(steps.map(s => mod(key + s))), rnd = E_.random(seed), out = [];
    const heard = notes.filter(n => n[0] < length && n[0] + n[1] > 0), all = harmony({notes: heard, chords, length, bar, key, steps});
    const put = (b, l, p, v) => { if (b < length - .05 && l > .04 && p != null) out.push([tidy(b), tidy(Math.min(l, length - b)), clamp(Math.round(p), 0, 127), E_.loud(127 * clamp(v + (rnd() - .5) * .04, .05, .9))]); };
    let last = [], turn = rnd() < .5 ? 1 : -1, held = null;
    const lay = (c, count) => { const v = voice(c, tones(c, rich, scale), count, last, low, high); if (v.length) last = v; return v; };
    if (kind === "drone") {
      // Home and the fifth for as long as they do not fight with what is played; every few bars one voice breathes.
      const long = bar * (density > .66 ? 2 : density > .33 ? 4 : 8), at0 = low + mod(key - low), fifth = at0 + 7;
      for (let at = 0; at < length - .05; at += long) {
        put(at, long, at0, .4);
        const here = heard.filter(n => n[0] < at + long && n[0] + n[1] > at), rub = p => here.reduce((s, n) => s + ([1, 11, 6].includes(mod(n[2] - p)) ? n[1] : 0), 0);
        const other = [fifth, at0 + 12, ...(rich > .5 ? [at0 + 14, at0 + 16].filter(p => scale.has(mod(p))) : [])].sort((a, b) => rub(a) - rub(b))[move > .5 && rnd() < move - .3 ? 1 : 0];
        put(at + (rnd() < move ? bar / 2 : 0), long, other, .34);
      }
      return done(out, length);
    }
    all.forEach((c, i) => {
      if (c.type === "none" || c.root == null) return;
      const next = all[i + 1], count = kind === "low" ? 1 : clamp(Math.round(2 + density * 2), 2, 4), t = c.start, L = c.length;
      if (kind === "held") {
        const now = lay(c, count);
        for (const p of now) { const o = held?.get(p); if (o && move < .7) o[1] = tidy(o[1] + L); else put(t, L, p, .42); }  // a shared note is simply held on
        held = new Map(now.map(p => [p, held?.get(p) && move < .7 ? held.get(p) : out.findLast(n => n[2] === p && n[0] === tidy(t))]));
        if (move > .55 && next && L > pulse * 1.5 && rnd() < move) { const top = now.at(-1), step = [...scale].map(s => top + ((s - mod(top) + 18) % 12) - 6).filter(p => Math.abs(p - top) < 3 && p !== top && p <= high)[Math.floor(rnd() * 2)]; put(t + L - pulse, pulse, step, .36); }
      } else if (kind === "block") {
        const now = lay(c, count + (density > .5 ? 0 : 0)), hits = density > .7 ? Math.floor(L / pulse + EPS) : density > .35 ? Math.max(1, Math.floor(L / pulse / 2 + EPS)) : 1, gap = L / hits;
        for (let h = 0; h < hits; h++) if (!h || rnd() > move * .3) now.forEach(p => put(t + h * gap, gap * .96, p, h ? .36 : .44));
      } else if (kind === "broken") {
        const now = lay(c, clamp(count + 1, 3, 4)), step = density > .66 ? .5 : density > .33 ? (pulse === 1.5 ? .5 : 1) : pulse, up = [...now, now[0] + 12 <= high ? now[0] + 12 : now[now.length - 2] ?? now[0]];
        const shape = move < .33 ? up.map((_, k) => k) : [...up.keys(), ...[...up.keys()].slice(1, -1).reverse()], from = move > .66 ? Math.floor(rnd() * 2) : 0, ring = density > .5 ? 2 : 1.5;
        for (let k = 0; k * step < L - .05; k++) if (!k || density > .8 || rnd() > (1 - density) * .25) put(t + k * step, Math.min(step * ring, L - k * step), up[shape[(k + from) % shape.length]], k * step % pulse < EPS ? .42 : .34);
      } else if (kind === "low") {
        const root = low + mod((c.bass ?? c.root) - low), deep = root + 12 <= high && last.length && Math.abs(root + 12 - last[0]) < Math.abs(root - last[0]) ? root + 12 : root, walk = next && next.root != null && move > .4 && L > pulse + EPS && rnd() < move;
        const parts = density > .66 ? Math.max(1, Math.floor(L / pulse / 2 + EPS)) : 1, end = walk ? L - pulse : L; last = [deep];
        for (let h = 0; h < parts; h++) put(t + h * end / parts, end / parts, rich > .6 && h % 2 ? deep + 7 <= high ? deep + 7 : deep - 5 >= low ? deep - 5 : deep : deep, .5);
        if (walk) { const goal = low + mod((next.bass ?? next.root) - low), way = goal > deep ? 1 : -1; let p = goal; for (let d = 1; d < 4; d++) if (scale.has(mod(goal - way * d))) { p = goal - way * d; break; } if (p >= low && p <= high) put(t + L - pulse, pulse, p, .42); }
      } else if (kind === "pulse") {
        const now = lay(c, rich > .5 ? 2 : 1), step = density > .66 ? .5 : density > .33 ? unitOf(pulse) : pulse;
        for (let k = 0; k * step < L - .05; k++) if (!k || rnd() > (1 - density) * .2) put(t + k * step, step * .8, now[move > .5 && k % 4 > 1 ? now.length - 1 : 0], k * step % pulse < EPS ? .36 : .27);
      } else {  // a second melody: it moves where the first one holds still, mostly by step and mostly the other way
        const step = density > .66 ? .5 : density > .33 ? unitOf(pulse) : pulse, inside = tones(c, Math.max(.5, rich), scale).map(d => mod(c.root + d)); let at = t, p = last[0] ?? (low + high) / 2 + Math.round((rnd() - .5) * 6);
        while (at < t + L - .05) {
          const busy = heard.filter(n => n[0] >= at - .05 && n[0] < at + pulse - .05).length, over = heard.filter(n => n[0] <= at + EPS && n[0] + n[1] > at), before = heard.filter(n => n[0] < at - EPS).at(-1), top = over.at(-1);
          const long = Math.min(t + L - at, busy > 1 ? pulse * 2 : rnd() < density ? step : pulse);
          if (!busy && !over.length && rnd() > .75 + density * .25) { at += long; continue; }
          if (before && top && top !== before) turn = top[2] > before[2] ? -1 : 1;
          const strong = (at - t) % pulse < EPS, reach = 1 + Math.round(move * 5); let best = null, cost = Infinity;
          for (let q = Math.ceil(low); q <= high; q++) {
            const pc = mod(q); if (!(strong ? inside.includes(pc) : scale.has(pc) || inside.includes(pc)) || over.some(n => [1, 11].includes(mod(n[2] - q)) || n[2] === q)) continue;
            const go = q - p, x = Math.abs(Math.abs(go) - (move > .5 ? 2 : 1.5)) + (Math.abs(go) > reach + 2 ? 6 : 0) + (go * turn < 0 ? .9 : 0) + (go === 0 ? 1.6 : 0) + Math.abs(q - (low + high) / 2) * .09 + rnd() * (.6 + move); if (x < cost) { cost = x; best = q; }
          }
          if (best !== null) { put(at, long * .98, best, strong ? .5 : .42); p = best; last = [p]; }
          if (p > high - 4) turn = -1; else if (p < low + 4) turn = 1;
          at += long;
        }
      }
    });
    return done(out, length);
  }
  const unitOf = pulse => pulse === 1.5 ? .5 : pulse;
  function done(out, length) {
    const all = out.filter(n => n[0] < length && n[1] > 0).map(n => [n[0], tidy(Math.min(n[1], length - n[0])), n[2], n[3]]).sort((a, b) => a[0] - b[0] || a[2] - b[2]), last = new Map();
    for (const n of all) { const o = last.get(n[2]); if (o && o[0] + o[1] > n[0]) o[1] = tidy(n[0] - o[0]); last.set(n[2], n); }  // a key has to come up before it can go down again
    return all.filter(n => n[1] > 0);
  }
  return {KINDS, make, harmony};
})();
if (typeof module !== "undefined") module.exports = Parts;
