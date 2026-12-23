"use strict";
// Starts Continuum in a folder of its own and drives its real page in a hidden Edge, with real mouse and key events.
const {spawn} = require("node:child_process"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const HOME = path.join(__dirname, ".."), wait = ms => new Promise(r => setTimeout(r, ms));
const python = process.env.CONTINUUM_PYTHON || path.join(HOME, ".venv/Scripts/python.exe");
const EDGE = [process.env["PROGRAMFILES(X86)"], process.env.PROGRAMFILES].map(p => path.join(p || "", "Microsoft/Edge/Application/msedge.exe")).find(p => fs.existsSync(p));

async function engine(folder) {
  const p = spawn(python, ["-m", "continuum", "--no-window", "--try", folder], {cwd: HOME, env: {...process.env, PYTHONUTF8: "1"}}); let text = "";
  const url = await new Promise((ok, no) => { p.stdout.on("data", d => { text += d; const m = /http:\S+/.exec(text); if (m) ok(m[0]); }); p.stderr.on("data", d => text += d); p.on("exit", () => no(new Error("The engine stopped: " + text))); });
  return {url, p, stop: () => new Promise(r => { if (p.exitCode !== null) return r(); p.on("exit", r); p.kill(); })};
}
async function browser(url, {width = 1360, height = 860} = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "continuum-edge-"));
  const p = spawn(EDGE, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--mute-audio", "--no-first-run", "--autoplay-policy=no-user-gesture-required", `--window-size=${width},${height}`, "about:blank"], {stdio: "ignore"});
  let port; for (let i = 0; i < 100 && !port; i++) { await wait(100); try { port = fs.readFileSync(path.join(home, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { /* still starting */ } }
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === "page"), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const open = new Map(), errors = [], hosts = new Set();
  ws.onmessage = e => {
    const m = JSON.parse(e.data); if (m.id) { const o = open.get(m.id); open.delete(m.id); m.error ? o.no(new Error(m.error.message)) : o.ok(m.result); }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === "Network.requestWillBeSent") hosts.add(new URL(m.params.request.url).host || m.params.request.url.slice(0, 5));
    else if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", {accept: true});
  };
  const send = (method, params = {}) => new Promise((ok, no) => { open.set(++id, {ok, no}); ws.send(JSON.stringify({id, method, params})); });
  for (const d of ["Runtime", "Page", "Network"]) await send(d + ".enable"); await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
  const run = async code => { const r = await send("Runtime.evaluate", {expression: `(async () => { ${/\breturn\b|;/.test(code) ? code : "return " + code} })()`, awaitPromise: true, returnByValue: true, userGesture: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const until = async (code, what = code, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(40)) if (await run(code)) return; throw new Error(`Waited too long for: ${what}. It says: ${await run("$('status').textContent")}`); };
  const MOD = {alt: 1, ctrl: 2, shift: 8}, bits = m => m.split("+").reduce((a, k) => a + (MOD[k] || 0), 0);
  const mouse = (type, [x, y], more = {}) => send("Input.dispatchMouseEvent", {type, x, y, ...more});
  const spot = (canvas, x, y) => run(`const b = $("${canvas}").getBoundingClientRect(); return [b.left + (${x}), b.top + (${y})];`);
  const page = {
    run, until, errors, hosts, send,
    go: async u => { await send("Page.navigate", {url: u}); await wait(300); await until("typeof atHome === 'function' && !!song && !$('songs').hidden && library.length > 0 && $('songs').children.length > 0", "the page"); },
    size: (w, h, scale = 1) => send("Emulation.setDeviceMetricsOverride", {width: w, height: h, deviceScaleFactor: scale, mobile: false}),
    // Places are written as code, in the page's own terms: lx(8) is beat 8 in the tracks area.
    drag: async (canvas, from, to, {mod = "", button = "left", hold = false} = {}) => { const a = await spot(canvas, ...from), z = await spot(canvas, ...to), o = {button, clickCount: 1, modifiers: bits(mod)}; await mouse("mousePressed", a, o); for (const k of [.25, .5, .75, 1]) await mouse("mouseMoved", a.map((v, i) => v + (z[i] - v) * k), {...o, buttons: 1}); if (!hold) await mouse("mouseReleased", z, o); return z; },
    release: at => mouse("mouseReleased", at, {button: "left", clickCount: 1}),
    click: async (canvas, x, y, {mod = "", button = "left", twice = false} = {}) => { const a = await spot(canvas, x, y); for (const n of twice ? [1, 2] : [1]) for (const t of ["mousePressed", "mouseReleased"]) await mouse(t, a, {button, clickCount: n, modifiers: bits(mod)}); },
    press: async (key, mod = "") => { const code = /^[a-z]$/i.test(key) ? "Key" + key.toUpperCase() : key, o = {key, code, modifiers: bits(mod), windowsVirtualKeyCode: {Escape: 27, Enter: 13, Delete: 46, Home: 36, End: 35, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, " ": 32}[key] || key.toUpperCase().charCodeAt(0)}; await send("Input.dispatchKeyEvent", {type: "keyDown", ...o, ...(key.length === 1 && !mod.includes("ctrl") ? {text: key} : {})}); await send("Input.dispatchKeyEvent", {type: "keyUp", ...o}); },
    down: key => send("Input.dispatchKeyEvent", {type: "keyDown", key, code: "Key" + key.toUpperCase(), text: key, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0)}), up: key => send("Input.dispatchKeyEvent", {type: "keyUp", key, code: "Key" + key.toUpperCase(), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0)}),
    button: text => run(`const b = [...$("dialog").querySelectorAll("button")].find(b => b.firstChild?.textContent.startsWith(${JSON.stringify(text)})); if (!b) throw new Error("no button ${text}: " + $("dialog").innerText); b.click(); return true;`),
    picture: async file => fs.writeFileSync(file, Buffer.from((await send("Page.captureScreenshot")).data, "base64")),
    stop: async () => { await send("Browser.close").catch(() => {}); await new Promise(r => p.exitCode !== null ? r() : p.on("exit", r)); await wait(200); try { fs.rmSync(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}); } catch { /* Edge lets go of it later */ } },
  };
  return page;
}
module.exports = {engine, browser, wait, HOME, python, folder: () => fs.mkdtempSync(path.join(os.tmpdir(), "continuum-test-"))};
