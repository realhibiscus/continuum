"use strict";
// Changes to notes, and parts that are written for you. A suggestion is only heard until you keep it: the song itself stays as it was.
function changeMenu() {
  const all = picked(), r = R(); if (!r) return; if (!all.length) { say("There are no notes to change yet."); return; } if (T().locked) { say(`${T().name} is locked.`, true); return; }
  const act = (text, title, fn) => el("button", {textContent: text, title, onclick: () => { const now = picked(); if (fn(now) === false) say("That would push notes past the end of the keyboard.", true); else { commit(); show(); } }});
  const range = (id, usual) => { const i = el("input", {type: "range", min: 0, max: 1, step: .05, value: store.get(id, usual), title: "", oninput: () => { store.set(id, Number(i.value)); i.title = `${Math.round(i.value * 100)} %`; n.textContent = i.title; }}), n = el("span", {textContent: `${Math.round(i.value * 100)} %`}); return [i, n]; };
  const [strength, s] = range("strength", 1), [loose, h] = range("loose", .35), lengths = el("input", {type: "checkbox", checked: store.get("lengths", false), onchange: () => store.set("lengths", lengths.checked)}), whole = () => R().length;
  const sel_ = notesSel.size; popup(sel_ ? `Change ${sel_} selected note${sel_ > 1 ? "s" : ""}` : `Change all ${all.length} notes of this region`,
    el("h3", {textContent: "Timing"}), el("label", {className: "pairs"}, "Pull to the grid by ", s, strength), el("label", {className: "check"}, lengths, "Lengths too"), el("label", {className: "pairs"}, "Human touch ", h, loose),
    el("div", {className: "looks"}, act("Quantize", "Onto the grid chosen in the panel, by the strength above", quantize), act("Humanise", "A little early, late, softer or louder, never the same twice", n => Edit.humanise(n, Number(loose.value), Math.floor(Math.random() * 1e9))), act("Connect", "Holds every note until the next one starts", n => Edit.legato(n, whole())), act("Twice as slow", "", n => { Edit.stretch(n, 2); const end = Math.max(...n.map(o => o[0] + o[1])); if (end > R().length) { R().length = upTo(end, bar()); R().span = Math.max(R().span, R().length); reach(); } }), act("Twice as fast", "", n => Edit.stretch(n, .5))),
    el("h3", {textContent: "Shape"}), el("div", {className: "looks"}, act("Backwards", "The last note comes first", n => Edit.reverse(n)), act("Upside down", "Mirrored around the first note", n => Edit.invert(n)), act("Remove doubles", "Notes that repeat another one at the same time", n => { const extra = Edit.doubles(n); R().notes = R().notes.filter(o => !extra.has(o)); notesSel = new Set([...notesSel].filter(o => !extra.has(o))); say(extra.size ? `${extra.size} removed` : "There were none."); })),
    el("h3", {textContent: "Velocity"}), el("div", {className: "looks"}, act("Softer", "10 less", n => { for (const o of n) o[3] = Edit.loud(Edit.speed(o[3]) - 10); }), act("Harder", "10 more", n => { for (const o of n) o[3] = Edit.loud(Edit.speed(o[3]) + 10); }), act("Growing", "From soft to loud", n => Edit.ramp(n, 40, 100)), act("Fading", "From loud to soft", n => Edit.ramp(n, 100, 40)), act("All the same", "The average for all", n => { const v = n.reduce((a, o) => a + o[3], 0) / n.length; for (const o of n) o[3] = v; })),
    el("h3", {textContent: "Pitch"}), el("div", {className: "looks"}, act("Octave down", "", n => Edit.transpose(n, -12)), act("Octave up", "", n => Edit.transpose(n, 12)), act("Into the key", `To the nearest notes of ${NAMES[song.key]} ${MOODS[song.scale][0]}`, n => { for (const o of n) o[2] = clamp(toScale(o[2], song.key, song.scale), LOW, HIGH); })),
    row(closer("Done")));
}

const Suggest = (() => {
  let made = null, busy = 0, leave = () => {};
  // Everything other tracks and this region play between two beats, counted from the first.
  function listen(a, z) {
    const notes = []; let chords = null;
    for (const t of song.tracks) if (t.kind === "notes" && !t.mute) for (const r of t.regions) {
      const f = Edit.flat(r); for (const n of Edit.seen(f)) { const b = f.start + n[0]; if (b < z && b + n[1] > a && !r.chords) notes.push([b - a, n[1], n[2], n[3]]); }
      if (r.chords && r.start <= a + .01 && r.start + r.length >= z - .01) chords = r.chords.map(c => ({...c, start: c.start + r.start - a}));
    }
    return {notes: notes.sort((x, y) => x[0] - y[0]), chords};
  }
  function open() {
    const t = T(), r = R(); if (!t) return; leave();
    const want = {kind: "held", density: .5, rich: .5, move: .4, register: 0, where: r ? "region" : "song", ...store.get("suggest", {}), seed: Math.floor(Math.random() * 1e9)}; if (!r) want.where = "song";
    let instrument = null, playing = false, over = false; const text = before;
    const kinds = {...Parts.KINDS, idea: {name: "A new idea", text: "A piano sketch in this key, not from your notes", instrument: "soft", low: 0, high: 127}};
    const picture = el("canvas"), about = el("p"), kindbox = el("div", {className: "kinds"}), sound = el("select", {onchange: () => { instrument = sound.value; again(); }}, ...[...new Set(library.map(i => i.type))].map(type => el("optgroup", {label: type}, ...library.filter(i => i.type === type).map(i => el("option", {value: i.id, textContent: i.name}))))), where = el("select", {onchange: () => { want.where = where.value; again(); }}, ...(r ? [el("option", {value: "region", textContent: "Under the selected region"})] : []), el("option", {value: "song", textContent: "The whole song"}));
    where.value = want.where;
    const slider = (name, id, low, high) => { const i = el("input", {type: "range", min: low, max: high, step: high > 1 || low < 0 ? 1 : .05, value: want[id], ariaLabel: name, onchange: () => { want[id] = Number(i.value); again(); }}); return el("label", {className: "pairs"}, name, i); };
    const play = el("button", {textContent: "Listen", onclick: attempt(async () => { if (playing) { quiet(); return; } playing = true; play.textContent = "Stop"; head = made.start; hearing = trial(); try { await waiting(() => Sound.changed()); await Sound.play(made.start, hearing); if (over || !playing) { quiet(); return; } tick(); } catch (e) { quiet(); throw e; } })});
    const quiet = () => { playing = false; play.textContent = "Listen"; Sound.stop(); hearing = null; transport(); if (!over) draw(); };
    const trial = () => ({...song, tracks: [...song.tracks, {...made.track, solo: song.tracks.some(o => o.solo)}]});
    async function again() {
      const mine = ++busy, [a, z] = want.where === "region" ? [r.start, Math.min(song.beats, r.start + r.span)] : [0, song.beats], heard = listen(a, z), K = kinds[want.kind]; store.set("suggest", {...want, seed: 0});
      const notes = want.kind === "idea" ? await json("/api/idea", {scale: song.scale, key: song.key, beats: z - a, sig: song.sig, seed: want.seed}) : Parts.make({...want, ...heard, length: z - a, bar: bar(), pulse: pulse(), key: song.key, steps: SCALES[song.scale]});
      if (mine !== busy || over) return; sound.value = instrument || (inst(K.instrument) ? K.instrument : "soft");
      made = {start: a, notes, heard: heard.notes, length: z - a, track: Eq.auto && {...newTrack("notes", K.name.replace("A new idea", "Idea"), {instrument: sound.value, volume: .8, regions: [newRegion(a, z - a, notes)]})}};
      kindbox.replaceChildren(...Object.entries(kinds).map(([id, k]) => el("button", {className: id === want.kind ? "on" : "", ariaPressed: String(id === want.kind), onclick: () => { want.kind = id; instrument = null; again(); }}, k.name, el("small", {textContent: k.text}))));
      about.textContent = `${notes.length} notes on a new track. Your own notes stay as they are.` + (heard.notes.length || want.kind === "idea" ? "" : " There is nothing to listen to here, so it follows the key."); paintIt(); keep.disabled = !notes.length;
      if (playing) { hearing = trial(); await waiting(() => Sound.changed()).catch(e => say(e.message, true)); }
    }
    function paintIt() {
      const g = picture.getContext("2d"), [W, H] = fit(picture, g), all = [...made.heard, ...made.notes], hi = Math.max(72, ...all.map(n => n[2])) + 2, lo = Math.min(48, ...all.map(n => n[2])) - 2; g.fillStyle = "#1f1f21"; g.fillRect(0, 0, W, H); g.fillStyle = "#ffffff14"; for (let b = 0; b < made.length; b += bar()) g.fillRect(b / made.length * W, 0, 1, H);
      for (const [list, c] of [[made.heard, "#8f8f96"], [made.notes, "#72d07a"]]) { g.fillStyle = c; for (const n of list) g.fillRect(Math.max(0, n[0] / made.length * W), (hi - n[2]) / (hi - lo) * H, Math.max(1.5, n[1] / made.length * W - 1), Math.max(2, H / (hi - lo) - .5)); }
    }
    const keep = el("button", {className: "main", textContent: "Keep it", onclick: () => {
      if (before !== text) { say("The song changed in the meantime. Try again.", true); return; } const t_ = made.track; done(); $("dialog").close(); song.tracks.push(t_); sel = {track: t_.id, region: t_.regions[0].id}; regs = new Set([sel.region]); notesSel.clear(); commit(); show(); frame(); say(`${t_.name} added on its own track. Every note can be changed.`);
    }});
    const done = () => { if (over) return; quiet(); over = true; $("dialog").classList.remove("wide"); $("dialog").onclose = null; head = Math.min(head, song.beats); changed(); };
    popup("Suggest a part", about, kindbox, picture, el("label", {className: "pairs"}, "Where", where), el("label", {className: "pairs"}, "Sound", sound), slider("Few notes – many", "density", 0, 1), slider("Plain – rich harmony", "rich", 0, 1), slider("Still – moving", "move", 0, 1), slider("Lower – higher", "register", -1, 1),
      row(closer(), el("button", {textContent: "Another one", title: "The same settings, other notes", onclick: () => { want.seed = Math.floor(Math.random() * 1e9); again(); }}), play, keep));
    $("dialog").classList.add("wide"); leave = done; $("dialog").onclose = () => { if (!$("dialog").open) done(); }; about.textContent = "Listening to your notes…"; attempt(again)();
  }
  return {open, listen, get made() { return made; }};
})();
