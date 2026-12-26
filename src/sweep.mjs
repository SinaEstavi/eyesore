// Looks at one page at many widths and finds out, for every problem, from which width to which width it shows.
import { readFileSync } from "node:fs";

const LOOK = readFileSync(new URL("./look.js", import.meta.url), "utf8");
export const USUAL = [320, 375, 430, 520, 600, 700, 768, 900, 1024, 1180, 1280, 1440, 1920];
const TYPICAL = [375, 390, 360, 430, 768, 1024, 1280, 1440, 320, 1920];
const NONE = "no single CSS line explains it", GONE = "it was not there any more at the second look";
const key = f => `${f.rule}|${f.selector}|${!!f.meant}`;
const wait = "new Promise(d => requestAnimationFrame(() => requestAnimationFrame(d)))";
const calm = ms => `new Promise(done => { let clock; const over = () => { eye.disconnect(); done(); }, eye = new MutationObserver(() => { clearTimeout(clock); clock = setTimeout(over, 400); }); eye.observe(document, { childList: true, subtree: true, characterData: true }); clock = setTimeout(over, 400); setTimeout(over, ${ms}); })`;
const plain = address => Object.assign(new URL(address), { username: "", password: "" }).href;

export async function sweep(page, url, { from = 320, to = 1920, causes = true, pause = 0, max = 20, only = null, onLook, time = 90000 } = {}) {
  const began = Date.now();
  let end = began + pause + time, born = 0, whole = Infinity; // when to stop and report what there is; how often our script was put into the page, now and when the look was complete
  const over = () => Date.now() >= end || born > whole;
  page.until(end + 20000); // the last command may take a little longer
  await page.width(1280);
  await page.open(url);
  if (pause) await new Promise(d => setTimeout(d, pause));
  let moves = 0;
  const steady = async work => { // some pages load themselves again while we look
    for (;;) {
      try { return await work(); }
      catch (e) {
        if (!e.moved && !/__eyesore is not defined/.test(e.message)) throw e;
        if (++moves > 6) throw new Error(`${url} keeps loading itself again`);
        await new Promise(d => setTimeout(d, 400));
      }
    }
  };
  await steady(async () => { // it may say "Loading..." first: wait until nothing changes for a moment and nothing is on its way, but not longer than 5 s
    for (let last = Date.now() + 5000, still = false; !still && Date.now() < last;) { const busy = page.busy(); await page.run(calm(last - Date.now())); still = !busy && !page.busy(); }
  });
  await steady(async () => {
    const first = await page.run("({ status: performance.getEntriesByType('navigation')[0]?.responseStatus || 0, page: document.body instanceof HTMLBodyElement, empty: !document.body?.innerText?.trim() && !document.querySelector('img,svg,canvas,video,iframe,input,button') })");
    if (first.status >= 400) throw new Error(`${url} answered with error ${first.status}`);
    if (!first.page) throw new Error(`${url} is not a normal HTML page`);
    if (first.empty) throw new Error(`${url} is empty. If it needs time to build itself, try --pause 3000`);
    await page.run("Promise.race([document.fonts.ready, new Promise(d => setTimeout(d, 3000))]).then(() => 0)");
    await page.run(`(async () => { const h = Math.min(document.documentElement.scrollHeight, 20000); for (let y = 0; y < h; y += innerHeight) { scrollTo({ top: y, behavior: "instant" }); await new Promise(d => setTimeout(d, 25)); } scrollTo({ top: 0, behavior: "instant" }); })()`);
  });
  const ask = (code, promise, limit) => steady(async () => {
    if (!await page.run("typeof __eyesore === 'object'")) { await page.run(LOOK); born++; }
    return page.run(code, promise, limit);
  });
  const breaks = await ask("__eyesore.breakpoints()");
  const order = (a, b) => a - b, range = w => w >= from && w <= to, must = [...new Set([...USUAL, from, to])].filter(range);
  const more = [...new Set(breaks.flatMap(b => [b - 1, b, b + 1]))].filter(w => range(w) && !must.includes(w)).sort(order), room = 60 - must.length;
  const widths = [...must, ...(more.length <= room ? more : Array.from({ length: room }, (_, i) => more[Math.floor(i * more.length / room)]))]; // the usual ones first: the time may be over before the last
  const seen = new Map(), notSeen = new Map();
  const at = async w => { await page.width(w); await steady(() => page.run(wait, true, 10000)); };
  const unstyled = () => `__eyesore.unstyled(${JSON.stringify(page.failed)})`;
  let title, last, missed = "", reloads = 0;
  for (let i = 0, first = born; i < widths.length; i++) {
    const w = widths[i];
    if ((i || reloads) && (over() || i >= must.length && Date.now() > end - time / 3)) { missed = `${widths.length - i} of ${widths.length} widths (the time was over)`; widths.length = i; break; } // the last third is for finding the lines
    await at(w);
    let all, parts, pageTitle, pageUrl; [all, parts, pageTitle, pageUrl] = await ask(`[[...${unstyled()}, ...__eyesore.look()], __eyesore.unseen(), document.title, location.href]`, false);
    const found = all.filter(f => !only || only.includes(f.rule));
    if (born > first) {
      if (++reloads > 6) throw new Error(`${url} keeps loading itself again`);
      if (over()) { missed = `${widths.length - i} of ${widths.length} widths (the time was over)`; widths.length = i; break; }
      first = born; i = -1; seen.clear(); notSeen.clear(); continue;
    } // it was loaded again or went somewhere else: from the beginning
    title = pageTitle; last = pageUrl;
    onLook?.(w, found.length);
    for (const f of found) { if (!seen.has(key(f))) seen.set(key(f), new Map()); seen.get(key(f)).set(w, f); }
    for (const p of parts) if (notSeen.size < 20) notSeen.set(p.selector, p);
  }
  widths.sort(order); whole = born;
  const still = async (f, w) => {
    try { await at(w); return await ask(f.rule === "no-style" ? `${unstyled()}.some(u => u.selector === ${JSON.stringify(f.selector)})` : `!!__eyesore.again(${JSON.stringify({ rule: f.rule, el: f.el, other: f.other, selector: f.selector })})`, false); }
    catch (e) { if (!e.late) throw e; end = 0; } // a page that hangs now will not answer the next question either
  };
  let findings = [];
  const place = byWidth => { const [f] = byWidth.values(); return f.rule === "no-style" ? 0 : f.meant ? 2 : 1; };
  const list = [...seen.values()].sort((a, b) => place(a) - place(b) || b.size - a.size);
  for (const byWidth of list.slice(0, max)) {
    const shown = [...byWidth.keys()].sort(order), runs = [];
    for (const w of shown) { const i = widths.indexOf(w), last = runs[runs.length - 1]; last && last[1] === i - 1 ? last[1] = i : runs.push([i, i]); }
    const [a, b] = runs.sort((x, y) => widths[y[1]] - widths[y[0]] - (widths[x[1]] - widths[x[0]]))[0]; // the longest stretch
    let lo = widths[a], hi = widths[b];
    if (a > 0) { let miss = widths[a - 1]; while (lo - miss > 1 && !over()) { const m = (lo + miss) >> 1; await still(byWidth.get(widths[a]), m) ? lo = m : miss = m; } }
    if (b < widths.length - 1) { let miss = widths[b + 1]; while (miss - hi > 1 && !over()) { const m = (hi + miss) >> 1; await still(byWidth.get(widths[b]), m) ? hi = m : miss = m; } }
    const stretch = widths.slice(a, b + 1), spot = TYPICAL.find(w => stretch.includes(w)) ?? stretch[stretch.length >> 1], f = byWidth.get(spot);
    findings.push({ rule: f.rule, words: f.words + (f.more ? ` (and ${f.more} more like it)` : ""), selector: f.selector, from: lo, to: hi, at: spot, box: f.box, other: f.otherBox, meant: f.meant || undefined, cause: null, tested: false, _f: f });
  }
  const search = causes ? findings.filter(f => !/^no-/.test(f.rule)) : []; // a file that is not there is not the fault of a line
  let copies = 0;
  if (search.length && !over()) try { const shut = await ask("__eyesore.closed(true)", false); if (shut.length) copies = await ask(`__eyesore.copy(${JSON.stringify(await page.sheets(shut))})`, false); } catch { } // then they stay closed
  for (const f of search) try {
    if (over()) throw 0;
    if (copies) await ask("__eyesore.exchange(true)");
    let there = await still(f._f, f.at);
    if (!there && copies && !over()) { await ask("__eyesore.exchange(false)"); there = await still(f._f, f.at); } // the copies changed the page: search without them
    if (over()) throw 0;
    if (!there) { f.why = GONE; continue; }
    const cause = await ask(`__eyesore.cause(${JSON.stringify(f._f)})`, true, 30000), shut = cause ? [] : (await ask("__eyesore.closed()", false)).filter(s => !page.failed[s]);
    if (born > whole) throw 0;
    if (cause) { f.cause = cause; f.tested = true; } else f.why = shut.length ? `its CSS line may be in ${shut[0]}, which the browser does not let scripts read` : NONE;
  } catch (e) {
    if (e?.late) end = 0;
    f.why = born > whole ? "the page loaded itself again before its CSS line was found" : over() ? "the time was over before its CSS line was found" : "the search for its CSS line failed";
  }
  if (copies && !over()) await ask("__eyesore.exchange(false)").catch(() => {});
  for (const f of findings) delete f._f;
  const kept = []; // one line that breaks several things is one problem
  for (const f of findings) {
    const twin = f.cause && kept.find(k => k.rule === f.rule && k.meant === f.meant && k.cause && ["file", "line", "selector", "css"].every(n => k.cause[n] === f.cause[n]) && f.from <= k.to && k.from <= f.to);
    twin ? twin.also.push({ words: f.words, selector: f.selector, from: f.from, to: f.to }) : kept.push(Object.assign(f, { also: [] }));
  }
  findings = kept;
  // What is open on purpose, and most of what no single CSS line explains, is meant that way: say so separately, and only on request.
  const sure = f => !f.meant && (![NONE, GONE].includes(f.why) || /^(sideways|wrong-direction|stretched|hard-to-read)$/.test(f.rule));
  const unsure = findings.filter(f => !sure(f));
  findings = findings.filter(sure);
  const weight = ["no-style", "covered", "sideways", "cut-text", "text-on-text", "cut-by-screen", "text-out", "squeezed", "no-picture", "hard-to-read", "stretched", "wrong-direction", "lonely-wrap", "crooked"];
  findings.sort((a, b) => weight.indexOf(a.rule) - weight.indexOf(b.rule));
  page.until(Infinity);
  if (missed && !findings.length) throw new Error(`${url} took too long: not looked at were ${missed}. Try fewer widths (--from, --to)`);
  return { url: last, asked: last === plain(url) ? undefined : plain(url), title, tool: "eyesore 0.1.0", widths, seconds: Math.round((Date.now() - began) / 100) / 10, findings, unsure, left: Math.max(0, list.length - max), notSeen: [...missed ? [{ what: missed, selector: "" }] : [], ...notSeen.values()], shots: [] };
}

export async function shots(page, result) {
  const end = Date.now() + 30000;
  page.until(end + 10000);
  for (const w of new Set(result.findings.map(f => f.at))) { if (Date.now() > end) break; await page.width(w); await page.run(wait); await page.run("globalThis.__eyesore?.settle()"); result.shots.push(await page.shot()); }
  return result;
}
