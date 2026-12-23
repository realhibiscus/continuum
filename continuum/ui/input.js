"use strict";
// Playing in: the computer keyboard as a piano, MIDI keyboards, and recording what they play.
const Input = (() => {
  const KEYS_ = "awsedftgyhujkolp;'", down = new Map(), take = [], wires = new Set();  // down: what is held -> {pitch, from, sound}
  let typing = false, octave = 4, force = 90, recording = false, take_ = null, pedal = false, access = null; const waiting = new Set();
  const plays = () => { const t = T(); return t?.kind === "notes" && !t.plugin ? t : null; };

  function press(id, pitch, velocity) {
    if (down.has(id) || pitch < 0 || pitch > 127) return; waiting.delete(id);
    const key = {pitch, velocity, from: Sound.playing ? Sound.where() : null, sound: null, over: false}; down.set(id, key); hover = pitch; draw();
    if (plays()) Sound.key(plays(), pitch, Edit.loud(velocity), {at: key.from ?? head}).then(s => { key.sound = s; if (key.over) s.stop(); }).catch(e => say(e.message, true));
    else if (T()?.plugin) say("A plugin cannot be heard while you play. What you record is heard afterwards.");
  }
  function lift(id) {
    const key = down.get(id); if (!key) return; if (pedal) { waiting.add(id); return; }
    down.delete(id); waiting.delete(id); key.over = true; key.sound?.stop(); hover = null;
    if (recording && key.from !== null) { const to = Sound.playing ? Sound.where() ?? song.beats : head, end = to > key.from ? to : Sound.playing && song.loop ? (song.range || [0, song.beats])[1] : key.from; if (end - key.from > .01) take.push([key.from, end - key.from, key.pitch, Edit.loud(key.velocity)]); }
    draw();
  }
  function release() { pedal = false; for (const id of [...down.keys()]) lift(id); }  // nothing may be left hanging

  function key(e) {  // true if the keyboard piano took it
    if (!typing || e.altKey) return false; const k = e.key.toLowerCase(), i = KEYS_.indexOf(k);
    if (i >= 0) { e.preventDefault(); if (!e.repeat) press("key" + e.code, 12 * (octave + 1) + i, force); return true; }
    if (k === "z" || k === "x") { e.preventDefault(); octave = clamp(octave + (k === "x" ? 1 : -1), 0, 8); tell(); return true; }
    if (k === "c" || k === "v") { e.preventDefault(); force = clamp(force + (k === "v" ? 10 : -10), 10, 127); tell(); return true; }
    return false;
  }
  const tell = () => say(`Keys A to ' play from ${NAMES[0]}${octave}. Z and X change the octave, C and V how hard: ${force}.`);
  function setTyping(on) { typing = on; if (!on) release(); $("typing").classList.toggle("on", on); $("typing").setAttribute("aria-pressed", on); if (on) { document.activeElement?.blur(); tell(); } else say(""); }

  // ---- recording: into the selected region if the playhead is inside it, otherwise into a new one
  async function record() {
    if (recording) { toggle(); return; }
    const t = T(); if (!t || t.kind !== "notes") { say("Select a track with an instrument first."); return; } if (t.locked) { say(`${t.name} is locked.`, true); return; }
    await connect(); if (!typing && !wires.size) setTyping(true);
    recording = true; take.length = 0; take_ = t.id; $("rec").classList.add("on"); $("rec").setAttribute("aria-pressed", true); if (!Sound.playing) { if (head >= song.beats - .01) head = 0; await startPlaying(); }
    if (!Sound.playing) stopped(); else say(`Recording on ${t.name}. Space stops it.`);
  }
  function stopped() {  // called whenever the music stops: keeps what was played, as one step to undo
    if (!recording) { release(); return; } release(); recording = false; $("rec").classList.remove("on"); $("rec").setAttribute("aria-pressed", false);
    const t = song.tracks.find(o => o.id === take_), notes = take.splice(0); if (!t || !notes.length) { say("Nothing was played."); return; }
    const from = Math.min(...notes.map(n => n[0])), to = Math.max(...notes.map(n => n[0] + n[1])); let r = t.regions.find(o => !o.chords && o.span <= o.length + 1e-6 && from >= o.start - 1e-6 && to <= o.start + o.length + 1e-6);
    if (!r) { const a = Math.floor(from / bar() + 1e-6) * bar(); r = newRegion(a, upTo(to, bar()) - a); t.regions.push(r); }
    const made = notes.map(n => [n[0] - r.start, n[1], n[2], n[3]]); r.notes.push(...made); sel = {track: t.id, region: r.id}; regs = new Set([r.id]); notesSel = new Set(made); reach(); commit(); show(); say(`${made.length} notes recorded. They are selected, so Q puts them on the grid.`);
  }

  // ---- MIDI keyboards
  function midi(data, wire = "midi") {
    const kind = data[0] >> 4, id = `${wire}/${data[0] & 15}/${data[1]}`;
    if (kind === 9 && data[2]) press(id, data[1], data[2]); else if (kind === 8 || kind === 9) lift(id);
    else if (kind === 11 && data[1] === 64) { pedal = data[2] >= 64; if (!pedal) for (const w of [...waiting]) lift(w); }
    else if (kind === 11 && (data[1] === 120 || data[1] === 123)) release();
  }
  async function connect() {
    if (access || !navigator.requestMIDIAccess) return access;
    try { access = await navigator.requestMIDIAccess(); } catch { return null; }  // not allowed, or no MIDI here: the computer keyboard still works
    const look = () => { const there = new Set(); for (const w of access.inputs.values()) if (w.state === "connected") { there.add(w.id); if (!wires.has(w.id)) { wires.add(w.id); w.onmidimessage = e => { const only = store.get("midiin", ""); if (!only || only === w.name) midi(e.data, w.id); }; } } for (const id of [...wires]) if (!there.has(id)) { wires.delete(id); release(); say("A MIDI keyboard was unplugged."); } };
    access.onstatechange = look; look(); return access;
  }
  addEventListener("keyup", e => lift("key" + e.code)); addEventListener("blur", release); document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
  return {key, press, lift, release, record, stopped, setTyping, midi, connect, get typing() { return typing; }, get recording() { return recording; }, get held() { return down.size; }, get inputs() { return access ? [...access.inputs.values()].map(w => w.name) : []; }, KEYS: KEYS_};
})();
