// node test/measure.mjs <folder> [expected.json]  - runs eyesore over a folder of pages and compares it with what a person wrote down
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { findChrome, launch } from "../src/chrome.mjs";
import { serve } from "../src/files.mjs";
import { sweep } from "../src/sweep.mjs";

const [dir, list, lanes = "3"] = process.argv.slice(2);
const expected = list && existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) : null;
const server = await serve(resolve(dir)), files = readdirSync(dir).filter(f => f.endsWith(".html")).sort(), out = [];
const norm = s => (s || "").replace(/\s+/g, "").toLowerCase();
await Promise.all(Array.from({ length: +lanes }, async (_, lane) => {
  const chrome = await launch(findChrome());
  for (let i = lane; i < files.length; i += +lanes) {
    const page = await chrome.page();
    try {
      const r = await sweep(page, server.url(resolve(join(dir, files[i]))), { from: 320, to: 1440 });
      const want = expected?.find(e => e.file === files[i] && e.shows !== false);
      let hit = null;
      if (want) for (const f of r.findings) {
        const near = await page.run(`${JSON.stringify([f, ...(f.also || [])].map(x => x.selector))}.some(s => { try { const a = document.querySelector(s), b = document.querySelector(${JSON.stringify(want.selector)}); return !!a && !!b && (a.contains(b) || b.contains(a) || a.parentElement === b.parentElement); } catch { return false } })`);
        if (near && (!hit || f.rule === want.kind)) hit = f;
      }
      out.push({ file: files[i], r, want, hit, cause: hit?.cause && want && norm(hit.cause.property) === norm(want.cause.property) && norm(hit.cause.selector) === norm(want.cause.selector) });
    } catch (e) { out.push({ file: files[i], error: e.message }); }
    await page.close();
  }
  await chrome.close();
}));
server.close();
out.sort((a, b) => a.file < b.file ? -1 : 1);
for (const o of out) {
  if (o.error) { console.log(`ERROR ${o.file} ${o.error}`); continue; }
  const extra = o.r.findings.filter(f => f !== o.hit);
  console.log(o.want ? `${o.hit ? "found " : "MISSED"} ${o.cause ? "cause" : o.hit ? "CAUSE?" : "     "} ${o.file} [${o.want.kind}] ${o.r.seconds}s` : `${extra.length ? "ALARM " : "clean "} ${o.file} ${o.r.seconds}s`);
  if (o.want && !(o.hit && o.cause)) console.log(`     expected ${o.want.selector} ${o.want.from}-${o.want.to}  { ${o.want.cause.property}: ${o.want.cause.value} } in ${o.want.cause.selector}`);
  if (o.hit && !(o.cause && o.hit.rule === o.want.kind)) console.log(`     said     ${o.hit.rule} ${o.hit.from}-${o.hit.to} ${o.hit.words}  <- ${o.hit.cause ? `${o.hit.cause.selector} { ${o.hit.cause.css} }` : "no cause"}`);
  for (const f of extra.slice(0, 4)) console.log(`     extra    ${f.rule} ${f.from}-${f.to} ${f.words}  <- ${f.cause ? `${f.cause.selector} { ${f.cause.css} }` : "no cause"}`);
}
const n = f => out.filter(f).length;
const rule = o => o.hit?.cause && o.want && norm(o.hit.cause.selector) === norm(o.want.cause.selector);
console.log(expected ? `${n(o => o.hit)} of ${n(o => o.want)} found, ${n(o => o.cause)} with the exact CSS line, ${n(o => !o.cause && rule(o))} more with another line of the same rule, ${n(o => o.r && o.r.findings.some(f => f !== o.hit))} pages with something extra` : `${n(o => o.r && !o.r.findings.length)} of ${out.length} healthy pages without an alarm`);
