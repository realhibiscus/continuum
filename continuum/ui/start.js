"use strict";
// ---- wiring

$("save").onclick = save; $("undo").onclick = () => travel(past, future); $("redo").onclick = () => travel(future, past);
$("play").onclick = toggle; $("start").onclick = () => { moveHead(0); tv.x = 0; draw(); };
$("cycle").onclick = () => { song.loop = !song.loop; commit(); show(); };
$("metro").onclick = () => { Sound.click = !Sound.click; $("metro").classList.toggle("on", Sound.click); $("metro").setAttribute("aria-pressed", Sound.click); };
$("metro").oncontextmenu = () => { const level = el("input", {type: "range", min: 0, max: 3, step: .05, value: store.get("clicklevel", 1), ariaLabel: "Metronome loudness", oninput: () => { Sound.clickLevel = Number(level.value); store.set("clicklevel", Number(level.value)); }}), count = el("input", {type: "checkbox", checked: store.get("countin", false), onchange: () => store.set("countin", count.checked)});
  popup("Metronome", el("p", {textContent: "You hear it, but it is never in an export."}), el("label", {className: "pairs"}, "Loudness", level), el("label", {className: "check"}, count, "Count one bar before playing or recording"), row(closer("Close"))); };
Sound.clickLevel = store.get("clicklevel", 1);
$("panic").onclick = silence; $("rec").onclick = () => Input.record(); $("typing").onclick = () => Input.setTyping(!Input.typing); $("tMix").onclick = () => setPane(pane === "mix" ? null : "mix");
$("lane").append(...Object.entries(LANES).map(([value, l]) => el("option", {value, textContent: l.name}))); $("lane").onchange = () => setCurves(true, $("lane").value);
$("add").onclick = addMenu; $("curves").onclick = () => { setCurves(!curves); smart(); }; $("tLibrary").onclick = () => showLibrary($("library").hidden);
$("tRoll").onclick = () => setPane(pane === "roll" ? null : "roll"); $("tSmart").onclick = () => setPane(pane === "smart" ? null : "smart");
$("pointer").onclick = () => setTool("pointer"); $("pencil").onclick = () => setTool("pencil");
$("quantize").onclick = quantize; $("up").onclick = e => shift(1, e.shiftKey); $("down").onclick = e => shift(-1, e.shiftKey);
$("chords").onclick = autoChord;
$("style").onchange = () => { const r = R(); if (!r?.chords) return; r.style = $("style").value; commit(); inspector(); };
$("allauto").onclick = () => { const r = R(); if (!r?.chords) return; for (const c of r.chords) { c.by = "auto"; c.root = null; Chords.loose(c); } commit(); show(); };
$("strings").onclick = addStrings; $("grid").onchange = () => { lastLength = null; draw(); };
$("vel").oninput = () => { $("velnum").value = Edit.speed(Number($("vel").value)); if (!notesSel.size) return; const v = Number($("velnum").value), mean = Math.round([...notesSel].reduce((a, n) => a + Edit.speed(n[3]), 0) / notesSel.size); for (const n of notesSel) n[3] = Edit.loud(Edit.speed(n[3]) + v - mean); draw(); };
$("vel").onchange = commit;
$("velnum").onchange = () => { const v = clamp(Math.round(Number($("velnum").value) || 76), 1, 127); $("velnum").value = v; $("vel").value = v / 127; for (const n of notesSel) n[3] = Edit.loud(v); commit(); draw(); };
const toggleView = (id, get, set, key) => { const put = on => { set(on); $(id).classList.toggle("on", on); $(id).setAttribute("aria-pressed", on); draw(); }; put(store.get(key, false)); $(id).onclick = () => { put(!get()); store.set(key, get()); }; };
toggleView("ghosts", () => ghosts, on => ghosts = on, "ghosts"); toggleView("velshow", () => velOpen, on => velOpen = on, "vellane");
const exact = fn => e => { const n = [...notesSel][0], r = R(); if (notesSel.size !== 1 || !r) return; if (fn(n, r, e.target.value) === false) say("That does not fit in this region.", true); e.target.blur(); commit(); inspector(); draw(); };
$("xstart").onchange = exact((n, r, v) => { const b = (Number(v) - 1) * unit() - r.start; if (!(b >= -1e-6 && b < r.length)) return false; n[0] = Math.max(0, b); });
$("xlong").onchange = exact((n, r, v) => { const l = Number(v) * unit(); if (!(l > 0 && l < 1e4)) return false; n[1] = Math.max(1 / 96, l); });
$("xpitch").onchange = exact((n, r, v) => { const m = /^\s*([a-g])\s*([#b♯♭]?)\s*(-?\d+)\s*$/i.exec(v), p = m ? {c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11}[m[1].toLowerCase()] + ({"#": 1, "♯": 1, b: -1, "♭": -1}[m[2]] || 0) + 12 * (Number(m[3]) + 1) : -1; if (p < LOW || p > HIGH) return false; n[2] = p; hear(p, n); });
$("change").onclick = () => changeMenu(); $("idea").onclick = () => Suggest.open();
$("name").onchange = () => { song.name = $("name").value.trim() || "Untitled"; commit(); show(); };
$("bpm").onchange = () => { if (song.tempo.on) return; song.bpm = clamp(Number($("bpm").value) || 70, 20, 240); song.beats = Math.min(song.beats, limit()); commit(); show(); };
$("key").onchange = () => { const [k, scale] = $("key").value.split("/"); song.key = Number(k); song.scale = scale; commit(); show(); if (song.tracks.some(t => t.regions.some(r => r.notes.length && !r.chords))) say("Your notes stay as they are. To move them into this key, right-click a track and choose Snap to key."); };
$("tempomode").onchange = () => { song.tempo.on = $("tempomode").value === "dynamic"; closeTempo(); song.beats = Math.min(song.beats, limit()); commit(); show(); if (song.tempo.on) say("Click in the Tempo row to set the tempo there."); };
$("bpm").onclick = () => { if (song.tempo.on) openTempo(Math.floor(Math.min(head, song.beats - .01) / bar() + 1e-6) * bar()); };
$("sig").onchange = () => { song.sig = $("sig").value.split("/").map(Number); store.set("sig", $("sig").value); song.beats = Math.min(limit(), upTo(song.beats, bar())); $("grid").value = "auto"; lastLength = null; commit(); show(); };
$("master").value = store.get("volume", 1); Sound.volume = Number($("master").value); $("master").oninput = () => { Sound.volume = Number($("master").value); store.set("volume", $("master").value); };
$("grip").onpointerdown = e => { const y = e.clientY, h = $("editor").offsetHeight; $("grip").setPointerCapture(e.pointerId); $("grip").onpointermove = m => { $("editor").style.height = clamp(h + y - m.clientY, 170, innerHeight - 300) + "px"; }; $("grip").onpointerup = () => $("grip").onpointermove = null; };
// Buttons and menus hand the keyboard back, so Space always plays.
addEventListener("click", e => { if (e.detail && e.target.closest("button") && !$("dialog").open) document.activeElement?.blur(); });
addEventListener("change", e => { if (e.target.matches("select, input[type=checkbox], input[type=range]")) e.target.blur(); });
addEventListener("beforeunload", e => { if (dirty() && !atHome()) e.preventDefault(); });
for (const [id, [name, , short]] of Object.entries(MOODS)) $("key").append(el("optgroup", {label: name[0].toUpperCase() + name.slice(1)}, ...NAMES.map((n, i) => el("option", {value: `${i}/${id}`, textContent: `${Edit.spelling(i, id)[i]} ${short}`})))); SIGS.forEach(s => { for (const id of ["sig", "newsig"]) $(id).append(el("option", {value: s, textContent: s})); });
$("vel").value = .6; $("lock").checked = store.get("lock", "0") === "1"; $("lock").onchange = () => { store.set("lock", $("lock").checked ? "1" : "0"); draw(); };
Sound.connect({song: () => hearing || song, onReal: () => draw(), onReady: plan => { if (!hearing && JSON.stringify(missing) !== JSON.stringify(plan.missing)) { missing = plan.missing; heads(); shelf(); const first = Object.values(missing)[0]; if (first) say(first, true); } draw(); }, onEnd: () => { Input.stopped(); Library.quiet(); head = 0; transport(); draw(); }});
attempt(async () => {
  if (!(await fetch("/api/version")).ok) {
    popup("Continuum was updated", el("p", {textContent: "This window still uses the old engine, so sound and saving would go wrong. Close every Continuum window, wait 20 seconds, then open Continuum.bat again. Saved songs are safe."}));
    $("dialog").oncancel = e => e.preventDefault(); return;
  }
  for (const c of [line, roll]) new ResizeObserver(draw).observe(c);
  [library, places] = await Promise.all([json("/api/instruments"), json("/api/ambience")]);
  song = blank(); setTool("pointer"); load(song, null); showLibrary(true); setPane("roll"); frame();
  const left = await json("/api/reopen");
  if (left) { openEditor(left.song, left.savedAs); if (left.unsaved) { savedText = null; keepSoon(); } if (left.who) ask("/api/unkeep", {id: left.who}).catch(() => {}); head = Math.min(left.head, song.beats); if (left.track) select(left.track, left.region); draw(); say("Continuum is up to date. Your song is as you left it."); }
  else await goHome();
  lookForUpdate(); setInterval(lookForUpdate, 30000); addEventListener("focus", lookForUpdate);
})();
