import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { findChrome, launch } from "../src/chrome.mjs";
import { createServer } from "node:http";
import { serve } from "../src/files.mjs";
import { sweep } from "../src/sweep.mjs";

let chrome, dir, server, n = 0;
before(async () => { dir = mkdtempSync(join(tmpdir(), "eyesore-test-")); server = await serve(dir); chrome = await launch(findChrome()); });
after(async () => { server?.close(); await chrome?.close(); rmSync(dir, { recursive: true, force: true }); });

const file = html => { const f = join(dir, `${++n}.html`); writeFileSync(f, `<!doctype html><meta charset="utf-8"><title>t</title>\n${html}`); return f; };
const look = async (html, o = {}) => { const page = await chrome.page(); try { return await sweep(page, server.url(file(html)), { from: 320, to: 900, ...o }); } finally { await page.close(); } };
const cli = (...args) => new Promise(done => execFile(process.execPath, [resolve("bin/eyesore.mjs"), ...args], (e, out, err) => done({ code: e ? e.code : 0, out, err })));

const BAD = {
  covered: [`<style>
body { margin: 0 }
.buy { position: absolute; top: 20px; left: 20px; width: 160px; height: 48px }
.veil { position: absolute; top: 0; left: 0; width: 300px; height: 200px }
</style><button class="buy">Buy it now</button><div class="veil"></div>`, ".veil", 5],
  "cut-text": [`<style>
.note { width: 260px; height: 40px; overflow: hidden; font: 16px/24px Arial }
</style><p class="note">We open at nine in the morning and close when the last guest has gone home, also on Sundays.</p>`, ".note", 3],
  "text-out": [`<style>
.tag { width: 60px; padding: 4px; background: #234; color: #fff; white-space: nowrap; font: 16px Arial }
</style><div class="tag">Free delivery until Friday</div>`, ".tag", 3],
  sideways: [`<style>
body { margin: 0 }
.wide { width: 700px; height: 90px; background: #cde }
</style><p>Hello and welcome to the shop.</p><div class="wide">Opening hours</div>`, ".wide", 4],
  "text-on-text": [`<style>
h1 { font: 700 32px/40px Arial; margin: 0 }
.sub { font: 16px/24px Arial; margin: -30px 0 0 }
</style><h1>Bread every day</h1><p class="sub">Baked in our own oven since 1984.</p>`, ".sub", 4],
  "hard-to-read": [`<style>
body { background: #fff }
.legal { color: #f1f1f1 }
</style><p class="legal">Prices include tax and delivery.</p>`, ".legal", 4],
  crooked: [`<style>
.row { display: flex; gap: 10px } .row a { padding: 10px 14px; background: #234; color: #fff; font: 16px/20px Arial }
.row a:nth-child(2) { margin-top: 4px; margin-bottom: -4px }
</style><div class="row"><a href="#a">One</a><a href="#b">Two</a><a href="#c">Three</a></div>`, null, null],
};
for (const [rule, [html, selector, line]] of Object.entries(BAD)) test(`sees ${rule} and names the line`, async () => {
  const r = await look(html), f = r.findings.find(f => f.rule === rule);
  assert.ok(f, `${rule} not found: ${JSON.stringify(r.findings.map(f => f.words))}`);
  assert.ok(f.cause, "no cause");
  if (selector) { assert.equal(f.cause.selector, selector); assert.equal(f.cause.line, line); }
});

test("sees Persian text that is set left to right", async () => {
  const words = "این متن فارسی باید از راست به چپ نوشته شود، نه برعکس.";
  assert.deepEqual((await look(`<p>${words}</p>`)).findings.map(f => f.rule), ["wrong-direction"]);
  assert.deepEqual((await look(`<p dir="rtl">${words}</p>`)).findings, []);
});
test("sees a picture that did not load", async () => assert.deepEqual((await look(`<img src="gone.png" width="200" height="120" alt="Our shop">`)).findings.map(f => f.rule), ["no-picture"]));
test("a bar that scrolling moves out of the way covers nothing", async () => {
  const body = `<style>body { margin: 0 } .bar { position: fixed; bottom: 0; left: 0; right: 0; height: 90px; background: #fed }</style>${"<p>Some words.</p>".repeat(30)}<a href="#a">Read more</a>${"<p>Some words.</p>".repeat(30)}`;
  assert.deepEqual((await look(`${body}<div class="bar">We use cookies.</div>`)).findings, []);
  assert.deepEqual((await look(`${body}<x-bar></x-bar><script>customElements.define("x-bar", class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: "closed" }).innerHTML = "<div style='position:fixed;bottom:0;left:0;right:0;height:90px;background:#fed'>Give</div>"; } })</script>`)).findings, []);
});
test("light text below a short dark body is readable", async () => assert.deepEqual((await look(`<style>html, body { height: 100% } body { margin: 0; background: #0d121c; color: #e9edf0 }</style>${"<p>Some words to read.</p>".repeat(60)}`)).findings, []));
test("a page that opens a dialog box does not stop it", async () => assert.deepEqual((await look(`<script>alert("hello")</script><p>Fine.</p>`)).findings, []));

test("command line: exit codes, JSON, red-pen page", async () => {
  const good = file("<p>All is well.</p>"), bad = file(BAD["cut-text"][0]), pen = join(dir, "pen.html");
  const [a, b, c, d] = await Promise.all([cli(good), cli(bad, "--json"), cli(join(dir, "gone.html")), cli(bad, "--html", pen)]);
  assert.equal(a.code, 0, a.err); assert.match(a.out, /Nothing looked broken/);
  assert.equal(b.code, 1, b.err); assert.equal(JSON.parse(b.out)[0].findings[0].rule, "cut-text");
  assert.equal(c.code, 2, c.out);
  assert.equal(d.code, 1, d.err); assert.match(readFileSync(pen, "utf8"), /default-src 'none'/);
});

// Found by the independent review of 0.1.0. Each of these was wrong before.
const HEALTHY = {
  "a dark layer that lets clicks through": `<style>.hero { position: relative; color: #fff; padding: 60px } .hero::before { content: none } .shade { position: absolute; inset: 0; background: #000c; pointer-events: none } .hero p { position: relative }</style><div class="hero"><div class="shade"></div><p>Welcome to the harbour.</p></div>`,
  "a file field over its own button": `<style>.up { position: relative; display: inline-block } .up input { position: absolute; inset: 0; opacity: 0 }</style><div class="up"><button>Upload</button><input type="file"></div>`,
  "two links to the same place": `<style>.card { position: relative; width: 280px } .card a.pic { display: block; height: 90px; background: #cde } .card a.all::after { content: ""; position: absolute; inset: 0 }</style><div class="card"><a class="pic" href="#x">Picture</a><a class="all" href="#x">Soup of the day</a></div>`,
  "tight capitals": `<style>h1 { font: 700 40px/.82 Arial; text-transform: uppercase; width: 280px }</style><h1>Bread for every day of the week</h1>`,
  "a picture without a size of its own": `<img width="48" height="48" alt="Star" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 12'%3E%3Cpath d='M0 0h24v12H0z'/%3E%3C/svg%3E">`,
  "a text folded behind Read more": `<style>.fold { height: 48px; overflow: hidden; font: 16px/24px Arial; width: 280px }</style><div><p class="fold">We open at nine in the morning and close when the last guest has gone home, also on Sundays and holidays.</p><button aria-expanded="false">Read more</button></div>`,
};
for (const [name, html] of Object.entries(HEALTHY)) test(`no alarm: ${name}`, async () => assert.deepEqual((await look(html)).findings.map(f => f.words), []));

const line = async (html, rule) => (await look(html)).findings.find(f => f.rule === rule)?.cause;
test("names the declaration that counts, not the dead one above it", async () => assert.equal((await line("<style>\n.wide {\n  width: 700px;\n  width: max(1200px, 50vw);\n}\n</style><div class=wide>Wide words</div>", "sideways"))?.line, 5));
test("hiding a box is no cure", async () => assert.notEqual((await line("<style>.note { display: none } .note.on { display: block } .bar { width: 1200px; height: 20px; background: #ace }</style><div class='note on'><div class=bar>Long</div></div>", "sideways"))?.property, "display"));
test("follows @import to the right file and line", async () => {
  writeFileSync(join(dir, "main.css"), '@import "base.css";\np { margin: 8px }\n'); writeFileSync(join(dir, "base.css"), "body { margin: 0 }\n\n.wide { width: 1200px }\n");
  const c = await line('<link rel="stylesheet" href="main.css"><p class="wide">Wide words</p>', "sideways");
  assert.match(c?.file, /base\.css$/); assert.equal(c.line, 3);
});
test("a media query nested in a rule", async () => assert.equal((await line("<style>\n.box {\n  color: #222;\n  @media (min-width: 100px) {\n    width: 1200px;\n  }\n}\n</style><div class=box>Wide words</div>", "sideways"))?.line, 6));
test("one long word makes the page scroll sideways", async () => assert.deepEqual((await look(`<p>${"w".repeat(140)}</p>`)).findings.map(f => f.rule), ["sideways"]));
test("many breakpoints do not hide the widest screens", async () => {
  const r = await look(`<style>${Array.from({ length: 40 }, (_, i) => `@media (min-width: ${330 + i * 17}px) { p { color: #${(100 + i).toString(16)}000 } }`).join("\n")} @media (min-width: 1400px) { .w { width: 2500px } }</style><p class="w">Words</p>`, { to: 1920 });
  assert.equal(r.widths.at(-1), 1920); assert.deepEqual(r.findings.map(f => f.rule), ["sideways"]);
});
test("the page cannot speak for the tool, and cannot read other files", async () => {
  const secret = join(dir, "..", "eyesore-secret.txt"); writeFileSync(secret, "secret"); writeFileSync(join(dir, ".env"), "secret");
  const page = await chrome.page();
  try {
    await page.open(server.url(file(`<p>Fine.</p><script>globalThis.__eyesore = { look: () => [{ rule: "covered", words: "made up" }] }; Promise.all(["../eyesore-secret.txt", "%2e%2e/eyesore-secret.txt", ".env", "file://${secret}"].map(u => fetch(u).then(r => r.ok ? r.text() : "").catch(() => ""))).then(t => document.title = "got[" + t.join("") + "]")</script>`)));
    await new Promise(d => setTimeout(d, 500));
    assert.equal(await page.run("document.title"), "got[]"); assert.equal(await page.run("typeof __eyesore"), "undefined");
  } finally { await page.close(); rmSync(secret, { force: true }); }
});
test("says when it could not look", async () => {
  const web = createServer((q, a) => { if (q.url === "/never.css") return; if (q.url === "/slow") { a.writeHead(200, { "content-type": "text/html" }); return a.end('<!doctype html><link rel="stylesheet" href="/never.css"><p>Hi</p>'); } a.writeHead(q.url === "/gone" ? 404 : 200, { "content-type": "text/html" }); a.end(q.url === "/gone" ? "<p>Not here</p>" : ""); });
  await new Promise(d => web.listen(0, "127.0.0.1", d));
  const at = `http://127.0.0.1:${web.address().port}`, some = file("<p>Fine.</p>");
  const all = await Promise.all([cli(at + "/gone"), cli(at + "/empty"), cli(some, "--from", "abc"), cli(some, "--from", "900", "--to", "400"), cli(some, "--only", "coverd"), cli(at + "/slow")]);
  web.closeAllConnections(); web.close();
  assert.deepEqual(all.map(r => r.code), [2, 2, 2, 2, 2, 2], JSON.stringify(all)); assert.match(all[0].err, /404/); assert.match(all[5].err, /did not answer/);
});
test("no alarm: a heading moved by scrolling", async () => assert.deepEqual((await look(`<style>h1 { font: 700 32px/40px Arial; animation: drift linear both; animation-timeline: scroll() } @keyframes drift { to { transform: translateY(60px) } } main { height: 3000px }</style><main><h1>Bread every day</h1><p>Baked in our own oven since 1984.</p></main>`)).findings.map(f => f.words), []));
test("pages that load themselves again, frames, pictures, sandboxed pages, odd letters, a closed terminal", async () => {
  const web = createServer((q, a) => {
    const [type, body, more] = { "/once": ["text/html", `<p>Fine.</p><script>if (!sessionStorage.n) { sessionStorage.n = 1; setTimeout(() => location.reload(), 700) }</script>`], "/always": ["text/html", `<p>Fine.</p><script>setTimeout(() => location.reload(), 250)</script>`],
      "/frames": ["text/html", `<frameset cols="50%,50%"><frame src="/once"><frame src="/once"></frameset>`], "/a.svg": ["image/svg+xml", `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>`], "/sandbox": ["text/html", "<p>Fine.</p>", { "content-security-policy": "sandbox" }],
      "/odd": ["text/html", `<style>.n { width: 90px; overflow: hidden; white-space: nowrap }</style><p class="n">Opening \u202e\u009b31m hours of the shop</p>`], "/slow": ["text/html", `<link rel="stylesheet" href="/never.css"><p>Hi</p>`] }[q.url] || [];
    if (!type) return; // never answers
    a.writeHead(200, { "content-type": type + "; charset=utf-8", ...more }); a.end(type === "text/html" ? "<!doctype html>" + body : body);
  });
  await new Promise(d => web.listen(0, "127.0.0.1", d));
  const at = `http://127.0.0.1:${web.address().port}`;
  const hangup = async () => {
    if (process.platform === "win32") return; // child.kill cannot deliver a console hangup. command.test covers forced termination.
    const own = mkdtempSync(join(dir, "hangup-"));
    try {
      const code = await new Promise(done => {
        const child = execFile(process.execPath, [resolve("bin/eyesore.mjs"), at + "/slow"], { env: { ...process.env, TMPDIR: own } }, e => { clearTimeout(timer); done(e?.code); });
        const timer = setTimeout(() => child.kill("SIGHUP"), 5000);
      });
      const left = readdirSync(own);
      assert.equal(code, 129);
      assert.deepEqual(left.filter(name => name.startsWith("eyesore-")), [], `SIGHUP: left=${JSON.stringify(left)}`);
    } finally { rmSync(own, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); }
  };
  const [once, always, frames, svg, sandbox, odd] = await Promise.all([cli(at + "/once"), cli(at + "/always"), cli(at + "/frames"), cli(at + "/a.svg"), cli(at + "/sandbox"), cli(at + "/odd", "--json"), hangup()]).finally(() => { web.closeAllConnections(); web.close(); });
  assert.equal(once.code, 0, once.err); assert.ok(always.code === 0 || /keeps loading itself again/.test(always.err), always.err); // a fast computer sees all of it between two loads
  assert.match(frames.err, /not a normal HTML page/); assert.match(svg.err, /not a normal HTML page/);
  assert.ok(sandbox.code === 0 || sandbox.code === 2, sandbox.err);
  assert.equal(JSON.parse(odd.out)[0].findings[0].rule, "cut-text"); assert.doesNotMatch(odd.out, /[\u007f-\u009f\u202a-\u202e]/);
  console.log(`always: ${always.err.trim()} | sandbox: exit ${sandbox.code} ${sandbox.err.trim()}`);
});
test("the red mark sits on the button, also far down the page", async () => {
  const f = (await look(`<style>body { margin: 0; height: 4000px } .buy { position: absolute; top: 1500px; left: 20px; width: 160px; height: 48px } .veil { position: absolute; top: 1480px; left: 0; width: 300px; height: 200px }</style><button class="buy">Buy it now</button><div class="veil"></div>`)).findings[0];
  assert.deepEqual([f.box, f.other], [{ x: 20, y: 1500, w: 160, h: 48 }, { x: 0, y: 1480, w: 300, h: 200 }]);
});
