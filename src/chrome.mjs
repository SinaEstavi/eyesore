// Talks to the Chrome that is already on this computer, over a private pipe. No packages, no open port, a fresh empty profile.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAC = ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser", "Google Chrome Canary"].flatMap(n => [`/Applications/${n}.app/Contents/MacOS/${n}`, `${process.env.HOME}/Applications/${n}.app/Contents/MacOS/${n}`]);
const WIN = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).flatMap(d => [join(d, "Google/Chrome/Application/chrome.exe"), join(d, "Microsoft/Edge/Application/msedge.exe"), join(d, "BraveSoftware/Brave-Browser/Application/brave.exe")]);
const LINUX = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"];

export function findChrome(given = process.env.CHROME_PATH) {
  if (given) return existsSync(given) ? given : null;
  if (process.platform === "darwin") return MAC.find(existsSync) || null;
  if (process.platform === "win32") return WIN.find(existsSync) || null;
  for (const n of LINUX) { const p = spawnSync("which", [n], { encoding: "utf8" }).stdout?.trim(); if (p) return p; }
  return null;
}

// A run that was killed could not clear its profile away. The next run does it, at its start and at its end, because the Chrome of the dead run needs some seconds to go.
// It takes only folders with exactly our name whose process is gone.
function tidy() {
  for (const name of readdirSync(tmpdir())) {
    const pid = /^eyesore-(\d+)-[A-Za-z0-9]{6}$/.exec(name)?.[1];
    if (!pid) continue;
    try { process.kill(+pid, 0); } catch (e) { if (e.code === "ESRCH") try { rmSync(join(tmpdir(), name), { recursive: true, force: true }); } catch { } }
  }
}

// Chrome calls home when it starts: who is signed in, the time, models, lists. These switches keep it silent; test/command.test.mjs checks that they still do.
const SILENT = ["--gaia-url=http://127.0.0.1:9", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-breakpad", "--disable-crash-reporter", "--metrics-recording-only", "--disable-domain-reliability", "--no-pings",
  "--disable-client-side-phishing-detection", "--disable-component-extensions-with-background-pages", "--disable-features=" + ["NetworkTimeServiceQuerying", "OptimizationHints", "MediaRouter", "Translate", "AimEnabled", "AimServerEligibilityEnabled",
    "AimServerRequestOnStartupEnabled", "SafeBrowsingHashPrefixRealTimeLookups", "PreconnectToSearch"].join()];

export async function launch(path, { dark = false, sandbox = true, more = [] } = {}) {
  tidy();
  const profile = mkdtempSync(join(tmpdir(), `eyesore-${process.pid}-`));
  // Without --use-mock-keychain and --password-store Chrome asks the keychain of the person, and waits forever where there is none (another HOME, a sandbox).
  const child = spawn(path, ["--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-default-apps", "--use-mock-keychain", "--password-store=basic", "--mute-audio", "--hide-scrollbars", "--force-color-profile=srgb", ...SILENT, ...sandbox ? [] : ["--no-sandbox"], ...more, "about:blank"],
  { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  const waiting = new Map(), listeners = new Set();
  let next = 0, rest = "", gone = null, alive = false, said = "";
  const fail = why => { gone ??= new Error(why); for (const w of waiting.values()) w.reject(gone); waiting.clear(); };
  child.on("error", e => fail(`Chrome did not start: ${e.message}`));
  child.stderr.setEncoding("utf8").on("data", d => { if (!alive) said = (said + d).slice(-4000); }); // it has to be read, or Chrome stops when the pipe is full
  // A broken pipe can precede stderr. Before the first reply, wait for close to drain it.
  const disconnected = () => { if (alive) fail("Chrome closed"); };
  child.stdio[3].on("error", disconnected);
  child.stdio[4].on("error", disconnected);
  const reportExit = () => {
    if (gone) return;
    if (alive) return fail("Chrome closed");
    const why = said.split("\n").map(l => l.replace(/^\[[^\]]*\]\s*/, "").trim()).filter(Boolean).at(-1); // its last words, without the time and the place in its code
    fail("Chrome closed right after the start." + (process.getuid?.() === 0 && sandbox ? " As root it needs --no-sandbox, which takes away its own protection: use that only in a container, and for pages you trust."
      : " The sandbox of a coding agent often does not let a browser run: then run this command outside of it, after asking.") + (why ? ` Its last words: ${why.slice(0, 200)}` : ""));
  };
  let fallback;
  child.on("exit", () => {
    if (alive) disconnected();
    else fallback = setTimeout(reportExit, 250).unref(); // an updater may keep stderr open
  });
  child.on("close", () => { clearTimeout(fallback); reportExit(); });
  child.stdio[4].setEncoding("utf8").on("data", d => {
    const parts = (rest + d).split("\0"); rest = parts.pop();
    for (const p of parts) {
      const m = JSON.parse(p);
      alive = true;
      if (m.id) { const w = waiting.get(m.id); if (w) m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result); }
      else for (const l of listeners) l(m);
    }
  });
  const send = (method, params = {}, sessionId, limit = 20000) => { // nothing is waited for without an end
    if (gone) return Promise.reject(gone);
    const id = ++next;
    let clock;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      clock = setTimeout(() => reject(Object.assign(new Error(`${sessionId ? "the page" : "Chrome"} did not answer for ${Math.round(limit / 1000)} seconds${sessionId ? " (a server that says nothing, a script that never ends, or a style sheet that never arrives?)" : ""}`), { late: true })), limit);
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    }).finally(() => { clearTimeout(clock); waiting.delete(id); });
  };

  async function page() {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" }, undefined, 60000); // the first one also waits for Chrome to start
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    let end = Infinity; // when everything that is asked of this page has to be over
    const call = (m, p, limit = 20000) => send(m, p, sessionId, Math.max(1000, Math.min(limit, end - Date.now())));
    const on = (method, act) => { const l = m => { if (m.sessionId === sessionId && m.method === method) act(m.params); }; listeners.add(l); return () => listeners.delete(l); };
    on("Page.javascriptDialogOpening", p => call("Page.handleJavaScriptDialog", { accept: p.type === "beforeunload" }).catch(() => {}));
    const asked = new Map(), first = new Map(), busy = new Set(), failed = {}; // the address of every request, the first address of a style sheet that was sent elsewhere, what is still on its way, the style sheets that did not load and why
    on("Network.requestWillBeSent", p => { if (!asked.has(p.requestId)) asked.set(p.requestId, p.request.url); if (p.loaderId && p.frameId === targetId && /^(XHR|Fetch|Script)$/.test(p.type)) busy.add(p.requestId); }); // not those of workers and frames
    on("Network.loadingFinished", p => busy.delete(p.requestId));
    on("Network.loadingFailed", p => { busy.delete(p.requestId); if (p.type === "Stylesheet" && asked.has(p.requestId) && !p.canceled) failed[asked.get(p.requestId)] ??= p.blockedReason ? `blocked: ${p.blockedReason}` : p.errorText.replace("net::", ""); });
    on("Network.responseReceived", p => {
      const url = asked.get(p.requestId); // none: our own sheets() makes Chrome read them again
      if (p.type !== "Stylesheet" || !url) return;
      first.set(p.response.url, url); delete failed[url];
      if (p.response.status >= 400) failed[url] = `error ${p.response.status}`; else if (p.response.mimeType === "text/html") failed[url] = "an HTML page came instead";
    });
    await Promise.all([call("Page.enable"), call("Runtime.enable"), call("Network.enable")]);
    await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    let world = null; // our own script world: the page cannot reach in or pretend to be us
    const run = async (expression, awaitPromise = true, limit) => {
      const ask = async () => {
        world ??= (await call("Page.createIsolatedWorld", { frameId: targetId, worldName: "eyesore" })).executionContextId;
        return call("Runtime.evaluate", { expression, awaitPromise, returnByValue: true, userGesture: false, contextId: world }, limit);
      };
      const r = await ask().catch(e => { if (/context|navigated|collected/i.test(e.message)) { world = null; e.moved = true; } throw e; });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      run, failed, busy: () => busy.size > 0, until: time => { end = time; },
      width: (width, height = 900) => call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }),
      async open(url, timeout = 15000) {
        const loaded = new Promise(done => { const over = () => { off(); done(); }, off = on("Page.loadEventFired", over); setTimeout(over, timeout).unref(); });
        const r = await call("Page.navigate", { url });
        if (r.errorText) throw new Error(`could not open ${url}: ${r.errorText}`);
        await loaded; world = null;
      },
      async shot(maxHeight = 5000) {
        const { cssContentSize: s } = await call("Page.getLayoutMetrics");
        const width = Math.ceil(await run("document.documentElement.clientWidth")), height = Math.min(maxHeight, Math.ceil(s.height));
        const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
        return { width, height, png: data };
      },
      async sheets(wanted) { // the text of style sheets by their address, also of those that scripts may not read, with every address in them made complete
        const found = [], out = {}, off = on("CSS.styleSheetAdded", p => found.push(p.header));
        try {
          await call("DOM.enable"); await call("CSS.enable", {}, 8000); // answers after it has named every sheet
          for (const h of found) {
            const name = first.get(h.sourceURL) ?? h.sourceURL;
            if (h.isInline || !wanted.includes(name)) continue;
            const { text } = await call("CSS.getStyleSheetText", { styleSheetId: h.styleSheetId });
            out[name] = text.replace(/(url\(\s*|@import\s+(?=["']))(["']?)([^"')]+)\2/gi, (all, before, q, url) => /^\s*(#|data:)/i.test(url) || !URL.canParse(url, h.sourceURL) ? all : before + q + new URL(url, h.sourceURL) + q);
          }
        } finally { off(); for (const m of ["CSS.disable", "DOM.disable"]) call(m).catch(() => {}); }
        return out;
      },
      close: () => send("Target.closeTarget", { targetId }).catch(() => {}),
    };
  }
  async function close() {
    const runs = () => child.pid && child.exitCode === null && child.signalCode === null;
    if (runs()) {
      let clock;
      const over = new Promise(done => child.once("exit", done)), late = new Promise(done => { clock = setTimeout(done, 3000); });
      send("Browser.close").catch(() => {});
      await Promise.race([over, late]); clearTimeout(clock);
      if (runs()) {
        const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
        if (process.platform !== "win32" || spawnSync(taskkill, ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore", timeout: 10000 }).status !== 0) child.kill("SIGKILL");
      }
    }
    for (const pipe of [child.stderr, child.stdio[3], child.stdio[4]]) pipe?.destroy();
    child.unref?.();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    tidy();
  }
  return { page, close };
}
