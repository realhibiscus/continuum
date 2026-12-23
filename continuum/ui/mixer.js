"use strict";
// The mixer, and the level of the whole song in the top bar. Levels are peaks after volume and pan, in dB below full scale.
const Mixer = (() => {
  const slow = new Map(); let strips = new Map(), whole = null;
  const high = v => clamp((20 * Math.log10(v + 1e-9) + 54) / 54, 0, 1) * 100, fall = (id, v) => { const now = Math.max(v, (slow.get(id) || 0) * .93); slow.set(id, now < 1e-4 ? 0 : now); return now; };
  function meters() {
    const l = Sound.levels(pane === "mix" ? song.tracks.map(t => t.id) : null), bars = [...$("level").children];
    [0, 1].forEach(i => { const v = fall("all" + i, l?.all[i] || 0); bars[i].style.width = high(v) + "%"; if (whole) whole.bars[i].style.height = high(v) + "%"; });
    $("level").classList.toggle("over", !!l?.clipped);
    if (pane !== "mix") return;
    if (whole) { const top = Math.max(slow.get("all0") || 0, slow.get("all1") || 0); whole.text.textContent = l?.clipped ? "Too loud" : top ? decibels(top) : "–"; whole.text.classList.toggle("over", !!l?.clipped); }
    for (const [id, s] of strips) [0, 1].forEach(i => s[i].style.height = high(fall(id + i, l?.tracks[id]?.[i] || 0)) + "%");
    if (!l && [...slow.values()].some(v => v)) requestAnimationFrame(meters);  // let them fall to rest
  }
  const vu = () => { const bars = [el("i"), el("i")]; return {box: el("div", {className: "vu", title: "Peak level after volume and pan"}, ...bars), bars}; };
  function show() {
    if (pane !== "mix") return; const box = $("mixpane"), left = box.scrollLeft; strips = new Map();
    const all = song.tracks.map(t => {
      const m = vu(), out = el("output", {textContent: decibels(t.volume)}), fader = el("input", {type: "range", min: 0, max: 2, step: .01, value: t.volume, ariaLabel: `${t.name} volume`, oninput: () => { setVolume(t, Number(fader.value)); out.textContent = decibels(t.volume); }, onchange: () => { settleMix(); heads(); if (t.group) show(); }, ondblclick: () => { setVolume(t, 1); settleMix(); heads(); show(); }});
      const flag = (what, label) => { const b = el("button", {className: what + (t[what] ? " on" : ""), title: label, ariaLabel: `${label} ${t.name}`, ariaPressed: String(!!t[what]), onclick: () => flip(what, t)}, icon(what)); return b; };
      const s = el("div", {className: "strip" + (t.id === sel.track ? " on" : ""), onpointerdown: () => { if (t.id !== sel.track) { select(t.id, t.regions[0]?.id || null); } }}, el("b", {textContent: t.name, title: t.name}), knob("Pan", () => t.pan, v => t.pan = v, {low: -1, rest: 0, bare: true, live: mixing, text: v => v ? `${Math.round(Math.abs(v) * 64)} ${v < 0 ? "left" : "right"}` : "Centre"}), el("div", {className: "slide"}, fader, m.box), out, el("div", {className: "ms"}, flag("mute", "Mute"), flag("solo", "Solo")));
      s.style.setProperty("--c", colour(t)); strips.set(t.id, m.bars); return s;
    });
    const m = vu(), text = el("output", {textContent: "–", title: "Level of the whole song"}); whole = {bars: m.bars, text};
    const level = el("input", {type: "range", min: -24, max: 12, step: .5, value: song.finish.level, ariaLabel: "Level of the whole song", title: "Level of the whole song, exports too. Above 0 a limiter keeps it under -1 dB.", oninput: () => { song.finish.level = Number(level.value); amount.textContent = `${song.finish.level > 0 ? "+" : ""}${song.finish.level} dB`; Sound.mix(); }, onchange: commit, ondblclick: () => { level.value = song.finish.level = 0; commit(); show(); }}), amount = el("output", {textContent: `${song.finish.level > 0 ? "+" : ""}${song.finish.level} dB`});
    const last = el("div", {className: "strip"}, el("b", {textContent: "Whole song"}), el("div", {className: "slide"}, level, m.box), amount, text, el("button", {textContent: "Balance", title: "Sets the volumes so the main melody is heard over the rest. Ctrl+Z puts them back.", onclick: () => balance()})); last.style.setProperty("--c", "#e2bd3b");
    box.replaceChildren(...all, last); box.scrollLeft = left;
  }
  $("level").onclick = e => { e.preventDefault(); Sound.unclip(); $("level").classList.remove("over"); };
  return {show, meters};
})();
