// Shows a local HTML file to the browser through a small server on this computer. A page opened this way cannot read the rest of the disk.
import { createServer } from "node:http";
import { existsSync, realpathSync, statSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".vtt": "text/vtt" };
// What the browser itself loads to show a page. A script that asks for a file to read it ("empty") gets only pages and style sheets, which our own look.js reads too.
const SHOWN = /^(script|style|image|font|audio|video|track|manifest|worker|sharedworker|serviceworker)$/;
const hidden = path => path.split(/[\\/]/).some((p, i, all) => p.startsWith(".") && !(p === ".pnpm" && all[i - 1] === "node_modules")); // also says yes to ".."

const up = folder => folder === dirname(folder) ? [] : [folder, ...up(dirname(folder))]; // the folder and all above it, without the root of the disk
const id = folder => { const s = statSync(folder, { bigint: true }); return `${s.dev}:${s.ino}`; }; // the same folder can have several names

// The file and the folder that its page may load from. This is never the home folder or one above it: the page could read what lies there.
export function place(given, here = process.cwd()) {
  const file = join(realpathSync.native(dirname(given)), basename(given)), never = new Set();
  for (const home of [homedir, () => userInfo().homedir]) try { for (const d of up(realpathSync.native(home()))) never.add(id(d)); } catch { } // no home, nothing to protect
  const all = up(dirname(file)), stop = all.findIndex(d => never.has(id(d))), may = stop < 0 ? all : all.slice(0, stop);
  if (!may.length) throw new Error(`${given} lies directly in your home folder or above it, and a page must not be able to read what is there. Move it into a folder of its own, or start your own server and give its address`);
  const folder = may.find(d => existsSync(join(d, ".git"))) || may.findLast(d => existsSync(join(d, "package.json"))) || may.find(d => id(d) === id(here)) || may[0];
  if (!/\.html?$/i.test(file)) throw new Error(`${given} is not an HTML file`);
  if (hidden(relative(folder, realpathSync.native(file)))) throw new Error(`${given} lies in a hidden folder (its name begins with a dot) or outside ${folder}, and such files are not shown. Move it, or start your own server and give its address`);
  return { file, folder };
}

export async function serve(folder) {
  const root = await realpath(folder);
  let host;
  const server = createServer(async (ask, answer) => {
    try {
      const path = decodeURIComponent(new URL(ask.url, "http://localhost").pathname);
      if (ask.headers.host !== host || !/^(GET|HEAD)$/.test(ask.method) || path.includes("\0") || hidden(path)) throw 0; // .env, .git and the like are never handed out
      let file = await realpath(join(root, path));
      if ((await stat(file)).isDirectory()) file = await realpath(join(file, "index.html"));
      const inside = relative(root, file); // after following links, so a link cannot lead out either
      if (inside.startsWith("..") || isAbsolute(inside) || hidden(inside)) throw 0;
      const type = TYPES[extname(file).toLowerCase()], use = ask.headers["sec-fetch-dest"];
      if (!type || !(/^text\/(html|css)/.test(type) || SHOWN.test(use) || (/^image/.test(type) && /^(object|embed)$/.test(use)))) throw 0;
      const body = await readFile(file);
      answer.writeHead(200, { "content-type": type, "cache-control": "no-store", "cross-origin-resource-policy": "same-origin" }); answer.end(body);
    } catch { answer.writeHead(404); answer.end(); }
  });
  await new Promise((done, fail) => server.on("error", fail).listen(0, "127.0.0.1", done)).catch(e => { throw e.code === "EPERM" || e.code === "EACCES" ? new Error("this place does not allow the small server on 127.0.0.1 that shows a file to the browser. In the sandbox of a coding agent: run this command outside of it, after asking") : e; });
  host = `127.0.0.1:${server.address().port}`;
  const origin = `http://${host}`;
  return { origin, url: file => origin + "/" + relative(folder, file).split(sep).map(encodeURIComponent).join("/"), path: url => { try { return url.startsWith(origin + "/") ? join(folder, decodeURIComponent(new URL(url).pathname)) : null; } catch { return null; } },
    close: () => { server.closeAllConnections?.(); server.close(); } };
}
