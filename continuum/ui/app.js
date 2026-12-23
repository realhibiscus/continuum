"use strict";
const $ = id => document.getElementById(id);
const NAMES = Chords.NAMES;  // one list for the whole page; flat keys write their own names into it
const SCALES = Edit.SCALES;
const SIGS = ["6/8", "4/4", "3/4", "12/8", "9/8", "2/4", "5/4", "7/8"];
const LOW = 0, HIGH = 127, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => crypto.randomUUID();
// How the editor was left. The engine keeps it in settings.json, because the page has a new address every time.
const store = {later: null, get: (k, d) => SETTINGS[k] ?? d, set: (k, v) => { SETTINGS[k] = v; clearTimeout(store.later); store.later = setTimeout(() => ask("/api/settings", SETTINGS).catch(() => {}), 400); }};
const ICON = {
  Piano: "M3 4h14v12H3zm1.500 6v4.500h2.700V10H6V5.500H4.500zm4.200 0v4.500h2.600V10h-1V5.500h-.6V10zm4.100 0v4.500h2.700v-9H14V10z",
  Strings: "M10 2c1 0 1.200 1 1.200 2v3c2 .3 2.600 1.600 1.800 3 .2 1 1.500 1.500 1.500 3.700C14.500 16.500 12.500 18 10 18s-4.500-1.500-4.500-4.300C5.500 11.500 6.800 11 7 10c-.8-1.400-.2-2.700 1.800-3V4c0-1 .2-2 1.200-2z",
  Organ: "M3 7h2v10H3zM6 4h2v13H6zM9 2h2v15H9zM12 4h2v13h-2zM15 7h2v10h-2z",
  "Voices and winds": "M8 3h4a2 2 0 0 1 2 2v4a4 4 0 0 1-8 0V5a2 2 0 0 1 2-2zM4 9h1.500a4.500 4.500 0 0 0 9 0H16a6 6 0 0 1-5.200 5.900V18H9.200v-3.100A6 6 0 0 1 4 9z",
  Pads: "M2 12c2-6 4-6 6 0s4 6 6 0c1.300-4 2.600-5.300 4-4v2.500c-.9-.7-1.600.5-2.300 2.500-2.200 6.500-6.200 6.500-8.400 0C5.800 8.800 5 8.800 3.700 13H2z",
  "Bells and mallets": "M10 2a1.500 1.500 0 0 1 1.500 1.700C14 4.400 15 6.500 15 9c0 3 .8 4 2 5v1H3v-1c1.200-1 2-2 2-5 0-2.500 1-4.600 3.500-5.300A1.500 1.500 0 0 1 10 2zM8 16h4a2 2 0 0 1-4 0z",
  plugin: "M7 2h2v4h2V2h2v4h2v4a5 5 0 0 1-4 4.900V18H9v-3.100A5 5 0 0 1 5 10V6h2z",
  ambience: "M6 15a4 4 0 0 1-.5-8A5 5 0 0 1 15 8a3.500 3.500 0 0 1-.5 7z",
  mute: "M3 7.500h3.500L11 4v12l-4.500-3.500H3zM13 8l1-1 1.500 1.500L17 7l1 1-1.500 1.500L18 11l-1 1-1.500-1.500L14 12l-1-1 1.500-1.500z",
  solo: "M10 3a7 7 0 0 1 7 7v5a2 2 0 0 1-2 2h-2v-6h2v-1a5 5 0 0 0-10 0v1h2v6H5a2 2 0 0 1-2-2v-5a7 7 0 0 1 7-7z",
};
const GREEN = "#57b95f", BLUE = "#4d8fd6";

let library = [], song, sel = {track: null, region: null}, notesSel = new Set();
let head = 0, past = [], future = [], before = "", savedText = null, savedAs = null, focus = "line";
let regs = new Set();  // ids of all selected regions; sel.region is the one you see in the piano roll
let hearing = null;    // another version of the song, only to listen to: a suggested part, or a song in the library
const dirty = () => before !== savedText;  // not "was there an edit": undoing back to what was saved counts as saved
let pane = "roll", tool = "pointer", lastLength = null;
const inst = id => library.find(i => i.id === id);
const T = () => song.tracks.find(t => t.id === sel.track) || null;
const R = () => T()?.regions.find(r => r.id === sel.region) || null;
const bar = () => song.sig[0] * 4 / song.sig[1];
const unit = () => 4 / song.sig[1];
// The grid, finest first. Like GarageBand's it follows the zoom, and things land on the lines you can see.
const ladder = () => [...new Set([.125, .25, .5, pulse(), bar()])];
const visible = (w, room) => ladder().find(s => s * w >= room) || bar();
const LENGTHS = {.125: "1/32", .25: "1/16", .5: "1/8", 1: "1/4", 1.5: "1/4 dotted"};
const FINE = 1 / 96;
let snapping = true;
const step = (size, e) => snapping && !e?.ctrlKey && !e?.metaKey ? size : FINE;
// Where something dragged to beat b lands: the nearest line, or the place it came from if that is nearer.
const land = (b, from, size) => { const to = Math.round(b / size) * size; return Math.abs(b - from) < Math.abs(b - to) ? from : to; };
const pulse = () => song.sig[1] === 8 && song.sig[0] % 3 === 0 ? 1.5 : unit();  // what you tap your foot to
const upTo = (v, step) => Math.ceil(v / step - 1e-6) * step;

const KNOBS = {soft: .5, space: .5, swell: 0, tape: .1, echo: 0, chorus: 0, warmth: 0, attack: 0, release: .5};
const newTrack = (kind, name, more = {}) => ({id: uid(), kind, name, instrument: kind === "notes" ? "soft" : null, plugin: null, effect: null, file: null,
  volume: 1, pan: 0, mute: false, solo: false, knobs: {...KNOBS}, dyn: [], auto: {pan: [], space: [], soft: []}, eq: {by: "auto", bands: []}, regions: [], ...more});
// What songs from before these existed do not have yet.
function complete(s) {
  s.tempo ??= {on: false, points: []}; s.fade ??= {in: 0, out: 0}; s.markers ??= []; s.range ??= null; s.finish = {glue: 0, warmth: 0, width: 0, loud: null, level: 0, ...s.finish};
  for (const t of s.tracks) { t.dyn ??= []; t.auto = {pan: [], space: [], soft: [], ...t.auto}; t.knobs = {...KNOBS, ...{tape: 0}, ...t.knobs}; }
  return s;
}
const newRegion = (start, length, notes = []) => ({id: uid(), start, length, span: length, notes});
function blank() {
  const sig = store.get("sig", "6/8").split("/").map(Number), b = sig[0] * 4 / sig[1];
  return {name: "Untitled", bpm: 70, sig, beats: 16 * b, key: 2, scale: "dreamy", loop: false, range: null, markers: [], tempo: {on: false, points: []}, fade: {in: 0, out: 0}, finish: {glue: 0, warmth: 0, width: 0, loud: null, level: 0}, tracks: [newTrack("notes", "Soft Piano", {regions: [newRegion(0, 8 * b)]})]};
}

// ---- server and messages

async function ask(path, body) {
  let reply;
  try { reply = await fetch(path, body === undefined ? {} : {method: "POST", body: body instanceof Blob ? body : JSON.stringify(body)}); }
  catch { throw new Error("Continuum has stopped. Start it again; this page still has your song."); }
  if (!reply.ok) throw new Error((await reply.json()).error);
  return reply;
}
async function json(path, body) { return (await ask(path, body)).json(); }
let statusTimer;
function say(text, bad) {
  clearTimeout(statusTimer);
  for (const id of ["status", "homesay"]) { $(id).textContent = text; $(id).className = bad ? "bad" : ""; }
  if (text) statusTimer = setTimeout(() => say(""), bad ? 15000 : 6000);
}
const unsay = text => { if ($("status").textContent === text) say(""); };  // takes back its own message, never a newer one
const attempt = fn => async (...args) => { try { await fn(...args); } catch (e) { say(e.message, true); } };
const who = uid();  // this window
new EventSource("/api/alive?id=" + who);

// ---- changes and undo

let soundTimer;
// MuseScore needs a few seconds for its parts, so say what the wait is for.
async function waiting(work) {
  const slow = song.tracks.filter(t => t.kind === "notes" && !t.plugin && inst(t.instrument)?.muse); let said = false;
  const text = slow.length && `MuseScore is playing ${slow.length > 1 ? "your Muse Sounds tracks" : slow[0].name}…`, timer = setTimeout(() => { if (text) { said = true; say(text); } }, 900);
  try { return await work(); } finally { clearTimeout(timer); if (said) unsay(text); }
}
const refresh = attempt(() => waiting(() => Sound.changed()));
function changed() { clearTimeout(soundTimer); soundTimer = setTimeout(refresh, 160); draw(); }
// What an auto chord region listens to: every other part, repeats written out, counted from the region's start.
function chordEar(r) {
  const melody = [];
  for (const t of song.tracks) if (t.kind === "notes") for (const o of t.regions) if (!o.chords) for (let k = 0; k * o.length < o.span - 1e-6; k++) for (const n of o.notes) {
    const b = o.start + k * o.length + n[0] - r.start, stop = Math.min(b + n[1], o.start + Math.min(o.span, (k + 1) * o.length) - r.start);
    if (n[0] < o.length && stop > Math.max(b, 0) && b < r.length) melody.push([b, stop - b, n[2], n[3]]);
  }
  return {melody, key: song.key, steps: SCALES[song.scale], bar: bar(), pulse: pulse()};
}
function keepChords() {
  let any = false;
  for (const t of song.tracks) for (const r of t.regions) if (r.chords) {
    any = true;
    if (r.fills && song.beats > r.start + r.span + 1e-6) r.length = r.span = song.beats - r.start;
    Chords.update(r, chordEar(r));
  }
  if (any && notesSel.size) { const there = new Set(R()?.notes); notesSel = new Set([...notesSel].filter(n => there.has(n))); }
}
// A locked track cannot lose or change its notes, whichever way that is tried. Its sound can still be mixed.
function guard() {
  if (!before?.includes('"locked":true')) return;
  const old = JSON.parse(before); let held = null;
  old.tracks.forEach((o, i) => {
    if (!o.locked) return; const t = song.tracks.find(x => x.id === o.id);
    if (!t) { song.tracks.splice(i, 0, o); held = o.name; }
    else if (t.locked && JSON.stringify([t.regions, t.instrument, t.plugin]) !== JSON.stringify([o.regions, o.instrument, o.plugin])) { Object.assign(t, {regions: o.regions, instrument: o.instrument, plugin: o.plugin}); held = t.name; notesSel.clear(); }
  });
  if (held) { settle(); say(`${held} is locked. Right-click the track to unlock it.`, true); show(); }
}
function commit() {
  keepChords(); guard(); if (song.range) { const [a, b] = song.range.map(v => clamp(v, 0, song.beats)); song.range = b - a >= .25 && (a > 0 || b < song.beats) ? [a, b] : null; }
  Eq.auto(song.tracks, inst);
  const now = JSON.stringify(song);
  if (now === before) return;
  Sound.mix();
  past.push(before); while (past.length > 300 || past.length > 20 && past.length * now.length > 6e7) past.shift();
  future = []; before = now;
  changed(); buttons(); keepSoon();
}
function revive(text) {  // the song as it was in `text`; notes that are still the same stay selected
  const was = new Set([...notesSel].map(n => n.join())); song = JSON.parse(text); settle();
  notesSel = new Set((R()?.notes || []).filter(n => was.has(n.join())));
}
function travel(from, to) {
  if (!from.length || drag) return;
  to.push(before); before = from.pop(); revive(before);
  closeChord(); closeTempo(); eqPoint = null; show(); changed(); Sound.mix(); keepSoon();
}
function cancelDrag() { const k = drag.kind; drag = null; if (k !== "pan" && k !== "head") { const old = R()?.notes || [], picked_ = [...notesSel].map(n => old.indexOf(n)); revive(before); notesSel = new Set(picked_.map(i => R()?.notes[i]).filter(Boolean)); show(); } draw(); }
// A copy for the case that the program stops. It never touches the saved song.
let keepTimer, keptOnce = false;
function keepSoon() { clearTimeout(keepTimer); keepTimer = setTimeout(keepNow, 1200); title(); }
async function keepNow() {
  try { if (dirty() && !atHome()) { keptOnce = true; await ask("/api/keep", {id: who, song: JSON.parse(before), savedAs}); $("kept").textContent = "Not saved, but kept safe"; } else await forget(); }
  catch (e) { $("kept").textContent = "Not saved"; say(`The safety copy failed: ${e.message}`, true); }
}
async function forget() { clearTimeout(keepTimer); if (keptOnce) { keptOnce = false; await ask("/api/unkeep", {id: who}); } }
function title() { const on = dirty() && !atHome(); document.title = atHome() ? "Continuum" : `${on ? "• " : ""}${song.name} – Continuum`; if (!on) $("kept").textContent = savedAs ? "Saved" : ""; else if (!keptOnce) $("kept").textContent = "Not saved"; }
function settle() {  // keep the selection pointing at things that exist
  if (!T()) sel.track = song.tracks[0]?.id || null;
  if (!R()) sel.region = T()?.regions[0]?.id || null;
  const there = new Set(song.tracks.flatMap(t => t.regions.map(r => r.id))); regs = new Set([...regs].filter(id => there.has(id))); if (!regs.has(sel.region)) regs = new Set(sel.region ? [sel.region] : []);
}
function buttons() { $("undo").disabled = !past.length; $("redo").disabled = !future.length; }
function select(track, region) {
  if (sel.track === track && sel.region === region && regs.size < 2) return;
  if (sel.track !== track) eqPoint = null;
  if (sel.region !== region) notesSel.clear(); sel = {track, region}; regs = new Set(region ? [region] : []); settle(); show(); frame();
}
const chosen = () => song.tracks.flatMap(t => t.regions.filter(r => regs.has(r.id)).map(r => ({t, r})));  // all selected regions with their tracks

// ---- playing

const startPlaying = attempt(async () => {
  say("Getting the sound ready…");
  $("play").classList.add("on");
  try { clearTimeout(soundTimer); await waiting(() => Sound.play(head, song, store.get("countin", false) && (Sound.click || Input.recording))); unsay("Getting the sound ready…"); } finally { transport(); }
  tick();
});
function toggle() {
  if (Sound.playing || Sound.starting) { head = Sound.where() ?? head; Sound.stop(); Input.stopped(); transport(); draw(); }
  else { if (head >= song.beats - .01) head = 0; startPlaying(); }
}
function moveHead(b) { head = clamp(b, 0, song.beats); if (Sound.playing) Sound.seek(Math.min(head, song.beats - .01)); draw(); }
function tick() { if (Sound.playing) { const w = Sound.where(); if (w !== null) head = w; follow(); draw(); Mixer.meters(); requestAnimationFrame(tick); } else Mixer.meters(); }
function transport() {
  $("play").classList.toggle("on", Sound.playing);
  $("play").setAttribute("aria-label", Sound.playing ? "Stop" : "Play");
  $("playicon").setAttribute("d", Sound.playing ? "M5 5h10v10H5z" : "M5 3.5v13l11-6.5z");
}
function clock() {
  const b = Math.min(head, song.beats) + 1e-6, s = Tempo.map(song).time(head);
  $("pos").textContent = `${Math.floor(b / bar()) + 1} . ${Math.floor(b % bar() / unit()) + 1}`;
  if (song.tempo.on) $("bpm").value = Math.round(Tempo.at(song, head));
  $("clock").textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

// ---- drawing helpers

const line = $("line"), roll = $("roll"), lg = line.getContext("2d"), rg = roll.getContext("2d");
const RULER = 36, SPEED = 62, MARKS = 22, KEYS = 58, BARS = 26, LANE = 25;
const flags = () => song.markers.length ? MARKS : 0;
const under = () => RULER + flags() + (song.tempo.on ? SPEED : 0);  // where the tracks begin; the markers and the tempo track sit above them
const tall = t => t.small ? 36 : 80;
const rowTop = i => { let y = 0; for (let k = 0; k < i; k++) y += tall(song.tracks[k]); return y; };
const rowAt = y => { let below = 0; for (let i = 0; i < song.tracks.length; i++) if (y < (below += tall(song.tracks[i]))) return y < 0 ? -1 : i; return -1; };
let TOP = BARS;  // where the piano roll's rows begin; the chord names sit above them
const tv = {x: 0, y: 0, w: 22}, rv = {x: 0, y: 0, w: 58, h: 17};
let queued = false, drag = null, hover = null;
function draw() { if (!queued && song) { queued = true; requestAnimationFrame(() => { queued = false; $("zoomline").value = Math.log(tv.w); $("zoomroll").value = Math.log(rv.w); paintLine(); if (pane === "roll") paintRoll(); paintEq(); clock(); }); } }
function fit(canvas, g) {
  const b = canvas.getBoundingClientRect(), d = devicePixelRatio, w = Math.round(b.width * d), h = Math.round(b.height * d);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  g.setTransform(d, 0, 0, d, 0, 0);
  return [b.width, b.height];
}
const lx = b => b * tv.w - tv.x + 8, lb = x => (x + tv.x - 8) / tv.w;
const rx = b => KEYS + b * rv.w - rv.x, rb = x => (x - KEYS + rv.x) / rv.w;
const ry = p => TOP + (HIGH - p) * rv.h - rv.y, rp = y => clamp(HIGH - Math.floor((y - TOP + rv.y) / rv.h), LOW, HIGH);
const inKey = p => SCALES[song.scale].includes((p - song.key + 120) % 12);
const every = w => [1, 2, 4, 8, 16, 32, 64].find(k => k * bar() * w > 34) || 128;
function follow() {
  if (drag) return;
  const a = line.clientWidth, x = lx(head);
  if (x > a - 40 || x < 0) tv.x = head * tv.w - 40;
  const b = roll.clientWidth, y = rx(head), r = R();
  if (r && head >= r.start && head < r.start + r.span && (y > b - 40 || y < KEYS)) rv.x = head * rv.w - 40;
}
function playhead(g, x, top, h) {
  g.fillStyle = "#fff"; g.fillRect(x - .75, top, 1.5, h);
  g.beginPath(); g.moveTo(x - 6, top - 11); g.lineTo(x + 6, top - 11); g.lineTo(x + 6, top - 6); g.lineTo(x, top); g.lineTo(x - 6, top - 6); g.fill();
}

function paintLine() {
  const g = lg, [W, H] = fit(line, g), end = lx(song.beats);
  tv.x = clamp(tv.x, 0, Math.max(0, song.beats * tv.w + 260 - W));
  tv.y = clamp(tv.y, 0, Math.max(0, rowTop(song.tracks.length) + 30 - (H - under())));
  $("headlist").style.transform = `translateY(${-tv.y}px)`;
  g.fillStyle = "#2a2a2c"; g.fillRect(0, 0, W, H);
  song.tracks.forEach((t, i) => { g.fillStyle = t.id === sel.track ? "#37373b" : i % 2 ? "#2e2e30" : "#313134"; g.fillRect(0, under() + rowTop(i) - tv.y, W, tall(t) - 1); });
  const levels = bar() * tv.w > 7 ? ladder().filter(l => l >= lineGrid()) : [bar() * 4];
  levels.forEach((l, i) => { g.fillStyle = i === levels.length - 1 ? "#ffffff24" : "#ffffff10"; for (let k = Math.max(0, Math.floor(lb(0) / l)); lx(k * l) < W; k++) g.fillRect(lx(k * l), RULER, 1, H); });
  song.tracks.forEach((t, i) => {
    const y = under() + rowTop(i) - tv.y;
    if (y > H || y + tall(t) < under()) return;
    const quiet = t.mute || song.tracks.some(o => o.solo) && !t.solo;
    g.globalAlpha = quiet ? .4 : 1;
    if (t.kind === "ambience") { if (t.file) place(g, t, y, end); }
    else for (const r of t.regions) region(g, t, r, y);
    g.globalAlpha = 1;
    if (curves) { if (LANES[lane].fits(t)) loudLane(g, t, y, W, end); } else if (t.dyn.length) loudLine(g, t, y, W, end, "#ffffff80", 1.2);
  });
  g.fillStyle = "#0000004d"; g.fillRect(end, RULER, W, H);
  if (song.tempo.on) speedLane(g, W, end);
  if (flags()) markerLane(g, W, end);
  g.fillStyle = "#3b3b3e"; g.fillRect(0, 0, W, RULER);
  const [ca, cz] = song.range || [0, song.beats]; g.fillStyle = "#525256"; g.fillRect(lx(0), 2, end - lx(0), 9); if (song.loop || song.range) { g.fillStyle = song.loop ? "#e2bd3b" : "#86763a"; g.beginPath(); g.roundRect(lx(ca), 2, lx(cz) - lx(ca), 9, 3); g.fill(); }
  g.fillStyle = "#111"; g.fillRect(0, RULER - 1, W, 1);
  g.font = "11px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  for (let i = 0, e = every(tv.w); lx(i * bar()) < W; i += e) { const x = lx(i * bar()); g.fillStyle = "#6b6b70"; g.fillRect(x, 14, 1, RULER - 14); g.fillStyle = "#c9c9cd"; g.fillText(i + 1, x + 4, 22); }
  g.fillStyle = "#c9c9cd"; g.beginPath(); g.moveTo(end, 13); g.lineTo(end, 26); g.lineTo(end - 9, 19.5); g.fill();
  beats(g, lx, tv, 0, W, 14, RULER, 22);
  if (drag?.kind === "box" && drag.on === "line") marquee(g);
  if (drag?.on === "line" && drag.guide != null) guide(g, lx(drag.guide), RULER, H);
  playhead(g, lx(head), RULER, H);
}
function guide(g, x, top, H) { g.fillStyle = "#f5d142"; g.fillRect(x - .5, top, 1.5, H); }  // where the thing you are dragging will land
function beats(g, tox, v, from, W, top, bottom, y) {  // the ruler between the bar numbers: ticks, then 1.2, 1.3 once there is room
  const l = visible(v.w, 16), named = unit() * v.w > 46 ? unit() : pulse() * v.w > 46 ? pulse() : 0;
  if (l >= bar()) return;
  for (let k = Math.max(0, Math.floor((v.x - 60) / v.w / l)); tox(k * l) < W; k++) {
    const b = k * l, in_ = b % bar(), x = tox(b); if (in_ < 1e-6 || bar() - in_ < 1e-6 || x < from) continue;
    const big = named && Math.abs(in_ / named - Math.round(in_ / named)) < 1e-6;
    g.fillStyle = "#66666b"; g.fillRect(x, bottom - (big ? 12 : 8), 1, big ? 12 : 8);
    if (big) { g.fillStyle = "#8f8f94"; g.fillText(`${Math.floor(b / bar() + 1e-6) + 1}.${Math.round(in_ / unit()) + 1}`, x + 4, y); }
  }
}
function region(g, t, r, y) {
  const on = regs.has(r.id), h = tall(t) - 7, c = paint(t);
  for (let k = 0; k * r.length < r.span - 1e-6; k++) {
    const x = lx(r.start + k * r.length), w = Math.min(r.length, r.span - k * r.length) * tv.w - 1;
    g.save();
    g.beginPath(); g.roundRect(x, y + 3, Math.max(3, w), h, 5); g.clip();
    g.fillStyle = k ? c.again : on ? c.lit : c.main; g.fillRect(x, y + 3, w, h);
    if (!k) { g.fillStyle = on ? c.pale : c.deep; g.fillRect(x, y + 3, w, 15); g.fillStyle = on ? c.ink : c.soft; g.font = "11px 'Segoe UI', sans-serif"; g.textBaseline = "middle"; 
      let shown = 0; if (r.chords) for (const c of r.chords) { const name = Chords.label(c); if (g.measureText(name).width + 8 < c.length * tv.w) { g.fillText(name, x + c.start * tv.w + 5, y + 11); shown++; } }
      if (!shown) g.fillText(t.name, x + 6, y + 11); }
    let hi = 0, lo = 127; for (const n of r.notes) { if (n[2] > hi) hi = n[2]; if (n[2] < lo) lo = n[2]; } hi += 2; lo -= 2; const area = h - 22;
    g.fillStyle = on && !k ? c.ink : c.soft;
    for (const n of r.notes) if (n[0] > -1e-6 && n[0] < r.length && x + n[0] * tv.w < line.clientWidth && x + (n[0] + n[1]) * tv.w > 0) g.fillRect(x + n[0] * tv.w, y + 21 + (hi - n[2]) / Math.max(12, hi - lo) * area, Math.max(1.5, n[1] * tv.w - 1), 2.2);
    g.restore();
    if (on && r.id === sel.region && !k && regs.size > 1) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.roundRect(x + .75, y + 3.75, Math.max(3, w) - 1.5, h - 1.5, 5); g.stroke(); }  // the one in the piano roll
  }
}
// Shades of a track's colour. Green is what every track had before there was a choice.
const HUES = {Green: null, Teal: 172, Sky: 202, Violet: 262, Pink: 325, Red: 4, Orange: 28, Gold: 46};
const SHADES = new Map([[null, {main: "#4aa552", lit: "#72d07a", again: "#3b7d42", deep: "#2f7237", pale: "#e9f8ea", ink: "#164a1d", soft: "#d3f0d5"}]]);
function paint(t) { const h = t.hue ?? null; if (!SHADES.has(h)) { const c = (s, l) => `hsl(${h} ${s}% ${l}%)`; SHADES.set(h, {main: c(42, 47), lit: c(56, 65), again: c(36, 36), deep: c(42, 31), pale: c(60, 94), ink: c(54, 19), soft: c(54, 88)}); } return SHADES.get(h); }
function place(g, t, y, end) {
  const x = lx(0), w = end - x - 1, h = tall(t) - 7, wave = Sound.wave(t.id);
  g.save(); g.beginPath(); g.roundRect(x, y + 3, w, h, 5); g.clip();
  g.fillStyle = t.id === sel.track ? "#73aeec" : BLUE; g.fillRect(x, y + 3, w, h);
  g.fillStyle = "#24507f"; g.fillRect(x, y + 3, w, 15);
  g.fillStyle = "#dcebfb"; g.font = "11px 'Segoe UI', sans-serif"; g.textBaseline = "middle"; g.fillText(t.file, Math.max(x, 0) + 6, y + 11);
  if (wave) { g.fillStyle = "#1c4470"; const mid = y + 18 + (h - 15) / 2, m = Tempo.map(song); for (let i = Math.max(0, x | 0); i < Math.min(line.clientWidth, x + w); i++) { const v = (wave.peaks[Math.floor((m.time(lb(i)) - wave.from) / wave.seconds * wave.peaks.length)] || 0) * (h - 20) / 2; g.fillRect(i, mid - v, 1, v * 2 + .5); } }
  g.restore();
}
// The names of the chords, right under the bar numbers. They show whichever part you are editing.
const chordTrack = () => T()?.regions.some(r => r.chords) ? T() : song.tracks.find(t => t.regions.some(r => r.chords)) || null;
function* chips() {
  const t = chordTrack(); if (!t) return;
  for (const r of t.regions) if (r.chords) for (let k = 0; k * r.length < r.span - 1e-6; k++) for (let i = 0; i < r.chords.length; i++) {
    const c = r.chords[i], from = r.start + k * r.length + c.start; if (from < r.start + r.span - 1e-6) yield {t, r, i, c, k, from, to: Math.min(r.start + r.span, from + c.length)};
  }
}
function chordLane(g, W) {
  g.fillStyle = "#2f2f32"; g.fillRect(KEYS, BARS, W, LANE);
  g.save(); g.font = "600 12px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  for (const {c, r, i, k, from, to} of chips()) {
    const x = rx(from), w = rx(to) - x - 2; if (x + w < KEYS || x > W) continue;
    const mine = c.by !== "auto", now = head >= from && head < to, open = chordOpen?.r === r && chordOpen.i === i, name = Chords.label(c);
    g.globalAlpha = k ? .55 : 1; g.fillStyle = now ? "#dff3e0" : mine ? "#d9b84a" : "#5f8f66";
    g.beginPath(); g.roundRect(x + 1, BARS + 3, Math.max(2, w), LANE - 6, 4); g.fill();
    if (open) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); }
    const left = Math.max(x, KEYS) + 7, room = x + w - left - 3; g.fillStyle = now || mine ? "#1b1b1d" : "#f1f8f1";
    if (g.measureText(name).width <= room) g.fillText(name + (c.by === "notes" && room > g.measureText(name).width + 34 ? " yours" : ""), left, BARS + LANE / 2 + .5);
    g.globalAlpha = 1;
  }
  g.restore();
}
function hitChip(x) {
  let hit = null;
  for (const c of chips()) {
    const a = rx(c.from), z = rx(c.to), grip = Math.min(7, (z - a) / 4);
    if (!c.k && Math.abs(x - z) <= grip) return {...c, edge: true};  // its right end; the next chord's left end is the same line
    if (x >= a && x < z) hit = c;
  }
  return hit;
}
function marquee(g) { g.fillStyle = "#ffffff1c"; g.strokeStyle = "#fff"; g.lineWidth = 1; const a = [Math.min(drag.x, drag.nx), Math.min(drag.y, drag.ny), Math.abs(drag.nx - drag.x), Math.abs(drag.ny - drag.y)]; g.fillRect(...a); g.strokeRect(...a); }

function paintRoll() {
  const g = rg, [W, full] = fit(roll, g), H = full - velTall(), t = T(), r = R(); TOP = BARS + (chordTrack() ? LANE : 0);
  rv.x = clamp(rv.x, 0, Math.max(0, song.beats * rv.w + 200 - (W - KEYS)));
  rv.y = clamp(rv.y, 0, Math.max(0, (HIGH - LOW + 1) * rv.h - (H - TOP)));
  g.fillStyle = "#29292b"; g.fillRect(0, 0, W, H);
  g.font = "13px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  if (!t || t.kind !== "notes" || !r) {
    g.fillStyle = "#a9a9ad"; g.textAlign = "center";
    g.fillText(!t ? "Add a track to begin" : t.kind === "ambience" ? "Ambience has no notes. Choose its recording in the Library." : "Double-click the track above to make a region", W / 2, H / 2);
    g.textAlign = "left"; return;
  }
  const a = rx(r.start), z = rx(r.start + r.length), far = rx(r.start + r.span);
  for (let p = LOW; p <= HIGH; p++) {
    const y = ry(p);
    if (y + rv.h < TOP || y > H) continue;
    // Rows are only ever light for white keys and dark for black ones; nothing else may change that.
    g.fillStyle = NAMES[p % 12].length > 1 ? "#252527" : "#47474b"; g.fillRect(KEYS, y, W, rv.h - 1);
    if (hover === p) { g.fillStyle = "#ffffff24"; g.fillRect(KEYS, y, W, rv.h - 1); }
  }
  const lines = (step, color) => { if (step * rv.w < 6) return; g.fillStyle = color; for (let i = Math.max(0, Math.floor(rb(KEYS) / step)); rx(i * step) < W; i++) if (rx(i * step) >= KEYS) g.fillRect(rx(i * step), TOP, 1, H); };
  const size = grid(), name = `Auto (${LENGTHS[visible(rv.w, 18)] || "1 bar"})`, auto = $("grid").options[0];
  if (auto.textContent !== name) auto.textContent = name;
  lines(size, "#ffffff16"); for (const l of ladder()) if (l > size && l < bar()) lines(l, l === pulse() ? "#ffffff2e" : "#ffffff10"); lines(bar(), "#ffffff78");
  g.save(); g.beginPath(); g.rect(KEYS, TOP, W, H); g.clip();
  g.fillStyle = "#00000052"; g.fillRect(KEYS, TOP, a - KEYS, H); g.fillRect(Math.max(KEYS, z), TOP, W, H);
  for (const o of t.regions) for (let k = 0; k * o.length < o.span - 1e-6; k++) if (o !== r || k) for (const n of o.notes) if (n[0] > -1e-6 && n[0] < o.length) bit(g, o.start + k * o.length + n[0], n, .3, false);
  if (ghosts) for (const o of song.tracks) if (o !== t) for (const q of o.regions) for (let k = 0; k * q.length < q.span - 1e-6; k++) for (const n of q.notes) if (n[0] > -1e-6 && n[0] < q.length) ghost(g, q.start + k * q.length + n[0], n);
  for (const n of r.notes) if (n[0] > -1e-6 && n[0] < r.length) bit(g, r.start + n[0], n, 1, notesSel.has(n));
  g.fillStyle = GREEN; g.fillRect(a - 1, TOP, 2, H); g.fillRect(z - 1, TOP, 2, H);
  if (drag?.kind === "box" && drag.on === "roll") marquee(g);
  if (drag?.on === "roll" && drag.guide != null) guide(g, rx(drag.guide), TOP, H);
  g.fillStyle = "#fff"; if (rx(head) >= KEYS) g.fillRect(rx(head) - .75, TOP, 1.5, H);
  g.restore();
  g.fillStyle = "#3b3b3e"; g.fillRect(0, 0, W, TOP);
  g.save(); g.beginPath(); g.rect(KEYS, 0, W, TOP); g.clip();
  if (TOP > BARS) chordLane(g, W);
  g.fillStyle = "#57b95f"; g.fillRect(a, BARS - 5, z - a, 4); g.fillStyle = "#3b7d42"; g.fillRect(z, BARS - 5, far - z, 4);
  g.font = "11px 'Segoe UI', sans-serif"; g.fillStyle = "#c9c9cd";
  for (let i = 0, e = every(rv.w); rx(i * bar()) < W; i += e) g.fillText(i + 1, rx(i * bar()) + 4, 10);
  beats(g, rx, rv, KEYS, W, 0, BARS - 5, 10);
  if (rx(head) >= KEYS - 6) playhead(g, rx(head), BARS, TOP);
  g.restore();
  const now = new Set(); if (Sound.playing) for (const n of r.notes) { const b = r.start + n[0]; if (head >= b && head < b + n[1]) now.add(n[2]); }
  g.save(); g.beginPath(); g.rect(0, TOP, KEYS, H); g.clip();
  for (let p = LOW; p <= HIGH; p++) {
    const y = ry(p), black = NAMES[p % 12].length > 1;
    if (y + rv.h < TOP || y > H) continue;
    const lit = now.has(p) || hover === p;
    if (black) {  // the white behind a black key belongs half to each neighbour, as on a real piano
      g.fillStyle = "#e9e9ea"; g.fillRect(0, y - 1, KEYS - 2, rv.h + 1);
      g.fillStyle = "#8d8d92"; g.fillRect(0, y + rv.h / 2 - .5, KEYS - 2, 1);
      g.fillStyle = lit ? GREEN : "#1d1d1f"; g.fillRect(0, y, KEYS * .62, rv.h - 1);
      if (lit) { g.beginPath(); g.moveTo(KEYS * .62 + 4, y + rv.h / 2 - 4); g.lineTo(KEYS * .62 + 11, y + rv.h / 2); g.lineTo(KEYS * .62 + 4, y + rv.h / 2 + 4); g.fill(); }
    } else {
      g.fillStyle = lit ? GREEN : "#e9e9ea"; g.fillRect(0, y, KEYS - 2, rv.h);
      if (p % 12 === 0 || p % 12 === 5) { g.fillStyle = "#8d8d92"; g.fillRect(0, y + rv.h - 1, KEYS - 2, 1); }  // B-C and E-F touch
    }
    const home = p % 12 === 0;
    g.fillStyle = black ? (lit ? "#10240f" : "#b9b9be") : home || lit ? "#111" : "#77777c"; g.font = `${home || lit ? "600 " : ""}10.5px 'Segoe UI', sans-serif`;
    g.fillText(NAMES[p % 12] + (home || lit ? Math.floor(p / 12) - 1 : ""), black ? 6 : 36, y + rv.h / 2);
    if ($("lock").checked && inKey(p)) { g.fillStyle = "#2f8f3a"; g.beginPath(); g.arc(black ? 30 : KEYS - 7, y + rv.h / 2, 2, 0, 7); g.fill(); }  // the notes of the key
  }
  g.restore();
  if (velTall()) velLane(g, W, H, r);
}
// ---- how hard each note is hit, under the notes
let ghosts = false, velOpen = false;
const velTall = () => velOpen && T()?.kind === "notes" && R() ? 78 : 0, velTop = () => roll.clientHeight - velTall(), velY = v => velTop() + 71 - v * 60, yVel = y => clamp((velTop() + 71 - y) / 60, 1 / 127, 1);
function velLane(g, W, H, r) {
  g.fillStyle = "#1f1f21"; g.fillRect(0, H, W, 78); g.fillStyle = "#111"; g.fillRect(0, H, W, 1); g.font = "10px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  for (const v of [127, 64, 1]) { const y = velY(v / 127); g.fillStyle = "#ffffff14"; g.fillRect(KEYS, y, W, 1); g.fillStyle = "#a9a9ad"; g.textAlign = "right"; g.fillText(v, KEYS - 8, y); g.textAlign = "left"; }
  g.save(); g.beginPath(); g.rect(KEYS, H, W, 78); g.clip();
  for (const n of r.notes) {
    const x = rx(r.start + n[0]), on = notesSel.has(n); if (n[0] < -1e-6 || n[0] >= r.length || x < KEYS - 5 || x > W + 5) continue;
    const y = velY(n[3]); g.fillStyle = on ? "#fff" : notesSel.size ? "#57b95f80" : GREEN; g.fillRect(x, y, 2, velY(0) - y); g.beginPath(); g.arc(x + 1, y, on ? 4 : 3.2, 0, 7); g.fill();
  }
  if (drag?.kind === "ramp") { g.strokeStyle = "#f0c94a"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(drag.x, drag.y); g.lineTo(drag.nx, drag.ny); g.stroke(); }
  g.restore();
}
// Drag the head of a stem, or draw a line across several to make them rise or fall.
function velDown(x, y) {
  const r = R(), near = Edit.seen(r).filter(n => Math.abs(rx(r.start + n[0]) - x) < 6).sort((a, b) => Math.abs(velY(a[3]) - y) - Math.abs(velY(b[3]) - y))[0], from = new Map(r.notes.map(n => [n, n[3]]));
  if (near) drag = {kind: "vel", on: "roll", x, y, n: near, all: notesSel.has(near) ? [...notesSel] : Edit.seen(r).filter(n => Math.abs(n[0] - near[0]) < 1e-3 && (n === near || Math.abs(n[3] - near[3]) < 1e-3)), from};
  else drag = {kind: "ramp", on: "roll", x, y, nx: x, ny: y, from};
}
function velMove(d, x, y) {
  const r = R(); if (d.kind === "vel") { const by = Edit.speed(yVel(y)) - Edit.speed(d.from.get(d.n)); for (const n of d.all) n[3] = Edit.loud(Edit.speed(d.from.get(n)) + by); inspector(d.n); return; }
  d.nx = x; d.ny = y; const [a, z] = d.x < x ? [[d.x, d.y], [x, y]] : [[x, y], [d.x, d.y]];
  for (const n of Edit.seen(r)) { const at = rx(r.start + n[0]); n[3] = at >= a[0] - 1 && at <= z[0] + 1 && (!notesSel.size || notesSel.has(n)) ? Edit.loud(127 * yVel(a[1] + (z[1] - a[1]) * (z[0] > a[0] ? clamp((at - a[0]) / (z[0] - a[0]), 0, 1) : 0))) : d.from.get(n); }
}
function ghost(g, b, n) { const x = rx(b), w = Math.max(3, n[1] * rv.w - 1), y = ry(n[2]); if (x + w < KEYS || x > roll.clientWidth || y > roll.clientHeight || y + rv.h < TOP) return; g.fillStyle = "#b9b9d61c"; g.strokeStyle = "#b9b9d65c"; g.lineWidth = 1; g.beginPath(); g.roundRect(x + .5, y + 1, w, rv.h - 3, 3); g.fill(); g.stroke(); }
function bit(g, b, n, alpha, on) {
  const x = rx(b), w = Math.max(4, n[1] * rv.w - 1), y = ry(n[2]), h = rv.h - 1.5;
  if (x + w < KEYS || x > roll.clientWidth || y > roll.clientHeight || y + h < TOP) return;
  g.globalAlpha = alpha;
  g.fillStyle = on ? "#eafbeb" : `hsl(${128 - 78 * Math.max(0, n[3] - .4)} 52% ${42 + n[3] * 18}%)`;
  g.beginPath(); g.roundRect(x, y + .5, w, h, 3); g.fill();
  g.fillStyle = on ? "#2f7237" : "#1c3d20"; if (w > 9) g.fillRect(x + 3, y + h - 2.5, (w - 6) * n[3], 2);  // how hard it is hit
  if (on) { g.strokeStyle = "#fff"; g.lineWidth = 1.2; g.stroke(); }
  const name = NAMES[n[2] % 12] + (Math.floor(n[2] / 12) - 1);
  if (w > name.length * 7 + 8) { g.font = "600 10.5px 'Segoe UI', sans-serif"; g.fillStyle = on ? "#1c4a22" : "#0c2410"; g.fillText(name, Math.max(x, KEYS) + 5, y + h / 2); }
  g.globalAlpha = 1;
}

// ---- tracks area

const at = (c, e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
const lineGrid = () => visible(tv.w, 16);
function hitRegion(x, y) {
  const deep = y - under() + tv.y, i = y < under() ? -1 : rowAt(deep), t = song.tracks[i], b = lb(x);
  if (!t) return {t: null, r: null};
  for (const r of [...t.regions].reverse()) if (b >= r.start && b <= r.start + r.span) {
    const edge = Math.min(10, r.span * tv.w / 3), top = deep - rowTop(i) < tall(t) / 2;
    if (!r.chords && r.span <= r.length + 1e-6 && !top && (b - r.start) * tv.w < Math.min(7, edge)) return {t, r, part: "front"};
    return {t, r, part: (r.start + r.span - b) * tv.w < edge ? (top ? "loop" : "size") : "move"};
  }
  return {t, r: null};
}
// ---- the cycle bar and the markers
function cycleHit(x) { if (!song.range) return "new"; const [a, z] = song.range.map(lx); return Math.abs(x - a) < 6 ? "from" : Math.abs(x - z) < 6 ? "to" : x > a && x < z ? "move" : "new"; }
function cycleDrag(d, x, e) {
  if (!d.went && Math.abs(x - d.x) < 4) return; d.went = true;
  const size = step(lineGrid(), e), on = v => clamp(Math.round(v / size) * size, 0, song.beats), b = lb(x); let [a, z] = d.o || [on(lb(d.x)), on(lb(d.x))];
  if (d.part === "move") { const by = clamp(on(a + b - lb(d.x)) - a, -a, song.beats - z); a += by; z += by; } else if (d.part === "from") a = on(b); else if (d.part === "to") z = on(b); else { a = on(lb(d.x)); z = on(b); }
  if (z < a) [a, z] = [z, a]; song.range = [a, z]; song.loop = true; d.guide = d.part === "from" || d.part === "move" ? a : on(b); $("cycle").classList.add("on");
}
const markerAt = x => [...song.markers].reverse().find(m => x > lx(m.at) - 5 && x < lx(m.at) + 90 && lb(x) < (song.markers.find(o => o.at > m.at)?.at ?? Infinity));
function markerLane(g, W, end) {
  g.fillStyle = "#262628"; g.fillRect(0, RULER, W, MARKS); g.font = "600 11px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  song.markers.forEach((m, i) => { const x = lx(m.at), z = Math.min(end, lx(song.markers[i + 1]?.at ?? song.beats)); if (z < 0 || x > W) return; g.fillStyle = i % 2 ? "#4b4260" : "#5a4c78"; g.fillRect(x, RULER + 1, z - x - 1, MARKS - 3); g.fillStyle = "#c9b8f0"; g.fillRect(x, RULER + 1, 2.5, MARKS - 3); g.save(); g.beginPath(); g.rect(x, RULER, z - x - 4, MARKS); g.clip(); g.fillStyle = "#efe9ff"; g.fillText(m.name, Math.max(x, 0) + 8, RULER + MARKS / 2); g.restore(); });
  g.fillStyle = "#111"; g.fillRect(0, RULER + MARKS - 1, W, 1);
}
function nameMarker(m, made) {
  const input = el("input", {type: "text", value: m.name, maxLength: 40, ariaLabel: "Name of the marker"}), ok = () => { m.name = input.value.trim() || "Marker"; if (made) { song.markers.push(m); song.markers.sort((a, b) => a.at - b.at); } $("dialog").close(); commit(); show(); };
  input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); ok(); } };
  popup(made ? `New marker at ${placeName(m.at)}` : "Marker", el("p", {}, input), el("div", {className: "looks"}, ...["Intro", "Theme", "Build", "Climax", "Rest", "Outro"].map(n => el("button", {textContent: n, onclick: () => { input.value = n; ok(); }}))), row(closer(), el("button", {className: "main", textContent: made ? "Add" : "Rename", onclick: ok})));
  input.focus(); input.select();
}
function addMarker(b = head) { const at = Math.round(b / bar()) * bar(), there = song.markers.find(m => Math.abs(m.at - at) < .01); if (at >= song.beats) { say("Markers go inside the song."); return; } nameMarker(there || {at, name: ["Intro", "Theme", "Build", "Climax", "Outro"][song.markers.length] || "Section"}, !there); }
function rulerMenu(x) {
  const b = clamp(lb(x), 0, song.beats), m = flags() ? markerAt(x) : null, act = (text, fn) => el("button", {textContent: text, onclick: () => { $("dialog").close(); fn(); }}), list = chosen();
  popup(m ? m.name : placeName(Math.floor(b / bar()) * bar()).replace("b", "B"), el("div", {className: "list"},
    ...(m ? [act("Go here", () => moveHead(m.at)), act("Cycle this section", () => { song.range = [m.at, song.markers.find(o => o.at > m.at)?.at ?? song.beats]; song.loop = true; commit(); show(); }), act("Rename the marker…", () => nameMarker(m)), act("Remove the marker", () => { song.markers = song.markers.filter(o => o !== m); commit(); show(); })] : [act("Add a marker here…", () => addMarker(Math.floor(b / bar() + 1e-6) * bar()))]),
    ...(list.length ? [act("Cycle the selected regions", () => { song.range = [Math.min(...list.map(o => o.r.start)), Math.max(...list.map(o => o.r.start + o.r.span))]; song.loop = true; commit(); show(); })] : []),
    ...(song.range ? [act("Cycle the whole song", () => { song.range = null; song.loop = true; commit(); show(); })] : []), act("Go to a bar…", goToBar)), row(closer()));
}
function goToBar() { const n = el("input", {type: "number", min: 1, max: Math.ceil(song.beats / bar()), value: Math.floor(head / bar()) + 1, ariaLabel: "Bar"}), go = () => { $("dialog").close(); moveHead((clamp(Math.round(Number(n.value) || 1), 1, Math.ceil(song.beats / bar())) - 1) * bar()); follow(); draw(); }; n.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(); } }; popup("Go to a bar", el("p", {}, n), row(closer(), el("button", {className: "main", textContent: "Go", onclick: go}))); n.focus(); n.select(); }
line.addEventListener("pointerdown", e => {
  focus = "line"; line.focus(); if (drag) return;
  const [x, y] = at(line, e); line.setPointerCapture(e.pointerId);
  if (e.button === 1) { e.preventDefault(); drag = {kind: "pan", on: "line", x, y, vx: tv.x, vy: tv.y}; return; }
  if (y < RULER) {
    if (e.button === 2) return rulerMenu(x); if (e.button) return;
    if (Math.abs(x - lx(song.beats) + 4) < 9 && y > 11) drag = {kind: "end", on: "line"};
    else if (y < 12 && lb(x) <= song.beats) drag = {kind: "cycle", on: "line", x, y, part: cycleHit(x), o: song.range && [...song.range]};
    else { drag = {kind: "head", on: "line"}; moveHead(lb(x)); }
    return;
  }
  if (y < RULER + flags()) { const m = markerAt(x); if (e.button === 2) rulerMenu(x); else if (m && Math.abs(x - lx(m.at)) < 90) drag = {kind: "marker", on: "line", x, y, m, o: {at: m.at}}; return; }
  if (y < under()) { if (!e.button || e.button === 2) speedDown(e, x, y); return; }
  const h = hitRegion(x, y);
  if (!h.t) { if (!e.button) drag = {kind: "box", on: "line", x, y, nx: x, ny: y, keep: new Set(e.shiftKey ? regs : [])}; return; }
  if (curves) { loudDown(e, h.t, x, y); return; }
  if (h.r && (e.shiftKey || e.ctrlKey || e.metaKey) && !e.button) {  // add to the selection, or take out of it
    if (regs.has(h.r.id) && regs.size > 1) { regs.delete(h.r.id); if (sel.region === h.r.id) { const o = chosen()[0]; sel = {track: o.t.id, region: o.r.id}; } } else { regs.add(h.r.id); sel = {track: h.t.id, region: h.r.id}; }
    notesSel.clear(); show(); return;
  }
  if (h.r && regs.has(h.r.id) && regs.size > 1) { if (sel.region !== h.r.id) { sel = {track: h.t.id, region: h.r.id}; notesSel.clear(); show(); } }
  else select(h.t.id, h.r?.id || h.t.regions[0]?.id || null);
  if (e.button === 2) { if (h.r) regionMenu(h.t, h.r); else trackMenu(h.t); return; }
  if (!h.r) { drag = {kind: "box", on: "line", x, y, nx: x, ny: y, keep: new Set(e.shiftKey ? regs : [])}; return; }
  if (h.t.locked) return;
  let r = h.r, all = h.part === "move" ? chosen().filter(o => !o.t.locked) : [{t: h.t, r}];
  if (e.altKey && h.part === "move") { all = all.map(o => { const c = {...structuredClone(o.r), id: uid(), fills: false}; o.t.regions.push(c); if (o.r === h.r) r = c; return {t: o.t, r: c}; }); regs = new Set(all.map(o => o.r.id)); sel.region = r.id; }
  drag = {kind: h.part, on: "line", x, y, r, t: h.t, was: structuredClone(r), all: all.map(o => ({...o, start: o.r.start})), o: {start: r.start, length: r.length, span: r.span}};
});
line.addEventListener("pointermove", e => {
  const [x, y] = at(line, e);
  if (!drag || drag.on !== "line") {
    const h = hitRegion(x, y);
    if (y < RULER + flags() && (y < 12 && lb(x) <= song.beats || y >= RULER)) { line.style.cursor = y < 12 ? {from: "ew-resize", to: "ew-resize", move: "grab", new: "text"}[cycleHit(x)] : markerAt(x) ? "grab" : "default"; line.title = y < 12 ? "Click for cycle on or off. Drag to cycle only a part; double-click for the whole song again." : ""; return; }
    if (curves && h.t && y >= under()) { line.style.cursor = loudHit(h.t, x, y) ? "grab" : "copy"; line.title = ""; return; }
    line.style.cursor = y < RULER ? (Math.abs(x - lx(song.beats) + 4) < 9 && y > 11 ? "ew-resize" : "default") : y < under() ? (speedHit(x, y) ? "grab" : "pointer") : h.r ? {loop: "alias", size: "ew-resize", front: "ew-resize", move: h.t.locked ? "not-allowed" : "grab"}[h.part] : "default";
    line.title = h.r ? {loop: "Drag to repeat this region", size: "Drag to change its length", front: "Drag to change where it begins", move: ""}[h.part] : "";
    return;
  }
  const d = drag, db = (x - d.x) / tv.w, to = from => d.guide = land(from + db, from, step(lineGrid(), e));
  if (d.kind === "pan") { tv.x = d.vx - (x - d.x); tv.y = d.vy - (y - d.y); }
  else if (d.kind === "head") moveHead(lb(x));
  else if (d.kind === "cycle") cycleDrag(d, x, e);
  else if (d.kind === "marker") { if (Math.abs(x - d.x) > 3) d.went = true; if (d.went) { const at = clamp(to(d.o.at), 0, song.beats - .25); if (!song.markers.some(m => m !== d.m && Math.abs(m.at - at) < .01)) d.m.at = at; song.markers.sort((a, b) => a.at - b.at); } }
  else if (d.kind === "box") {
    d.nx = x; d.ny = y; if (Math.hypot(x - d.x, y - d.y) > 3) d.went = true; if (!d.went) return;
    const [a, z] = [lb(Math.min(x, d.x)), lb(Math.max(x, d.x))], [top, low] = [Math.min(y, d.y), Math.max(y, d.y)].map(v => v - under() + tv.y); regs = new Set(d.keep);
    song.tracks.forEach((t, i) => { if (rowTop(i) < low && rowTop(i) + tall(t) > top) for (const r of t.regions) if (r.start < z && r.start + r.span > a) regs.add(r.id); });
  }
  else if (d.kind === "speed") speedDrag(d, x, y, to);
  else if (d.kind === "loud") loudDrag(d, x, y, to, e);
  else if (d.kind === "end") { song.beats = clamp(Math.round(lb(x) / bar()) * bar(), bar(), limit()); head = Math.min(head, song.beats); }
  else if (d.kind === "move") {
    if (Math.hypot(x - d.x, y - d.y) > 3) d.went = true; if (!d.went) return;
    const by = Math.max(to(d.o.start) - d.o.start, -Math.min(...d.all.map(o => o.start))); for (const o of d.all) o.r.start = o.start + by; d.guide = d.r.start;
    const row = song.tracks[rowAt(y - under() + tv.y)];
    if (d.all.length === 1 && row && row !== d.t && row.kind === "notes" && !row.locked) { d.t.regions = d.t.regions.filter(r => r !== d.r); row.regions.push(d.r); d.t = row; sel.track = row.id; heads(); }
  } else if (d.kind === "front") Edit.trimStart(d.r, d.was, d.guide = clamp(to(d.o.start), 0, d.o.start + d.o.length - .125));
  else if (d.kind === "size") { d.r.length = Math.max(Math.min(unit(), d.o.length), to(d.o.start + Math.min(d.o.length, d.o.span)) - d.o.start); d.r.span = d.o.span > d.o.length ? Math.max(d.r.length, d.o.span) : d.r.length; }
  else if (d.kind === "loop") d.r.span = Math.max(d.r.length, to(d.o.start + d.o.span) - d.r.start);
  draw();
});
const limit = () => Math.floor(Tempo.map(song).beat(900) / bar() + 1e-6) * bar();
function reach() {  // the song grows to hold what is in it
  const end = Math.max(0, ...song.tracks.flatMap(t => t.regions.map(r => r.start + r.span)));
  if (end > song.beats) song.beats = Math.min(limit(), upTo(end, bar()));
}
const lineUp = () => { if (drag?.on !== "line") return; const k = drag.kind, was = drag; drag = null;
  if (k === "cycle") { if (!was.went) song.loop = !song.loop; commit(); show(); return; }
  if (k === "marker") { if (!was.went) moveHead(was.m.at); commit(); draw(); return; }
  if (k === "box") { if (was.went && regs.size && !regs.has(sel.region)) { const o = chosen()[0]; sel = {track: o.t.id, region: o.r.id}; notesSel.clear(); } settle(); show(); return; }
  if (k === "speed" && !was.went) { openTempo(was.p ? was.p.at : was.at); return; }
  if (k === "loud") { commit(); if (!was.went && !was.made) openTempo(was.p.at, {x: was.cx, y: was.cy}, was.t); inspector(); draw(); return; }
  if (k !== "end" && k !== "head" && k !== "pan" && k !== "speed") { if (was.r?.fills && (k !== "move" || was.r.start !== was.o.start)) was.r.fills = false; reach(); } commit(); inspector(); draw(); };
line.addEventListener("pointerup", lineUp); line.addEventListener("pointercancel", lineUp);
// The browser's own menu would open on top of ours, because it comes when the button is let go. Only typing needs it, to paste.
addEventListener("contextmenu", e => { if (!e.target.matches("input:not([type=range]):not([type=checkbox]), textarea")) e.preventDefault(); });
line.addEventListener("dblclick", e => {
  const [x, y] = at(line, e), h = hitRegion(x, y);
  if (y < 12 && song.range) { song.range = null; song.loop = true; commit(); show(); return; }
  if (y >= RULER && y < RULER + flags()) { const m = markerAt(x); if (m) nameMarker(m); return; }
  if (y < under() || !h.t || curves) return;
  if (h.t.kind === "ambience") { showLibrary(true); return; }
  if (!h.r) {
    if (h.t.locked) return;
    const start = Math.max(0, Math.floor(lb(x) / bar()) * bar()), next = Math.min(...h.t.regions.map(r => r.start).filter(s => s > start), start + 4 * bar());
    const r = newRegion(start, next - start); h.t.regions.push(r); reach(); sel = {track: h.t.id, region: r.id}; notesSel.clear(); commit();
  }
  setPane("roll"); show(); frame();
});
// ---- tempo that changes along the song

const EASES = {jump: null, straight: [1 / 3, 1 / 3, 2 / 3, 2 / 3], smooth: [.45, 0, .55, 1], late: [.6, 0, .9, .6], early: [.1, .4, .4, 1]};
let tempoAt = null, easing = null;
// The box edits the tempo, or one track's loud and soft in percent.
let loudOf = null;
const boxList = () => loudOf ? LANES[lane].list(loudOf) : song.tempo.points, boxAll = () => loudOf ? boxList() : speeds();
const boxValue = p => loudOf ? Math.round(p.v * 100) : p.bpm, boxAt = b => loudOf ? Tempo.along(boxList(), b, LANES[lane].rest(loudOf)) * 100 : Tempo.at(song, b);
const boxSet = (p, v) => { if (loudOf) p.v = clamp(Math.round(v), LANES[lane].low * 100, LANES[lane].high * 100) / 100; else setSpeed(p, v); };
const speeds = () => [{at: 0, bpm: song.bpm, first: true}, ...song.tempo.points];
const speedPoint = b => speeds().find(p => Math.abs(p.at - b) < 1e-3);
const setSpeed = (p, bpm) => { bpm = clamp(Math.round(bpm * 10) / 10, 20, 240); if (p.first) song.bpm = p.bpm = bpm; else p.bpm = bpm; };
function speedRange() { if (drag?.kind === "speed") return drag.range; const all = speeds().map(p => p.bpm), a = Math.min(...all), z = Math.max(...all), more = Math.max(6, (40 - z + a) / 2); return [a - more, z + more]; }
const sy = (bpm, [a, z]) => under() - 9 - (bpm - a) / (z - a) * (SPEED - 18);
function speedHit(x, y) { const range = speedRange(); let best = null, close = 11; for (const p of speeds()) { const d = Math.hypot(lx(p.at) - x, sy(p.bpm, range) - y); if (d < close) { close = d; best = p; } } return best; }
function speedLane(g, W, end) {
  const range = speedRange(), top = RULER + flags(), all = speeds(); let last = -99;
  g.fillStyle = "#212123"; g.fillRect(0, top, W, SPEED); g.fillStyle = "#ffffff10"; for (let i = 0, e = every(tv.w); lx(i * bar()) < W; i += e) g.fillRect(lx(i * bar()), top, 1, SPEED);
  g.beginPath(); for (let i = Math.max(0, lx(0)); i <= Math.min(W, end); i++) g.lineTo(i, sy(Tempo.at(song, lb(i)), range)); g.strokeStyle = BLUE; g.lineWidth = 2; g.stroke();
  g.lineTo(Math.min(W, end), under()); g.lineTo(Math.max(0, lx(0)), under()); g.fillStyle = "#4a90e226"; g.fill();
  g.font = "10.5px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  for (const p of all) {
    const x = lx(p.at), y = sy(p.bpm, range); if (x < -40 || x > W + 10) continue;
    g.beginPath(); g.arc(x, y, p.at === tempoAt ? 6 : 4.5, 0, 7); g.fillStyle = p.at === tempoAt ? "#fff" : "#9cc6f5"; g.fill();
    if (x - last > 34) { g.fillStyle = "#d5d5d9"; g.fillText(+p.bpm.toFixed(1), x + 9, y < top + 20 ? y + 9 : y - 9); last = x; }
  }
  if (all.length === 1) { g.fillStyle = "#a9a9ad"; g.fillText("Click here, under a bar, to set the tempo there", Math.max(8, lx(0)) + 60, top + 12); }
  g.fillStyle = "#111"; g.fillRect(0, under() - 1, W, 1);
}
function speedDown(e, x, y) {
  const p = speedHit(x, y), b = Math.floor(lb(x) / bar() + 1e-6) * bar(); if (!p && (b < 0 || b >= song.beats)) return;
  drag = {kind: "speed", on: "line", x, y, p, at: Math.max(0, b), range: speedRange(), o: p && {at: p.at, bpm: p.bpm}};
}
function speedDrag(d, x, y, to) {
  d.guide = null; if (!d.p || !d.went && Math.hypot(x - d.x, y - d.y) < 4) return;
  d.went = true; const p = d.p, list = song.tempo.points, i = list.indexOf(p), dy = d.y - y;
  setSpeed(p, Math.abs(dy) < 3 ? d.o.bpm : Math.round(d.o.bpm + dy / (SPEED - 18) * (d.range[1] - d.range[0])));
  if (!p.first) p.at = d.guide = Math.abs(x - d.x) < 4 ? d.o.at : clamp(to(d.o.at), (list[i - 1]?.at ?? 0) + .25, (list[i + 1]?.at ?? song.beats) - (list[i + 1] ? .25 : 0));
}

const placeName = b => { const i = Math.floor(b / bar() + 1e-6), left = b - i * bar(); return left < .01 ? `bar ${i + 1}` : `bar ${i + 1}, beat ${+(left / unit() + 1).toFixed(2)}`; };
function openTempo(at, from, track = null) {
  if (!song.tempo.on && !track) return;
  loudOf = track; for (const id of ["tempohere", "temposlide"]) { $(id).min = track ? LANES[lane].low * 100 : id === "tempohere" ? 20 : 30; $(id).max = track ? LANES[lane].high * 100 : id === "tempohere" ? 240 : 180; $(id).setAttribute("aria-label", track ? `${LANES[lane].name} here, in percent` : "Tempo here"); }
  tempoAt = at; $("tempohere").value = ""; $("tempobox").hidden = false; showTempo();
  const box = $("tempobox"), b = line.getBoundingClientRect(), h = box.offsetHeight, x = from?.x ?? b.left + lx(at), low = from && from.y > b.bottom, row = track && from ? from.y + (from.y + h + 22 > innerHeight ? -h - 18 : 18) : null;
  box.style.left = clamp(x - 30, 6, innerWidth - box.offsetWidth - 6) + "px";
  box.style.top = clamp(row ?? (low ? from.y - h - 16 : b.top + under() + 8), 6, Math.max(6, innerHeight - h - 6)) + "px";
  $("tempohere").focus(); $("tempohere").select(); draw();
}
function closeTempo() { tempoAt = null; loudOf = null; easing = null; $("tempobox").hidden = true; draw(); }
function tempoParts() { const all = boxAll(), i = all.findIndex(o => Math.abs(o.at - tempoAt) < 1e-3); return {p: all[i], next: boxList().find(o => o.at > tempoAt + 1e-3), prev: all[i - 1] || null, i}; }
function showTempo() {
  if (tempoAt === null) return;
  const {p, prev, next} = tempoParts(), now = boxAt(tempoAt), way = !!(p && prev);
  $("tempowhere").textContent = (loudOf ? `${LANES[lane].name} at ` : "Tempo at ") + placeName(tempoAt); $("temposay").textContent = p ? loudOf ? LANES[lane].hint : "" : next?.ease ? "On its way to the next point" : "Same as before";
  if (document.activeElement !== $("tempohere") || !$("tempohere").value) $("tempohere").value = +now.toFixed(1); $("temposlide").value = now;
  $("tempoway").hidden = !way; $("tempoadd").hidden = !!p; $("tempocut").hidden = loudOf ? !p : !way; $("temponext").hidden = !!p || !next?.ease;
  if (next) $("temponext").textContent = `Open the curve to ${placeName(next.at)}`;
  if (!way) return;
  $("tempofrom").textContent = `How it gets here from ${placeName(prev.at)}`;
  for (const [id, ease] of Object.entries(EASES)) { const on = JSON.stringify(ease) === JSON.stringify(p.ease); $("ease-" + id).classList.toggle("on", on); $("ease-" + id).setAttribute("aria-pressed", on); }
  $("easehint").textContent = boxValue(prev) === boxValue(p) ? `Both ends are ${+boxValue(p).toFixed(1)}, so the curve does nothing yet.` : p.ease ? "Drag the two handles to shape the curve." : "It stays, then jumps. Choose a curve to change slowly.";
  paintEase(p, prev);
}
function easeSpot([x, y], W, H, up) { return [16 + x * (W - 32), up ? H - 26 - y * (H - 44) : 18 + y * (H - 44)]; }
function paintEase(p, prev) {
  const c = $("easecurve"), g = c.getContext("2d"), [W, H] = fit(c, g), up = boxValue(p) >= boxValue(prev), spot = (x, y) => easeSpot([x, y], W, H, up), e = p.ease;
  g.fillStyle = "#1b1b1d"; g.fillRect(0, 0, W, H); g.fillStyle = "#ffffff12";
  for (let i = 0; i <= 4; i++) { const [x, y] = spot(i / 4, i / 4); g.fillRect(x, 18, 1, H - 44); g.fillRect(16, y, W - 32, 1); }
  g.beginPath(); if (e) for (let i = 0; i <= 80; i++) g.lineTo(...spot(i / 80, i % 80 ? Tempo.ease(e, i / 80) : i / 80)); else for (const q of [[0, 0], [1, 0], [1, 1]]) g.lineTo(...spot(...q));
  g.strokeStyle = BLUE; g.lineWidth = 2.5; g.stroke();
  if (e) for (const [a, h] of [[[0, 0], [e[0], e[1]]], [[1, 1], [e[2], e[3]]]]) {
    g.beginPath(); g.moveTo(...spot(...a)); g.lineTo(...spot(...h)); g.strokeStyle = "#ffffff80"; g.lineWidth = 1; g.stroke();
    g.beginPath(); g.arc(...spot(...h), 7, 0, 7); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = "#111"; g.stroke();
  }
  for (const q of [[0, 0], [1, 1]]) { g.beginPath(); g.arc(...spot(...q), 4, 0, 7); g.fillStyle = "#9cc6f5"; g.fill(); }
  g.font = "11px 'Segoe UI', sans-serif"; g.textBaseline = "middle"; g.fillStyle = "#c9c9cd";
  g.fillText(`${placeName(prev.at)}: ${+boxValue(prev).toFixed(1)}`, 12, H - 10); g.textAlign = "right"; g.fillText(`${placeName(p.at)}: ${+boxValue(p).toFixed(1)}`, W - 12, H - 10); g.textAlign = "left";
}
function addSpeed() {  // splits whatever is there; the two halves keep the kind of change it had
  const {p, next} = tempoParts(); if (p) return p;
  const made = {at: tempoAt, ease: next?.ease ? [...next.ease] : null}; boxSet(made, boxAt(tempoAt));
  boxList().push(made); boxList().sort((a, b) => a.at - b.at); return made;
}
function tempoDone() { song.beats = Math.min(song.beats, limit()); commit(); showTempo(); show(); }
{
  addEventListener("pointerdown", e => { if (tempoAt !== null && !$("tempobox").contains(e.target)) closeTempo(); }, true);
  addEventListener("keydown", e => { if (tempoAt !== null && e.key === "Escape") { e.stopPropagation(); closeTempo(); } }, true);
  $("temposlide").oninput = () => { boxSet(addSpeed(), Number($("temposlide").value)); $("tempohere").value = $("temposlide").value; showTempo(); draw(); }; $("temposlide").onchange = tempoDone;
  $("tempohere").onchange = () => { const v = Number($("tempohere").value); if (v || loudOf && $("tempohere").value) { boxSet(addSpeed(), v); } $("tempohere").value = +boxAt(tempoAt).toFixed(1); tempoDone(); };
  $("tempohere").onkeydown = e => { if (e.key === "Enter") { e.stopPropagation(); $("tempohere").blur(); } };
  $("tempoadd").onclick = () => { addSpeed(); tempoDone(); };
  $("tempocut").onclick = () => { const {p} = tempoParts(); const list = boxList(); list.splice(list.indexOf(p), 1); closeTempo(); tempoDone(); };
  $("temponext").onclick = () => openTempo(tempoParts().next.at, null, loudOf); $("temposhut").onclick = closeTempo;
  for (const [id, ease] of Object.entries(EASES)) $("ease-" + id).onclick = () => { tempoParts().p.ease = ease && [...ease]; tempoDone(); };
  const c = $("easecurve"), up = () => { if (easing === null) return; easing = null; tempoDone(); };
  c.addEventListener("pointerdown", e => {
    const {p, prev} = tempoParts(); if (e.button) return; const [x, y] = at(c, e);
    if (!p.ease) p.ease = [...EASES.straight];
    const far = i => { const [a, b] = easeSpot([p.ease[i], p.ease[i + 1]], c.clientWidth, c.clientHeight, boxValue(p) >= boxValue(prev)); return Math.hypot(a - x, b - y); };
    easing = far(0) <= far(2) ? 0 : 2; c.setPointerCapture(e.pointerId); showTempo(); draw();
  });
  c.addEventListener("pointermove", e => {
    if (easing === null) return; const {p, prev} = tempoParts(), [x, y] = at(c, e), W = c.clientWidth, H = c.clientHeight, two = v => Math.round(clamp(v, 0, 1) * 100) / 100;
    p.ease[easing] = two((x - 16) / (W - 32)); p.ease[easing + 1] = two(boxValue(p) >= boxValue(prev) ? (H - 26 - y) / (H - 44) : (y - 18) / (H - 44)); showTempo(); draw();
  });
  c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
}

// ---- loud and soft along a track

const LANES = {
  loud: {name: "Loudness", hint: "100 is as written, 0 is silent", low: 0, high: 1.3, list: t => t.dyn, put: (t, l) => t.dyn = l, rest: () => 1, fits: () => true, text: v => Math.round(v * 100)},
  pan: {name: "Pan", hint: "-100 is left, 100 is right", low: -1, high: 1, list: t => t.auto.pan, put: (t, l) => t.auto.pan = l, rest: t => t.pan, fits: () => true, text: v => v ? `${Math.round(Math.abs(v) * 100)} ${v < 0 ? "left" : "right"}` : "centre"},
  space: {name: "Space", hint: "0 is dry, 100 is a huge hall", low: 0, high: 1, list: t => t.auto.space, put: (t, l) => t.auto.space = l, rest: t => t.knobs.space, fits: t => t.kind === "notes", text: v => Math.round(v * 100)},
  soft: {name: "Softness", hint: "0 is bright, 100 is dark", low: 0, high: 1, list: t => t.auto.soft, put: (t, l) => t.auto.soft = l, rest: t => t.knobs.soft, fits: t => t.kind === "notes", text: v => Math.round(v * 100)},
};
let curves = false, lane = "loud";
function setCurves(on, which = lane) {
  curves = on; lane = which; closeTempo(); $("curves").classList.toggle("on", on); $("curves").setAttribute("aria-pressed", on); $("lane").hidden = !on; $("lane").value = lane; $("trackword").hidden = on;
  if (on && !song.tracks.some(t => LANES[lane].list(t).length)) say(`Click a track to add a point, then drag it. ${LANES[lane].hint}. Click a point for its curve.`); draw();
}
const loudTop = t => under() + rowTop(song.tracks.indexOf(t)) - tv.y, vy = (t, v, L = LANES[lane]) => loudTop(t) + 10 + (L.high - v) / (L.high - L.low) * (tall(t) - 21), yv = (t, y, L = LANES[lane]) => clamp(L.high - (y - loudTop(t) - 10) / (tall(t) - 21) * (L.high - L.low), L.low, L.high);
function loudHit(t, x, y) { let best = null, close = 11; if (LANES[lane].fits(t)) for (const p of LANES[lane].list(t)) { const d = Math.hypot(lx(p.at) - x, vy(t, p.v) - y); if (d < close) { close = d; best = p; } } return best; }
function loudLine(g, t, y, W, end, color, width, L = LANES.loud) {
  g.save(); g.beginPath(); g.rect(0, Math.max(under(), y), W, tall(t)); g.clip();
  g.beginPath(); for (let i = Math.max(0, lx(0)); i <= Math.min(W, end); i++) g.lineTo(i, vy(t, Tempo.along(L.list(t), lb(i), L.rest(t)), L)); g.strokeStyle = color; g.lineWidth = width; g.stroke(); g.restore();
}
function loudLane(g, t, y, W, end) {
  const from = Math.max(0, lx(0)), stop = Math.min(W, end), L = LANES[lane], zero = vy(t, lane === "pan" ? 0 : L.low); if (stop <= from) return;
  g.fillStyle = "#1b1b1db8"; g.fillRect(from, y, stop - from, tall(t) - 1);
  g.fillStyle = "#ffffff24"; g.fillRect(from, vy(t, L.rest(t)), stop - from, 1);
  g.beginPath(); for (let i = from; i <= stop; i++) g.lineTo(i, vy(t, Tempo.along(L.list(t), lb(i), L.rest(t)))); g.lineTo(stop, zero); g.lineTo(from, zero); g.fillStyle = "#f0c94a2e"; g.fill();
  loudLine(g, t, y, W, end, "#f0c94a", 2, L);
  g.font = "10.5px 'Segoe UI', sans-serif"; g.textBaseline = "middle"; let last = -99;
  for (const p of L.list(t)) {
    const x = lx(p.at), py = vy(t, p.v), open = loudOf === t && Math.abs(p.at - tempoAt) < 1e-3; if (x < -40 || x > W + 10) continue;
    g.beginPath(); g.arc(x, py, open ? 6 : 4.5, 0, 7); g.fillStyle = open ? "#fff" : "#f0c94a"; g.fill();
    if (x - last > 34) { g.fillStyle = "#e5e5e8"; g.fillText(L.text(p.v), x + 9, py + (py < y + tall(t) / 2 ? 9 : -9)); last = x; }
  }
}
function loudDown(e, t, x, y) {
  select(t.id, t.regions[0]?.id || null); const L = LANES[lane], list = L.list(t);
  if (!L.fits(t)) { say("Ambience has no space or softness curve. Its loudness and pan can move."); return; }
  let p = loudHit(t, x, y), made = false;
  if (e.button === 2) { if (p) { list.splice(list.indexOf(p), 1); commit(); draw(); } return; }
  if (!p) {
    const b = Math.round(lb(x) / step(lineGrid(), e)) * step(lineGrid(), e); if (b < 0 || b > song.beats) return;
    p = list.find(o => Math.abs(o.at - b) < .05);
    if (!p) { p = {at: b, v: 1, ease: [...EASES.straight]}; list.push(p); list.sort((a, c) => a.at - c.at); made = true; }
    p.v = Math.round(yv(t, y) * 100) / 100;
  }
  drag = {kind: "loud", on: "line", x, y, cx: e.clientX, cy: e.clientY, t, p, made, o: {at: p.at, v: p.v}}; draw();
}
function loudDrag(d, x, y, to) {
  d.guide = null; if (!d.went && Math.hypot(x - d.x, y - d.y) < 4) return;
  d.went = true; const L = LANES[lane], rest = lane === "loud" ? 1 : 0, list = L.list(d.t), i = list.indexOf(d.p), v = d.o.v + (d.y - y) / (tall(d.t) - 21) * (L.high - L.low);
  d.p.v = clamp(Math.round((Math.abs(v - rest) < .03 ? rest : v) * 100) / 100, L.low, L.high);
  d.p.at = d.guide = Math.abs(x - d.x) < 4 ? d.o.at : clamp(to(d.o.at), i ? list[i - 1].at + .05 : 0, list[i + 1] ? list[i + 1].at - .05 : song.beats);
}
// A fade is only points on that curve, so it can be moved and reshaped like any other.
function fade(t, from, to, up) {
  const long = Math.min(2 * bar(), (to - from) / 2), a = up ? from : to - long, z = up ? from + long : to, was = [...t.dyn], level = v => Math.max(.05, Tempo.along(was, v));
  t.dyn = was.filter(p => p.at < a - .01 || p.at > z + .01); const add = (at, v, ease = null) => t.dyn.push({at, v: Math.round(v * 100) / 100, ease: ease && [...ease]});
  if (up) { if (a > .01 && !was.some(p => p.at < a - .01)) add(0, 1); add(a, 0); add(z, level(z), EASES.smooth); }
  else { const more = to < song.beats - .01; add(a, level(a), t.dyn.some(p => p.at < a) ? EASES.straight : null); add(more ? z - .06 : z, 0, EASES.smooth); if (more) add(z, level(z)); }
  t.dyn.sort((p, q) => p.at - q.at); commit(); setCurves(true, "loud"); show();
  say(`${up ? "Fade in" : "Fade out"} added. Drag its points to make it longer or shorter.`);
}
// Higher, busier bars a little louder and quiet ones softer, the way a player would lean into a melody.
function breathe(t) {
  const n = Math.ceil(song.beats / bar() - 1e-6), all = Array.from({length: n}, () => ({sum: 0, long: 0, count: 0}));
  for (const r of t.regions) for (let k = 0; k * r.length < r.span - 1e-6; k++) for (const o of r.notes) { const b = r.start + k * r.length + o[0], i = Math.floor(b / bar() + 1e-6); if (o[0] < r.length && all[i]) { all[i].sum += o[2] * o[1]; all[i].long += o[1]; all[i].count++; } }
  const used = all.filter(o => o.count); if (!used.length) { say("This track has no notes yet."); return; }
  const heights = used.map(o => o.sum / o.long), low = Math.min(...heights), high = Math.max(...heights), most = Math.max(...used.map(o => o.count));
  const want = all.map(o => o.count ? .7 * (o.sum / o.long - low) / Math.max(4, high - low) + .3 * o.count / most : null), near = i => { const w = [i - 1, i, i, i + 1].map(j => want[j]).filter(v => v != null); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; };
  const spots = []; for (let i = 0; i < n; i += 2) { const v = near(i); if (v !== null) spots.push([i * bar(), v]); }
  const a = Math.min(...spots.map(o => o[1])), z = Math.max(...spots.map(o => o[1]));
  t.dyn = spots.map(([at, v]) => ({at, v: Math.round((z - a < .05 ? .9 : .6 + .45 * (v - a) / (z - a)) * 100) / 100, ease: [...EASES.smooth]}));
  commit(); setCurves(true, "loud"); show(); say("Louder where the melody rises, softer where it rests. Every point can be moved.");
}

// ---- snap to key

const MOODS = {  // how the scales are called: [name, what it is like, short name]
  warm: ["major", "Bright and at rest, the usual happy scale", "major"], lonely: ["minor", "Sad and soft", "minor"],
  dreamy: ["dreamy (Lydian)", "Major with a raised 4th: floating, full of wonder", "dreamy"], uneasy: ["uneasy (Phrygian)", "Minor with a lowered 2nd: tense, a little dark", "uneasy"],
  dorian: ["Dorian", "Minor with a raised 6th: sad, but walking on", "Dorian"], mixolydian: ["Mixolydian", "Major with a lowered 7th: open, like old folk songs", "Mixolydian"],
  harmonic: ["harmonic minor", "Minor that pulls home strongly", "harm. minor"], melodic: ["melodic minor", "Minor below, major above", "mel. minor"], locrian: ["Locrian", "Never quite at home", "Locrian"],
  major5: ["major pentatonic", "Five notes that all go together", "penta major"], minor5: ["minor pentatonic", "Five notes, darker", "penta minor"], chromatic: ["chromatic", "All twelve notes", "chromatic"],
};
const toScale = Edit.toScale;
function snapMenu(t, regions) {
  const key = el("select", {}, ...NAMES.map((n, i) => el("option", {value: i, textContent: n}))), all = el("input", {type: "checkbox"}), more = song.tracks.some(o => o !== t && o.kind === "notes");
  key.value = song.key;
  const go = scale => {
    const k = Number(key.value), where = all.checked ? song.tracks.flatMap(o => o.kind === "notes" ? o.regions : []) : regions; let moved = 0;
    // Chords that follow the melody will follow it here too, so only the ones that are yours are moved.
    for (const r of where) for (const n of r.notes) {
      if (r.chords && r.chords.some(c => c.by === "auto" && Chords.own({notes: [n]}, c).length)) continue;
      const p = toScale(n[2], k, scale); if (p !== n[2] && p >= LOW && p <= HIGH) { n[2] = p; moved++; }
    }
    song.key = k; song.scale = scale; $("dialog").close(); commit(); show();
    say(moved ? `${moved} note${moved > 1 ? "s" : ""} moved into ${NAMES[k]} ${MOODS[scale][0]}. Undo brings them back.` : `Every note was already in ${NAMES[k]} ${MOODS[scale][0]}.`);
  };
  popup("Snap to key", el("p", {}, "Home note ", key), el("div", {className: "list"}, ...Object.entries(MOODS).map(([id, [name, text]]) => el("button", {onclick: () => go(id)}, name[0].toUpperCase() + name.slice(1) + (id === song.scale ? ", now" : ""), el("small", {textContent: text})))),
    ...(more ? [el("label", {className: "check"}, all, "All tracks, so they stay in tune with each other")] : []), row(closer()));
}
// Moving notes up or down keeps every distance between them. That is not the same as Snap to key, which bends them to a scale.
function transposeMenu(name, regions) {
  const by = n => el("button", {textContent: (n > 0 ? "+" : "−") + Math.abs(n), onclick: () => { if (regions.some(r => r.notes.some(o => o[2] + n < LOW || o[2] + n > HIGH))) { say("That would push notes past the end of the keyboard.", true); return; } for (const r of regions) Edit.transpose(r.notes, n); commit(); show(); frame(); }});
  const to = el("select", {ariaLabel: "New home note"}, ...NAMES.map((n, i) => el("option", {value: i, textContent: n}))); to.value = song.key;
  popup(`Transpose ${name}`, el("h3", {textContent: "Only these notes, in semitones"}), el("div", {className: "looks"}, ...[-12, -7, -5, -2, -1, 1, 2, 5, 7, 12].map(by)),
    el("h3", {textContent: "The whole song to another key"}), el("p", {}, `From ${NAMES[song.key]} to `, to, " ", el("button", {textContent: "Move the song", onclick: () => {
      let n = (Number(to.value) - song.key + 18) % 12 - 6; const all = song.tracks.flatMap(t => t.regions); if (!n) return;
      if (all.some(r => r.notes.some(o => o[2] + n < LOW || o[2] + n > HIGH))) { say("That would push notes past the end of the keyboard.", true); return; }
      if (song.tracks.some(t => t.locked && t.regions.length)) { say("Unlock your tracks first, or they would stay in the old key.", true); return; }
      for (const r of all) { Edit.transpose(r.notes, n); if (r.chords) Chords.transpose(r, n); } song.key = Number(to.value); $("dialog").close(); commit(); show(); frame(); say(`The whole song is now in ${NAMES[song.key]} ${MOODS[song.scale][0]}. Undo brings it back.`);
    }})), row(closer("Close")));
}
function regionMenu(t, r) {
  const act = (text, fn) => el("button", {textContent: text, onclick: () => { $("dialog").close(); fn(); }}), list = chosen(), many = list.length > 1, all = list.map(o => o.r), ends = [Math.min(...all.map(o => o.start)), Math.max(...all.map(o => o.start + o.span))];
  popup(many ? `${list.length} regions` : t.name, el("div", {className: "list"}, act("Split at the playhead", split), act(many ? "Join" : "Join with the next one", joinRegions), act("Duplicate", duplicate),
    act("Repeat to the end of the song", () => { for (const o of all) o.span = Math.max(o.length, song.beats - o.start); commit(); }), act("Stop repeating", () => { for (const o of all) o.span = o.length; commit(); }),
    act("Cycle this part", () => { song.range = ends; song.loop = true; commit(); show(); }), act("Transpose…", () => transposeMenu(many ? "these regions" : "this region", all)), act("Snap to key…", () => snapMenu(t, all)),
    ...(r.chords || !r.notes.length || many ? [] : [act("Turn into a chord track", () => makeChords(t, r))]),
    ...(all.some(o => o.pedal?.length) ? [act("Remove the sustain pedal", () => { for (const o of all) delete o.pedal; commit(); show(); })] : []),
    ...(many ? [] : [act("Fade in", () => fade(t, r.start, r.start + r.span, true)), act("Fade out", () => fade(t, r.start, r.start + r.span, false)), act("Suggest a part…", () => Suggest.open()), act("Add strings from this part", addStrings)]), act("Delete", removeRegion)), row(closer()));
}
function split() {
  let done = 0, why = "Put the playhead inside the region first.";
  for (const {t, r} of chosen()) {
    if (head <= r.start + .01 || head >= r.start + r.span - .01) continue;
    if (r.span > r.length + 1e-6) { if (r.chords) { why = "These chords repeat. Choose Stop repeating first."; continue; } Object.assign(r, Edit.flat(r)); }
    const at = head - r.start, right = Edit.split(r, head, uid()); if (!right) continue;
    if (r.chords) { Chords.divide(r, right, at); r.fills = right.fills = false; } t.regions.push(right); regs.delete(r.id); regs.add(right.id); if (sel.region === r.id) sel.region = right.id; done++;
  }
  if (!done) { say(why); return; } notesSel.clear(); commit(); show();
}
function joinRegions() {
  let list = chosen(); if (!list.length) return;
  if (list.length === 1) { const {t, r} = list[0], next = t.regions.filter(o => o.start > r.start).sort((a, b) => a.start - b.start)[0]; if (next) list.push({t, r: next}); }
  let done = 0; const made = [];
  for (const t of new Set(list.map(o => o.t))) {
    const mine = list.filter(o => o.t === t).map(o => o.r); if (mine.length < 2) continue;
    const one = Edit.join(mine); if (mine.every(o => o.chords)) { Chords.read(one, bar()); one.style = "held"; one.fills = false; }
    t.regions = t.regions.filter(o => !mine.includes(o)); t.regions.push(one); made.push({t, r: one}); done += mine.length;
  }
  if (!done) { say("Select two or more regions on the same track. Hold Shift while you click them."); return; }
  sel = {track: made[0].t.id, region: made[0].r.id}; regs = new Set(made.map(o => o.r.id)); notesSel.clear(); commit(); show(); frame(); say(`${done} regions joined`);
}
function duplicate() {
  const list = chosen(); if (!list.length) return;
  if (focus === "roll" && pane === "roll" && notesSel.size) {  // the selected notes, right after themselves
    const r = R(), all = [...notesSel], [a, z] = Edit.span(all), by = upTo(z - a, grid()), made = all.map(n => [n[0] + by, ...n.slice(1)]), end = Math.max(...made.map(n => n[0] + n[1])); if (end > r.length + 1e-6) { r.length = upTo(end, bar()); r.span = Math.max(r.span, r.length); reach(); }
    r.notes.push(...made); notesSel = new Set(made); commit(); inspector(); return;
  }
  const a = Math.min(...list.map(o => o.r.start)), z = Math.max(...list.map(o => o.r.start + o.r.span)), made = list.map(({t, r}) => { const c = {...structuredClone(r), id: uid(), start: r.start + z - a, fills: false}; t.regions.push(c); return [r.id, c.id]; });
  regs = new Set(made.map(o => o[1])); sel.region = new Map(made).get(sel.region) || made[0][1]; notesSel.clear(); reach(); commit(); show(); frame();
}
function removeRegion() { if (!regs.size) return; for (const t of song.tracks) t.regions = t.regions.filter(r => !regs.has(r.id)); sel.region = null; notesSel.clear(); commit(); settle(); show(); }
function zoomFit() {  // the selected regions, or the whole song when they already fill the view
  const list = chosen(), W = line.clientWidth - 30, a = list.length ? Math.min(...list.map(o => o.r.start)) : 0, z = list.length ? Math.max(...list.map(o => o.r.start + o.r.span)) : song.beats, w = clamp(W / (z - a), 3, 520);
  if (!list.length || Math.abs(tv.w - w) < .01) { tv.w = clamp(W / song.beats, 3, 520); tv.x = 0; } else { tv.w = w; tv.x = a * w - 6; }
  draw();
}

// ---- Piano Roll

const grid = () => $("grid").value === "auto" ? visible(rv.w, 18) : Number($("grid").value);
const usual = () => lastLength || ($("grid").value === "auto" ? unit() : grid());  // a new note is as long as the last one
function toKey(p) { if (!$("lock").checked) return p; for (const d of [0, -1, 1, -2, 2]) if (inKey(p + d) && p + d >= LOW && p + d <= HIGH) return p + d; return p; }
// A note while you edit, as the song plays it there. Without a note: a key pressed on the keyboard at the side.
// One at a time: while you drag, the note before stops, and those you only passed by are never started.
let heardLast = null, hearing_ = 0, heardAt = 0;
function hear(p, n = null) {
  const t = T(), r = R(); if (t?.kind !== "notes" || t.plugin || Sound.playing) return; const mine = ++hearing_, quick = performance.now() - heardAt < 150; heardAt = performance.now(); heardLast?.stop(.15); heardLast = null;
  attempt(async () => { if (quick) { await new Promise(f => setTimeout(f, 50)); if (mine !== hearing_) return; } const s = await Sound.key(t, p, n ? n[3] : Number($("vel").value), {at: n && r ? r.start + n[0] : head, still: () => mine === hearing_}); if (mine === hearing_) heardLast = s; else s.stop(.15); })();
}
// A sound just chosen is worth waiting for: MuseScore plays its keys once, and then you hear them at once.
const meet = attempt(async id => { if (Sound.playing) return; const text = `MuseScore is playing ${inst(id).name} for the first time…`, slow = setTimeout(() => say(text), 500); try { await Sound.key(T(), /bass|tuba/i.test(inst(id).name) ? 40 : 60, .6, {at: head, wait: inst(id).muse}); } finally { clearTimeout(slow); unsay(text); } });
function hitNote(x, y) {
  const r = R(); if (!r || x < KEYS || y < TOP) return null;
  const b = rb(x) - r.start, p = rp(y);
  for (let i = r.notes.length - 1; i >= 0; i--) {
    const n = r.notes[i];
    if (n[0] < -1e-6 || n[0] >= r.length || n[2] !== p || b < n[0] || b > n[0] + n[1]) continue;
    const e = Math.min(8, n[1] * rv.w / 4);
    return {n, part: (n[0] + n[1] - b) * rv.w < e ? "right" : (b - n[0]) * rv.w < e ? "left" : "move"};
  }
  return null;
}
const using = e => e.ctrlKey || e.metaKey ? (tool === "pencil" ? "pointer" : "pencil") : tool;
roll.addEventListener("pointerdown", e => {
  focus = "roll"; roll.focus(); if (drag) return;
  const [x, y] = at(roll, e), r = R(); roll.setPointerCapture(e.pointerId);
  if (e.button === 1) { e.preventDefault(); drag = {kind: "pan", on: "roll", x, y, vx: rv.x, vy: rv.y}; return; }
  if (!r || T().kind !== "notes") return;
  if (y < BARS) { if (!e.button) { drag = {kind: "head", on: "roll"}; moveHead(rb(x)); } return; }
  if (y < TOP) {
    const c = x > KEYS && hitChip(x); if (!c || e.button === 1) return;
    if (c.edge && !e.button) drag = {kind: "chord", on: "roll", x, y, r: c.r, i: c.i, was: structuredClone(c.r), end: c.to};
    else openChord(c);
    return;
  }
  if (x < KEYS) { if (!e.button) { const p = rp(y); hear(p); notesSel = new Set(r.notes.filter(n => n[2] === p)); inspector(); draw(); } return; }
  if (velTall() && y > velTop()) { if (!e.button && !T().locked) { velDown(x, y); velMove(drag, x, y); draw(); } return; }
  const h = hitNote(x, y);
  if (T().locked && (e.button === 2 || !h && using(e) === "pencil")) { say(`${T().name} is locked. Right-click the track to unlock it.`, true); return; }
  if (e.button === 2) { drag = {kind: "erase", on: "roll"}; if (h) erase(h.n); return; }
  if (e.button) return;
  if (h) {
    if (e.shiftKey) { notesSel.has(h.n) ? notesSel.delete(h.n) : notesSel.add(h.n); inspector(); draw(); return; }
    if (!notesSel.has(h.n)) notesSel = new Set([h.n]);
    let n = h.n;
    if (e.altKey && h.part === "move") { const copies = new Map([...notesSel].map(o => [o, [...o]])); r.notes.push(...copies.values()); n = copies.get(n); notesSel = new Set(copies.values()); }
    if (T().locked) { inspector(); draw(); return; }
    drag = {kind: h.part, on: "roll", x, y, n, o: new Map([...notesSel].map(k => [k, [...k]])), pitch: n[2]};
    hear(n[2], n);
  } else if (using(e) === "pencil") {
    const size = step(grid()); let b = Math.floor(rb(x) / size + 1e-6) * size; const from = b;
    if (b < 0 || b >= limit()) return;
    if (b < r.start) { const by = r.start - Math.floor(b / bar()) * bar(); r.start -= by; for (const n of r.notes) n[0] += by; r.length += by; r.span += by; if (r.chords) Chords.later(r, by, bar()); }  // the region grows to meet the note
    b -= r.start;
    if (b >= r.length) { if (b < r.span) b %= r.length; else { r.length = upTo(b + grid(), bar()); r.span = r.length; reach(); } }
    const p = toKey(rp(y)), long = Math.min(usual(), r.length - b), v = Number($("vel").value);
    const made = [p].map(q => [b, long, q, v]);
    r.notes.push(...made); notesSel = new Set(made);
    drag = {kind: "draw", on: "roll", x, y, n: made[0], from};
    for (const n of made) hear(n[2], n);
  } else { if (!e.shiftKey) notesSel.clear(); drag = {kind: "box", on: "roll", x, y, nx: x, ny: y, keep: new Set(notesSel)}; }
  inspector(); draw();
});
function erase(n) { const r = R(); r.notes = r.notes.filter(m => m !== n); notesSel.delete(n); draw(); }
roll.addEventListener("pointermove", e => {
  const [x, y] = at(roll, e), over = y > TOP && !(velTall() && y > velTop()) ? rp(y) : null, r = R();
  if (over !== hover) { hover = over; draw(); }
  if (!drag || drag.on !== "roll") {
    if (velTall() && y > velTop()) { roll.style.cursor = "ns-resize"; return; }
    const h = hitNote(x, y), chip = y > BARS && y < TOP && x > KEYS ? hitChip(x) : null;
    if (chip) { roll.style.cursor = chip.edge ? "ew-resize" : "pointer"; return; }
    roll.style.cursor = h ? (h.part === "move" ? "grab" : "ew-resize") : r && using(e) === "pencil" && x > KEYS && y > TOP ? "crosshair" : "default";
    return;
  }
  const d = drag, db = (x - d.x) / rv.w, size = step(grid(), d.kind === "draw" ? null : e), least = Math.max(size, 1 / 24);
  const by = from => land(r.start + from + db, r.start + from, size) - r.start - from;  // how far the note under the mouse goes; the others go along
  if (Math.hypot(x - d.x, y - d.y) > 3) d.went = true;
  if (d.kind === "vel" || d.kind === "ramp") velMove(d, x, y);
  else if (d.kind === "pan") { rv.x = d.vx - (x - d.x); rv.y = d.vy - (y - d.y); }
  else if (d.kind === "head") moveHead(rb(x));
  else if (d.kind === "chord") {
    if (!d.went) return;
    const to = land(d.end + db, d.end, size);
    if (d.i === d.was.chords.length - 1) d.r.fills = false;
    Chords.resize(d.r, d.was, d.i, to - d.r.start, Math.min(.5, unit())); Chords.update(d.r, chordEar(d.r)); d.guide = d.r.start + Chords.end(d.r.chords[d.i]); reach();
  } else if (d.kind === "box") {
    d.nx = x; d.ny = y;
    const [a, z] = [rb(Math.min(d.x, x)) - r.start, rb(Math.max(d.x, x)) - r.start], [hi, lo] = [rp(Math.min(d.y, y)), rp(Math.max(d.y, y))];
    notesSel = new Set([...d.keep, ...Edit.seen(r).filter(n => n[0] < z && n[0] + n[1] > a && n[2] >= lo && n[2] <= hi)]);
  } else if (d.kind === "erase") { const h = hitNote(x, y); if (h) erase(h.n); }
  else if (d.kind === "draw") {
    if (Math.abs(x - d.x) > 5) d.go = true;  // a plain click keeps the usual length
    if (d.go) { const long = Math.max(least, Math.round(rb(x) / size) * size - d.from); d.guide = d.from + long; for (const n of notesSel) n[1] = Math.min(long, r.length - n[0]); lastLength = d.n[1]; }
  } else if (d.kind === "right") { const g = d.o.get(d.n), m = by(g[0] + g[1]); for (const [n, o] of d.o) n[1] = clamp(o[1] + m, Math.min(least, o[1]), Math.max(o[1], r.length - o[0])); lastLength = d.n[1]; d.guide = r.start + d.n[0] + d.n[1]; }
  else if (d.kind === "left") { const go = by(d.o.get(d.n)[0]); for (const [n, o] of d.o) { const m = clamp(go, -o[0], Math.max(0, o[1] - least)); n[0] = o[0] + m; n[1] = o[1] - m; } d.guide = r.start + d.n[0]; }
  else {
    const all = [...d.o.values()], o = d.o.get(d.n), up = rp(y) - rp(d.y);
    const m = clamp(by(o[0]), -Math.min(...all.map(n => n[0])), Math.max(0, r.length - Math.max(...all.map(n => n[0] + n[1] > r.length + 1e-6 ? n[0] + .125 : n[0] + n[1]))));
    const p = clamp(up, LOW - Math.min(...all.map(n => n[2])), HIGH - Math.max(...all.map(n => n[2])));
    for (const [n, k] of d.o) { n[0] = k[0] + m; n[2] = p ? toKey(k[2] + p) : k[2]; }
    if (d.went) d.guide = r.start + d.n[0];
    if (o && d.n[2] !== d.pitch) { d.pitch = d.n[2]; hear(d.pitch, d.n); }
  }
  draw();
});
const rollUp = () => {
  if (drag?.on !== "roll") return;
  // A click without a drag picks out that one note, even from a selected chord.
  if (drag.o && !drag.went) notesSel = new Set([drag.n]);
  drag = null; commit(); inspector(); draw(); };
roll.addEventListener("pointerup", rollUp); roll.addEventListener("pointercancel", rollUp);
roll.addEventListener("pointerleave", () => { hover = null; draw(); });
function frame() {  // bring the selected region into view
  const r = R(); if (!r) return;
  const ps = Edit.seen(r).map(n => n[2]), mid = ps.length ? (Math.max(...ps) + Math.min(...ps)) / 2 : 64;
  rv.x = Math.max(0, r.start * rv.w - 12); rv.y = (HIGH - mid) * rv.h - (roll.clientHeight - velTall() - TOP) / 2; draw();
}
function wheel(canvas, v, left, toBeat) {
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const [x] = at(canvas, e), b = toBeat(x); v.w = clamp(v.w * Math.exp(-e.deltaY * .0015), 3, 520); v.x = b * v.w - (x - left); }
    else if (e.shiftKey) v.x += e.deltaY || e.deltaX;
    else { v.y += e.deltaY; v.x += e.deltaX; }
    draw();
  }, {passive: false});
}
wheel(line, tv, 8, lb); wheel(roll, rv, KEYS, rb);
function setSnap(on) { snapping = on; $("snap").checked = on; store.set("snap", on ? "1" : "0"); }
$("snap").onchange = () => setSnap($("snap").checked);
setSnap(store.get("snap", "1") === "1");
// Zoom sliders, as in the top right corners of GarageBand. They keep the left edge where it is.
for (const [id, v] of [["zoomline", tv], ["zoomroll", rv]]) $(id).oninput = () => { const left = v.x / v.w; v.w = Math.exp(Number($(id).value)); v.x = left * v.w; draw(); };
$("headview").addEventListener("wheel", e => { tv.y += e.deltaY; draw(); }, {passive: true});

function shift(up, octave) {
  if (!notesSel.size) { say("Select some notes first."); return; }
  const by = up * (octave ? 12 : 1); if ([...notesSel].some(n => n[2] + by < LOW || n[2] + by > HIGH)) return;
  for (const n of notesSel) do n[2] += by; while (!octave && $("lock").checked && !inKey(n[2]) && n[2] > LOW && n[2] < HIGH);
  commit(); hear([...notesSel][0][2], [...notesSel][0]);
}
const picked = () => notesSel.size ? [...notesSel] : R() ? Edit.seen(R()) : [];  // what a change is about: the selected notes, or the whole region
function quantize() { const all = picked(); if (!all.length) return; Edit.quantize(all, grid(), {strength: Number(store.get("strength", 1)), lengths: store.get("lengths", false)}); commit(); inspector(); }
const addStrings = attempt(async () => {
  const t = T(), r = R(); if (!r?.notes.length) { say("Place some notes in this region first."); return; }
  const notes = await json("/api/strings", {notes: Edit.seen(r), beats: r.length, bar: bar()});
  const made = {...newRegion(r.start, r.length, notes), span: r.span};
  const s = newTrack("notes", "Slow Strings", {instrument: "slow", regions: [made], knobs: {...KNOBS, space: .6}});
  song.tracks.splice(song.tracks.indexOf(t) + 1, 0, s); sel = {track: s.id, region: made.id}; notesSel.clear();
  commit(); show(); frame(); say("Strings added. They are normal notes: change anything you like.");
});

// ---- keyboard

let copied = null;
addEventListener("keydown", e => { if (e.key === "Escape" && drag) { e.preventDefault(); e.stopImmediatePropagation(); cancelDrag(); } }, true);
addEventListener("keydown", e => {
  if ($("dialog").open || atHome()) return;
  const cmd = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), done = fn => { e.preventDefault(); fn(); };
  if (cmd && k === "s") return done(() => { if (e.target.matches("input")) e.target.blur(); e.shiftKey ? saveAs() : save(); });
  if (cmd && k === "o") return done(() => careful(goHome)); if (cmd && !e.altKey && k === "n") return done(() => careful(() => openEditor(blank(), null))); if (cmd && k === "e") return done(exportMenu);
  if (e.target.matches("input:not([type=range]):not([type=checkbox])")) { if (e.key === "Enter") e.target.blur(); return; }
  if (cmd && k === "z") return done(() => e.shiftKey ? travel(future, past) : travel(past, future));
  if (cmd && k === "y") return done(() => travel(future, past));
  if (cmd && e.altKey && k === "n") return done(addMenu);
  if (e.key === " ") return done(toggle);
  if (e.target.matches("select")) return;
  if (drag) return done(() => {});
  if (!cmd && Input.key(e)) return;
  if (e.key === "F1" || e.key === "?") return done(help);
  if (e.key === "Home") return done(() => { moveHead(0); tv.x = 0; }); if (e.key === "End") return done(() => { moveHead(song.beats); tv.x = Infinity; draw(); });
  if (e.key === "Enter" && !e.target.matches("button")) return done(() => { moveHead(0); tv.x = 0; });
  if (cmd && k === "t") return done(split);
  if (cmd && k === "d") return done(duplicate);
  if (cmd && k === "g") return done(() => setSnap(!snapping)); if (cmd && k === "j") return done(joinRegions); if (cmd && k === "k") return done(() => Input.setTyping(!Input.typing));
  const r = R(), inRoll = focus === "roll" && pane === "roll";
  if (cmd && k === "a" && inRoll && r) return done(() => { notesSel = new Set(Edit.seen(r)); inspector(); draw(); });
  if (cmd && k === "a") return done(() => { regs = new Set(song.tracks.flatMap(t => t.regions.map(o => o.id))); settle(); show(); });
  if (cmd && (k === "c" || k === "x")) return done(() => {
    if (inRoll && notesSel.size) { const first = Math.min(...[...notesSel].map(n => n[0])); copied = {notes: [...notesSel].map(n => [n[0] - first, ...n.slice(1)])}; if (k === "x") drop(); }
    else if (!inRoll && r) {
      const list = chosen(), top = Math.min(...list.map(o => song.tracks.indexOf(o.t))), first = Math.min(...list.map(o => o.r.start));
      copied = {regions: list.map(o => ({down: song.tracks.indexOf(o.t) - top, by: o.r.start - first, r: structuredClone(o.r)}))}; if (k === "x") removeRegion();
    }
  });
  if (cmd && k === "v" && copied) return done(() => {
    if (copied.regions && T()) {
      const from = song.tracks.indexOf(T()), at = Math.round(head / unit()) * unit(), made = [];
      for (const c of copied.regions) { const t = song.tracks[from + c.down]; if (t?.kind !== "notes") continue; const n = {...structuredClone(c.r), id: uid(), start: at + c.by, fills: false}; t.regions.push(n); made.push({t, n}); }
      if (!made.length) { say("Select a track with notes, then paste."); return; } sel = {track: made[0].t.id, region: made[0].n.id}; regs = new Set(made.map(o => o.n.id)); notesSel.clear(); reach(); commit(); show(); if (made.length < copied.regions.length) say("There are not enough tracks below for all of them, so some were left out.", true);
    }
    else if (copied.notes && r) {
      const b = Math.round(head / step(grid())) * step(grid()) - r.start; if (b < 0) { say("Put the playhead inside the region, then paste."); return; }
      const made = copied.notes.map(n => [n[0] + b, n[1], n[2], n[3]]), end = Math.max(...made.map(n => n[0] + n[1]));
      if (end > r.length) { r.length = upTo(end, bar()); r.span = Math.max(r.span, r.length); reach(); }
      r.notes.push(...made); notesSel = new Set(made); commit(); inspector();
    }
  });
  if (cmd) return;
  if (e.key === "Delete" || e.key === "Backspace") return done(() => inRoll ? drop() : removeRegion());
  if (e.key.startsWith("Arrow") && inRoll && notesSel.size) return done(() => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") return shift(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
    const m = e.key === "ArrowLeft" ? -grid() : grid();
    if (![...notesSel].some(n => n[0] + m < -1e-6 || n[0] + n[1] + m > r.length + 1e-6)) { for (const n of notesSel) n[0] = Math.max(0, n[0] + m); commit(); }
  });
  if (k === "a") return done(() => { setCurves(!curves); smart(); });
  if (e.target.matches("input[type=range], .knob")) return;
  if (e.key.startsWith("Arrow") && song.tracks.length) return done(() => {
    const i = song.tracks.indexOf(T());
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { const t = song.tracks[clamp(i + (e.key === "ArrowUp" ? -1 : 1), 0, song.tracks.length - 1)]; select(t.id, t.regions[0]?.id || null); }
    else moveHead((e.key === "ArrowLeft" ? Math.ceil(head / bar() - 1e-6) - 1 : Math.floor(head / bar() + 1e-6) + 1) * bar());
  });
  const keys = {c: () => $("cycle").click(), k: () => $("metro").click(), y: () => $("tLibrary").click(), b: () => setPane(pane === "smart" ? null : "smart"), e: () => setPane(pane === "roll" ? null : "roll"), p: () => setPane(pane === "roll" ? null : "roll"),
    m: () => flip("mute"), s: () => flip("solo"), q: quantize, l: () => { if (r) { r.span = r.span > r.length ? r.length : Math.max(r.length, song.beats - r.start); commit(); } }, 1: () => setTool("pointer"), 2: () => setTool("pencil"), g: () => $("ghosts").click(), v: () => $("velshow").click(), x: () => setPane(pane === "mix" ? null : "mix"), z: zoomFit, r: () => Input.record(), ".": () => silence(),
    escape: () => { if (notesSel.size) notesSel.clear(); else regs = new Set(sel.region ? [sel.region] : []); inspector(); draw(); }};
  if (k === "m" && e.shiftKey) return done(() => addMarker());
  if (keys[k]) done(keys[k]);
});
function drop() { const r = R(); if (!r || !notesSel.size) return; r.notes = r.notes.filter(n => !notesSel.has(n)); notesSel.clear(); commit(); inspector(); }
// Tracks in a group are muted, soloed and turned up or down together.
const mates = t => t.group ? song.tracks.filter(o => o.group === t.group) : [t];
function flip(what, t = T()) { if (t) { const on = !t[what]; for (const o of mates(t)) o[what] = on; commit(); heads(); Mixer.show(); Sound.mix(); Sound.headroom(); } }
function silence() { Sound.panic(); Input.release(); Input.stopped(); transport(); draw(); say("Silence"); }

// ---- panels

function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
function icon(name) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path"); s.setAttribute("viewBox", "0 0 20 20"); p.setAttribute("d", ICON[name] || ICON.plugin); s.append(p); return s; }
const iconOf = t => t.kind === "ambience" ? "ambience" : t.plugin ? "plugin" : inst(t.instrument)?.group;

function knob(name, get, set, {low = 0, high = 1, rest, live = () => {}, bare = false, text = v => Math.round(v * 100)} = {}) {
  const box = el("div", {className: "knob", tabIndex: 0, title: `${name}. Drag up or down; double-click to reset.`}), ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), value = el("span");
  s.setAttribute("viewBox", "0 0 40 40");
  box.setAttribute("role", "slider"); box.setAttribute("aria-label", name); box.setAttribute("aria-valuemin", low); box.setAttribute("aria-valuemax", high);
  const arc = (a, b) => { const p = t => [20 + 16 * Math.sin(t), 20 - 16 * Math.cos(t)]; const [x, y] = p(a), [u, v] = p(b); return `M${x} ${y}A16 16 0 ${Math.abs(b - a) > Math.PI ? 1 : 0} ${b > a ? 1 : 0} ${u} ${v}`; };
  const turn = v => ((v - low) / (high - low) - .5) * 4.7;
  function paint() {
    const v = get(), a = turn(low < 0 ? 0 : low), b = turn(v), n = [20 + 9.500 * Math.sin(b), 20 - 9.500 * Math.cos(b)];
    s.innerHTML = `<path d="${arc(turn(low), turn(high))}" stroke="#202022" stroke-width="3.500" stroke-linecap="round"/>${Math.abs(a - b) > .02 ? `<path d="${arc(a, b)}" stroke="#57b95f" stroke-width="3.500" stroke-linecap="round"/>` : ""}<circle cx="20" cy="20" r="11.500" fill="#5c5c61"/><path d="M20 20L${n[0]} ${n[1]}" stroke="#fff" stroke-width="2.500" stroke-linecap="round"/>`;
    value.textContent = text(v); box.setAttribute("aria-valuenow", v); box.setAttribute("aria-valuetext", text(v));
  }
  const put = v => { v = clamp(v, low, high); if (low < 0 && Math.abs(v) < .04) v = 0; set(Math.round(v * 100) / 100); paint(); live(); };
  let from = null;
  box.onpointerdown = e => { if (e.button) return; e.stopPropagation(); from = {y: e.clientY, v: get()}; box.setPointerCapture(e.pointerId); };
  box.onpointermove = e => { if (from) put(from.v + (from.y - e.clientY) / 150 * (high - low)); };
  box.onpointerup = box.onpointercancel = () => { if (from) { from = null; commit(); } };
  box.ondblclick = e => { e.stopPropagation(); put(rest); commit(); };
  box.onkeydown = e => { const m = {ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1}[e.key]; if (m) { e.preventDefault(); e.stopPropagation(); put(get() + m * (high - low) / 20); commit(); } };
  box.append(s); if (!bare) box.append(el("b", {textContent: name}), value);
  paint(); return box;
}
const mixing = () => { Sound.mix(); };
const settleMix = () => { commit(); Sound.headroom(); };

const ROLES = {lead: "Main melody", support: "Supporting melody", chords: "Chords", bass: "Bass"}, ROLEARTICLE = {lead: "the main melody", support: "a supporting melody", chords: "chords", bass: "the bass"};
let roles = new Map();
const roleText = t => ROLEARTICLE[t.role || roles.get(t.id)?.role] || "this part";
function roleOf(t) {
  if (t.kind !== "notes") return el("small", {className: "role", textContent: "Ambience"});
  const guess = roles.get(t.id)?.role, s = el("select", {className: "role", title: "What this track plays. Auto EQ uses it, together with the instrument.", onchange: () => {
    t.role = s.value || null; commit(); show(); if (t.eq.by === "you") say("Saved. This track keeps the EQ you set yourself; press Auto in the EQ to use this.");
  }}, el("option", {value: "", textContent: guess && !t.role ? `Auto: ${ROLES[guess].toLowerCase()}` : "Auto"}), ...Object.entries(ROLES).map(([value, textContent]) => el("option", {value, textContent})));
  s.value = t.role || ""; s.setAttribute("aria-label", `What ${t.name} plays`); return s;
}
// Sets the volumes by how loud every track really is, so the main melody is heard over the rest. Nothing but the faders moves.
const balance = attempt(async (lead = null) => {
  if (atHome()) return; const was = before, text = "Listening to every track…", part = new Map(Eq.parts(song.tracks, inst)), named = lead || song.tracks.find(t => t.role === "lead") || song.tracks.find(t => part.get(t.id)?.role === "lead"); if (!named) { say("Balance needs a main melody. Write some notes first."); return; }
  const said = Object.fromEntries([...part].map(([id, p]) => [id, lead && p.role === "lead" ? "support" : p.role])); if (lead) said[lead.id] = "lead"; say(text);
  let got; try { got = await json("/api/balance", {song: {...song, range: null}, roles: said}); } finally { unsay(text); }
  if (before !== was) { say("The song changed in the meantime. Press Balance again.", true); return; }
  if (lead) { for (const t of song.tracks) if (t.role === "lead" && t !== lead) t.role = "support"; lead.role = "lead"; }
  for (const t of song.tracks) if (got[t.id] !== undefined) t.volume = got[t.id];
  commit(); Sound.headroom(); show(); say(`${named.name} is now heard over the other tracks. Only the volumes moved; Ctrl+Z puts them back.`);
});
const colour = t => t.hue != null ? paint(t).lit : t.kind === "ambience" ? BLUE : GREEN;
const decibels = v => v > 0 ? `${v >= .9995 ? "+" : "−"}${Math.abs(20 * Math.log10(v)).toFixed(1)} dB`.replace("+0.0", "0.0") : "silent";
function setVolume(t, v) { const by = t.volume > 0 ? v / t.volume : null; for (const o of mates(t)) o.volume = o === t || by === null ? v : clamp(Math.round(o.volume * by * 1000) / 1000, 0, 2); mixing(); }
let missing = {};  // tracks whose instrument is not on this computer, and what plays instead
function heads() {
  roles = Eq.parts(song.tracks, inst);
  $("headlist").replaceChildren(...song.tracks.map(t => {
    const name = el("div", {className: "title", textContent: t.name, title: "Double-click to rename"});
    name.ondblclick = () => { const i = el("input", {className: "title", value: t.name, maxLength: 60}); name.replaceWith(i); i.focus(); i.select(); i.onblur = () => { t.name = i.value.trim() || t.name; commit(); show(); }; };
    const flag = (what, label) => { const b = el("button", {className: what + (t[what] ? " on" : ""), title: label, onclick: e => { e.stopPropagation(); flip(what, t); }}, icon(what)); b.setAttribute("aria-label", `${label} ${t.name}`); b.setAttribute("aria-pressed", t[what]); return b; };
    const vol = el("input", {type: "range", min: 0, max: 2, step: .01, value: t.volume, title: `Volume, ${decibels(t.volume)}`, oninput: () => { setVolume(t, Number(vol.value)); vol.title = `Volume, ${decibels(t.volume)}`; }, onchange: () => { settleMix(); if (t.group) heads(); Mixer.show(); }, ondblclick: () => { vol.value = 1; setVolume(t, 1); settleMix(); heads(); Mixer.show(); }});
    vol.setAttribute("aria-label", `${t.name} volume`);
    const tags = [t.locked && "locked", t.group && `group ${t.group}`, missing[t.id] && "sound missing"].filter(Boolean); if (tags.length) name.append(el("small", {textContent: tags.join(", "), title: missing[t.id] || ""}));
    const h = el("div", {className: "head" + (t.id === sel.track ? " on" : "") + (t.small ? " small" : "")}, icon(iconOf(t)), name, el("div", {className: "ms"}, flag("mute", "Mute"), flag("solo", "Solo")), roleOf(t), vol,
      knob("Pan", () => t.pan, v => t.pan = v, {low: -1, rest: 0, bare: true, live: mixing, text: v => v ? `${Math.round(Math.abs(v) * 64)} ${v < 0 ? "left" : "right"}` : "Centre"}));
    h.style.setProperty("--c", colour(t));
    h.onpointerdown = e => { focus = "line"; if (t.id !== sel.track) { select(t.id, t.regions[0]?.id || null); if (e.target.matches("input, select")) e.preventDefault(); } };
    h.oncontextmenu = e => { e.preventDefault(); trackMenu(t); };
    return h;
  }));
  draw();
}
function trackMenu(t) {
  const act = (text, fn) => el("button", {textContent: text, onclick: () => { $("dialog").close(); fn(); }}), i = song.tracks.indexOf(t), above = song.tracks[i - 1];
  const hues = el("div", {className: "hues"}, ...Object.entries(HUES).map(([name, hue]) => { const b = el("button", {title: name, ariaLabel: name, className: (t.hue ?? null) === hue ? "on" : "", onclick: () => { t.hue = hue; $("dialog").close(); commit(); show(); }}); b.style.background = paint({hue}).main; return b; }));
  popup(t.name, el("div", {className: "list"},
    ...(t.kind === "notes" ? [act("Transpose…", () => transposeMenu(t.name, t.regions)), act("Snap to key…", () => snapMenu(t, t.regions))] : []),
    ...(t.regions.some(r => r.notes.length && !r.chords) ? [act("Turn into a chord track", () => t.regions.forEach(r => { if (r.notes.length && !r.chords) makeChords(t, r); }))] : []),
    ...(t.kind === "notes" && song.tracks.length > 1 ? [act("Bring to the front", () => balance(t))] : []),
    act("Fade in", () => fade(t, 0, song.beats, true)), act("Fade out", () => fade(t, 0, song.beats, false)),
    ...(t.kind === "notes" ? [act("Suggest loud and soft", () => breathe(t))] : []), ...(t.dyn.length ? [act("Remove loud and soft", () => { t.dyn = []; commit(); show(); })] : []),
    ...(["pan", "space", "soft"].some(k => t.auto[k].length) ? [act("Remove its other curves", () => { t.auto = {pan: [], space: [], soft: []}; commit(); show(); })] : []),
    act("Duplicate track", () => { const c = structuredClone(t); c.id = uid(); c.locked = false; for (const r of c.regions) r.id = uid(); for (const p of [c.plugin, c.effect]) if (p) p.id = uid(); song.tracks.splice(i + 1, 0, c); sel = {track: c.id, region: null}; settle(); commit(); show(); }),
    act(t.locked ? "Unlock" : "Lock its notes", () => { t.locked = !t.locked; commit(); show(); }), act(t.small ? "Show at full height" : "Make it low", () => { t.small = !t.small; commit(); show(); }),
    act(song.tracks.every(o => o.small) ? "Show all at full height" : "Make all tracks low", () => { const on = !song.tracks.every(o => o.small); for (const o of song.tracks) o.small = on; commit(); show(); }),
    ...(t.group ? [act(`Leave group ${t.group}`, () => { const g = t.group; t.group = null; const left = song.tracks.filter(o => o.group === g); if (left.length === 1) left[0].group = null; commit(); show(); })] : above ? [act(`Group with ${above.name}`, () => { above.group ||= Math.max(0, ...song.tracks.map(o => o.group || 0)) + 1; t.group = above.group; commit(); show(); say("They are now muted, soloed and turned up or down together."); })] : []),
    act("Move up", () => reorder(t, -1)), act("Move down", () => reorder(t, 1)),
    act("Delete track", () => { song.tracks = song.tracks.filter(x => x !== t); settle(); notesSel.clear(); commit(); show(); })), el("h3", {textContent: "Colour"}), hues, row(closer()));
}
function reorder(t, by) { const i = song.tracks.indexOf(t), j = clamp(i + by, 0, song.tracks.length - 1); song.tracks.splice(i, 1); song.tracks.splice(j, 0, t); commit(); show(); }

// ---- auto chord

function makeChords(t, r) {
  Chords.read(r, bar()); r.style = "held"; r.fills = false; sel = {track: t.id, region: r.id}; notesSel.clear(); setPane("roll"); commit(); show(); frame();
  say("The chord names are back, and your notes are as they were. Make all chords automatic fills the empty bars.");
}
function autoChord() {
  const t = chordTrack();
  if (t) { sel = {track: t.id, region: t.regions.find(r => r.chords).id}; notesSel.clear(); show(); frame(); say("These are your chords. Click a name to change it."); return; }
  const r = {...newRegion(0, song.beats), chords: [], fills: true, style: "held"}, empty = song.tracks.find(t => t.kind === "notes" && t.name === "Chords" && !t.regions.length), c = empty || newTrack("notes", "Chords", {volume: .9, regions: [r], knobs: {...KNOBS, soft: .6, space: .6}});
  const heard = song.tracks.some(t => t.regions.some(o => o.notes.length));
  if (empty) c.regions.push(r); else song.tracks.push(c);
  sel = {track: c.id, region: r.id}; notesSel.clear(); setPane("roll"); commit(); show(); frame(); rv.x = 0; draw();
  say(heard ? "Chords written from your melody. Click a name above the notes to change it." : "Chords written from the key. Add a melody and they will follow it.");
}
let chordOpen = null;
function closeChord() { chordOpen = null; $("chordbox").hidden = true; draw(); }
function openChord({t, r, i, from}) {
  chordOpen = {t, r, i, from};
  const box = $("chordbox"), c = r.chords[i], ear = chordEar(r), wide = c.length > 2 * Math.min(.5, unit()) - 1e-6;
  const again = () => { commit(); inspector(); if (r.chords[i]) openChord({t, r, i, from}); };
  const use = next => { Object.assign(c, next, {by: "name"}); Chords.loose(c); again(); if (!t.plugin && !Sound.playing) for (const n of Chords.own(r, c)) if (n[0] < c.start + .05) attempt(() => Sound.key(t, n[2], n[3], {at: r.start + n[0]}))(); };
  const pick = (text, on, fn, title = "") => { const b = el("button", {textContent: text, className: on ? "on" : "", title, onclick: fn}); b.setAttribute("aria-pressed", !!on); return b; };
  const root = c.type === "none" ? null : c.root, none = c.type === "none";
  const bass = el("select", {onchange: () => use({bass: bass.value === "" ? null : Number(bass.value)})}, el("option", {value: "", textContent: "Same as the chord"}), ...NAMES.map((n, p) => el("option", {value: p, textContent: n})));
  bass.value = c.bass ?? ""; bass.disabled = none;
  box.replaceChildren(
    el("div", {className: "top"}, el("b", {textContent: none ? "No chord" : Chords.label(c)}), el("span", {textContent: {auto: "Automatic, follows your melody", name: "You chose this chord", notes: "You changed these notes, so auto is off here"}[c.by]})),
    el("h3", {textContent: "Fits here"}), el("div", {className: "six"}, ...Chords.suggest(r.chords, i, ear.melody, ear.key, ear.steps).map(o => pick(Chords.label(o), !none && o.root === c.root && o.type === c.type && c.bass == null, () => use(o)))),
    el("h3", {textContent: "Root"}), el("div", {className: "six"}, ...NAMES.map((n, p) => pick(n, p === root, () => use({root: p, type: none ? "maj" : c.type, bass: null})))),
    el("h3", {textContent: "Kind"}), el("div", {className: "four"}, ...Object.entries(Chords.TYPES).map(([id, [text]]) => pick({maj: "major", min: "minor", none: "No chord"}[id] || text, id === c.type, () => use({type: id, bass: id === "none" ? null : c.bass})))),
    el("label", {}, "Bass note ", bass),
    el("label", {}, "From here on ", el("select", {ariaLabel: "Progression", onchange: e => { if (!e.target.value) return; Chords.path(e.target.value, song.key, SCALES[song.scale]).forEach((o, k) => { const x = r.chords[i + k]; if (x) { Object.assign(x, o, {by: "name"}); Chords.loose(x); } }); again(); }}, el("option", {value: "", textContent: "Use a progression…"}), ...Object.keys(Chords.PATHS).map(n => el("option", {value: n, textContent: `${n}  (${Chords.path(n, song.key, SCALES[song.scale]).map(Chords.label).join(" ")})`})))),
    el("div", {className: "row"}, pick("Automatic", c.by === "auto", () => { c.by = "auto"; c.root = null; Chords.loose(c); again(); }, "Let Continuum choose this chord again"),
      Object.assign(pick("Split in two", false, () => { Chords.cut(r, i); again(); }), {disabled: !wide}), Object.assign(pick("Join with next", false, () => { Chords.join(r, i); again(); }), {disabled: i === r.chords.length - 1})));
  box.hidden = false;
  const b = roll.getBoundingClientRect(), y = b.top + BARS, h = box.offsetHeight;
  box.style.left = clamp(b.left + Math.max(KEYS, rx(from)), 6, innerWidth - box.offsetWidth - 6) + "px";
  box.style.top = (y - h - 6 > 4 ? y - h - 6 : Math.min(b.top + TOP + 6, Math.max(4, innerHeight - h - 6))) + "px";
  draw();
}
addEventListener("pointerdown", e => { if (chordOpen && !$("chordbox").contains(e.target)) closeChord(); }, true);
addEventListener("keydown", e => { if (chordOpen && e.key === "Escape") { e.stopPropagation(); closeChord(); } }, true);

function addMenu() {
  const add = t => { song.tracks.push(t); sel = {track: t.id, region: t.regions[0]?.id || null}; notesSel.clear(); $("dialog").close(); showLibrary(true); commit(); show(); frame(); };
  const pick = (title, text, fn) => el("button", {onclick: fn}, title, el("small", {textContent: text}));
  popup("New track", el("div", {className: "list"},
    pick("Instrument", "A piano, strings, an organ or anything else in the Library", () => add(newTrack("notes", "Soft Piano", {regions: [newRegion(0, Math.min(8 * bar(), song.beats))]}))),
    pick("Auto chord", chordTrack() ? "Go to your chords" : "Listens to your melody and writes soft chords you can change", () => { $("dialog").close(); autoChord(); }),
    pick("MIDI or MuseScore file", "Adds its parts to this song as new tracks", () => { $("dialog").close(); $("file").click(); }),
    pick("VST3 instrument", "One of your own plugins", attempt(() => choosePlugin("instrument", p => add(newTrack("notes", p.name, {plugin: p, regions: [newRegion(0, Math.min(8 * bar(), song.beats))]}))))),
    pick("Ambience", "A real recording under the music, or tape hiss", () => add(newTrack("ambience", "Ambience", {volume: .8})))), row(closer()));
}

let places = [], looking = "";
function shelf() {
  const box = $("library"), t = T(); if (box.hidden) return;
  if (!t) { box.replaceChildren(el("h2", {textContent: "Library"}), el("p", {textContent: "Add a track, then choose its sound here."})); return; }
  const kids = [el("h2", {textContent: "Library"}), el("p", {textContent: t.name})], fits = name => name.toLowerCase().includes(looking.toLowerCase());
  const find = el("input", {type: "search", placeholder: "Search", value: looking, ariaLabel: "Search the library", oninput: () => { looking = find.value; shelf(); const n = box.querySelector("input"); n.focus(); n.setSelectionRange(looking.length, looking.length); }, onkeydown: e => { if (e.key === "Escape") { looking = ""; shelf(); } }}); kids.push(find);
  if (missing[t.id]) kids.push(el("p", {className: "bad", textContent: missing[t.id]}));
  if (t.kind === "ambience") {
    kids.push(...places.filter(fits).map(n => el("button", {textContent: n, className: n === t.file ? "on" : "", onclick: () => { t.file = n; t.name = n; commit(); show(); }})),
      el("button", {className: "do", textContent: "Add a recording", onclick: () => $("recording").click()}), el("p", {textContent: "Rain, a room, a street: anything you recorded, or have the right to use. You can also drop a file on the window."}));
    kids.at(-1).style.marginTop = "8px";
  } else {
    const folded = store.get("folded", {}), types = [...new Set(library.map(i => i.type))], mine = inst(t.instrument)?.type;
    for (const type of types) {
      const all = library.filter(i => i.type === type && (fits(i.name) || fits(type))); if (!all.length) continue;
      const open = !!looking || !(folded[type] ?? (type !== mine && type !== "Piano and keys")), head = el("button", {className: "type", ariaExpanded: String(open), title: open ? "Close" : "Open", onclick: () => { store.set("folded", {...folded, [type]: open}); shelf(); box.querySelectorAll(".type").forEach(b => { if (b.dataset.type === type) b.focus({preventScroll: true}); }); }}, el("b", {textContent: type}), el("small", {textContent: all.length})); head.dataset.type = type; kids.push(head);
      if (open) for (const i of all) kids.push(el("button", {className: !t.plugin && i.id === t.instrument ? "on" : "", title: i.muse ? `${i.pack}, played by the MuseScore on this computer. The first time takes a few seconds.` : "", onclick: () => {
        const plain = t.plugin?.name === t.name || inst(t.instrument)?.name === t.name;
        t.instrument = i.id; t.plugin = null; if (plain) t.name = i.name; commit(); show(); meet(i.id);
      }}, i.name.replace(/^Muse /, ""), ...(i.muse ? [el("small", {textContent: "Muse"})] : [])));
    }
    if (looking && kids.length < 5) kids.push(el("p", {textContent: `No sound called ${looking}.`}));
    kids.push(el("h3", {textContent: "Your plugins"}), el("button", {textContent: t.plugin ? t.plugin.name : "Choose a VST3 instrument", className: t.plugin ? "on" : "", onclick: attempt(() => choosePlugin("instrument", p => { t.plugin = p; t.name = p.name; commit(); show(); }))}));
  }
  const y = box.scrollTop; box.replaceChildren(...kids); box.scrollTop = y;
}
const showLibrary = on => { $("library").hidden = !on; $("library").style.display = on ? "" : "none"; $("tLibrary").classList.toggle("on", on); shelf(); draw(); };

function inspector(one = null) {
  const t = T(), r = R(), n = notesSel.size;
  const seen = r ? Edit.seen(r) : [];
  $("what").replaceChildren(t ? t.name : "No track", el("small", {textContent: !r ? "No region selected" : n ? `${n} note${n > 1 ? "s" : ""} selected` + chordName([...notesSel]) : regs.size > 1 ? `${regs.size} regions selected` : `Bar ${+(r.start / bar() + 1).toFixed(2)}, ${+(r.length / bar()).toFixed(2)} bars, ${seen.length} notes`}));
  const about = one ? [one] : n ? [...notesSel] : []; if (about.length) $("vel").value = about.reduce((a, b) => a + b[3], 0) / about.length;
  if (document.activeElement !== $("velnum")) $("velnum").value = Edit.speed(Number($("vel").value));
  for (const id of ["quantize", "strings", "change"]) $(id).disabled = !r; $("idea").disabled = !t || t.kind !== "notes";
  $("strings").hidden = !!r?.chords;
  for (const id of ["stylerow", "allauto"]) $(id).hidden = !r?.chords;
  $("chords").hidden = !!r?.chords; $("chords").textContent = chordTrack() ? "Show the chords" : "Auto chord";
  if (r?.chords) $("style").value = r.style || "held";
  const x = n === 1 ? [...notesSel][0] : null; $("exact").hidden = !x;
  if (x && !$("exact").contains(document.activeElement)) { $("xstart").value = +((r.start + x[0]) / unit() + 1).toFixed(3); $("xlong").value = +(x[1] / unit()).toFixed(3); $("xpitch").value = NAMES[x[2] % 12] + (Math.floor(x[2] / 12) - 1); }
}
// What the selected notes are called together, if they sound at the same time.
function chordName(notes) {
  if (new Set(notes.map(n => n[2] % 12)).size < 3 || Math.max(...notes.map(n => n[0])) >= Math.min(...notes.map(n => n[0] + n[1]))) return "";
  const c = Chords.recognise(notes), own = new Set(Chords.TYPES[c.type][1].map(d => (c.root + d) % 12)), exact = own.size === new Set(notes.map(n => n[2] % 12)).size && notes.every(n => own.has(n[2] % 12));
  return `, ${exact ? "" : "close to "}${Chords.label(c)}`;
}
// ---- EQ

const HEARD = f => f < 1000 ? `${Math.round(f)} Hz` : `${+(f / 1000).toFixed(1)} kHz`, EQTOP = 15, EQLOW = 25, EQHIGH = 18000;
const eqx = (f, W) => Math.log(f / EQLOW) / Math.log(EQHIGH / EQLOW) * W, eqf = (x, W) => EQLOW * (EQHIGH / EQLOW) ** (x / W);
const eqy = (db, H) => H / 2 - db / EQTOP * (H / 2 - 12), eqd = (y, H) => (H / 2 - y) / (H / 2 - 12) * EQTOP;
const EQNAME = {auto: "Auto EQ", you: "Your EQ", off: "EQ off"};
let eqPoint = null, eqDrag = false;
function eqLine(g, W, H, bands, color, fill) {
  const y = i => clamp(eqy(Eq.db(bands, eqf(i, W)), H), 0, H);
  g.beginPath(); for (let i = 0; i <= W; i += 2) g.lineTo(i, y(i));
  g.strokeStyle = color; g.lineWidth = 2; g.stroke();
  if (fill) { g.lineTo(W, H / 2); g.lineTo(0, H / 2); g.fillStyle = fill; g.fill(); }
}
const EQWHY = {300: ", where low notes turn muddy", 420: ", where pads and organs fill everything up", 900: ", where voices and winds sound nasal", 2800: ", where strings get sharp", 3500: ", where bells ring too hard"};
function eqWhy([kind, at, db], t) {  // what a point does, in words
  if (kind === "low") return `Removes rumble below ${HEARD(at)}`;
  if (kind === "high") return `${db > 0 ? "Brighter" : "Softer"} above ${HEARD(at)}`;
  return `${db > 0 ? "More" : "Less"} at ${HEARD(at)}` + (t.eq.by === "auto" ? EQWHY[at] || (db > 0 ? ", so the melody stands out" : `, to leave room for the ${t.kind === "ambience" ? "music" : "main melody"}`) : "");
}
function paintEq() {
  const t = T(), mini = $("eqmini"), [w, h] = fit(mini, mini.getContext("2d")), m = mini.getContext("2d"), on = Eq.active(t);
  m.clearRect(0, 0, w, h); m.fillStyle = "#ffffff26"; m.fillRect(0, h / 2, w, 1); eqLine(m, w, h, on, t?.eq?.by === "you" ? "#e2bd3b" : on.length ? GREEN : "#77777c");
  $("eqstate").textContent = t ? EQNAME[t.eq.by] : "EQ";
  if ($("eqbox").hidden) return;
  const c = $("eqcurve"), g = c.getContext("2d"), [W, H] = fit(c, g), bands = t?.eq.bands || [], off = t?.eq.by === "off";
  g.fillStyle = "#1b1b1d"; g.fillRect(0, 0, W, H); g.font = "10.5px 'Segoe UI', sans-serif"; g.textBaseline = "middle";
  const heard = t && Sound.spectrum(t.id);
  if (heard) { g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= W; i += 2) { const f = eqf(i, W), k = f / 44100 * 4096, a = heard[Math.floor(k)], b = heard[Math.ceil(k)], v = a + (b - a) * (k % 1) + 3 * Math.log2(f / 1000); g.lineTo(i, H - clamp((v + 105) / 75, 0, 1) * H); } g.lineTo(W, H); g.fillStyle = "#4a90e244"; g.fill(); }
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { g.fillStyle = "#ffffff12"; g.fillRect(eqx(f, W), 0, 1, H); g.fillStyle = "#8f8f94"; g.fillText(f < 1000 ? f : f / 1000 + "k", eqx(f, W) + 3, H - 8); }
  for (const d of [-12, -6, 0, 6, 12]) { g.fillStyle = d ? "#ffffff12" : "#ffffff40"; g.fillRect(0, eqy(d, H), W, 1); g.fillStyle = "#8f8f94"; g.fillText(d > 0 ? "+" + d : d, 4, eqy(d, H) - 7); }
  eqLine(g, W, H, bands, off ? "#77777c" : GREEN, off ? null : "#57b95f2e");
  bands.forEach((b, i) => { g.beginPath(); g.arc(eqx(b[1], W), eqy(b[0] === "low" ? 0 : b[2], H), i === eqPoint ? 8 : 6.5, 0, 7); g.fillStyle = off ? "#77777c" : i === eqPoint ? "#fff" : "#8fdc95"; g.fill(); g.strokeStyle = "#111"; g.lineWidth = 1.5; g.stroke(); });
}
function showEq() {  // the words and numbers around the picture
  if ($("eqbox").hidden) return;
  const t = T(), bands = t?.eq.bands || [], b = bands[eqPoint] || null; if (!b) eqPoint = null;
  $("eqname").textContent = t ? t.name : "No track"; for (const by of ["auto", "you", "off"]) { $("eq-" + by).classList.toggle("on", t?.eq.by === by); $("eq-" + by).disabled = !t; }
  $("eqsay").textContent = !t ? "Select a track first." : t.eq.by === "off" ? "The sound is left as it is." : b ? eqWhy(b, t) + "." : bands.length ? (t.eq.by === "auto" && t.kind === "notes" ? `Set for ${roleText(t)}${t.plugin ? "" : ` on ${inst(t.instrument).name}`}. ` : "") + "Drag a point. Double-click an empty spot to add one, or a point to remove it." : t.eq.by === "auto" ? "Add notes and it sets itself." : "Flat. Double-click the picture to add a point.";
  for (const [id, k] of [["eqhz", 1], ["eqdb", 2], ["eqwide", 3]]) { const can = b && (k === 1 || k === 2 && b[0] !== "low" || k === 3 && b[0] === "bell"); $(id).disabled = !can; if (document.activeElement !== $(id)) $(id).value = can ? +b[k].toFixed(k === 1 ? 0 : 1) : ""; }
  $("eqcut").disabled = !b;
}
// The first change you make takes the track over from Auto.
function eqMine() { const t = T(); if (t && t.eq.by !== "you") t.eq = {by: "you", bands: structuredClone(t.eq.bands)}; return t; }
function eqSet(k, v) { const b = eqMine()?.eq.bands[eqPoint]; if (!b) return; b[k] = k === 1 ? Math.round(clamp(v, 20, 18000)) : k === 2 ? Math.round(clamp(v, -EQTOP, EQTOP) * 10) / 10 : Math.round(clamp(v, .1, 4) * 100) / 100; Sound.mix(); showEq(); draw(); }
function eqHit(x, y) {
  const c = $("eqcurve"), W = c.clientWidth, H = c.clientHeight; let best = null, close = 16;
  (T()?.eq.bands || []).forEach((b, i) => { const d = Math.hypot(eqx(b[1], W) - x, eqy(b[0] === "low" ? 0 : b[2], H) - y); if (d < close) { close = d; best = i; } });
  return best;
}
function eqRemove() { if (eqPoint === null || !T()?.eq.bands[eqPoint]) return; eqMine().eq.bands.splice(eqPoint, 1); eqPoint = null; commit(); showEq(); draw(); }
function toggleEq(open = $("eqbox").hidden) {
  $("eqbox").hidden = !open; $("eqopen").classList.toggle("on", open); $("eqopen").setAttribute("aria-expanded", open); eqPoint = null; showEq(); draw(); if (!open) return;
  const b = $("eqopen").getBoundingClientRect(), box = $("eqbox"); box.style.left = clamp(b.left + b.width / 2 - box.offsetWidth / 2, 6, innerWidth - box.offsetWidth - 6) + "px"; box.style.top = $("titlebar").getBoundingClientRect().top + 4 + "px";
}
{
  const c = $("eqcurve"); let wheeling;
  c.addEventListener("pointerdown", e => { if (e.button) return; c.focus(); eqPoint = eqHit(...at(c, e)); if (eqPoint !== null) { eqDrag = {x: e.clientX, y: e.clientY, go: false}; c.setPointerCapture(e.pointerId); } showEq(); draw(); });
  c.addEventListener("pointermove", e => {
    const [x, y] = at(c, e); if (!eqDrag) { c.style.cursor = eqHit(x, y) === null ? "default" : "grab"; return; }
    if (!eqDrag.go && Math.hypot(e.clientX - eqDrag.x, e.clientY - eqDrag.y) < 3) return;
    eqDrag.go = true; const low = eqMine().eq.bands[eqPoint][0] === "low", d = eqd(y, c.clientHeight);
    eqSet(1, eqf(x, c.clientWidth)); if (!low) eqSet(2, Math.abs(d) < .4 ? 0 : d);
  });
  const up = () => { if (!eqDrag) return; eqDrag = false; commit(); }; c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
  c.addEventListener("dblclick", e => {
    if (!T()) return; const [x, y] = at(c, e), hit = eqHit(x, y); if (hit !== null) { eqPoint = hit; eqRemove(); return; }
    const t = eqMine(); if (t.eq.bands.length >= 24) return;
    eqPoint = t.eq.bands.push(["bell", Math.round(clamp(eqf(x, c.clientWidth), 20, 18000)), Math.round(clamp(eqd(y, c.clientHeight), -EQTOP, EQTOP) * 10) / 10, 1]) - 1; commit(); showEq(); draw();
  });
  c.addEventListener("wheel", e => { e.preventDefault(); const b = T()?.eq.bands[eqPoint]; if (b?.[0] !== "bell") return; eqSet(3, b[3] * Math.exp(-e.deltaY * .001)); clearTimeout(wheeling); wheeling = setTimeout(commit, 300); }, {passive: false});
  c.addEventListener("keydown", e => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); eqRemove(); } });
  for (const [id, k] of [["eqhz", 1], ["eqdb", 2], ["eqwide", 3]]) $(id).onchange = () => { if ($(id).value !== "") eqSet(k, Number($(id).value)); $(id).blur(); commit(); showEq(); };
  $("eqopen").onclick = () => toggleEq(); $("eqshut").onclick = () => toggleEq(false); $("eqcut").onclick = eqRemove;
  $("eq-auto").onclick = () => { const t = T(); if (!t) return; t.eq = {by: "auto", bands: []}; eqPoint = null; commit(); showEq(); draw(); };
  $("eq-you").onclick = () => { if (eqMine()) { commit(); showEq(); draw(); } };
  $("eq-off").onclick = () => { const t = T(); if (!t) return; t.eq.by = "off"; commit(); showEq(); draw(); };
  addEventListener("keydown", e => { if (e.key === "Escape" && !$("eqbox").hidden && !$("dialog").open && !chordOpen) toggleEq(false); });
}

// Starting points. They only turn the knobs, so everything stays yours to change.
const look = (soft, space, more = {}) => ({...KNOBS, tape: 0, soft, space, ...more});
const LOOKS = {
  "Dry": look(.3, .1), "Soft room": look(.5, .45, {tape: .1, warmth: .15}), "Intimate": look(.45, .22, {warmth: .3, tape: .05, release: .42}), "Dreamy": look(.55, .7, {tape: .1, echo: .35, chorus: .35, warmth: .1}),
  "Old tape": look(.65, .4, {tape: .55, echo: .1, chorus: .15, warmth: .5}), "Nostalgia": look(.6, .5, {tape: .4, echo: .2, chorus: .1, warmth: .35}), "Far away": look(.85, .95, {swell: .15, tape: .1, echo: .2, chorus: .2}), "Cathedral": look(.35, 1, {release: .65}),
  "Underwater": look(1, .6, {tape: .35, chorus: .7, attack: .25}), "Abandoned": look(.8, .8, {tape: .7, echo: .3, warmth: .2, swell: .1}), "Winter": look(.2, .75, {echo: .25, chorus: .1}), "Night sky": look(.5, .85, {swell: .3, tape: .15, echo: .5, chorus: .45, warmth: .2}),
  "Deep space": look(.75, 1, {swell: .45, echo: .6, chorus: .5, attack: .4, release: .75}), "Endless garden": look(.45, .8, {tape: .12, echo: .4, chorus: .25, warmth: .2, release: .6}),
};
const allLooks = () => ({...LOOKS, ...store.get("looks", {})});
const FINISHES = {
  "None": {glue: 0, warmth: 0, width: 0, loud: null, level: 0}, "Gentle": {glue: .25, warmth: .15, width: .15, loud: -20},
  "Game": {glue: .45, warmth: .25, width: .25, loud: -16}, "Film": {glue: .35, warmth: .3, width: .5, loud: -18},
};
const alike = (a, b) => Object.keys(b).every(k => (a[k] ?? 0) === (b[k] ?? 0));
const choices = (all, get, set) => el("div", {className: "looks"}, ...Object.entries(all).map(([name, v]) => { const on = alike(get(), v); return el("button", {textContent: name, className: on ? "on" : "", ariaPressed: String(on), onclick: () => { set(v); commit(); smart(); }}); }));
function keepLook(t) {
  const name = el("input", {type: "text", maxLength: 24, placeholder: "Name", ariaLabel: "Name"}), mine = store.get("looks", {});
  popup("Keep this sound", el("p", {}, name), ...(Object.keys(mine).length ? [el("h3", {textContent: "Yours. Click one to remove it."}), el("div", {className: "looks"}, ...Object.keys(mine).map(n => el("button", {textContent: `✕ ${n}`, onclick: () => { const left = {...mine}; delete left[n]; store.set("looks", left); $("dialog").close(); smart(); }})))] : []),
    row(closer(), el("button", {className: "main", textContent: "Keep", onclick: () => { const n = name.value.trim(); if (!n) return; if (LOOKS[n]) { say("That name is already taken by a built-in sound.", true); return; } store.set("looks", {...mine, [n]: {...t.knobs}}); $("dialog").close(); smart(); say(`${n} is now a button here`); }}))); name.focus();
}
const knobLevel = () => { const b = knob("Level", () => song.finish.level, v => song.finish.level = Math.round(v * 2) / 2, {low: -24, high: 12, rest: 0, live: () => Sound.mix(), text: v => `${v > 0 ? "+" : ""}${v} dB`}); b.title = `How loud the whole song is, exports too. Above 0 a limiter keeps it under -1 dB. ${b.title}`; return b; };
function smart() {
  const box = $("smartpane"), t = T(); if (pane !== "smart") return;
  const kids = [], redo = () => { for (const [i, get] of [[0, () => T()?.knobs], [1, () => song.finish]]) { const g = box.querySelectorAll(".looks")[T()?.kind === "notes" ? i : i - 1]; if (g && get()) [...g.children].forEach(b => { const on = alike(get(), (i ? FINISHES : allLooks())[b.textContent]); b.classList.toggle("on", on); b.ariaPressed = String(on); }); } };
  if (!t) kids.push(el("p", {textContent: "Select a track to shape its sound."}));
  else {
    const own = !t.plugin && !inst(t.instrument)?.muse, curve = id => t.auto[id]?.length;
    const k = (name, id, rest, title) => { const b = knob(name, () => t.knobs[id], v => { t.knobs[id] = v; if (curve(id)) say(`${name} follows its curve along the song, so this knob does nothing until you remove the curve.`); }, {rest, live: redo}); if (curve(id)) b.classList.add("idle"); if (title) b.title = `${title} ${b.title}`; return b; };
    const knobs = t.kind === "ambience" ? [k("Soft", "soft", .5)] : [k("Soft", "soft", .5, "Darker and rounder."), k("Space", "space", .5, "The hall around it."), k("Echo", "echo", 0, "Repeats in time with the song."), k("Chorus", "chorus", 0, "Wide and shimmering, like several players."), k("Warmth", "warmth", 0, "Tube warmth, more body."), k("Swell", "swell", 0, "Rises and falls like breathing."), k("Tape", "tape", .1, "The wobble of an old tape."), ...(own ? [k("Attack", "attack", 0, "How slowly each note comes in. 0 is how the instrument really starts."), k("Release", "release", .5, "How long a note takes to fade after you let go. 50 is as recorded.")] : [])];
    kids.push(el("div", {className: "wide"}, el("h2", {textContent: t.name}), ...(t.kind === "notes" ? [choices(allLooks(), () => t.knobs, v => Object.assign(t.knobs, v))] : []), el("div", {className: "knobs"}, ...knobs), ...(own || t.kind !== "notes" ? [] : [el("p", {className: "hint", textContent: `${t.plugin ? "A plugin" : "Muse Sounds"} shapes the start and end of its notes itself, so Attack and Release are not shown.`})])));
    const plugs = el("div", {className: "plugs"}, el("button", {textContent: "Open the EQ", onclick: () => toggleEq(true)}), el("button", {textContent: curves ? "Hide loud and soft" : "Loud and soft", onclick: () => { setCurves(!curves); smart(); }}));
    if (t.kind === "notes") plugs.append(el("button", {textContent: "Keep this sound…", title: "Adds these knob settings to the buttons on the left, in every song", onclick: () => keepLook(t)}), el("button", {textContent: "Reset the knobs", onclick: () => { Object.assign(t.knobs, KNOBS); commit(); smart(); }}));
    if (t.kind === "notes") {
      const shape = (p, text) => el("button", {textContent: text, onclick: attempt(async () => {
        say(`${p.name} is open in its own window. Close it to hear the change.`); p.state = (await json("/api/plugin", p)).state; commit(); say(`${p.name} updated`);
      })});
      if (t.plugin) plugs.append(shape(t.plugin, `Open ${t.plugin.name}`));
      if (t.effect) plugs.append(shape(t.effect, `Open ${t.effect.name}`), el("button", {textContent: `Remove ${t.effect.name}`, onclick: () => { t.effect = null; commit(); smart(); }}));
      plugs.append(el("button", {textContent: t.effect ? "Change effect" : "Add a VST3 effect", onclick: attempt(() => choosePlugin("effect", p => { t.effect = p; commit(); smart(); }))}));
    }
    kids.push(el("div", {}, el("h2", {textContent: "More"}), plugs));
  }
  const f = (name, id, title) => { const b = knob(name, () => song.finish[id], v => song.finish[id] = v, {rest: 0, live: () => { redo(); Sound.mix(); }}); b.title = `${title} ${b.title}`; return b; };
  const long = (name, id) => { const b = knob(name, () => Math.min(16, song.fade[id] / bar()), v => song.fade[id] = Math.round(v) * bar(), {high: 16, rest: 0, text: v => { const n = Math.round(v); return n ? `${n} bar${n > 1 ? "s" : ""}` : "Off"; }}); b.title = `${song.loop ? "Cycle is on, so a loop plays without fades." : "The whole song fades."} ${b.title}`; return b; };
  const loud = el("select", {title: "How loud the exported song is. Your listening volume does not change."}, ...[["", "As mixed"], ["-20", "Quiet, under a game (-20 LUFS)"], ["-18", "Film (-18 LUFS)"], ["-16", "Game (-16 LUFS)"], ["-14", "Streaming (-14 LUFS)"]].map(([value, textContent]) => el("option", {value, textContent})));
  loud.value = song.finish.loud ?? ""; loud.onchange = () => { song.finish.loud = loud.value ? Number(loud.value) : null; commit(); redo(); };
  kids.push(el("div", {className: "whole"}, el("h2", {textContent: "Whole song"}), choices(FINISHES, () => song.finish, v => Object.assign(song.finish, v)),
    el("div", {className: "knobs"}, f("Glue", "glue", "Brings loud and quiet closer, so the tracks sit together."), f("Warmth", "warmth", "A little tape and tube colour over everything."), f("Width", "width", "Opens the sound to the sides."), knobLevel(), long("Fade in", "in"), long("Fade out", "out")), el("label", {className: "loudness"}, "Export loudness ", loud)));
  box.replaceChildren(...kids);
}
function setPane(p) {
  pane = p; $("editor").style.display = p ? "" : "none"; $("rollpane").style.display = p === "roll" ? "" : "none"; $("smartpane").style.display = p === "smart" ? "flex" : "none";
  $("mixpane").style.display = p === "mix" ? "flex" : "none"; $("tMix").classList.toggle("on", p === "mix");
  $("tRoll").classList.toggle("on", p === "roll"); $("tSmart").classList.toggle("on", p === "smart"); smart(); Mixer.show(); inspector(); draw();
}
function setTool(t) { tool = t; for (const id of ["pointer", "pencil"]) { $(id).classList.toggle("on", id === t); $(id).setAttribute("aria-pressed", id === t); } roll.style.cursor = "default"; }
function show() {
  Edit.spelling(song.key, song.scale).forEach((n, i) => NAMES[i] = n); $("markhead").hidden = !song.markers.length; title();
  $("name").value = song.name; $("key").value = `${song.key}/${song.scale}`;
  const live = song.tempo.on; if (!live) $("bpm").value = song.bpm; $("bpm").readOnly = live; $("bpm").title = live ? "The tempo at the playhead. Click to change it there." : ""; $("tempomode").value = live ? "dynamic" : "fixed"; $("tempohead").hidden = !live;
  const s = song.sig.join("/"); if (![...$("sig").options].some(o => o.value === s)) $("sig").append(el("option", {value: s, textContent: s})); $("sig").value = s;
  $("cycle").classList.toggle("on", song.loop); $("cycle").setAttribute("aria-pressed", song.loop);
  heads(); shelf(); inspector(); smart(); Mixer.show(); showEq(); buttons(); transport(); draw();
}

// ---- dialogs and files

function popup(title, ...content) { const d = $("dialog"); d.replaceChildren(el("h2", {textContent: title}), ...content); if (!d.open) d.showModal(); }
const row = (...kids) => el("div", {className: "row"}, ...kids), closer = (text = "Cancel") => el("button", {textContent: text, onclick: () => $("dialog").close()});
async function choosePlugin(kind, use) {
  popup("Looking for plugins…", el("p", {textContent: "The first look takes a few seconds."}), row(closer()));
  let all; try { all = await json("/api/plugins"); } catch (e) { $("dialog").close(); throw e; }
  if (!$("dialog").open) return;
  const fits = all.filter(p => p.kind === kind);
  popup(kind === "instrument" ? "VST3 instruments" : "VST3 effects", fits.length ? el("div", {className: "list"}, ...fits.map(p => el("button", {textContent: p.name, onclick: () => { $("dialog").close(); use({path: p.path, name: p.name, id: uid(), state: null}); }})))
    : el("p", {textContent: kind === "instrument" ? "You have no VST3 instruments installed, only effects. Install one, then look here again. Effects go on any track, under Smart Controls." : "No VST3 effects found."}), row(closer(fits.length ? "Cancel" : "Close")));
}
function load(fresh, name) {
  Sound.stop(); Input.stopped(); closeChord(); song = fresh;
  // Continuum saved chord tracks as plain ones for a short while. Those songs have no EQ yet, which is how to tell.
  let mended = false;
  for (const t of song.tracks) if (t.kind === "notes" && (!t.eq || typeof t.eq !== "object") && /^Chords( \d+)?$/.test(t.name)) for (const r of t.regions) if (!r.chords) { r.chords = []; const ear = chordEar(r); delete r.chords; r.fills = r.start === 0 && r.span >= song.beats - .01; Chords.restore(r, ear); mended = true; }
  Eq.auto(song.tracks, inst); complete(song); before = JSON.stringify(song); past = []; future = []; head = 0; notesSel.clear(); regs.clear(); hearing = null; missing = {}; sel = {track: null, region: null}; savedAs = name; savedText = mended ? null : before; if (!name && !mended) savedText = before; tv.x = tv.y = 0;
  settle(); show(); frame(); changed(); $("grid").value = "auto"; lastLength = null;
  if (mended) setTimeout(() => say("Your chord track is back. Save to keep it."), 300);
}
async function bringIn(file) {
  say(`Reading ${file.name}. Scores take about ten seconds…`);
  const got = await json(`/api/import?name=${encodeURIComponent(file.name)}`, file), fresh = blank();
  Object.assign(fresh, {name: file.name.replace(/\.[^.]+$/, ""), bpm: clamp(got.bpm, 20, 240), sig: got.sig, beats: got.beats, loop: false});
  fresh.tracks = got.parts.map(p => fromPart(p, got.beats));
  fresh.tempo = {on: got.changes.length > 0, points: got.changes.filter(c => c[0] < got.beats).slice(0, 2000).map(([at, bpm]) => ({at, bpm: clamp(bpm, 20, 240), ease: null}))};
  Object.assign(fresh, keyOf(got, fresh)); openEditor(fresh, null); savedText = null; keepSoon();
  const but = []; if (got.changes.length) but.push("its tempo changes are in the tempo track"); if (got.drums) but.push("the drums were left out"); if (got.meters) but.push("it changes its time signature, and only the first is kept; every note is still where it was");
  say(`Opened ${file.name}` + (but.length ? `: ${but.join(", and ")}` : ""));
}
async function addFile(file) {  // into the song that is open, from its first bar
  const into = song; say(`Reading ${file.name}. Scores take about ten seconds…`);
  const got = await json(`/api/import?name=${encodeURIComponent(file.name)}`, file); if (song !== into && atHome()) return;
  const beats = upTo(Math.min(got.beats, limit()), bar()), was = song.tracks.length;
  for (const p of got.parts) song.tracks.push(fromPart(p, beats));
  if (song.tracks.length > 64) { song.tracks.length = was; throw new Error("A song can hold 64 tracks, and this file has too many for the room left."); }
  const first = song.tracks[was]; if (!first) throw new Error("There are no notes in that file.");
  sel = {track: first.id, region: first.regions[0].id}; regs = new Set([sel.region]); notesSel.clear(); reach(); commit(); show(); frame();
  const n = got.parts.length, notes = [`Added ${n} track${n > 1 ? "s" : ""} from ${file.name}`];
  if (got.sig.join("/") !== song.sig.join("/")) notes.push(`it is in ${got.sig.join("/")}, your song stays in ${song.sig.join("/")}`);
  if (Math.abs(got.bpm - song.bpm) > .5) notes.push(`it plays at your tempo, ${song.bpm}, instead of ${Math.round(got.bpm)}`);
  if (got.drums) notes.push("the drums were left out");
  say(notes.join("; "));
}
const fromPart = (p, beats) => newTrack("notes", p.name || inst(p.instrument).name, {instrument: p.instrument, volume: clamp(p.volume ?? 1, 0, 2), pan: clamp(p.pan ?? 0, -1, 1), regions: [{...newRegion(0, beats, p.notes.filter(n => n[0] < beats)), ...(p.pedal?.length ? {pedal: p.pedal} : {})}]});
// The key written in the file, unless the notes say more: a signature cannot tell major from minor or Lydian, and "C major" often only means nobody set one.
function keyOf(got, s) {
  const guess = guessKey(s), set = k => SCALES[k.scale].map(d => (k.key + d) % 12).sort().join();
  return !got.key || got.key.key === 0 && got.key.scale === "warm" || set(got.key) === set(guess) ? guess : got.key;
}
function guessKey(s) {  // the key and mood that fit the most notes, favouring the last bass note
  const weight = Array(12).fill(0), all = s.tracks.flatMap(t => t.regions.flatMap(r => r.notes)); let end = 0, total = 0, best = {score: -1};
  for (const n of all) { weight[n[2] % 12] += n[1]; total += n[1]; end = Math.max(end, n[0] + n[1]); }
  const last = all.filter(n => n[0] + n[1] > end - .1).sort((a, b) => a[2] - b[2])[0][2] % 12;
  for (const scale of ["warm", "lonely", "dreamy", "uneasy"]) for (let key = 0; key < 12; key++) {
    const score = SCALES[scale].reduce((a, d) => a + weight[(key + d) % 12], 0) + weight[key] * .5 + (key === last ? total * .15 : 0);
    if (score > best.score + 1e-6) best = {score, key, scale};
  }
  return {key: best.key, scale: best.scale};
}
async function addRecording(file) {
  say(`Adding ${file.name}…`);
  const {name} = await json(`/api/ambience?name=${encodeURIComponent(file.name)}`, file); places = await json("/api/ambience");
  let t = T(); if (t?.kind !== "ambience") { t = newTrack("ambience", name, {volume: .8}); song.tracks.push(t); sel = {track: t.id, region: null}; }
  t.file = t.name = name; commit(); show(); say(`${name} is under the music`);
}
$("recording").onchange = attempt(async () => { const f = $("recording").files[0]; $("recording").value = ""; if (f) await addRecording(f); });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (!f) return; if (/\.(wav|mp3|ogg|flac|aiff?|m4a)$/i.test(f.name)) { if (!atHome()) attempt(() => addRecording(f))(); } else attempt(() => take(f))(); });
// ---- updating

async function lookForUpdate() { try { const v = await json("/api/version"); for (const id of ["update", "homeupdate"]) $(id).hidden = v.running === v.ready; } catch { /* it is restarting, or has stopped */ } }
const update = attempt(async () => {
  Sound.stop(); transport(); const was = (await json("/api/version")).running, open = !atHome();
  say("Updating…"); $("update").disabled = $("homeupdate").disabled = true;
  try { await ask("/api/update", open ? {song, savedAs, unsaved: dirty(), who, head, track: sel.track, region: sel.region} : null); }
  catch (e) { $("update").disabled = $("homeupdate").disabled = false; throw e; }
  for (let i = 0; i < 120; i++) {
    await new Promise(r => setTimeout(r, 500));
    try { const r = await fetch("/api/version"); if (r.ok && (await r.json()).running !== was) { savedText = before; location.reload(); return; } } catch { /* not up yet */ }
  }
  $("update").disabled = $("homeupdate").disabled = false;
  throw new Error("Continuum did not come back. Open Continuum.bat; your song will be there.");
});
$("update").onclick = $("homeupdate").onclick = update;

