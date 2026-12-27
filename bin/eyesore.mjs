#!/usr/bin/env node
import { existsSync, statSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { findChrome, launch } from "../src/chrome.mjs";
import { place, serve } from "../src/files.mjs";
import { sweep, shots } from "../src/sweep.mjs";

const HELP = `eyesore: finds what looks broken on a web page, says it in words, and names the CSS line that does it.

  eyesore http://localhost:3000          look at a page at every width from 320 to 1920 px
  eyesore index.html about.html          files work too
  eyesore URL --html report.html         also draw the red pen on screenshots

  --from 320 --to 1920   the widths to look at
  --html FILE            write a page with screenshots and red-pen marks
  --json                 the result as JSON, for agents and scripts
  --only covered,...     only these kinds of problem
  --dark                 look at the dark version of the page
  --all                  also list what may be meant that way (an open menu, or no single CSS line explains it)
  --no-cause             do not search for the CSS line (faster)
  --pause MS             wait this long after loading (slow pages)
  --max 20               stop after this many problems per page
  --chrome PATH          the browser to use (or CHROME_PATH)
  --no-sandbox           start the browser without its own protection (as root in a container it does not start otherwise)

Exit code: 0 nothing looked broken, 1 something did, 2 could not look.
It loads the page in the Chrome on this computer, in a new empty profile. Neither eyesore nor Chrome itself calls home;
the page loads what it always loads.
It looks at one page with a 90-second budget (--pause and the screenshots for --html come on top) and then reports what it has.
A file is shown through a small server on 127.0.0.1 that hands out only the web files of its project: the nearest folder
above it with .git, else the topmost with package.json, else the current folder, else its own. Never hidden files or your home folder.`;
const KINDS = ["no-style", "covered", "cut-text", "text-out", "sideways", "text-on-text", "cut-by-screen", "squeezed", "lonely-wrap", "hard-to-read", "stretched", "no-picture", "crooked", "wrong-direction"];
const stopNow = why => { console.error(`eyesore: ${why}`); process.exit(2); };

let o, targets;
try {
  ({ values: o, positionals: targets } = parseArgs({ allowPositionals: true, options: { from: { type: "string", default: "320" }, to: { type: "string", default: "1920" }, html: { type: "string" }, json: { type: "boolean" }, only: { type: "string" },
    cause: { type: "boolean", default: true }, "no-cause": { type: "boolean" }, all: { type: "boolean" }, dark: { type: "boolean" }, pause: { type: "string", default: "0" }, max: { type: "string", default: "20" }, chrome: { type: "string" }, "no-sandbox": { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } } }));
} catch (e) { stopNow(e.message); }
if (o.version) { console.log("0.1.0"); process.exit(0); }
if (o.help || !targets.length) { console.log(HELP); process.exit(o.help ? 0 : 2); }

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const red = s => tty ? `\x1b[31m${s}\x1b[0m` : s, dim = s => tty ? `\x1b[2m${s}\x1b[0m` : s, bold = s => tty ? `\x1b[1m${s}\x1b[0m` : s;
const cut = v => typeof v === "string" ? (v.length > 300 ? v.slice(0, 299) + "…" : v) : Array.isArray(v) ? v.map(cut) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cut(x)])) : v; // no text of a page leaves here longer than this
const clean = s => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " "); // the page is not trusted
const number = (name, low, high) => { const n = Number(o[name]); return Number.isInteger(n) && n >= low && n <= high ? n : stopNow(`--${name} needs a whole number from ${low} to ${high}`); };
const from = number("from", 200, 5000), to = number("to", 200, 5000), max = number("max", 1, 1000), pause = number("pause", 0, 120000), only = o.only?.split(",").map(k => k.trim());
if (from > to) stopNow("--from is larger than --to");
const odd = only?.find(k => !KINDS.includes(k)); if (odd !== undefined) stopNow(`there is no kind "${odd}". The kinds: ${KINDS.join(", ")}`);
const short = file => { try { const u = new URL(file); return u.pathname.split("/").filter(Boolean).slice(-2).join("/") || u.host; } catch { return file; } };

const path = findChrome(o.chrome);
if (!path) { console.error("eyesore: no Chrome, Chromium, Edge or Brave found. Install one or pass --chrome PATH."); process.exit(2); }
const results = [], servers = new Map();
let browser, code = 0;
const stop = async n => { for (const s of servers.values()) s.close(); await browser?.close().catch(() => {}); process.exit(n); };
const signals = process.platform === "win32" ? ["SIGHUP", "SIGINT", "SIGBREAK"] : ["SIGHUP", "SIGINT", "SIGQUIT", "SIGALRM", "SIGTERM"];
for (const signal of signals) process.on(signal, () => stop(128 + constants.signals[signal]));
process.on("uncaughtException", e => { if (e.code !== "EPIPE") console.error(`eyesore: ${cut(clean(e.message))}`); stop(2); }); // also when nobody reads the output any more
const open = async t => { // what the person gave: an address or a file
  if (/^https?:\/\//i.test(t)) return { url: t };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) && !/^file:/i.test(t)) throw new Error("only http, https and files");
  const file = /^file:/i.test(t) ? fileURLToPath(t) : resolve(t);
  if (!existsSync(file) || !statSync(file).isFile()) {
    if (/^file:|^[./~]|\.html?$/i.test(t)) throw new Error(`there is no file ${t}`);
    return { url: (/^(localhost|\d+\.\d+\.\d+\.\d+)(:|\/|$)/.test(t) ? "http://" : "https://") + t };
  }
  const near = p => { const r = relative(process.cwd(), p); return r.startsWith("..") ? p : r; };
  const { file: real, folder } = place(near(file));
  if (!servers.has(folder)) servers.set(folder, await serve(folder));
  const server = servers.get(folder);
  return { url: server.url(real), folder, name: url => { const p = server.path(url); return p ? near(p) : url; } };
};
try {
  const pages = []; for (const t of targets) pages.push(await open(t));
  browser = await launch(path, { dark: o.dark, sandbox: !o["no-sandbox"] });
  for (const { url, name, folder } of pages) {
    const page = await browser.page();
    if (process.stderr.isTTY && !o.json) process.stderr.write(dim(`looking at ${url} ...\r`));
    let r = await sweep(page, url, { from, to, causes: o.cause && !o["no-cause"], pause, max, only });
    if (name) {
      r.url = name(r.url); r.asked &&= name(r.asked);
      for (const f of [...r.findings, ...r.unsure]) { for (const c of f.cause ? [f.cause, ...f.cause.others] : []) c.file = name(c.file); if (f.rule === "no-style" && !/ https?:/.test(f.words)) f.why = `a page opened as a file gets only what lies in ${folder}`; }
    }
    r = cut(r);
    if (o.all) { r.findings.push(...r.unsure); r.unsure = []; }
    if (o.html) await shots(page, r).catch(e => console.error(`eyesore: no more screenshots: ${cut(clean(e.message))}`));
    await page.close();
    results.push(r);
    if (r.findings.length) code = 1;
    if (!o.json) print(r);
  }
  if (o.html) {
    const { html } = await import("../src/report.mjs");
    results.forEach((r, i) => { const file = results.length === 1 ? o.html : o.html.replace(/(\.html?)?$/, `-${i + 1}$1`); writeFileSync(file, html(r)); if (!o.json) console.log(`Red pen: ${file}`); });
  }
  if (o.json) console.log(JSON.stringify(results.map(({ shots, ...r }) => r), null, 1).replace(/[\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")));
} catch (e) { console.error(`eyesore: ${cut(clean(e.message))}`); code = 2; }
await stop(code);

function print(r) {
  console.log(`${bold(clean(r.url))}  ${dim(`${r.widths.length} widths from ${r.widths[0]} to ${r.widths.at(-1)} px, ${r.seconds} s`)}`);
  if (r.asked) console.log(`${clean(r.asked)} led to this address, so this is the page it looked at.`);
  console.log();
  r.findings.forEach((f, i) => {
    console.log(`${red(String(i + 1).padStart(2))}  ${clean(f.words)}`);
    console.log(`    ${dim(f.from === f.to ? `at ${f.from} px` : `from ${f.from} to ${f.to} px`)}   ${dim(clean(f.selector))}`);
    if (f.cause) console.log(`    ${short(clean(f.cause.file))}${f.cause.line ? ":" + f.cause.line : ""}   ${bold(`${clean(f.cause.selector)} { ${clean(f.cause.css)} }`)}   ${dim("without this line the problem is gone")}`);
    if (f.cause?.others.length) console.log(`    ${dim(`also gone without: ${f.cause.others.map(c => `${clean(c.selector)} { ${clean(c.css)} }${c.line ? ` in line ${c.line}` : ""}`).join(", or ")}`)}`);
    if (f.also?.length) console.log(`    ${dim(`the same line does this to ${f.also.length} more: ${clean(f.also.slice(0, 3).map(a => a.selector).join(", "))}${f.also.length > 3 ? " ..." : ""}`)}`);
    if (f.why) console.log(`    ${dim(clean(f.why))}`);
    console.log();
  });
  if (r.notSeen.length) console.log(`Not looked at: ${clean(r.notSeen.slice(0, 5).map(p => p.selector && p.selector !== p.what ? `${p.what} ${p.selector}` : p.what).join(", "))}${r.notSeen.length > 5 ? ` and ${r.notSeen.length - 5} more` : ""}.`);
  console.log((r.findings.length ? `${r.findings.length} ${r.findings.length === 1 ? "thing looks" : "things look"} broken.` : r.notSeen.length ? "Nothing looked broken in the parts it could look at." : "Nothing looked broken at these widths.") + (r.left ? ` ${r.left} more not shown (--max).` : ""));
  console.log(r.unsure.length ? dim(`${r.unsure.length} more may be meant that way (--all shows them).`) + "\n" : "");
}
