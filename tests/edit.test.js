"use strict";
// node --test tests/edit.test.js
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const ui = f => require(path.join(__dirname, "../continuum/ui", f)), Edit = ui("edit.js"), Parts = ui("parts.js"), Chords = ui("chords.js"), Tempo = ui("tempo.js"), Eq = ui("eq.js");
const near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`), copy = v => structuredClone(v);
const region = (notes, start = 0, length = 8, span = length) => ({id: "r", start, length, span, notes});
const heard = regions => regions.flatMap(r => { const f = Edit.flat(r); return Edit.seen(f).map(n => [f.start + n[0], Math.min(n[1], f.length - n[0]), n[2], n[3]]); }).sort((a, b) => a[0] - b[0] || a[2] - b[2]);

test("every scale has its own right notes on every key", () => {
  const want = {warm: "101011010101", lonely: "101101011010", dreamy: "101010110101", uneasy: "110101011010", harmonic: "101101011001", melodic: "101101010101", dorian: "101101010110", mixolydian: "101011010110", locrian: "110101101010", major5: "101010010100", minor5: "100101010010", chromatic: "111111111111"};
  for (const [id, s] of Object.entries(Edit.SCALES)) {
    assert.equal(Array.from({length: 12}, (_, i) => s.includes(i) ? 1 : 0).join(""), want[id], id);
    for (let key = 0; key < 12; key++) for (let p = 0; p < 128; p++) { const q = Edit.toScale(p, key, id); assert.ok(s.includes((q - key + 120) % 12), `${id} ${key} ${p}`); assert.ok(Math.abs(q - p) <= 2); if (s.includes((p - key + 120) % 12)) assert.equal(q, p); }
  }
});
test("flat keys are written with flats", () => { assert.equal(Edit.spelling(5, "warm")[10], "Bb"); assert.equal(Edit.spelling(2, "warm")[6], "F#"); assert.equal(Edit.spelling(0, "lonely")[3], "Eb"); assert.equal(Edit.spelling(4, "lonely")[6], "F#"); });

test("quantize at 0, 50 and 100 percent, on every grid", () => {
  for (const g of [4, 3, 2, 1.5, 1, .75, 2 / 3, .5, .375, 1 / 3, .25, 1 / 6, .125]) for (const s of [0, .5, 1]) {
    const n = [[g * 3 + g * .3, g * 1.4, 60, .5]], was = copy(n); Edit.quantize(n, g, {strength: s});
    near(n[0][0], g * 3 + g * .3 * (1 - s)); assert.deepEqual(n[0].slice(1), was[0].slice(1));
    Edit.quantize(n, g, {lengths: true}); near(n[0][1], g);
  }
});
test("velocities 1 to 127 survive", () => { for (let v = 1; v < 128; v++) assert.equal(Edit.speed(Edit.loud(v)), v); });
test("reverse twice and invert twice give the same notes back", () => {
  const n = [[1, .5, 60, .5], [1.5, 2, 67, .6], [3, 1, 62, .7]], was = copy(n);
  Edit.reverse(n); near(n[0][0], 1 + 4 - 1.5); Edit.reverse(n); assert.deepEqual(n, was);
  Edit.invert(n); assert.deepEqual(n.map(x => x[2]), [60, 53, 58]); Edit.invert(n, 60); assert.deepEqual(n, was);
});
test("transposing past the edge changes nothing at all", () => { const n = [[0, 1, 120, .5], [0, 1, 40, .5]], was = copy(n); assert.equal(Edit.transpose(n, 12), false); assert.deepEqual(n, was); assert.equal(Edit.transpose(n, 7), true); assert.deepEqual(n.map(x => x[2]), [127, 47]); });
test("stretch, legato, doubles, ramp and humanise", () => {
  const n = [[2, 1, 60, .5], [4, .5, 62, .5]]; Edit.stretch(n, 2); assert.deepEqual(n.map(x => x.slice(0, 2)), [[2, 2], [6, 1]]); Edit.legato(n, 8); assert.deepEqual(n.map(x => x[1]), [4, 2]);
  const d = [[0, 1, 60, .5], [0, 2, 60, .5], [0, 1, 61, .5]]; assert.deepEqual([...Edit.doubles(d)], [d[0]]);
  Edit.ramp(n, 20, 100); assert.deepEqual(n.map(x => Edit.speed(x[3])), [20, 100]);
  const a = copy(n), b = copy(n); Edit.humanise(a, 1, 7); Edit.humanise(b, 1, 7); assert.deepEqual(a, b); assert.notDeepEqual(a, n); a.forEach((x, i) => { assert.ok(Math.abs(x[0] - n[i][0]) <= .125); assert.equal(x[2], n[i][2]); });
});
test("splitting loses nothing, and joining puts it back", () => {
  const r = region([[0, 1, 60, .5], [3, 4, 62, .5], [5, 1, 64, .5]], 4), was = copy(r), right = Edit.split(r, 9, "b");
  assert.deepEqual([r.length, right.start, right.length], [5, 9, 3]); assert.deepEqual(heard([r, right]).map(n => n.slice(0, 3)), [[4, 1, 60], [7, 2, 62], [9, 1, 64]]);
  const back = Edit.join([right, r]); assert.deepEqual([back.start, back.length, back.notes], [4, 8, was.notes]);
  assert.equal(Edit.split(back, 4, "x"), null); assert.equal(Edit.split(back, 12, "x"), null);
});
test("trimming hides notes and never deletes them", () => { const r = region([[0, 1, 60, .5], [3, 1, 62, .5]], 4), was = copy(r); Edit.trimStart(r, was, 6); assert.deepEqual([r.start, r.length, Edit.seen(r).length], [6, 6, 1]); assert.equal(heard([r])[0][0], 7); const mid = copy(r); Edit.trimStart(r, mid, 4); assert.deepEqual(r, was); });
test("repeats are written out when joined", () => { const r = region([[0, 1, 60, .5]], 0, 2, 5), j = Edit.join([r, region([[0, 1, 70, .5]], 8, 4)]); assert.deepEqual(j.notes.map(n => n[0]), [0, 2, 4, 8]); assert.equal(j.length, 12); });

const tune = [[0, 1.5, 74, .7], [1.5, .5, 76, .6], [2, 2, 78, .7], [4, 1, 81, .7], [5, 3, 79, .6], [8, 2, 76, .6], [10, 2, 73, .6], [12, 4, 74, .7], [16, 2, 78, .7], [18, 2, 80, .7], [20, 4, 81, .7], [24, 3, 79, .6], [27, 1, 77, .6], [28, 4, 74, .7]];
const base = {notes: tune, length: 32, bar: 4, pulse: 1, key: 2, steps: Edit.SCALES.warm};
test("parts: repeatable, in range, tidy, and never touching the melody", () => {
  const cases = {tune, chromatic: Array.from({length: 24}, (_, i) => [i, 1, 60 + i % 13, .5]), sparse: [[9, 1, 70, .5]], one: [[0, 32, 62, .5]], chords: [0, 8, 16].flatMap(b => [50, 57, 62, 66, 69].map(p => [b, 8, p, .5])), empty: []};
  for (const [name, notes] of Object.entries(cases)) for (const kind of Object.keys(Parts.KINDS)) for (const register of [-1, 0, 1]) for (const [bar, pulse] of [[4, 1], [3, 1.5], [5, 1]]) for (const x of [0, .5, 1]) {
    const o = {...base, notes, kind, register, bar, pulse, density: x, rich: 1 - x, move: x, seed: 5}, was = JSON.stringify(notes), a = Parts.make(o), b = Parts.make(o), k = Parts.KINDS[kind];
    assert.deepEqual(a, b); assert.equal(JSON.stringify(notes), was); assert.ok(a.length, `${name} ${kind}`);
    for (const n of a) { assert.ok(n[0] >= 0 && n[1] > 0 && n[0] + n[1] <= 32 + 1e-3, `${kind} ${n}`); assert.ok(Number.isInteger(n[2]) && n[2] >= k.low + register * 12 - 1 && n[2] <= k.high + register * 12 + 1, `${kind} ${register} ${n}`); assert.ok(n[3] > 0 && n[3] <= 1); }
    for (const n of a) assert.ok(!a.some(m => m !== n && m[2] === n[2] && m[0] <= n[0] && m[0] + m[1] > n[0] + .01), `${kind} plays one note twice at once ${n}`);
  }
});
test("parts: every kind and every knob makes a difference", () => {
  const all = Object.keys(Parts.KINDS).map(kind => JSON.stringify(Parts.make({...base, kind}))); assert.equal(new Set(all).size, all.length);
  for (const kind of Object.keys(Parts.KINDS)) assert.ok(Parts.make({...base, kind, density: 1}).length > Parts.make({...base, kind, density: 0}).length, kind + " density");
  for (const kind of ["held", "block", "broken", "counter"]) assert.notDeepEqual(Parts.make({...base, kind, seed: 1}), Parts.make({...base, kind, seed: 2}), kind);
});
test("parts: held voices move by small steps", () => {
  const n = Parts.make({...base, kind: "held", move: 0}), at = b => n.filter(x => x[0] <= b + .01 && x[0] + x[1] > b + .01).map(x => x[2]).sort((a, b) => a - b); let far = 0;
  for (let b = 4; b < 32; b += 4) { const a = at(b - 4), z = at(b); assert.ok(z.length >= 2); z.forEach((p, i) => far = Math.max(far, Math.abs(p - (a[i] ?? p)))); } assert.ok(far <= 7, `a voice jumps ${far}`);
});
test("the second melody does not rub a semitone against yours", () => { for (let seed = 0; seed < 40; seed++) for (const n of Parts.make({...base, kind: "counter", seed})) for (const m of tune) if (m[0] <= n[0] && m[0] + m[1] > n[0]) assert.ok(![1, 11].includes((((m[2] - n[2]) % 12) + 12) % 12)); });

test("progressions are the chords their names say", () => {
  const names = (p, key, s) => Chords.path(p, key, Edit.SCALES[s]).map(Chords.label);
  assert.deepEqual(names("I – V – vi – IV", 2, "warm"), ["D", "A", "Bm", "G"]); assert.deepEqual(names("I – iii – IV – iv", 0, "warm"), ["C", "Em", "F", "Fm"]); assert.deepEqual(names("i – VI – III – VII", 9, "lonely"), ["Am", "F", "C", "G"]);
});
test("tempo: no drift, there and back", () => { const s = {bpm: 65, tempo: {on: true, points: [{at: 40, bpm: 90, ease: [.4, 0, .6, 1]}, {at: 100, bpm: 45, ease: null}]}}, m = Tempo.map(s); near(Tempo.map({bpm: 65}).time(196), 180.923077, 1e-6); for (let b = 0; b < 700; b += 3.7) near(m.beat(m.time(b)), b, 1e-9); });
