"use strict";
// The whole program as a person uses it:  node --test tests/page.test.js
const {test, before, after, beforeEach} = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const {engine, browser, wait, folder} = require("./page.js"), near = (a, b, e = .02) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
let e, p, dir; const songs = () => path.join(dir, "songs"), saved = name => JSON.parse(fs.readFileSync(path.join(songs(), name + ".json"), "utf8"));
const NOTES = [[0, 2, 62, .5], [2, 1, 66, .6], [4, 4, 69, .7], [10, 1.37, 71, .8]];
const fresh = (sig = "4/4") => p.run(`Sound.stop(); if ($("dialog").open) $("dialog").close(); notesSel.clear(); setCurves(false); setTool("pointer"); setPane("roll"); setSnap(true); store.set("sig", "${sig}"); openEditor(blank(), null); return true`);
const notes = (list = NOTES) => p.run(`R().notes = ${JSON.stringify(list)}; commit(); show(); frame(); return true`);
const state = () => p.run("return JSON.parse(before)"), region = () => p.run("return R()"), settle = () => p.run("await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return 1");
const rowMid = i => `under() + rowTop(${i}) + tall(song.tracks[${i}]) * .3 - tv.y`;

before(async () => { dir = folder(); e = await engine(dir); p = await browser(e.url); await p.go(e.url); });
after(async () => { await p?.stop(); await e?.stop(); fs.rmSync(dir, {recursive: true, force: true}); });
beforeEach(async () => { p.errors.length = 0; });

test("E2E-01 first session: new song, instrument, draw, play, save, export", async () => {
  await p.run("$('newsig').value = '4/4'; $('newsong').click()"); assert.equal(await p.run("atHome()"), false); assert.equal(await p.run("dirty()"), false);
  await p.run("[...$('library').querySelectorAll('button')].find(b => b.textContent === 'Felt Piano').click()"); assert.equal(await p.run("T().instrument"), "felt");
  await p.press("2"); await settle(); await p.click("roll", "rx(1)+2", "ry(72)+6"); await p.drag("roll", ["rx(2)+2", "ry(74)+6"], ["rx(5)", "ry(74)+6"]); const r = await region();
  assert.deepEqual(r.notes.map(n => [n[0], n[2]]), [[1, 72], [2, 74]]); near(r.notes[1][1], 3); await p.press("1"); assert.equal(await p.run("dirty()"), true); assert.match(await p.run("document.title"), /^• /);
  await p.press("Home"); await p.press(" "); await p.until("Sound.playing", "playing"); await p.until("Math.max(...(Sound.levels()?.all || [0])) > .001", "sound"); await p.press(" "); assert.equal(await p.run("Sound.playing"), false);
  await p.press("s", "ctrl"); await p.until("!dirty()", "saved"); assert.equal(saved("Untitled").tracks[0].instrument, "felt"); assert.equal(saved("Untitled").format, 2);
  await p.press("e", "ctrl"); await p.button("Export"); await p.until("$('dialog').querySelector('h2').textContent === 'Exported'", "export"); assert.ok(fs.statSync(path.join(dir, "out/Untitled/Untitled.wav")).size > 1e6); assert.ok(fs.existsSync(path.join(dir, "out/Untitled/Untitled.mid"))); await p.button("Close");
  await p.press("e", "ctrl"); await p.button("Export"); await p.until("$('dialog').querySelector('h2').textContent.startsWith('Replace')", "asks before replacing"); await p.button("Cancel");
});

test("E2E-04 regions: move many, copy, split with a crossing note, join, trim, and undo all of it", async () => {
  await fresh(); await notes(); const start = await state();
  await p.click("line", "lx(5)", rowMid(0)); await p.press("d", "ctrl"); assert.equal((await state()).tracks[0].regions.length, 2);
  await p.press("a", "ctrl"); assert.equal(await p.run("regs.size"), 2); await settle(); await p.drag("line", ["lx(5)", rowMid(0)], ["lx(9)", rowMid(0)]); let s = await state(); assert.deepEqual(s.tracks[0].regions.map(r => r.start).sort((a, b) => a - b), [4, 36]);
  await p.press("z", "ctrl"); assert.deepEqual((await state()).tracks[0].regions.map(r => r.start).sort((a, b) => a - b), [0, 32]); await p.press("z", "ctrl"); assert.deepEqual(await state(), start);
  await p.run("moveHead(6)"); await p.press("t", "ctrl"); s = await state(); assert.deepEqual(s.tracks[0].regions.map(r => [r.start, r.length]), [[0, 6], [6, 26]]); assert.equal(s.tracks[0].regions[0].notes[2][1], 4, "the crossing note is not cut in the song");
  await p.press("a", "ctrl"); await p.press("j", "ctrl"); s = await state(); assert.equal(s.tracks[0].regions.length, 1); assert.deepEqual(s.tracks[0].regions[0].notes, NOTES);
  await settle(); await p.drag("line", ["lx(0)+2", "under()+60"], ["lx(4)+2", "under()+60"]); s = await state(); assert.deepEqual([s.tracks[0].regions[0].start, s.tracks[0].regions[0].length, s.tracks[0].regions[0].notes.length], [4, 28, 4]); assert.equal(await p.run("Edit.seen(R()).length"), 2);
  await p.press("c", "ctrl"); await p.run("moveHead(40)"); await p.press("v", "ctrl"); assert.equal((await state()).tracks[0].regions[1].start, 40); await p.press("Delete"); assert.equal((await state()).tracks[0].regions.length, 1);
  while (await p.run("past.length")) await p.press("z", "ctrl"); const first = await state(); while (await p.run("future.length")) await p.press("y", "ctrl"); assert.equal((await state()).tracks[0].regions[0].start, 4); while (await p.run("past.length")) await p.press("z", "ctrl"); assert.deepEqual(await state(), first);
});

test("notes: marquee, move 100, resize, velocity only, Escape takes a drag back, no change means no history", async () => {
  await fresh(); const many = Array.from({length: 100}, (_, i) => [i % 25, .5, 55 + Math.floor(i / 25) * 5, .3 + i % 7 / 10]); await notes(many); await p.run("rv.x = 0; draw()"); await settle(); await p.click("roll", "rx(2)+rv.w*.75", "ry(60)+7"); await p.press("a", "ctrl"); assert.equal(await p.run("notesSel.size"), 100); await settle();
  await p.drag("roll", ["rx(1)+12", "ry(60)+7"], ["rx(3)+12", "ry(62)+7"]); let r = await region(); r.notes.forEach((n, i) => { near(n[0], many[i][0] + 2, 1e-6); assert.equal(n[2], many[i][2] + 2); assert.equal(n[1], .5); assert.equal(n[3], many[i][3]); });
  const was = await state(); const at = await p.drag("roll", ["rx(3)+12", "ry(62)+7"], ["rx(6)+12", "ry(66)+7"], {hold: true}); assert.notDeepEqual((await region()).notes, was.tracks[0].regions[0].notes); await p.press("Escape"); await p.release(at); assert.deepEqual(await state(), was); assert.deepEqual((await region()).notes, was.tracks[0].regions[0].notes); assert.equal(await p.run("notesSel.size"), 100);
  const steps = await p.run("past.length"); await p.click("roll", "rx(5)+12", "ry(62)+7"); assert.equal(await p.run("notesSel.size"), 1); assert.equal(await p.run("past.length"), steps);
  await p.run("$('velnum').value = 33; $('velnum').onchange()"); const one = await p.run("[...notesSel][0]"); assert.equal(Math.round(one[3] * 127), 33); assert.deepEqual(one.slice(0, 3), [5, .5, 62]);
  await p.run("$('xstart').value = 3.25; $('xstart').onchange({target: $('xstart')}); $('xpitch').value = 'Bb4'; $('xpitch').onchange({target: $('xpitch')})"); assert.deepEqual((await p.run("[...notesSel][0]")).slice(0, 3), [2.25, .5, 70]);
  await p.press("ArrowUp"); await p.press("ArrowUp", "shift"); assert.equal(await p.run("[...notesSel][0][2]"), 83);
  await fresh(); await notes([[2, 1, 60, .5], [4, 1, 60, .5], [8, 1, 60, .5]]); await p.run("rv.x = 0; if (!velOpen) $('velshow').click()"); await settle(); await p.drag("roll", ["rx(1)", "velY(.2)"], ["rx(9)", "velY(1)"]); r = await region(); near(r.notes[0][3], .3, .03); near(r.notes[1][3], .5, .03); near(r.notes[2][3], .9, .03); await p.run("$('velshow').click()");
});

test("quantize uses the strength, touches the selection only, and Snap off places freely", async () => {
  await fresh(); await notes([[.2, .9, 60, .5], [1.3, .9, 62, .5]]); await p.run("$('grid').value = '1'; store.set('strength', .5); notesSel = new Set([R().notes[0]]); quantize(); store.set('strength', 1)"); assert.deepEqual((await region()).notes.map(n => n[0]), [.1, 1.3]); await p.run("notesSel.clear(); quantize(); $('grid').value = 'auto'"); assert.deepEqual((await region()).notes.map(n => n[0]), [0, 1]);
  await p.run("setSnap(false); setTool('pencil'); rv.x = 0; frame()"); await settle(); await p.click("roll", "rx(3.3)", "ry(64)+6"); near((await region()).notes.at(-1)[0], 3.3, .03); await p.run("setSnap(true); setTool('pointer')");
});

test("E2E-05 tempo, meter and key: three different things", async () => {
  await fresh(); await notes([[0, 1, 62, .5], [1, 1, 65, .5], [2, 1, 60, .5]]); const at = async () => (await region()).notes.map(n => n.slice(0, 3)); const was = await at();
  await p.run("$('bpm').value = 140; $('bpm').onchange(); $('sig').value = '5/4'; $('sig').onchange(); $('key').value = '2/warm'; $('key').onchange()"); assert.deepEqual(await at(), was); assert.equal(await p.run("bar()"), 5); near(await p.run("Tempo.map(song).time(14)"), 6, 1e-9);
  await p.run("transposeMenu('x', T().regions); $('dialog').querySelector('select').value = 4"); await p.button("Move the song"); assert.deepEqual((await at()).map(n => n[2]), [64, 67, 62]); assert.equal(await p.run("song.key"), 4); await p.press("z", "ctrl"); assert.deepEqual(await at(), was); assert.equal(await p.run("song.key"), 2);
  await p.run("snapMenu(T(), T().regions)"); await p.button("Major, now"); assert.deepEqual((await at()).map(n => n[2]), [62, 66, 61]); await p.press("z", "ctrl"); assert.deepEqual(await at(), was);
  for (const [sig, beats] of [["6/8", 3], ["3/4", 3], ["7/8", 3.5]]) { await p.run(`$('sig').value = '${sig}'; $('sig').onchange()`); assert.equal(await p.run("bar()"), beats); }
});

test("the bar numbers only move the playhead; the tempo opens from the Tempo row", async () => {
  await fresh(); await notes(); await p.run("$('tempomode').value = 'dynamic'; $('tempomode').onchange()"); await settle(); const closed = () => p.run("$('tempobox').hidden");
  await p.click("line", "lx(12)+1", "24"); near(await p.run("head"), 12, .1); assert.equal(await closed(), true); await p.click("line", "lx(12)", "RULER-4"); assert.equal(await closed(), true); await p.click("roll", "rx(4)", "8"); assert.equal(await closed(), true); near(await p.run("head"), 4, .1);
  await p.click("line", "lx(9)", "RULER+flags()+45"); assert.equal(await closed(), false); assert.match(await p.run("$('tempowhere').textContent"), /bar 3/); await p.press("Escape"); assert.equal(await closed(), true); near(await p.run("head"), 4, .1); await p.run("$('bpm').click()"); assert.equal(await closed(), false); await p.press("Escape");
});

test("E2E-03 suggest a part: listening changes nothing, keeping is one step", async () => {
  await fresh(); await notes([[0, 3, 74, .7], [4, 2, 78, .6], [8, 4, 81, .7], [12, 4, 76, .6], [16, 6, 74, .7], [24, 8, 69, .6]]); await p.run("$('key').value = '2/warm'; $('key').onchange()"); const was = await state(), steps = await p.run("past.length");
  for (const kind of ["Held strings", "Second melody", "Broken chords"]) {
    await p.run("$('idea').click()"); await p.until("Suggest.made && $('dialog').querySelector('.kinds button')", "suggestion"); await p.button(kind); await p.until(`Suggest.made.track.name === ${JSON.stringify(kind)}`, kind); const a = await p.run("JSON.stringify(Suggest.made.notes)"); await p.button("Another one"); await p.until(`JSON.stringify(Suggest.made.notes) !== ${JSON.stringify(a)} || Suggest.made.notes.length < 5`, "another");
    if (kind === "Second melody") { await p.button("Listen"); await p.until("Sound.playing && hearing", "the preview plays"); }
    await p.button("Cancel"); await p.until("hearing === null", "the box to close"); assert.deepEqual(await state(), was); assert.equal(await p.run("past.length"), steps); assert.equal(await p.run("Sound.playing"), false);
  }
  await p.run("$('idea').click()"); await p.until("Suggest.made && !$('dialog').querySelector('.main').disabled", "suggestion"); await p.button("Keep it"); let s = await state(); assert.equal(s.tracks.length, 2); assert.ok(s.tracks[1].regions[0].notes.length > 3); assert.deepEqual(s.tracks[0].regions, was.tracks[0].regions); assert.equal(await p.run("past.length"), steps + 1); await p.press("z", "ctrl"); assert.deepEqual(await state(), was); await p.press("y", "ctrl"); assert.deepEqual(await state(), s);
});

test("E2E-06 curves for loudness, pan, space and softness; presets and undo", async () => {
  await fresh(); await notes(); await p.press("a"); await settle(); for (const [l, v] of [["loud", .5], ["pan", -1], ["space", 1], ["soft", 0]]) { await p.run(`$('lane').value = '${l}'; $('lane').onchange()`); await settle(); await p.click("line", "lx(8)", `vy(T(), ${v})`); const got = await p.run(`LANES.${l}.list(T())`); assert.equal(got.length, 1, l); near(got[0].v, v, .06); await p.press("Escape"); }
  await p.press("a"); await p.press("b"); const knobs = (await state()).tracks[0].knobs; await p.run("[...$('smartpane').querySelectorAll('.looks button')].find(b => b.textContent === 'Cathedral').click()"); const s = await state(); assert.equal(s.tracks[0].knobs.space, 1); assert.deepEqual(s.tracks[0].regions[0].notes, NOTES); await p.press("z", "ctrl"); assert.deepEqual((await state()).tracks[0].knobs, knobs); await p.press("p");
});

test("E2E-07 cycle a part, seek, edit while playing, mute, silence", async () => {
  await fresh(); await notes([[0, 32, 60, .6]]); await p.run("T().instrument = 'slow'; commit(); song.bpm = 240; commit(); show()"); await p.drag("line", ["lx(4)", "6"], ["lx(8)", "6"]); assert.deepEqual((await state()).range, [4, 8]); assert.equal((await state()).loop, true);
  await p.run("moveHead(20)"); await p.press(" "); await p.until("Sound.playing", "playing"); const seen = []; for (let i = 0; i < 25; i++) { seen.push(await p.run("Sound.where()")); await wait(60); } assert.ok(Math.min(...seen) >= 4 && Math.max(...seen) < 8.001, seen.join(" ")); assert.ok(Math.max(...seen) - Math.min(...seen) > 2.5);
  await p.until("Math.max(...(Sound.levels()?.all || [0])) > .003", "a held note sounds when the cycle begins inside it"); await p.run("R().notes.push([5, 1, 67, .9]); commit()"); await wait(700); assert.equal(await p.run("Sound.playing"), true); assert.equal(await p.run("Sound.voices"), 1);
  await p.press("m"); await wait(500); assert.ok(await p.run("Math.max(...Sound.levels().all) < .001")); await p.press("m"); await p.press("."); assert.equal(await p.run("Sound.playing"), false); assert.equal(await p.run("Sound.ringing"), 0);
  await p.drag("line", ["lx(8)", "6"], ["lx(10)", "6"]); assert.deepEqual((await state()).range, [4, 10]); await p.click("line", "lx(6)", "6", {twice: true}); assert.equal((await state()).range, null);
  for (let i = 0; i < 12; i++) { await p.press(" "); await p.press(i % 2 ? "Home" : "End"); } await p.press("."); assert.ok(await p.run("Sound.voices") <= 1);
});

test("the metronome: right beats, accents, count-in, and silence when off or stopped", async () => {
  await fresh("6/8"); await notes([[0, 12, 60, .5]]); await p.run("song.bpm = 120; commit(); show(); window.ticks = []; window.start_ = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (at) { ticks.push([at, this.frequency.value]); return start_.call(this, at); }");
  try {
    await p.run("Sound.click = true; await Sound.play(0)"); await wait(2200); await p.run("Sound.stop()"); const t = await p.run("return ticks"), first = t.findIndex(x => x[1] === 1500); assert.ok(t.length >= 7, `${t.length} ticks`);
    assert.deepEqual(t.slice(first, first + 6).map(x => x[1]), [1500, 900, 900, 1150, 900, 900]); for (let i = 1; i < t.length; i++) assert.ok(Math.abs(t[i][0] - t[i - 1][0] - .25) < 1e-4, `${t[i][0] - t[i - 1][0]}`);
    await p.run("ticks = []"); await wait(500); assert.equal(await p.run("ticks.length"), 0); await p.run("Sound.click = false; await Sound.play(0)"); await wait(600); await p.run("Sound.stop()"); assert.equal(await p.run("ticks.length"), 0);
    await p.run("await Sound.play(0, undefined, true)"); assert.equal(await p.run("ticks.length"), 6, "one bar before the music"); await p.run("Sound.stop()");
  } finally { await p.run("OscillatorNode.prototype.start = start_; Sound.click = false; Sound.panic()"); }
});

test("dragging over many keys sounds only where you stop", async () => {
  await fresh(); await notes([[0, 2, 60, .4]]); await p.run("Sound.panic(); window.begun = 0; window.start__ = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { begun++; return start__.apply(this, a); }");
  try {
    await p.run("hear(60, R().notes[0]); for (let k = 61; k < 80; k++) hear(k, R().notes[0])"); await wait(2500); assert.equal(await p.run("begun"), 1); assert.equal(await p.run("Sound.ringing"), 1);
    await p.run("hear(64, R().notes[0])"); await wait(700); assert.equal(await p.run("Sound.ringing"), 1, "the one before stops");
  } finally { await p.run("AudioBufferSourceNode.prototype.start = start__; Sound.panic()"); }
});

test("Balance brings a buried melody out, moves only the faders, and is one step to undo", async () => {
  await fresh(); await notes([[0, 4, 72, .5], [4, 4, 74, .5]]); await p.run("T().instrument = 'violin'; T().name = 'Tune'; const t = newTrack('notes', 'Loud', {regions: [newRegion(0, 16, Array.from({length: 32}, (_, i) => [i / 2, .5, 48 + i % 3 * 4, .9]))]}); song.tracks.push(t); commit(); show()");
  const was = await state(); await p.run("await balance(song.tracks[0])"); const now = await state(); assert.ok(now.tracks[0].volume > now.tracks[1].volume * 2, JSON.stringify(now.tracks.map(t => t.volume))); assert.equal(now.tracks[0].role, "lead"); assert.deepEqual(now.tracks.map(t => t.regions), was.tracks.map(t => t.regions));
  await p.press("z", "ctrl"); assert.deepEqual((await state()).tracks.map(t => [t.volume, t.role]), was.tracks.map(t => [t.volume, t.role]));
  await p.run("setPane('mix')"); assert.equal(await p.run("[...document.querySelectorAll('#mixpane button')].filter(b => b.textContent === 'Balance').length"), 1); await p.run("setPane('roll')");
});

test("E2E-08 and 09 save as, dirty follows the saved version, recovery after a kill, failed write", async () => {
  await fresh("6/8"); await notes(); await p.run("song.name = 'First'; song.markers = [{at: 3, name: 'Theme'}]; T().hue = 202; commit(); show()"); await p.press("s", "ctrl"); await p.until("!dirty()", "saved"); const first = saved("First"); assert.deepEqual(first.markers, [{at: 3, name: "Theme"}]);
  await p.run("R().notes[0][2] = 50; commit()"); assert.equal(await p.run("dirty()"), true); await p.press("z", "ctrl"); assert.equal(await p.run("dirty()"), false); await p.press("y", "ctrl");
  await p.press("s", "ctrl+shift"); await p.run("$('dialog').querySelector('input').value = 'Second'"); await p.button("Save as"); await p.until("savedAs === 'Second'", "save as"); assert.deepEqual(saved("First"), first); assert.equal(saved("Second").tracks[0].regions[0].notes[0][2], 50);
  await p.press("s", "ctrl+shift"); await p.run("$('dialog').querySelector('input').value = 'first'"); await p.button("Save as"); await p.until("$('dialog').querySelector('h2')?.textContent.startsWith('Replace')", "asks first"); await p.button("Cancel"); assert.deepEqual(saved("First"), first); assert.equal(await p.run("song.name"), "Second");
  fs.chmodSync(path.join(songs(), "Second.json"), 0o444); await p.run("R().notes[0][2] = 51; commit()"); await p.press("s", "ctrl"); await p.until("/could not be written/.test($('status').textContent)", "the failure is told"); assert.equal(await p.run("dirty()"), true); assert.equal(saved("Second").tracks[0].regions[0].notes[0][2], 50); assert.deepEqual(fs.readdirSync(songs()).filter(f => f.endsWith(".new")), []); fs.chmodSync(path.join(songs(), "Second.json"), 0o666);
  await p.until("$('kept').textContent === 'Not saved, but kept safe'", "safety copy"); e.p.kill("SIGKILL"); await wait(300); e = await engine(dir); await p.go(e.url); await p.until("!$('lost').hidden", "offers what was lost"); assert.equal(saved("Second").tracks[0].regions[0].notes[0][2], 50); await p.run("$('lost').querySelector('button').click()"); await p.until("!atHome()", "opened"); assert.equal(await p.run("R().notes[0][2]"), 51); assert.equal(await p.run("dirty()"), true); assert.equal(await p.run("savedAs"), "Second"); await p.press("s", "ctrl"); await p.until("!dirty()", "saved"); await p.press("o", "ctrl"); await p.until("atHome()", "home"); assert.equal(await p.run("$('lost').hidden"), true);
});

test("library: search, copy is independent, rename, listen, damaged songs are shown", async () => {
  fs.writeFileSync(path.join(songs(), "Broken.json"), "{\"name\": \"Bro"); fs.writeFileSync(path.join(songs(), "Future.json"), JSON.stringify({...saved("First"), name: "Future", format: 99}));
  const old = {name: "Old", bpm: 70, sig: [6, 8], beats: 24, key: 2, scale: "dreamy", loop: true, tracks: [{id: "a", kind: "notes", name: "Piano", instrument: "soft", plugin: null, effect: null, file: null, volume: 1, pan: 0, mute: false, solo: false, knobs: {soft: .5, space: .5, swell: 0, tape: .1}, regions: [{id: "b", start: 0, length: 12, span: 24, notes: [[0, 3, 62, .5]]}]}]}; fs.writeFileSync(path.join(songs(), "Old.json"), JSON.stringify(old));
  await p.run("await Library.refresh()"); const names = () => p.run("[...document.querySelectorAll('.song b')].map(b => b.textContent)"); assert.ok((await names()).includes("Broken")); await p.run("$('find').value = 'fir'; $('find').oninput()"); assert.deepEqual(await names(), ["First"]); await p.run("$('find').value = ''; $('find').oninput()");
  const card = (name, what) => p.run(`[...document.querySelectorAll('.song')].find(c => c.querySelector('b').textContent === '${name}').querySelector('${what}').click()`);
  await card("First", ".hear"); await p.until("Sound.playing", "listening"); await card("First", ".hear"); assert.equal(await p.run("Sound.playing"), false);
  await card("First", ".bin"); await p.button("Make a copy"); await p.button("Copy"); await p.until("[...document.querySelectorAll('.song b')].some(b => b.textContent === 'First copy')", "copy"); await card("First copy", ".bin"); await p.button("Rename"); await p.run("$('dialog').querySelector('input').value = 'Third'"); await p.button("Rename"); await p.until("[...document.querySelectorAll('.song b')].some(b => b.textContent === 'Third')", "rename"); assert.equal(saved("Third").name, "Third"); assert.equal(fs.existsSync(path.join(songs(), "First copy.json")), false);
  await card("Broken", "button"); assert.equal(await p.run("atHome()"), true); await card("Future", "button"); await p.until("/newer Continuum/.test($('homesay').textContent)", "newer song refused"); assert.equal(saved("Future").format, 99);
  await card("Old", "button"); await p.until("!atHome()", "old song opens"); assert.equal(await p.run("dirty()"), false); assert.deepEqual((await region()).notes, old.tracks[0].regions[0].notes); assert.equal(await p.run("T().knobs.release"), .5); assert.deepEqual(saved("Old"), old, "opening does not touch the file");
});

test("E2E-10 a MIDI file with sustain, tempo and meter goes in, and comes out", async () => {
  await fresh(); await p.run(`song.name = "Midi"; song.sig = [3, 4]; song.beats = 24; song.key = 9; song.scale = "lonely"; song.bpm = 65; song.tempo = {on: true, points: [{at: 6, bpm: 80, ease: null}]}; Object.assign(R(), {length: 24, span: 24, notes: [[0, 1, 57, 40/127], [0, 3, 60, 90/127], [1.37, .2, 64, 1], [9, 6, 69, .5]], pedal: [[0, 2.5]]}); song.tracks.push(newTrack("notes", "Low", {instrument: "slow", volume: .6, pan: -.4, regions: [newRegion(3, 12, [[0, 12, 45, .5]])]})); commit(); show()`); const was = await state();
  await p.run("store.set('export', {kinds: [], midi: true}); exportMenu()"); await p.button("Export"); await p.until("$('dialog').querySelector('h2').textContent === 'Exported'", "midi"); await p.button("Close"); const data = fs.readFileSync(path.join(dir, "out/Midi/Midi.mid")).toString("base64");
  await p.run(`openEditor(blank(), null); await goHome(); await take(new File([Uint8Array.from(atob("${data}"), c => c.charCodeAt(0))], "Back.mid"))`); await p.until("!atHome() && song.name === 'Back'", "imported"); const s = await state(); assert.deepEqual([s.bpm, s.sig, s.key, s.scale, s.tempo.points], [65, [3, 4], 9, "lonely", [{at: 6, bpm: 80, ease: null}]]); assert.deepEqual(s.tracks.map(t => t.name), ["Soft Piano", "Low"]); assert.deepEqual(s.tracks[0].regions[0].pedal, [[0, 2.5]]);
  was.tracks[0].regions[0].notes.forEach((n, i) => { const m = s.tracks[0].regions[0].notes[i]; near(m[0], n[0], .002); near(m[1], n[1], .002); assert.equal(m[2], n[2]); assert.equal(Math.round(m[3] * 127), Math.round(n[3] * 127)); }); near(s.tracks[1].volume, .6); near(s.tracks[1].pan, -.4);
  const n = await p.run("song.tracks.length"); await p.run("await attempt(() => take(new File([new Uint8Array([77, 84, 104, 100, 0, 0])], 'bad.mid')))()"); assert.match(await p.run("$('status').textContent"), /damaged/); assert.equal(await p.run("song.tracks.length"), n); await p.run("store.set('export', {kinds: ['wav'], midi: true})");
});

test("E2E-12 and 13 a loop of exactly the cycle in WAV and OGG, with tracks of the same length; stopping leaves nothing", async () => {
  await fresh(); await notes([[0, 1, 62, .6], [7, 2, 69, .7]]); await p.run("song.name = 'Loop'; song.bpm = 77; song.range = [4, 12]; song.loop = true; song.tracks.push(newTrack('notes', 'Low', {instrument: 'slow', regions: [newRegion(0, 16, [[0, 16, 45, .5]])]})); commit(); show(); store.set('export', {kinds: ['wav', 'ogg'], rate: 48000, bits: 24, layers: true, midi: false, part: 'cycle'}); exportMenu()");
  assert.match(await p.run("$('dialog').innerText"), /exactly 6\.234 seconds/); await p.button("Export"); await p.until("$('dialog').querySelector('h2').textContent === 'Exported'", "loop"); await p.button("Close"); const out = path.join(dir, "out/Loop part"), wavs = fs.readdirSync(out).filter(f => f.endsWith(".wav")); assert.equal(wavs.length, 3);
  for (const f of wavs) { const d = fs.readFileSync(path.join(out, f)); assert.deepEqual([d.readUInt16LE(22), d.readUInt32LE(24), d.readUInt16LE(34)], [2, 48000, 24]); assert.equal(d.readUInt32LE(40) / 6, Math.round(Math.round(8 * 60 / 77 * 44100) * 48000 / 44100)); assert.ok(d.includes("smpl")); } assert.equal(fs.readdirSync(out).filter(f => f.endsWith(".ogg")).length, 3);
  await p.run("song.name = 'Stopped'; song.beats = 1000; song.loop = false; commit(); exportMenu()"); await p.button("Export"); await p.until("[...$('dialog').querySelectorAll('button')].some(b => b.textContent === 'Stop')", "stop button"); await p.button("Stop"); await p.until("$('dialog').querySelector('h2').textContent === 'Not exported'", "stopped"); assert.deepEqual(fs.readdirSync(path.join(dir, "out")).filter(f => /Stopped|making/.test(f)), []); await p.button("Close"); await p.run("store.set('export', {kinds: ['wav']})");
});

test("the library is sorted by type, folds, and is searched whole", async () => {
  await fresh(); const items = () => p.run("[...$('library').querySelectorAll('button:not(.type):not(.do)')].length"), types = await p.run("return [...document.querySelectorAll('#library .type')].map(b => b.dataset.type)"); for (const t of ["Piano and keys", "Strings", "Woodwinds", "Brass"]) assert.ok(types.includes(t), t); const few = await items(); await p.run("document.querySelector('#library .type[data-type=Strings]').click()"); assert.ok(await items() > few + 5); await p.run("document.querySelector('#library .type[data-type=Strings]').click()"); assert.equal(await items(), few);
  await p.run("const i = document.querySelector('#library input'); i.value = 'brass'; i.oninput()"); assert.ok(await items() >= 2); await p.run("const i = document.querySelector('#library input'); i.value = ''; i.oninput()");
});

test("E2E-14 a sound that is not here keeps its track, its notes and its name", async () => {
  await fresh(); await notes(); await p.run("T().instrument = 'from-elsewhere'; commit(); show()"); await p.until("/not on this computer/.test($('status').textContent)", "told"); assert.match(await p.run("$('headlist').innerText"), /sound missing/); await p.press("Home"); await p.press(" "); await p.until("Math.max(...(Sound.levels()?.all || [0])) > .001", "a stand-in plays"); await p.press(" "); await p.run("song.name = 'Elsewhere'; commit()"); await p.press("s", "ctrl"); await p.until("!dirty()", "saved"); assert.equal(saved("Elsewhere").tracks[0].instrument, "from-elsewhere");
});

test("E2E-16 the computer keyboard and a MIDI keyboard, recording, sustain, losing focus", async () => {
  await fresh(); await p.run("song.bpm = 240; commit()"); await p.press("k", "ctrl"); assert.equal(await p.run("Input.typing"), true); await p.down("a"); await p.down("a"); await p.down("d"); assert.equal(await p.run("Input.held"), 2); await p.up("a"); assert.equal(await p.run("Input.held"), 1); await p.run("dispatchEvent(new Event('blur'))"); assert.equal(await p.run("Input.held"), 0); await p.up("d"); assert.equal((await region()).notes.length, 0);
  await p.press("s"); assert.equal((await state()).tracks[0].solo, false, "S plays a note, it does not solo"); await p.run("$('name').focus()"); await p.press("a"); assert.equal(await p.run("Input.held"), 0); await p.run("$('name').blur()");
  await p.press("Home"); await p.run("Input.record()"); await p.until("Sound.playing && Sound.where() > .5", "recording"); await p.down("a"); await wait(300); await p.up("a"); await p.run("Input.midi([0xb0, 64, 127]); Input.midi([0x90, 67, 100])"); await wait(120); await p.run("Input.midi([0x80, 67, 0])"); assert.equal(await p.run("Input.held"), 1, "the pedal holds it"); await wait(300); await p.run("Input.midi([0xb0, 64, 0])"); assert.equal(await p.run("Input.held"), 0); const steps = await p.run("past.length"); await p.press(" "); const r = await region();
  assert.deepEqual(r.notes.map(n => n[2]), [60, 67]); near(r.notes[0][1], 1.2, .5); near(r.notes[1][1], 1.7, .5); assert.equal(Math.round(r.notes[1][3] * 127), 100); assert.equal(await p.run("past.length"), steps + 1); assert.equal(await p.run("Input.recording"), false); await p.press("k", "ctrl");
});

test("tracks: lock, group, colour, low rows, duplicate shares nothing, markers", async () => {
  await fresh(); await notes(); await p.run("trackMenu(T())"); await p.button("Duplicate track"); let s = await state(); assert.equal(s.tracks.length, 2); assert.notEqual(s.tracks[0].regions[0].id, s.tracks[1].regions[0].id); await p.run("R().notes[0][2] = 40; commit()"); assert.equal((await state()).tracks[0].regions[0].notes[0][2], 62);
  await p.run("trackMenu(T())"); await p.button("Group with"); await p.press("m"); assert.deepEqual((await state()).tracks.map(t => t.mute), [true, true]); await p.press("m"); await p.run("setVolume(song.tracks[0], .5); commit()"); assert.deepEqual((await state()).tracks.map(t => t.volume), [.5, .5]);
  await p.run("trackMenu(T())"); await p.button("Lock its notes"); s = await state(); await p.press("Delete"); assert.deepEqual((await state()).tracks[1].regions, s.tracks[1].regions); assert.match(await p.run("$('status').textContent"), /locked/); await p.run("trackMenu(T())"); await p.button("Delete track"); assert.equal((await state()).tracks.length, 2);
  await p.run("trackMenu(song.tracks[0]); $('dialog').querySelector('.hues').children[2].click()"); assert.equal((await state()).tracks[0].hue, 202); await p.run("trackMenu(song.tracks[0])"); await p.button("Make it low"); await settle(); await p.click("line", "lx(3)", "under()+36+20"); assert.equal(await p.run("T() === song.tracks[1]"), true);
  await p.run("moveHead(8); addMarker()"); await p.button("Theme"); assert.deepEqual((await state()).markers, [{at: 8, name: "Theme"}]); await settle(); await p.drag("line", ["lx(8)+3", "RULER+10"], ["lx(16)+3", "RULER+10"]); assert.equal((await state()).markers[0].at, 16);
});

test("E2E-17 keys go where they belong, every place fits at small sizes and high DPI", async () => {
  await fresh(); await notes(); await p.run("$('name').focus()"); await p.press(" "); await p.press("Delete"); await p.press("m"); assert.equal(await p.run("Sound.playing"), false); assert.equal((await state()).tracks[0].regions.length, 1); assert.equal((await state()).tracks[0].mute, false); await p.run("$('name').value = song.name; $('name').blur()");
  await p.press("F1"); assert.match(await p.run("$('dialog').innerText"), /Shortcuts/); await p.press(" "); assert.equal(await p.run("Sound.playing"), false); await p.press("Escape"); await p.until("!$('dialog').open", "closed");
  for (const [w, h, dpi] of [[1360, 860, 1], [1024, 700, 1], [1360, 860, 1.5], [1920, 1040, 2], [900, 640, 1.25]]) { await p.size(w, h, dpi); await settle(); const out = await p.run("return [...document.querySelectorAll('#bar button, #bar select, #bar input, #editor, #line')].filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1); }).map(b => b.id)"); assert.deepEqual(out, [], `${w}x${h}`); for (const z of [3, 22, 200]) for (const x of [0, 777]) assert.ok(await p.run(`tv.w = ${z}; tv.x = ${x}; return Math.abs(lb(lx(33.37)) - 33.37) < 1e-9`)); await p.run("tv.w = 22; tv.x = 0; draw()"); await settle(); await p.click("line", "lx(12)", "24"); near(await p.run("head"), 12, .06); }
  await p.size(1360, 860);
});

test("a person can go without a mouse, and nothing needs the internet", async () => {
  await fresh(); assert.equal(await p.run("[...document.querySelectorAll('#bar button, #inspect button, #inspect select, #heads button')].filter(b => !b.disabled && b.tabIndex < 0).length"), 0); assert.equal(await p.run("[...document.querySelectorAll('button, select, input')].filter(b => !(b.textContent.trim() || b.title || b.ariaLabel || b.labels?.length)).map(b => b.id || b.outerHTML).join()"), "");
  assert.deepEqual([...p.hosts].filter(h => h !== new URL(e.url).host && !/^127\.0\.0\.1|^data:|^blob:/.test(h)), []);
});

test("random edits: everything can be undone, one step at a time, and done again", async () => {
  await fresh(); await notes(); const out = await p.run(`
    const rnd = Edit.random(11), any = l => l[Math.floor(rnd() * l.length)], base = past.length, seen = [before]; let steps = 0;
    const acts = [() => R() && R().notes.push([Math.floor(rnd() * 20), 1, 40 + Math.floor(rnd() * 40), .5]), () => { notesSel = new Set(Edit.seen(R() || {notes: [], length: 0}).filter(() => rnd() < .5)); if (notesSel.size) shift(1); }, duplicate, () => { head = rnd() * song.beats; split(); }, () => { regs = new Set(T()?.regions.map(r => r.id)); joinRegions(); }, () => { if (song.tracks.length < 6) song.tracks.push({...structuredClone(T()), id: uid(), regions: T().regions.map(r => ({...structuredClone(r), id: uid()}))}); }, () => { if (song.tracks.length > 2) song.tracks.splice(1, 1); }, () => song.bpm = 40 + Math.floor(rnd() * 100), () => { const r = any(T()?.regions || []); if (r) r.start = Math.floor(rnd() * 12); }, () => Edit.humanise(R()?.notes || [], .5, steps), removeRegion, () => { const t = any(song.tracks); t.regions.push(newRegion(Math.floor(rnd() * 40), 8, [[0, 1, 60, .5]])); }, () => { const t = any(song.tracks); t.pan = Math.round(rnd() * 20 - 10) / 10; }];
    for (; steps < 250; steps++) { any(acts)(); reach(); commit(); settle(); while (seen.length < past.length - base + 1) seen.push(null); seen[past.length - base] = before; for (const t of song.tracks) for (const r of t.regions) if (!(r.length > 0 && r.start >= 0 && r.notes.every(n => n.every(Number.isFinite)))) throw new Error("bad song after step " + steps); }
    const last = before; let n = past.length; while (past.length > base) { travel(past, future); const want = seen[past.length - base]; if (want && want !== before) throw new Error("undo differs at " + past.length); } if (before !== seen[0]) throw new Error("not back at the start"); while (future.length) travel(future, past); return {same: before === last, n};`); assert.equal(out.same, true); if (out.n < 100) throw new Error(`only ${out.n} steps`); await p.run("await Sound.changed()");
});

test("no page errors anywhere", () => assert.deepEqual(p.errors, []));
