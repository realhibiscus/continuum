"use strict";
// The page with a big song (16 tracks, 10,240 notes), and how much memory it keeps after opening songs again and again.
const {test, before, after} = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), {execFileSync} = require("node:child_process");
const {engine, browser, folder, wait, HOME, python} = require("./page.js"); let e, p, dir;
before(async () => { dir = folder(); fs.mkdirSync(path.join(dir, "songs")); const big = execFileSync(python, ["-c", "import json; from tests.stress import big; print(json.dumps(big()))"], {cwd: HOME, maxBuffer: 1e8}).toString(); fs.writeFileSync(path.join(dir, "songs/Big.json"), big); fs.writeFileSync(path.join(dir, "songs/Small.json"), JSON.stringify({...JSON.parse(big), name: "Small", beats: 32, tracks: JSON.parse(big).tracks.slice(0, 2).map(t => ({...t, regions: [{...t.regions[0], length: 32, span: 32}]}))})); });
after(async () => { await p?.stop(); await e?.stop(); fs.rmSync(dir, {recursive: true, force: true}); });
const open = name => p.run(`const t = performance.now(), s = await json("/api/song?name=${name}"); openEditor(s, "${name}"); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); return performance.now() - t`);

test("PER-03 and 04: start, open, scroll and drag with 10,000 notes", async t => {
  let from = Date.now(); e = await engine(dir); const up = Date.now() - from; p = await browser(e.url); from = Date.now(); await p.go(e.url); const page = Date.now() - from; t.diagnostic(`engine ready ${up} ms, page ready ${page} ms`); assert.ok(up + page < 3000);
  const ms = await open("Big"); t.diagnostic(`opened and drawn in ${ms.toFixed(0)} ms`); assert.ok(ms < 2000); assert.equal(await p.run("song.tracks.reduce((a, t) => a + t.regions[0].notes.length, 0)"), 10240);
  const slow = await p.run(`setPane("roll"); const list = []; for (let i = 0; i < 90; i++) { await new Promise(r => requestAnimationFrame(r)); tv.x = i * 25; rv.x = i * 40; tv.w = 6 + i % 30; const t = performance.now(); paintLine(); paintRoll(); list.push(performance.now() - t); } list.sort((a, b) => a - b); return [list[45], list[85]]`); t.diagnostic(`drawing both editors: ${slow[0].toFixed(1)} ms usually, ${slow[1].toFixed(1)} ms at worst (95 %)`); assert.ok(slow[1] < 33);
  const edit = await p.run("const list = []; for (let i = 0; i < 20; i++) { R().notes[i][2]++; const t = performance.now(); commit(); list.push(performance.now() - t); } return list.sort((a, b) => a - b)[18]"); t.diagnostic(`one change, with undo: ${edit.toFixed(1)} ms`); assert.ok(edit < 50);
});
test("PER-05: opening and closing 25 songs keeps no memory", async t => {
  const heap = async () => { await p.send("HeapProfiler.collectGarbage"); return p.run("performance.memory.usedJSHeapSize / 1e6"); }, count = () => p.run("document.querySelectorAll('*').length");
  const round = async () => { await open("Small"); await p.run("Suggest.open(); $('dialog').close(); setPane('mix'); setPane('smart'); setPane('roll'); await Sound.play(0); Sound.panic()"); };
  await p.run("past = []; future = []"); await round(); await p.run("await Sound.changed()"); await wait(500);  // the first round fills every place once
  const first = await heap(), nodes = [await count()];
  for (let i = 1; i <= 25; i++) { await round(); if (i % 5 === 0) nodes.push(await count()); }
  await p.run("await Sound.changed()"); await wait(500); const last = await heap(); t.diagnostic(`script memory ${first.toFixed(1)} MB, after 25 rounds ${last.toFixed(1)} MB; elements on the page ${nodes.join(", ")}`);
  assert.ok(last < first + 12); assert.ok(Math.max(...nodes) <= nodes[0] + 5, "elements pile up"); assert.deepEqual(p.errors, []);
});
