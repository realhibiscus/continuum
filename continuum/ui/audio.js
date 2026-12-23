"use strict";
// Plays the song. Each track arrives from the engine as finished sound; volume, pan,
// mute and solo are applied here, so they answer at once.
const Sound = (() => {
  const FS = 44100, cache = new Map(), notes = new Map(), peaks = new Map();
  let ctx, master, ears, last, out, stems = new Map(), frames = 0, map = null, looping = true, part = null;
  let turn = 0, starting = false, dirty = true, made = "", syncing = null, engine = null, listening = 1, room = 1, click = false, clickLevel = 1, nextClick = 0, clipped = false;
  const noteName = p => NAMES[p % 12] + (Math.floor(p / 12) - 1), ringing = new Set();  // single notes: a key you press, an instrument you try
  let watching = null, song = () => null, onEnd = () => {}, onReady = () => {}, onReal = () => {};

  function audio() {
    if (!ctx) {
      ctx = new AudioContext({sampleRate: FS});
      master = ctx.createGain();
      master.gain.value = room;
      ears = ctx.createGain();
      ears.gain.value = listening;
      out = ctx.createGain(); master.connect(out); out.connect(ears).connect(ctx.destination);
      // Headphones pulled out or the computer waking up can pause the sound card; carry on when it is back.
      ctx.onstatechange = () => { if (engine && ctx.state !== "running") ctx.resume().catch(() => {}); };
      ctx.audioWorklet.addModule("finish.js").then(() => {
        last = new AudioWorkletNode(ctx, "finish", {outputChannelCount: [2]});
        master.disconnect(); master.connect(last).connect(out); mix();
      }).catch(() => say("The finish cannot be heard here, but an export has it.", true));
    }
    ctx.resume();
    return ctx;
  }
  async function fetchSound(url, look = () => {}, body) {
    const reply = await fetch(url, body ? {method: "POST", body: JSON.stringify(body)} : {}).catch(() => { throw new Error("Continuum has stopped. Start it again; this page still has your song."); });
    if (!reply.ok) throw new Error((await reply.json()).error);
    look(reply.headers); const all = new Float32Array(await reply.arrayBuffer()), n = all.length / 2;
    const b = new AudioBuffer({length: n, numberOfChannels: 2, sampleRate: FS});
    b.copyToChannel(all.subarray(0, n), 0);
    b.copyToChannel(all.subarray(n), 1);
    return b;
  }

  // What is played: from one beat to another. A cycle can go round only a part of the song.
  const span = s => s.loop && s.range ? [...s.range] : [0, s.beats];

  async function run() {
    while (dirty) {
      dirty = false;
      const now = song(), text = JSON.stringify(now), speeds = Tempo.map(now), loop = now.loop, only = span(now);
      const plan = await json("/api/plan", {...now, only: false}), keys = Object.entries(plan.keys);
      // Two at a time keeps memory and the processor calm on big songs.
      const waiting = [...new Set(keys.map(k => k[1]))].filter(k => !cache.has(k));
      await Promise.all([0, 1].map(async () => { while (waiting.length && !dirty) { const k = waiting.shift(); let soon; cache.set(k, await fetchSound("/api/stem?quick=1&key=" + k, h => soon = h.get("X-Soon"))); if (soon) drafts.add(k); else drafts.delete(k); } }));
      if (dirty) continue;
      stems = new Map(keys.map(([id, k]) => [id, {key: drafts.has(k) ? k + "~" : k, buffer: cache.get(k)}]));
      const live = new Set(keys.map(k => k[1]));
      for (const k of cache.keys()) if (!live.has(k) && cache.size > live.size + 6) { cache.delete(k); peaks.delete(k); peaks.delete(k + "~"); drafts.delete(k); }
      frames = plan.frames; map = speeds; looping = loop; part = only; made = text;
      if (engine) {
        if (engine.frames !== frames || engine.map.key !== map.key || engine.loop !== looping || engine.span !== part.join()) startAll(where() ?? 0);
        else swap();
      }
      headroom();
      onReady(plan); real();
    }
  }
  // Tracks that MuseScore still has to play are heard in a quick version first. The real one takes its place when it is done.
  const drafts = new Set(); let working = false;
  async function real() {
    if (working) return; working = true; const text = "You hear a quick version while MuseScore makes the real one…", bad = new Set(), next = () => [...stems.values()].map(s => s.key).find(k => k.endsWith("~") && !bad.has(k));
    try {
      for (let k; k = next();) {
        await new Promise(f => setTimeout(f, 700)); if (next() !== k || dirty) { if (dirty) await sync().catch(() => {}); continue; }  // more notes are coming
        if (!$("status").textContent) say(text);
        try {
          const id = k.slice(0, -1), buffer = await fetchSound("/api/stem?key=" + id); if (cache.has(id)) { cache.set(id, buffer); drafts.delete(id); }
          let used = false; for (const [t, s] of stems) if (s.key === k) { stems.set(t, {key: id, buffer}); used = true; }
          if (used) { if (engine) swap(); headroom(); onReal(); }
        } catch (e) { bad.add(k); say(e.message, true); }
      }
    } finally { working = false; unsay(text); }
  }
  function sync() {
    syncing ??= run().catch(e => { dirty = true; throw e; }).finally(() => syncing = null);
    return syncing;
  }

  const heard = t => { const s = song(), alone = s.tracks.some(x => x.solo); return t && !t.mute && (t.solo || !alone) ? t.volume : 0; };
  const still = t => t?.auto?.pan?.length ? 0 : t?.pan || 0;  // a drawn pan is already in the sound
  const trackOf = id => song().tracks.find(t => t.id === id);

  // A track's EQ, as a filter that can be swapped while it plays.
  function shaper(input, output, t) {
    const make = bands => {
      const c = ctx.createConvolver(), g = ctx.createGain(), b = ctx.createBuffer(1, Eq.DELAY * 2, FS);
      b.copyToChannel(Eq.impulse(bands, FS), 0); c.normalize = false; c.buffer = b; input.connect(c); c.connect(g).connect(output);
      return {c, g, text: JSON.stringify(bands)};
    };
    let now = make(Eq.active(t)), busy = false, next = null;
    return function set(bands) {
      if (busy) { next = bands; return; }
      if (JSON.stringify(bands) === now.text) return;
      const old = now, at = ctx.currentTime + Eq.DELAY * 2 / FS + .01;  // the new filter fills up first
      now = make(bands); busy = true;
      now.g.gain.setValueAtTime(0, 0); now.g.gain.setValueAtTime(0, at); now.g.gain.linearRampToValueAtTime(1, at + .03);
      old.g.gain.setValueAtTime(1, at); old.g.gain.linearRampToValueAtTime(0, at + .03);
      setTimeout(() => { try { input.disconnect(old.c); } catch { /* the track has gone */ } old.c.disconnect(); old.g.disconnect(); busy = false; if (next) { const n = next; next = null; set(n); } }, 180);
    };
  }
  const late = () => Eq.DELAY / FS;  // what you hear is this far behind, so the playhead and the clicks wait for it

  function voice(id, buffer, when, offset, fade) {
    const t = trackOf(id) || song().tracks[0], source = ctx.createBufferSource(), melt = ctx.createGain(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = buffer; source.loop = looping;
    gain.gain.value = heard(t); pan.pan.value = still(t);
    source.connect(melt).connect(gain); pan.connect(master);
    const shape = shaper(gain, pan, t);
    melt.gain.setValueAtTime(0, when);
    melt.gain.linearRampToValueAtTime(1, when + fade);
    if (offset < buffer.duration) source.start(when, offset);
    return {key: stems.get(id).key, source, melt, gain, pan, shape};
  }
  function hush(v, when, fade) {
    v.melt.gain.cancelScheduledValues(when);
    v.melt.gain.setValueAtTime(1, when);
    v.melt.gain.linearRampToValueAtTime(0, when + fade);
    try { v.source.stop(when + fade + .02); } catch { /* it never started */ }
  }
  function startAll(beats, wait = 0) {
    const c = audio(), when = c.currentTime + .04 + wait, length = frames / FS, from = map.time(part[0]);
    if (engine) for (const v of engine.voices.values()) hush(v, when, .12);
    if (looping && (beats < part[0] - 1e-6 || beats >= part[1] - 1e-6)) beats = part[0];
    const offset = Math.max(0, Math.min(map.time(beats) - from, length - .01));
    engine = {t0: when - offset, begin: offset, from, length, frames, map, loop: looping, part, span: part.join(), voices: new Map()};
    for (const [id, s] of stems) engine.voices.set(id, voice(id, s.buffer, when, offset, .008));
    const u = unit(); nextClick = Math.ceil(beats / u - 1e-6) - Math.ceil(part[0] / u - 1e-6);
  }
  function swap() {
    const when = ctx.currentTime + .04, offset = looping ? (when - engine.t0) % engine.length : when - engine.t0;
    for (const [id, v] of engine.voices) if (stems.get(id)?.key !== v.key) { hush(v, when, .2); engine.voices.delete(id); }
    for (const [id, s] of stems) if (!engine.voices.has(id)) engine.voices.set(id, voice(id, s.buffer, when, offset, .2));
  }
  function where() {
    if (!engine) return null;
    const t = Math.max(engine.begin, ctx.currentTime - engine.t0 - late());
    if (!engine.loop && t >= engine.length) { stop(); onEnd(); return null; }
    return engine.map.beat(engine.from + (engine.loop ? t % engine.length : t));
  }
  function stop() {
    turn++; starting = false;
    if (engine) for (const v of engine.voices.values()) hush(v, ctx.currentTime + .005, .09);
    engine = null;
  }
  function mix() {
    if (last) last.port.postMessage({...song().finish});
    if (!engine) return;
    for (const [id, v] of engine.voices) {
      const t = trackOf(id);
      v.gain.gain.setTargetAtTime(heard(t), ctx.currentTime, .015);
      v.pan.pan.setTargetAtTime(still(t), ctx.currentTime, .015);
      v.shape(Eq.active(t));
    }
  }
  function headroom() {  // the same safety turn-down an export gets
    const on = [...stems].map(([id, s]) => [s.buffer, heard(trackOf(id)) * Eq.peak(Eq.active(trackOf(id)))]).filter(x => x[1] > 0);
    let top = 0;
    for (const c of [0, 1]) {
      const data = on.map(([b, g]) => [b.getChannelData(c), g]);
      for (let i = 0; i < frames; i += 5) { let v = 0; for (const [d, g] of data) v += d[i] * g; if (v < 0) v = -v; if (v > top) top = v; }
    }
    room = Math.min(1, .84 / (top * 1.03 || 1));
    if (ctx) master.gain.setTargetAtTime(room, ctx.currentTime, .05);
  }

  const unit = () => 4 / song().sig[1];
  function clicks() {  // looks slightly ahead, so clicks land exactly
    if (!engine) return;
    const s = song(), u = unit(), first = Math.ceil(engine.part[0] / u - 1e-6), total = Math.ceil(engine.part[1] / u - 1e-6) - first;
    if (total < 1) return;
    for (;;) {
      const turns = Math.floor(nextClick / total);
      if (turns && !engine.loop) return;
      const k = first + nextClick % total, at = engine.t0 + (engine.loop ? turns * engine.length : 0) + engine.map.time(k * u) - engine.from + late();
      if (at > ctx.currentTime + .25) return;
      nextClick++; if (click && at >= ctx.currentTime) tock(s, k % s.sig[0], at);
    }
  }
  function tock(s, n, at) {
    const strong = n === 0, middle = s.sig[1] === 8 && s.sig[0] % 3 === 0 && n % 3 === 0, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = strong ? 1500 : middle ? 1150 : 900;
    g.gain.setValueAtTime(Math.max(1e-4, (strong ? .22 : middle ? .15 : .07) * clickLevel), at);
    g.gain.exponentialRampToValueAtTime(5e-5, at + .05);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + .06);
  }
  // ---- levels, after volume and pan. Both sides are measured apart, so a sound on one side is not shown too low.
  function meter(node) { const s = ctx.createChannelSplitter(2), sides = [0, 1].map(i => { const a = ctx.createAnalyser(); a.fftSize = 2048; s.connect(a, i); return a; }); node.connect(s); return {sides, data: new Float32Array(2048)}; }
  const read = m => m.sides.map(a => { a.getFloatTimeDomainData(m.data); let top = 0; for (const v of m.data) { const x = v < 0 ? -v : v; if (x > top) top = x; } return top; });
  setInterval(clicks, 80);

  return {
    connect(options) { ({song, onEnd, onReady, onReal} = options); },
    changed() { dirty = true; return sync(); },
    async play(from, now, count) {  // with a count-in, one bar of clicks comes first
      const mine = ++turn, c = audio(); starting = true;
      try { await c.resume(); if (JSON.stringify(song()) !== made) dirty = true; await sync(); } finally { if (mine === turn) starting = false; }  // a change made just before Play must be heard
      if (mine !== turn) return; let wait = 0;  // stopped before it began
      if (count) { const s = song(), each = 60 / Tempo.at(s, from) * unit(); wait = each * s.sig[0] + .06; for (let i = 0; i < s.sig[0]; i++) tock(s, i, c.currentTime + .1 + i * each); }
      for (const n of [...ringing]) n.stop(.1);  // a note you just tried makes way for the song
      startAll(from, wait);
    },
    panic() { turn++; starting = false; for (const n of [...ringing]) n.stop(0); ringing.clear(); if (engine) for (const v of engine.voices.values()) { try { v.source.stop(); } catch { /* it never started */ } v.pan.disconnect(); } engine = null; },
    levels(ids) {  // {all: [left, right], tracks: {id: [left, right]}, clipped}
      if (!engine) return null; out.meter ??= meter(out); const all = read(out.meter); if (Math.max(...all) >= 1) clipped = true;
      const tracks = {}; for (const id of ids || []) { const v = engine.voices.get(id); if (v) tracks[id] = read(v.meter ??= meter(v.pan)); } return {all, tracks, clipped};
    },
    unclip() { clipped = false; }, set clickLevel(v) { clickLevel = v; }, get quick() { return [...stems.values()].filter(s => s.key.endsWith("~")).length; }, get ringing() { return ringing.size; }, get voices() { return engine?.voices.size || 0; },
    seek(beats) { if (engine) startAll(beats); },
    stop, where, mix, headroom,
    get playing() { return !!engine; }, get starting() { return starting; },
    set click(v) { click = v; }, get click() { return click; },
    set volume(v) { listening = v; if (ctx) ears.gain.setTargetAtTime(listening, ctx.currentTime, .02); },
    // One key, as loud and as soft as this track plays it at that beat: its knobs, curves, EQ, volume and the whole song's level.
    // Returns {stop}, so a key can be let go.
    async key(t, pitch, loud = .6, {at = 0, wait = false, still = () => true} = {}) {
      const lane = (id, rest) => t.auto[id].length ? Tempo.along(t.auto[id], at, rest) : rest, near = v => Math.round(v * 50) / 50;
      const like = {instrument: t.instrument, eq: t.eq, knobs: {...t.knobs, swell: 0, soft: near(lane("soft", t.knobs.soft)), space: near(lane("space", t.knobs.space))}, dyn: t.dyn.length ? [{at: 0, v: near(Tempo.along(t.dyn, at, 1)), ease: null}] : []};
      const c = audio(), bpm = t.knobs.echo ? Math.round(Tempo.at(song(), at)) : 60, id = JSON.stringify([like, pitch, loud, bpm]); let gone = false, fade = null; const note = {stop: (after = .18) => { gone = true; fade?.(after); }};
      if (wait || !notes.has(id)) notes.set(id, fetchSound("/api/note", h => {
        if (h.get("X-Borrowed") || wait) setTimeout(() => notes.delete(id)); const only = h.get("X-Only"); if (only) { const [a, b] = only.split("-").map(noteName); notes.set("only" + id, `No sound on ${noteName(pitch)}. This instrument plays from ${a} to ${b}.`); }  // a stand-in is asked for again
      }, {track: like, pitch, loud, bpm, wait}));
      for (const old of notes.keys()) { if (notes.size <= 60) break; if (old !== id) notes.delete(old); }  // each is 2 MB
      try {
        const source = c.createBufferSource(), g = c.createGain(), side = c.createStereoPanner();
        source.buffer = await notes.get(id); if (notes.has("only" + id)) say(notes.get("only" + id), true); if (gone || !still()) return note; g.gain.value = t.volume; side.pan.value = lane("pan", t.pan);
        ringing.add(note); source.onended = () => { ringing.delete(note); side.disconnect(); };
        fade = after => { const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + after + .01); source.stop(t + after + .02); };
        source.connect(g).connect(side).connect(master); source.start(); return note;
      } catch (e) { notes.delete(id); throw e; }
    },
    spectrum(id) {  // how loud each frequency of one track is right now, for the EQ picture
      const v = engine?.voices.get(id); if (!v) return null;
      if (watching?.v !== v) { if (watching) try { watching.v.pan.disconnect(watching.a); } catch { /* it has stopped */ } const a = ctx.createAnalyser(); a.fftSize = 4096; a.smoothingTimeConstant = .85; v.pan.connect(a); watching = {v, a, data: new Float32Array(a.frequencyBinCount)}; }
      watching.a.getFloatFrequencyData(watching.data); return watching.data;
    },
    wave(id) {  // outline of a track's sound, for drawing: {peaks, from, seconds}, in seconds of the song
      const s = stems.get(id);
      if (!s) return null;
      if (!peaks.has(s.key)) {
        const d = s.buffer.getChannelData(0), n = 1200, step = d.length / n, out = new Float32Array(n);
        for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * step); j < (i + 1) * step && j < d.length; j += 7) m = Math.max(m, Math.abs(d[j])); out[i] = m; }
        const top = Math.max(...out) || 1;
        peaks.set(s.key, out.map(v => v / top));
      }
      return {peaks: peaks.get(s.key), from: map.time(part[0]), seconds: frames / FS};
    },
  };
})();
