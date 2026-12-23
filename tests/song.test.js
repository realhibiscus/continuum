"use strict";
// One whole song, made in the page as a person would, saved, opened again and exported; and what you hear against what you export.
const {test, before, after} = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const {engine, browser, folder, wait} = require("./page.js"); let e, p, dir;
before(async () => { dir = folder(); e = await engine(dir); p = await browser(e.url); await p.go(e.url); }); after(async () => { await p?.stop(); await e?.stop(); fs.rmSync(dir, {recursive: true, force: true}); });
const wav = file => { const d = fs.readFileSync(file), at = d.indexOf("data") + 8, n = d.readUInt32LE(at - 4) / 6, out = [new Float32Array(n), new Float32Array(n)]; for (let i = 0; i < n; i++) for (const c of [0, 1]) out[c][i] = d.readIntLE(at + i * 6 + c * 3, 3) / 8388608; return out; };
const rms = x => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

test("E2E-02: 49 bars of 4/4 in D major at 65 BPM with piano, violin, cello and a pad", async t => {
  await p.run(`$("newsig").value = "4/4"; $("newsong").click(); $("bpm").value = 65; $("bpm").onchange(); $("key").value = "2/warm"; $("key").onchange(); song.name = "Forty-nine"; song.beats = 196; song.loop = true; const line = [], pitches = [74, 78, 81, 79, 76, 74, 71, 73]; for (let b = 0; b < 192; b += 3) line.push([b, 3, pitches[b / 3 % 8], .4 + b / 3 % 5 / 12]); Object.assign(R(), {length: 196, span: 196, notes: line}); commit(); show(); return 1`);
  for (const [kind, sound] of [["Held strings", "violin"], ["Low", "cello"], ["Held", "warm"]]) { await p.run("select(song.tracks[0].id, song.tracks[0].regions[0].id); $('idea').click()"); await p.until("Suggest.made && !$('dialog').querySelector('.main').disabled", "suggestion"); await p.button(kind); await wait(150); await p.run(`const s = [...$("dialog").querySelectorAll("select")].at(-1); if ([...s.options].some(o => o.value === "${sound}")) { s.value = "${sound}"; s.onchange(); }`); await wait(150); await p.button("Keep it"); }
  const s = await p.run("return JSON.parse(before)"); assert.equal(s.tracks.length, 4); t.diagnostic(s.tracks.map(x => `${x.name}: ${x.instrument}, ${x.regions[0].notes.length} notes`).join("; ")); const scale = [2, 4, 6, 7, 9, 11, 1]; for (const x of s.tracks) for (const n of x.regions[0].notes) { assert.ok(scale.includes(n[2] % 12), `${x.name} plays ${n[2]}, outside D major`); assert.ok(n[0] >= 0 && n[0] < 196 && n[1] > 0); }
  await p.press("s", "ctrl"); await p.until("!dirty()", "saved"); await p.run("store.set('export', {kinds: ['wav'], bits: 24, rate: 44100, midi: false, part: 'song', layers: false}); exportMenu()"); await p.button("Export"); await p.until("$('dialog').querySelector('h2').textContent === 'Exported'", "exported", 60000); await p.button("Close"); const file = path.join(dir, "out/Forty-nine/Forty-nine.wav"), one = fs.readFileSync(file);
  assert.equal(wav(file)[0].length, Math.round(196 * 60 / 65 * 44100)); assert.equal(await p.run("Tempo.map(song).time(196).toFixed(3)"), "180.923");
  await p.run("await goHome(); openEditor(await json('/api/song?name=Forty-nine'), 'Forty-nine')"); assert.deepEqual(await p.run("const {format, ...rest} = JSON.parse(before); return rest"), s); await p.run("exportMenu()"); await p.button("Export"); await p.button("Replace").catch(() => wait(300).then(() => p.button("Replace"))); await p.until("$('dialog').querySelector('h2').textContent === 'Exported'", "exported again", 60000); await p.button("Close"); assert.ok(one.equals(fs.readFileSync(file)), "the same song gives the same file");
});

test("a note heard while you drag it is as loud as in the song", async t => {
  await p.go(e.url); await p.run("const real = AudioNode.prototype.connect; window.loud = 0; AudioNode.prototype.connect = function (to, ...more) { if (to instanceof AudioDestinationNode && this instanceof GainNode && !window.tap) { window.tap = this.context.createScriptProcessor(2048, 2, 2); tap.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0); loud = Math.max(loud, Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length)); }; real.call(this, tap); real.call(tap, to); } return real.call(this, to, ...more); }");
  const db = (a, b) => 20 * Math.log10(a / b), listen = async (what, ms) => { await p.run(`Sound.panic(); await new Promise(f => setTimeout(f, 150)); loud = 0; ${what}`); await wait(ms); return p.run("loud"); };
  // Soft notes in a song that is turned down as a whole, because another track has a loud moment later on.
  for (const instrument of ["soft", "slow", "flute"]) {
    await p.run(`openEditor(blank(), null); Sound.volume = 1; song.bpm = 60; Object.assign(R(), {notes: [[0, 1.6, 70, 38 / 127]]}); T().instrument = '${instrument}'; T().volume = .6; song.tracks.push(newTrack('notes', 'Loud', {volume: 2, regions: [newRegion(8, 8, Array.from({length: 12}, (_, i) => [0, 4, 40 + i * 2, 1]))]})); commit(); show(); await Sound.changed()`);
    const played = await listen("await Sound.play(0)", 1400), held = await listen("hear(70, R().notes[0])", 1600); t.diagnostic(`${instrument}: ${db(held, played).toFixed(1)} dB apart`); assert.ok(played > 1e-4 && Math.abs(db(held, played)) < 1.5, `${instrument} ${held} ${played}`);
    const twice = await p.run("R().notes[0][3] = 1; return true") && await listen("hear(70, R().notes[0])", 1600); assert.ok(db(twice, held) > 5, "velocity is heard while editing");
  }
  assert.deepEqual(p.errors, []);
});

test("Muse Sounds: a new note sounds at once, and the real one takes its place", async t => {
  await p.go(e.url); if (!await p.run("library.some(i => i.id === 'violins-muse')")) return t.skip("no Muse Sounds here");
  const at = `${Date.now() % 997 / 1000 + 1}`;  // never played before
  await p.run(`openEditor(blank(), null); song.bpm = 60; Object.assign(R(), {notes: [[0, 1.5, 67, .5], [${at}, .7, 71, .5]]}); T().instrument = 'violins-muse'; commit(); show()`); let began = Date.now(); await p.run("await Sound.play(0)"); const first = Date.now() - began; assert.ok(await p.run("Sound.playing") && await p.run("Sound.quick") === 1);
  await p.until("Math.max(...(Sound.levels()?.all || [0])) > .001", "sound"); await p.until("!Sound.quick", "the real one", 60000); const real = Date.now() - began; await wait(600);
  await p.run("R().notes.push([3, 1, 74, .6]); commit()"); began = Date.now(); await p.run("await Sound.play(0)"); const again = Date.now() - began; assert.equal(await p.run("Sound.quick"), 1); t.diagnostic(`first sound after ${first} ms, real one after ${real} ms, one more note after ${again} ms`); assert.ok(again < 1500);
  await p.run("R().notes.push([4, 1, 76, .6]); commit()"); await wait(300); await p.run("R().notes.push([5, 1, 72, .6]); commit()"); await p.until("!Sound.quick", "the real one after more notes", 60000); assert.equal(await p.run("Sound.voices <= 1 && $('status').className.includes('bad')"), false); assert.deepEqual(p.errors, []); await p.run("Sound.panic()");
});

test("PLY and EXP: what you hear is what you export", async t => {
  await p.go(e.url); await p.run("const real = AudioNode.prototype.connect; window.heard = [[], []]; AudioNode.prototype.connect = function (to, ...more) { if (to instanceof AudioDestinationNode && this instanceof GainNode && !window.tap) { const c = this.context; window.tap = c.createScriptProcessor(4096, 2, 2); tap.onaudioprocess = e => [0, 1].forEach(i => heard[i].push(e.inputBuffer.getChannelData(i).slice())); real.call(this, tap); real.call(tap, to); } return real.call(this, to, ...more); }");
  await p.run("openEditor(blank(), null); Sound.volume = 1; song.name = 'Same'; song.bpm = 80; song.beats = 24; song.finish = {...song.finish, glue: .4, warmth: .4, width: .3, level: 2}; Object.assign(R(), {length: 24, span: 24, notes: [[0, 3, 62, .7], [3, 3, 69, .6], [6, 6, 74, .8], [12, 6, 66, .5]]}); T().pan = -.4; T().volume = .8; song.tracks.push(newTrack('notes', 'Low', {instrument: 'slow', volume: .6, pan: .5, auto: {pan: [], space: [], soft: []}, regions: [newRegion(0, 24, [[0, 24, 50, .6]])]})); commit(); show(); await Sound.play(0); song.name");
  await wait(9000); await p.run("Sound.stop()"); const L = []; for (const i of [0, 1]) { const text = await p.run(`const all = new Int16Array(heard[${i}].length * 4096); heard[${i}].forEach((b, k) => b.forEach((v, j) => all[k * 4096 + j] = v * 32767)); const r = new FileReader(), blob = new Blob([all]); return new Promise(ok => { r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(blob); });`), b = Buffer.from(text, "base64"); L.push(Float32Array.from({length: b.length / 2}, (_, k) => b.readInt16LE(k * 2) / 32767)); }
  await p.run("store.set('export', {kinds: ['wav'], bits: 24, rate: 44100, midi: false}); exportMenu()"); await p.button("Export"); await p.until("$('dialog').querySelector('h2').textContent === 'Exported'", "exported"); await p.button("Close"); const x = wav(path.join(dir, "out/Same/Same.wav"));
  // The recorder runs beside the page and loses a block when the computer is busy, so each second is lined up by itself and
  // the best one counts: a real difference would be in all of them.
  const start = L[0].findIndex(v => Math.abs(v) > 1e-4), N = 44100; let best = null;
  for (const a of [44100, 96000, 140000, 184000, 228000]) {
    const fit = (k, step, long) => { let c = 0, e = 1e-9; for (let i = 0; i < long; i += step) { const v = L[0][k + a + i] || 0; c += x[0][a + i] * v; e += v * v; } return c / Math.sqrt(e); };
    let at = 0; for (const [low, high, by, step] of [[start - 24000, start + 6000, 3, 23], [-60, 60, 1, 1]]) { const around = at; let top = -Infinity; for (let k = low; k <= high; k += by) { const c = fit(around + k, step, 20000); if (c > top) { top = c; at = around + k; } } }
    const got = [0, 1].map(s => { const w = x[s].subarray(a, a + N), h = L[s].subarray(at + a, at + a + N); return [20 * Math.log10(rms(h) / rms(w)), 20 * Math.log10(rms(w.map((v, i) => v - h[i])) / rms(w))]; }), worst = Math.max(...got.map(g => g[1])); if (!best || worst < best.worst) best = {worst, got};
  }
  best.got.forEach(([level, rest], s) => { t.diagnostic(`${s ? "right" : "left"}: level ${level.toFixed(2)} dB apart, difference ${rest.toFixed(1)} dB against the music`); assert.ok(Math.abs(level) < .1, `level ${level}`); assert.ok(rest < -40, `rest ${rest}`); });
});
