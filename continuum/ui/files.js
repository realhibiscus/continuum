"use strict";
// Saving, the library, exports and the other things you do with a whole song.
function careful(then) {
  if (!dirty() || atHome()) return then();
  popup("Leave this song?", el("p", {textContent: `Changes to ${song.name} are not saved.`}), row(closer("Keep working"), el("button", {textContent: "Leave without saving", onclick: attempt(async () => { $("dialog").close(); savedText = before; await forget(); then(); })}), el("button", {className: "main", textContent: "Save and leave", onclick: attempt(async () => { $("dialog").close(); await put(savedAs, song.name, then); })})));
}
// Writes the song as it is right now. What you change while it is being written still counts as not saved.
async function put(was, name, then = () => {}, replace = false) {
  const text = before, now = {...JSON.parse(text), name}, got = await json(`/api/save?was=${encodeURIComponent(was || "")}${replace ? "&replace=1" : ""}`, now);
  if (got.exists) { popup(`Replace ${got.exists}?`, el("p", {textContent: "There is already a saved song with this name. Replacing it cannot be undone."}), row(closer(), el("button", {textContent: "Replace", onclick: attempt(async () => { $("dialog").close(); await put(was, name, then, true); })}))); return; }
  if (song.name !== name) { const same = before === text; song.name = name; const renamed = JSON.stringify(song); before = renamed; savedText = same ? renamed : null; } else savedText = text;
  savedAs = got.name; await forget(); show(); title(); say(`Saved ${name}`); then();
}
const save = attempt(async () => { if (!atHome()) await put(savedAs, song.name); });
function askName(what, name, text, go) {
  const i = el("input", {type: "text", value: name, maxLength: 80, ariaLabel: "Name"}), ok = attempt(async () => { const n = i.value.trim(); if (!n) return; $("dialog").close(); await go(n); });
  i.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); ok(); } }; popup(what, ...(text ? [el("p", {textContent: text})] : []), i, row(closer(), el("button", {className: "main", textContent: what.replace(/…$/, ""), onclick: ok}))); i.focus(); i.select();
}
const saveAs = () => askName("Save as", savedAs ? `${song.name} 2` : song.name, savedAs ? `${savedAs} stays as it was last saved. You go on in the new one.` : "", n => put(null, n));

// ---- the library: where Continuum opens, and where the Songs button returns to
const atHome = () => !$("home").hidden;
const openEditor = (fresh, name) => { Library.quiet(); $("home").hidden = true; load(fresh, name); };
const Library = (() => {
  let songs = [], playing = null;
  const length = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  function quiet() { if (!playing) return; playing.className = "hear"; playing.textContent = "▶"; playing = null; hearing = null; Sound.stop(); }
  async function refresh() { songs = await json("/api/songs"); paint_(); }
  function paint_() {
    const word = $("find").value.toLowerCase(), by = $("sort").value, list = songs.filter(s => s.name.toLowerCase().includes(word)).sort((a, b) => by === "name" ? a.name.localeCompare(b.name) : (b[by] || 0) - (a[by] || 0));
    $("songs").replaceChildren(...(list.length ? list.map(card) : [el("p", {textContent: songs.length ? `No song called ${$("find").value}.` : "Songs you save will be here."})]));
  }
  const get = name => json(`/api/song?name=${encodeURIComponent(name)}`);
  function card(s) {
    const when = new Date(s.changed * 1000).toLocaleDateString(undefined, {day: "numeric", month: "long", year: "numeric"});
    if (s.broken) { const c = el("div", {className: "song broken"}, el("button", {onclick: () => say(`${s.name} is damaged and cannot be read. The file is left as it is in the songs folder.`, true)}, el("canvas"), el("b", {textContent: s.name}), el("small", {textContent: "Damaged"}), el("small", {textContent: when}))); return c; }
    const c = el("canvas"), n = s.tracks.length;
    const open = el("button", {onclick: attempt(async () => openEditor(await get(s.name), s.name))}, c, el("b", {textContent: s.name, title: s.name}), el("small", {textContent: `${s.sig.join("/")}, ${length(s.seconds)}, ${n} track${n === 1 ? "" : "s"}`}), el("small", {textContent: when}));
    const hear_ = el("button", {className: "hear", textContent: "▶", title: "Listen", ariaLabel: `Listen to ${s.name}`, onclick: attempt(async () => {
      const mine = playing === hear_; quiet(); if (mine) return; playing = hear_; hear_.textContent = "■"; hear_.className = "hear on"; say("Getting the sound ready…");
      try { const full = complete(await get(s.name)); if (playing !== hear_) return; hearing = {...full, loop: false, range: null}; Eq.auto(hearing.tracks, inst); await Sound.changed(); if (playing !== hear_) return; await Sound.play(0, hearing); if (playing !== hear_) Sound.stop(); else { say(""); tick(); } } catch (e) { quiet(); throw e; }
    })});
    const act = (text, fn) => el("button", {textContent: text, onclick: () => { $("dialog").close(); fn(); }});
    const more = el("button", {className: "bin", textContent: "…", ariaLabel: `More for ${s.name}`, onclick: () => popup(s.name, el("div", {className: "list"},
      act("Rename…", () => askName("Rename", s.name, "", async to => { await ask("/api/rename", {name: s.name, to}); await refresh(); })), act("Make a copy…", () => askName("Copy", `${s.name} copy`, "", async to => { await ask("/api/copy", {name: s.name, to}); await refresh(); say(`${to} is a song of its own now`); })),
      act("Save as one file to take along", attempt(async () => download(`${s.name}.continuum`, await (await ask(`/api/pack?name=${encodeURIComponent(s.name)}`)).blob()))),
      act("Remove from the library…", () => popup(`Remove ${s.name}?`, el("p", {textContent: "It leaves this list. The file is kept in songs\\removed."}), row(closer(), el("button", {textContent: "Remove", onclick: attempt(async () => { $("dialog").close(); await ask("/api/remove", {name: s.name}); await refresh(); })}))))), row(closer()))});
    c.width = 480; c.height = 224; const g = c.getContext("2d"), h = Math.min(34, 190 / Math.max(1, n));
    s.tracks.slice(0, 24).forEach((t, i) => { g.fillStyle = t.kind === "ambience" ? BLUE : GREEN; for (const [start, span] of t.kind === "ambience" ? [[0, s.beats]] : t.regions) { g.beginPath(); g.roundRect(18 + start / s.beats * 444, 17 + i * h, Math.max(4, Math.min(span, s.beats - start) / s.beats * 444 - 3), Math.max(3, h - 5), 4); g.fill(); } });
    return el("div", {className: "song"}, open, hear_, more);
  }
  async function lost() {  // songs whose last changes were never saved
    const all = await json("/api/kept"); $("lost").hidden = !all.length; if (!all.length) return;
    $("lost").replaceChildren(el("p", {textContent: "Continuum closed before these were saved. The saved songs themselves are unchanged."}), ...all.map(k => el("div", {}, el("span", {textContent: `${k.name}, ${new Date(k.changed * 1000).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"})}`}),
      el("button", {className: "main", textContent: "Open", onclick: attempt(async () => { const got = await json("/api/recover", {id: k.id}); openEditor(got.song, got.savedAs); savedText = null; await keepNow(); await ask("/api/unkeep", {id: k.id}); title(); say("This is how you left it. Save to keep it."); })}),
      el("button", {textContent: "Throw away", onclick: () => popup(`Throw away these changes to ${k.name}?`, el("p", {textContent: "This cannot be undone. The saved song stays as it is."}), row(closer(), el("button", {textContent: "Throw away", onclick: attempt(async () => { $("dialog").close(); await ask("/api/unkeep", {id: k.id}); await lost(); })})))}))));
  }
  $("find").oninput = $("sort").onchange = paint_;
  return {refresh, quiet, lost};
})();
const goHome = attempt(async () => {
  Sound.stop(); Input.stopped(); if (Input.typing) Input.setTyping(false); transport(); await forget(); $("home").hidden = false; $("homesay").textContent = ""; $("find").value = ""; title(); $("newsig").value = store.get("sig", "6/8");
  await Promise.all([Library.refresh(), Library.lost()]);
});
$("open").onclick = () => careful(goHome);
$("newsong").onclick = () => { store.set("sig", $("newsig").value); openEditor(blank(), null); };
$("bring").onclick = () => $("file").click();
$("file").onchange = attempt(async () => { const f = $("file").files[0]; $("file").value = ""; if (f) await take(f); });
// A score, a MIDI file, or a song carried here from another computer.
async function take(f) {
  if (/\.continuum$/i.test(f.name)) return careful(attempt(async () => { const s = await json("/api/unpack", f); places = await json("/api/ambience"); openEditor(s, null); savedText = null; keepSoon(); say(`Opened ${s.name}. Save to keep it in your library.`); }));
  return atHome() ? bringIn(f) : addFile(f);
}
function download(name, blob) { const a = el("a", {href: URL.createObjectURL(blob), download: name}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); say(`${name} is in your downloads folder`); }

// ---- export
function exportMenu() {
  if (atHome()) return; const want = {kinds: ["wav"], rate: 44100, bits: 24, layers: false, midi: true, part: "song", ...store.get("export", {})}; if (want.part === "cycle" && !song.range) want.part = "song";
  const pick = (options, get, set) => { const s = el("select", {onchange: () => { set(s.value); tell(); }}, ...options.map(([value, textContent]) => el("option", {value, textContent}))); s.value = get; return s; };
  const kind = (id, text) => { const c = el("input", {type: "checkbox", checked: want.kinds.includes(id), onchange: () => { want.kinds = c.checked ? [...want.kinds, id] : want.kinds.filter(k => k !== id); tell(); }}); return el("label", {className: "check"}, c, text); }, flag = (id, text) => { const c = el("input", {type: "checkbox", checked: want[id], onchange: () => { want[id] = c.checked; tell(); }}); return el("label", {className: "check"}, c, text); };
  const about = el("p"), bits = pick([[16, "16 bit"], [24, "24 bit"], [32, "32 bit float"]], want.bits, v => want.bits = Number(v)), go = el("button", {className: "main", textContent: "Export", onclick: () => run(false)});
  const range = () => want.part === "cycle" ? song.range : null, loop = () => song.loop, beats = () => range() || [0, song.beats];
  function tell() {
    const m = Tempo.map(song), [a, z] = beats(), secs = m.time(z) - m.time(a); go.disabled = !want.kinds.length && !want.midi; bits.disabled = !want.kinds.some(k => k === "wav" || k === "flac");
    about.textContent = (loop() ? `Cycle is on, so this is a seamless loop of exactly ${secs.toFixed(3)} seconds. Its end already rings into its start.` : `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, "0")} of music, and then it rings out. Turn on Cycle first if you want a seamless loop for a game.`) + (want.layers && (song.finish.glue || song.finish.warmth || song.finish.level || song.finish.loud !== null) ? " Your finish is only on the whole mix, so the separate tracks added together will sound a little different." : "") + (want.kinds.includes("mp3") && loop() ? " MP3 adds a short silence at the ends, so use WAV or OGG for loops." : "");
  }
  async function run(replace) {
    store.set("export", want); const only = !loop() && range(), got = await json("/api/export", {...song, ...want, range: range(), only: !!only, name: song.name + (range() ? " part" : ""), replace}).catch(e => { say(e.message, true); return null; }); if (!got) return;
    if (got.exists) { popup("Replace the last export?", el("p", {className: "path", textContent: got.exists}), el("p", {textContent: "Files with the same names in this folder will be replaced. Other files there stay."}), row(closer(), el("button", {textContent: "Replace", onclick: () => run(true)}))); return; }
    const bar_ = el("progress", {max: 1, value: 0}), text = el("p", {textContent: "Starting"}), stop = el("button", {textContent: "Stop", onclick: () => { stop.disabled = true; ask("/api/stop", {job: got.job}).catch(() => {}); }}); let open = true;
    popup("Exporting", text, bar_, row(stop)); $("dialog").oncancel = e => { e.preventDefault(); stop.click(); };
    for (;;) {
      await new Promise(f => setTimeout(f, 250)); let j; try { j = await json(`/api/export?job=${got.job}`); } catch (e) { $("dialog").oncancel = null; popup("Export failed", el("p", {className: "bad", textContent: e.message}), row(closer("Close"))); return; }
      text.textContent = j.say; bar_.max = j.of; bar_.value = Math.min(j.done, j.of); if (!j.finished) continue;
      $("dialog").oncancel = null; popup(j.error ? "Not exported" : "Exported", el("p", {className: j.error ? "bad" : "path", textContent: j.error || j.path}), row(closer("Close"))); return;
    }
  }
  popup("Export", about, ...(song.range ? [el("label", {className: "pairs"}, "Which part", pick([["song", "The whole song"], ["cycle", "Only the cycle"]], want.part, v => want.part = v))] : []),
    el("h3", {textContent: "Sound"}), kind("wav", "WAV, exact"), kind("ogg", "OGG, small, and loops cleanly in game engines"), kind("flac", "FLAC, exact but smaller"), kind("mp3", "MP3"),
    el("label", {className: "pairs"}, "Sample rate", pick([[44100, "44.1 kHz"], [48000, "48 kHz"], [96000, "96 kHz"]], want.rate, v => want.rate = Number(v))), el("label", {className: "pairs"}, "Depth of WAV and FLAC", bits),
    el("h3", {textContent: "Also"}), flag("layers", "Each track on its own, all the same length"), flag("midi", "A MIDI file for MuseScore. It has the notes, not the sound."), row(closer(), go)); tell();
}
$("export").onclick = exportMenu;

// ---- more
$("more").onclick = () => {
  const act = (text, fn) => el("button", {textContent: text, onclick: () => { $("dialog").close(); fn(); }});
  popup(song.name, el("div", {className: "list"}, act("Save as…", saveAs), act("Notes about this song…", () => { const a = el("textarea", {value: song.about || "", ariaLabel: "Notes about this song", maxLength: 20000}); popup("Notes about this song", a, row(closer(), el("button", {className: "main", textContent: "Keep", onclick: () => { song.about = a.value; $("dialog").close(); commit(); }}))); a.focus(); }),
    act("Fit the song in the window", () => { regs.clear(); zoomFit(); settle(); draw(); }), act("MIDI keyboard…", attempt(async () => { await Input.connect(); const names = Input.inputs, s = el("select", {onchange: () => store.set("midiin", s.value)}, el("option", {value: "", textContent: "All of them"}), ...names.map(n => el("option", {value: n, textContent: n}))); s.value = store.get("midiin", ""); popup("MIDI keyboard", names.length ? el("label", {className: "pairs"}, "Listen to", s) : el("p", {textContent: "None is connected, or Windows did not allow it. Plug one in and open this again. The computer keyboard works too: Ctrl+K."}), row(closer("Close"))); })), act("Shortcuts", help)), row(closer("Close")));
};
function help() {
  const all = {"Song": [["Ctrl+S", "Save"], ["Ctrl+Shift+S", "Save as"], ["Ctrl+O", "Your songs"], ["Ctrl+N", "New song"], ["Ctrl+E", "Export"], ["Ctrl+Z, Ctrl+Y", "Undo, redo"]],
    "Playing": [["Space", "Play or stop, where you are"], ["Enter, Home, End", "Beginning, beginning, end"], ["← →", "One bar back or on"], ["C", "Cycle on or off. Drag in the thin bar above the numbers to cycle a part"], ["K", "Metronome. Right-click it for a count-in"], ["R", "Record"], [".", "Silence everything"]],
    "Tracks": [["Shift+click, or drag a box", "Select more regions"], ["Ctrl+A", "Select all"], ["Ctrl+C, X, V", "Copy, cut, paste at the playhead"], ["Ctrl+D", "Duplicate"], ["Ctrl+T", "Split at the playhead"], ["Ctrl+J", "Join"], ["L", "Repeat to the end"], ["Alt+drag", "Drag a copy"], ["Delete", "Remove"], ["M, S", "Mute, solo"], ["Shift+M", "Add a marker"], ["A", "Draw curves"], ["Ctrl+Alt+N", "New track"]],
    "Notes": [["1, 2", "Pointer, pencil. Ctrl swaps them while you hold it"], ["Right-click", "Erase"], ["↑ ↓", "A semitone. With Shift, an octave"], ["← →", "Along the grid"], ["Q", "Quantize"], ["Ctrl+G", "Snap to grid on or off. Ctrl while dragging moves freely"], ["V", "Velocities"], ["G", "Notes of other tracks"], ["Escape", "Cancel a drag, or select nothing"]],
    "View": [["Y, B, X, P", "Library, Smart Controls, Mixer, Piano Roll"], ["Z", "Fit the selection, then the song"], ["Ctrl+wheel", "Zoom at the mouse"], ["Shift+wheel", "Sideways"], ["F1 or ?", "This list"]],
    "Keyboard piano (Ctrl+K)": [["A W S E D F T G Y H U J K", "One octave from C, and on to '"], ["Z, X", "Octave down, up"], ["C, V", "Softer, harder"]]};
  popup("Shortcuts", el("div", {className: "keys"}, ...Object.entries(all).flatMap(([name, list]) => [el("h3", {textContent: name}), ...list.flatMap(([k, what]) => [el("b", {textContent: k}), el("span", {textContent: what})])])), row(closer("Close")));
}
