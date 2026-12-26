// Runs inside the page. Finds what looks broken, says it in words, and finds the CSS line behind it by experiment.
(() => {
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
  const CONTROLS = "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[onclick]";
  const things = [], ids = new WeakMap();
  let styles = new Map();

  const id = el => { if (!el) return null; if (!ids.has(el)) { ids.set(el, things.length); things.push(el); } return ids.get(el); };
  const css = el => { let s = styles.get(el); if (!s) styles.set(el, s = getComputedStyle(el)); return s; };
  const vw = () => document.documentElement.clientWidth, page = () => document.scrollingElement || document.documentElement;
  const hard = v => v === "hidden" || v === "clip";
  const px = v => parseFloat(v) || 0;
  const zoom = el => el.currentCSSZoom ?? 1; // boxes are measured with it, font-size and borders are not

  // A form field called "children" or "matches" hides that member of its form: always ask the prototype.
  const member = (C, name) => { const { get, value } = Object.getOwnPropertyDescriptor(C.prototype, name); return get ? el => get.call(el) : (el, ...given) => value.apply(el, given); };
  const above = member(Node, "parentElement"), nodes = member(Node, "childNodes"), holds = member(Node, "contains"), kids = member(Element, "children"), R = member(Element, "getBoundingClientRect"),
    is = member(Element, "matches"), within = member(Element, "closest"), attr = member(Element, "getAttribute"), shadow = member(Element, "shadowRoot"), formStyle = member(HTMLElement, "style");
  const style = el => el instanceof HTMLFormElement ? formStyle(el) : el.style;
  const up = el => { // the parent as it is drawn: out of a slot into the component around it
    const p = el.assignedSlot || above(el);
    return p || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  };

  // ---- what can be seen -------------------------------------------------------------------------------------------
  const outside = r => r.top >= innerHeight - 1 || r.bottom <= 1;
  function waits(el, r) { // in a fixed bar that stands above or below the screen until it is called: scrolling does not bring it
    if (!outside(r)) return false;
    let p = el;
    while (p.offsetParent) p = p.offsetParent;
    if (css(p).position !== "fixed" || !outside(R(p))) return false;
    while ((p = up(p))) if (carries(css(p))) return false;
    return true;
  }
  const carries = s => s.transform !== "none" || s.filter !== "none" || s.perspective !== "none" || /paint|layout|strict|content/.test(s.contain); // fixed boxes inside move with it
  function visible(el) {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true })) return false;
    const r = R(el), x = r.left + scrollX, room = locked() ? 0 : page().scrollWidth - vw(), rtl = rightToLeft();
    if (r.width < 2 || r.height < 2 || waits(el, r)) return false;
    if ((x >= vw() + (rtl ? 0 : room) || x + r.width <= (rtl ? -room : 0)) && !clips(el).some(c => /auto|scroll/.test(c.x))) return false; // beside the page, where nobody can go
    for (let p = el, n = 0; p && n < 5; p = up(p), n++) {
      const s = css(p);
      if (/inset\((50|100)%/.test(s.clipPath) || /^rect\((0px|1px)/.test(s.clip)) return false;
    }
    return true;
  }

  function clips(el, self) { // the boxes that cut this element off
    const out = [];
    let pos = self ? null : css(el).position;
    for (let p = self ? el : up(el); p && p !== document.body && p !== document.documentElement; p = up(p)) {
      const s = css(p);
      const keeps = carries(s);
      if (pos === "fixed" && !keeps) continue;
      if (pos === "absolute" && s.position === "static" && !keeps) continue;
      if ((s.overflowX !== "visible" || s.overflowY !== "visible") && s.display !== "inline") {
        const r = R(p), z = zoom(p);
        out.push({ el: p, x: s.overflowX, y: s.overflowY, l: r.left + px(s.borderLeftWidth) * z, r: r.right - px(s.borderRightWidth) * z,
          t: r.top + px(s.borderTopWidth) * z, b: r.bottom - px(s.borderBottomWidth) * z });
      }
      pos = s.position;
    }
    return out;
  }

  const framing = el => { while (/^(inline|contents)$/.test(css(el).display) && up(el)) el = up(el); return R(el); };
  function lines(el) { // one box per line of the element's own text
    const out = [], range = document.createRange(), moved = /^-?[1-9]\d\d/.test(css(el).textIndent) && framing(el); // text-indent: -9999px or 100%: the words are for screen readers, the eye sees a picture
    for (const n of nodes(el)) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 0.5 && r.height > 0.5 && !(moved && (r.right <= moved.left + 1 || r.left >= moved.right - 1))) out.push({ l: r.left, r: r.right, t: r.top, b: r.bottom });
    }
    return out;
  }
  const own = el => [...nodes(el)].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
  const quiet = el => within(el, "[aria-hidden=true],[inert]");
  function faint(el) { let o = rgba(css(el).color)[3]; for (let p = el; p; p = up(p)) o *= +css(p).opacity; return o < 0.4; }

  // ---- colours ----------------------------------------------------------------------------------------------------
  const paper = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true }), colours = new Map();
  function rgba(c) {
    if (!colours.has(c)) {
      paper.clearRect(0, 0, 1, 1); paper.fillStyle = "#000"; paper.fillStyle = c; paper.fillRect(0, 0, 1, 1);
      const d = paper.getImageData(0, 0, 1, 1).data;
      colours.set(c, [d[0], d[1], d[2], d[3] / 255]);
    }
    return colours.get(c);
  }
  const over = (a, b) => { const o = a[3] + b[3] * (1 - a[3]); return o ? [0, 1, 2].map(i => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / o).concat(o) : [0, 0, 0, 0]; };
  const light = c => { const [r, g, b] = c.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const picture = el => /^(IMG|VIDEO|CANVAS|IFRAME|OBJECT|EMBED|svg)$/.test(el.tagName) || within(el, "svg") || css(el).backgroundImage !== "none";
  function drawn(el) { // a ::before or ::after that is laid over or under the content
    return ["::before", "::after"].some(p => { const s = getComputedStyle(el, p); return s.content !== "none" && s.content !== "normal" && /absolute|fixed/.test(s.position); });
  }
  function framed(el) { // does the eye see a box here?
    const s = css(el);
    if (rgba(s.backgroundColor)[3] > 0.05 || s.backgroundImage !== "none" || s.boxShadow !== "none") return true;
    return ["Top", "Right", "Bottom", "Left"].filter(k => px(s[`border${k}Width`]) > 0 && rgba(s[`border${k}Color`])[3] > 0.05).length > 2;
  }

  // ---- names ------------------------------------------------------------------------------------------------------
  const short = (s, n = 44) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
  const label = el => short(attr(el, "aria-label") || (el.tagName === "SELECT" ? "" : el.innerText) || ["placeholder", "alt", "title", "name"].map(a => attr(el, a)).find(Boolean));
  function kind(el) {
    const t = el.tagName, role = attr(el, "role");
    if (t === "BUTTON" || role === "button" || (t === "INPUT" && /^(submit|button|reset)$/.test(el.type))) return "button";
    if (t === "A" || role === "link") return "link";
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t)) return "field";
    if (/^H[1-6]$/.test(t)) return "heading";
    return { IMG: "picture", svg: "picture", VIDEO: "video", TABLE: "table", NAV: "menu", HEADER: "header", FOOTER: "footer", PRE: "code block", P: "text", LABEL: "label", UL: "list", LI: "item", SECTION: "section" }[t] || "box";
  }
  const good = c => /^[\p{L}\p{N}_-]{1,24}$/u.test(c) && !/^(css|sc|jsx|svelte|data-v|_)|\d{4,}/.test(c); // short and plain: the page is not trusted, and an agent reads this
  function selector(el) {
    const one = e => (/^[\w-]{1,30}$/.test(e.localName) ? e.localName : "*") + [...e.classList].filter(good).slice(0, 2).map(c => "." + CSS.escape(c)).join("");
    const only = s => document.querySelectorAll(s).length === 1;
    let path = "";
    for (let e = el, n = 0; e && e !== document.documentElement && n < 7; e = above(e), n++) {
      const name = attr(e, "id");
      if (name && /^[\p{L}\p{N}_-]{1,40}$/u.test(name) && !/\d{4,}/.test(name) && only("#" + CSS.escape(name))) return "#" + CSS.escape(name) + (path && " > " + path);
      let s = one(e);
      const kin = above(e) ? [...kids(above(e))] : [];
      if (kin.filter(x => is(x, s)).length > 1) s += `:nth-child(${kin.indexOf(e) + 1})`;
      path = path ? s + " > " + path : s;
      if (only(path)) return path;
    }
    return path;
  }
  const say = el => { const l = label(el), k = kind(el); return l && (k !== "box" && k !== "section" && k !== "list" || l.length < 30) ? `the ${k} "${l}"` : `the ${k} ${selector(el)}`; };
  const Say = el => { const s = say(el); return s[0].toUpperCase() + s.slice(1); };

  // ---- the checks: each one looks at one element and answers null or {words, other, rect} --------------------------
  function covered(el) {
    if (!visible(el) || el.disabled || css(el).pointerEvents === "none" || quiet(el)) return null;
    const r = R(el), moved = []; // scrollIntoView also moves boxes that a person cannot scroll: put them back
    for (let p = up(el); p; p = up(p)) if (p.scrollWidth > p.clientWidth || p.scrollHeight > p.clientHeight) moved.push([p, p.scrollLeft, p.scrollTop]);
    if (r.top < 8 || r.bottom > innerHeight - 8) el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    let res = coveredHere(el);
    for (const y of [0.12, 0.3, 0.7, 0.88]) {
      if (!res) break; // scrolling frees it
      const q = R(el);
      scrollBy({ top: q.top + q.height / 2 - innerHeight * y, behavior: "instant" });
      const now = coveredHere(el);
      res = now && { ...res, meant: res.meant || now.meant }; // once the banner is gone, it is free here
    }
    const sticks = e => { for (; e; e = up(e)) if (css(e).position === "sticky") return e; };
    const card = res && (sticks(el) || sticks(res.other));
    if (card) { // cards that slide over each other: walk through the whole stack
      const stack = R(above(card));
      for (let y = stack.top + scrollY - innerHeight; res && y < stack.bottom + scrollY; y += innerHeight / 6) {
        scrollTo({ top: y, behavior: "instant" });
        const q = R(el);
        if (q.top >= 0 && q.bottom <= innerHeight && !coveredHere(el)) res = null;
      }
    }
    for (const [p, left, top] of moved) p.scrollTo({ left, top, behavior: "instant" });
    return res && { ...res, rect: R(el) }; // where it is now, after all that scrolling
  }
  const FOR_NOW = "[role=menu],[role=listbox],[role=tooltip],[popover],details[open]," + ["cookie", "consent", "onetrust", "gdpr"].map(n => `[id*=${n} i],[class*=${n} i]`).join(); // open for a moment, and gone after the next click
  const CLOSES = /^[×✕✖⨯]$|\b(close|dismiss|hide|minimi[sz]e|collapse|accept|agree|allow|reject|decline|got it|ok|okay|later|not now|no,? thanks)\b|schlie(ß|ss)|akzept|ablehn|fermer|accepter|refuser|cerrar|aceptar|rechazar|chiudi|accetta|rifiuta|aceitar|rejeitar|recusar|sluiten|weiger|godkänn|avvisa|kabul|reddet|принять|отклонить|закрыть|同意|拒|接受|关闭|閉じる|동의|거부|닫기|بستن|قبول|پذیرش|رد کردن|موافق|أوافق|السماح|رفض|إغلاق/i;
  function goesAway(cover, hit, el) { // a menu, a hint, a banner with its own way out: it lies there on purpose
    const open = within(hit, FOR_NOW);
    if (open && !holds(open, el)) return true;
    let bar = cover;
    while (bar && !/fixed|sticky/.test(css(bar).position)) bar = up(bar);
    return !!bar && !holds(bar, el) && [...bar.querySelectorAll("button,a,[role=button],input[type=button],input[type=submit]")].some(b => CLOSES.test(label(b) || attr(b, "value") || "") && visible(b));
  }
  function coveredHere(el) {
    const r = [...el.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!r) return null;
    const box = { l: Math.max(r.left, 0), r: Math.min(r.right, vw()), t: Math.max(r.top, 0), b: Math.min(r.bottom, innerHeight) };
    for (const c of clips(el)) { box.l = Math.max(box.l, c.l); box.r = Math.min(box.r, c.r); box.t = Math.max(box.t, c.t); box.b = Math.min(box.b, c.b); }
    if (box.r - box.l < 8 || box.b - box.t < 8) return null;
    const hits = new Map();
    let free = 0;
    for (const [x, y] of [[.5, .5], [.2, .3], [.8, .3], [.2, .7], [.8, .7]]) {
      const hit = document.elementFromPoint(box.l + (box.r - box.l) * x, box.t + (box.b - box.t) * y);
      const lab = hit && within(hit, "label");
      if (!hit || hit === el || holds(el, hit) || (holds(hit, el) && !drawn(hit)) || (lab && (lab.control === el || holds(lab, el)))) free++;
      else hits.set(hit, (hits.get(hit) || 0) + 1);
    }
    if (free > 1) return null;
    const hit = [...hits].sort((a, b) => b[1] - a[1])[0][0];
    let cover = hit;
    for (let p = hit; p && !holds(p, el); p = above(p)) if (css(p).position !== "static" && R(p).width > 2 && R(p).height > 2) cover = p; // an empty wrapper around a fixed box covers nothing
    if (within(cover, "dialog,[aria-modal=true],[role=dialog],[role=alertdialog]")) return null;
    if (is(el, "a[href]") && within(hit, "a[href]")?.href === el.href) return null; // two links to the same place
    const c = R(cover), whole = c.width >= vw() * 0.9 && c.height >= innerHeight * 0.9;
    const seen = !holds(cover, el) && visible(cover) && (framed(cover) || picture(cover) || cover.innerText?.trim());
    if (!seen && within(hit, "input,select,label")) return null; // an invisible file field over its own button
    if (whole && seen) return null; // the backdrop of something that is open on purpose
    return { other: cover, rect: r, meant: goesAway(cover, hit, el), words: `${Say(el)} cannot be clicked: ${seen ? say(cover) + " lies on top of it" : "an invisible layer (" + selector(cover) + ") lies over it and catches the click"}.` };
  }

  function slides(el, c) { // a carousel, a marquee: cut at the edge on purpose
    if (c.el.scrollLeft || c.el.scrollTop) return true; // only a script can have moved it
    for (let p = el; p && p !== c.el; p = up(p)) {
      if (p.getAnimations().length || css(p).transform !== "none") return true;
      for (const q of above(p) ? kids(above(p)) : []) {
        const r = R(q);
        if (q !== p && r.width > 8 && r.height > 8 && (r.left >= c.r - 1 || r.right <= c.l + 1)) return true;
      }
    }
    return false;
  }
  const melts = s => /gradient/.test(s.backgroundImage + s.maskImage);
  function fades(el) {
    if (css(el).maskImage !== "none") return true;
    if (["::before", "::after"].some(p => { const s = getComputedStyle(el, p); return s.content !== "none" && melts(s); })) return true;
    return [...kids(el)].some(k => /absolute|sticky/.test(css(k).position) && melts(css(k)));
  }
  function cutText(el) {
    if (!visible(el) || quiet(el)) return null;
    const ls = lines(el);
    if (!ls.length) return null;
    let sx = false, sy = false;
    for (const c of clips(el, true)) {
      const s = css(c.el);
      let deep = 0;
      for (let p = el; p !== c.el; p = up(p)) deep++;
      if (deep > 3 || (deep && c.el.querySelectorAll("*").length > 24)) return null; // a picture made of elements, cropped on purpose
      sx ||= /auto|scroll/.test(c.x); sy ||= /auto|scroll/.test(c.y);
      if (deep < 3 && (above(c.el)?.querySelector(":scope > [aria-expanded=false], :scope > * > [aria-expanded=false]") || (attr(c.el, "id") && document.querySelector(`[aria-controls="${CSS.escape(attr(c.el, "id"))}"][aria-expanded=false]`)))) return null; // "Read more"
      if (s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none" || s.clipPath !== "none") return null;
      const seen = ls.filter(l => l.r > c.l + 2 && l.l < c.r - 2 && l.b > c.t + 2 && l.t < c.b - 2);
      if (!seen.length || c.b - c.t < 6 || c.r - c.l < 6) return null; // parked out of sight: a closed panel, another slide
      if (hard(c.x) && !sx) {
        const right = Math.max(...seen.map(l => l.r - c.r)), left = Math.max(...seen.map(l => c.l - l.l));
        if (Math.max(right, left) > 4 && !slides(el, c))
          return { other: c.el, rect: R(el), words: `The text "${short(own(el))}" is cut off on the ${right >= left ? "right" : "left"}: ${Math.round(Math.max(right, left))} px of it do not fit into ${c.el === el ? "its box" : say(c.el)}.` };
      }
      if (hard(c.y) && !sy && !fades(c.el)) {
        const lost = ls.filter(l => l.b - c.b > (l.b - l.t) * 0.45 || c.t - l.t > (l.b - l.t) * 0.45).length;
        if (lost && !slides(el, c))
          return { other: c.el, rect: R(el), words: `The text "${short(own(el))}" is cut off: ${lost === ls.length ? "its line does not fit" : `${lost} of its ${ls.length} lines do not fit`} into ${c.el === el ? "its box" : say(c.el)}.` };
      }
    }
    return null;
  }

  function textOut(el) {
    if (!visible(el) || quiet(el)) return null;
    const ls = lines(el);
    if (!ls.length) return null;
    for (let p = el, n = 0; p && p !== document.body && n < 6; p = up(p), n++) {
      const s = css(p), r = R(p);
      if (s.display !== "inline" && s.display !== "contents") {
        if (s.overflowX !== "visible" || s.overflowY !== "visible") return null;
        if (framed(p) && r.width > 8 && r.height > 6) {
          const right = Math.max(...ls.map(l => l.r)) - r.right, left = r.left - Math.min(...ls.map(l => l.l));
          const down = Math.max(...ls.map(l => l.b - (l.b - l.t) * 0.2)) - r.bottom, up = r.top - Math.min(...ls.map(l => l.t + (l.b - l.t) * 0.2)), by = Math.max(right, left, down, up);
          if (by <= 3) return null;
          return { other: p === el ? null : p, rect: R(el), words: `The text "${short(own(el))}" sticks out ${Math.round(by)} px ${by === down ? (Math.abs(up - down) < 4 ? "above and below" : "below") : by === up ? "above" : by === right ? "on the right of" : "on the left of"} ${p === el ? "its " + kind(el) : say(p)}.` };
        }
      }
      if (/absolute|fixed/.test(s.position) || s.transform !== "none" || [s.marginLeft, s.marginRight, s.marginTop, s.marginBottom].some(m => px(m) < 0)) return null;
    }
    return null;
  }

  const locked = () => hard(css(document.documentElement).overflowX) || hard(css(document.body).overflowX);
  const rightToLeft = () => css(document.documentElement).direction === "rtl" || css(document.body).direction === "rtl";
  function beyond(el) { const r = R(el), root = document.documentElement; return rightToLeft() ? -r.left - Math.max(0, -scrollX - 0) + (scrollX < 0 ? -scrollX : 0) : r.right + scrollX - root.clientWidth; }
  function widest() { // the outermost element that leaves the page
    let worst = null;
    for (const el of document.body.querySelectorAll("*")) {
      const r = R(el);
      if (r.width < 1 || r.height < 1) continue;
      const out = beyond(el);
      if (out < 2 || (worst && out <= worst.out)) continue;
      if (css(el).position === "fixed" || clips(el).length && clips(el).some(c => c.x !== "visible")) continue;
      let top = el;
      while (above(top) && above(top) !== document.body && beyond(above(top)) >= 2) top = above(top);
      worst = { el: top, out };
    }
    return worst;
  }
  function sideways() {
    const root = page();
    if (locked() || root.scrollWidth - root.clientWidth < 2) return null;
    let w = widest();
    if (!w) { // no box sticks out: one long word, then
      for (const el of document.body.querySelectorAll("*")) if (own(el) && visible(el)) for (const l of lines(el)) { const out = rightToLeft() ? -(l.l + scrollX) : l.r + scrollX - vw(); if (out > (w?.out ?? 1)) w = { el, out, text: true }; }
      if (!w) return null;
      return { el: w.el, rect: R(w.el), words: `The page scrolls sideways: the text "${short(own(w.el))}" sticks out ${Math.round(w.out)} px past the edge of the screen.` };
    }
    const r = R(w.el);
    return { el: w.el, rect: r, words: `The page scrolls sideways: ${say(w.el)} ${r.width > vw() ? `is ${Math.round(r.width)} px wide on a ${vw()} px screen` : `sticks out ${Math.round(w.out)} px past the edge of the screen`}.` };
  }

  function cutByScreen(el) {
    if (!visible(el) || quiet(el)) return null;
    const ls = lines(el), rtl = rightToLeft(), lock = locked();
    if (is(el, CONTROLS)) { const r = R(el); ls.push({ l: r.left, r: r.right, t: r.top, b: r.bottom }); }
    const at = scrollX, w = vw();
    let by = 0, side = "";
    for (const l of ls) {
      const left = -(l.l + at), right = l.r + at - w;
      if (left > 4 && l.r > 4 && (!rtl || lock) && left > by) { by = left; side = "left"; }
      if (right > 4 && l.l < w - 4 && (rtl || lock) && right > by) { by = right; side = "right"; }
    }
    const r = R(el), shown = rgba(css(el).backgroundColor)[3] > 0.1 || px(css(el).borderLeftWidth) > 0;
    if (!by && shown && ls.length) { // the text just fits, but its coloured box does not
      if ((!rtl || lock) && -(r.left + at) > 8 && r.right > 8 && Math.min(...ls.map(l => l.l)) + at < 4) { by = -(r.left + at); side = "left"; }
      if ((rtl || lock) && r.right + at - w > 8 && r.left < w - 8 && Math.max(...ls.map(l => l.r)) + at > w - 4) { by = r.right + at - w; side = "right"; }
    }
    if (!by || clips(el).some(c => c.x !== "visible")) return null;
    for (let p = el; p && p !== document.body; p = up(p)) if (p.getAnimations().length || (css(p).transform !== "none" && !lock)) return null;
    return { rect: R(el), words: `${Say(el)} is cut off by the ${side} edge of the screen: ${Math.round(by)} px of it cannot be reached.` };
  }

  function pile(el) { // the lines of one text on top of each other
    if (!visible(el) || quiet(el) || faint(el)) return null;
    const ls = lines(el).sort((a, b) => a.t - b.t);
    for (let i = 1; i < ls.length; i++) {
      const p = ls[i - 1], q = ls[i];
      if (q.t - p.t > 3 && q.t - p.t < px(css(el).fontSize) * zoom(el) * 0.7 && Math.min(p.r, q.r) - Math.max(p.l, q.l) > 8) return { rect: R(el), words: `The lines of "${short(own(el))}" lie on top of each other.` };
    }
    return null;
  }
  function textOnText(a, b) {
    if (!b) return pile(a);
    if ( !visible(a) || !visible(b) || quiet(a) || quiet(b) || faint(a) || faint(b)) return null;
    for (const p of lines(a)) for (const q of lines(b)) {
      const w = Math.min(p.r, q.r) - Math.max(p.l, q.l), h = Math.min(p.b, q.b) - Math.max(p.t, q.t);
      if (w < 4 || h < Math.min(p.b - p.t, q.b - q.t) * 0.42) continue;
      let x = Math.max(p.l, q.l) + w / 2, y = Math.max(p.t, q.t) + h / 2;
      if (y < 4 || y > innerHeight - 4) { const from = scrollY; scrollTo({ top: scrollY + y - innerHeight / 2, behavior: "instant" }); y -= scrollY - from; if (y < 0 || y > innerHeight) continue; }
      if ([a, b].some(e => clips(e, true).some(c => x < c.l || x > c.r || y < c.t || y > c.b))) continue;
      const stack = document.elementsFromPoint(x, y);
      const ia = stack.findIndex(e => holds(a, e)), ib = stack.findIndex(e => holds(b, e));
      if (ia < 0 || ib < 0) continue;
      const low = Math.max(ia, ib);
      if (stack.slice(0, low).some(e => !holds(e, stack[low]) && (rgba(css(e).backgroundColor)[3] > 0.85 || css(e).backdropFilter !== "none" || picture(e)))) continue; // hidden, or blurred by a bar of frosted glass
      return { other: b, rect: R(a), words: `Two texts lie on top of each other: "${short(own(a), 32)}" and "${short(own(b), 32)}".` };
    }
    return null;
  }

  function squeezed(el) {
    if (!visible(el) || !css(el).writingMode.startsWith("horizontal")) return null;
    const t = own(el), ls = lines(el), parts = css(el).display === "inline" ? [] : [...el.getClientRects()];
    let rows = new Set(ls.map(l => Math.round(l.t))).size;
    if (parts.length > 1 && ls.length) rows = Math.round(parts.reduce((n, p) => n + p.height, 0) / (px(css(el).lineHeight) * zoom(el) || (ls[0].b - ls[0].t) * 1.2)); // runs on in the next column
    if (rows < 4 || t.length < 14 || /[\u3040-\u9fff\uac00-\ud7af]/.test(t) || el.querySelectorAll("br").length >= rows - 2) return null;
    const wide = parts.length > 1 ? parts[0].width : Math.max(...ls.map(l => l.r)) - Math.min(...ls.map(l => l.l));
    const per = t.length / rows;
    if (per > (rows >= 6 && !within(el, "table") ? 6.6 : 4.5) || wide > px(css(el).fontSize) * zoom(el) * 5.5) return null;
    return { rect: R(el), words: `The text "${short(t)}" is squeezed into a column ${Math.round(wide)} px wide: ${rows} lines with about ${Math.max(1, Math.round(t.length / rows))} letters each.` };
  }

  function lonelyWrap(p) {
    if (own(p) || /grid/.test(css(p).display) || /^(P|TD|DD|SPAN)$/.test(p.tagName)) return null;
    const items = [...kids(p)].filter(visible), menu = within(p, "nav");
    if (items.length < 3 || items.length > 12 || within(p, "footer") || /crumb|tag|chip|filter|cloud|badge/i.test([attr(p, "class"), menu && attr(menu, "aria-label"), menu && attr(menu, "class")].join(" "))) return null;
    const touch = items.filter(i => is(i, "a,button,[role=tab]") || i.querySelectorAll("a,button,[role=tab]").length === 1);
    if (touch.length < items.length || items.some(i => (i.innerText || "").trim().length > 30)) return null;
    if (!within(p, "nav,header,[role=tablist],[role=toolbar],[role=group]") && !items.every(i => is(i, "button,a"))) return null;
    const rows = [];
    for (const i of items) { const r = R(i), y = r.top + r.height / 2, row = rows.find(o => Math.abs(o.y - y) < r.height * 0.6); row ? row.items.push(i) : rows.push({ y, items: [i] }); }
    const last = rows[rows.length - 1];
    if (rows.length !== 2 || last.items.length !== 1 || last.y < rows[0].y) return null; // three rows and more are a list, not a menu that lost an item
    const alone = last.items[0];
    if (within(p, FOR_NOW) || items.some(i => i.tagName !== alone.tagName || CLOSES.test(label(i)))) return null; // two buttons and a link below them, the answers of a dialog
    return { rect: R(alone), words: `${label(alone) ? `"${label(alone)}"` : Say(alone)} falls alone onto a new line; the other ${items.length - 1} of ${say(p).replace(/ ".*"/, "")} stay together above it.` };
  }

  function hardToRead(el) {
    if (!visible(el) || quiet(el) || within(el, "[disabled],[aria-disabled=true]")) return null;
    for (let p = el; p; p = up(p)) if (css(p).mixBlendMode !== "normal" || /invert|brightness|contrast/.test(css(p).filter)) return null; // the eye sees another colour
    const s = css(el), c = rgba(s.color), l = lines(el)[0];
    if (!l || c[3] < 0.1 || rgba(s.webkitTextFillColor)[3] < 0.1 || s.textShadow !== "none" || s.backgroundClip === "text" || own(el).length < 2) return null;
    let y = (l.t + l.b) / 2, x = l.l + Math.min(6, (l.r - l.l) / 2);
    if (y < 2 || y > innerHeight - 2) { const from = scrollY; scrollTo({ top: scrollY + y - innerHeight / 2, behavior: "instant" }); y -= scrollY - from; }
    const deep = root => [...root.elementsFromPoint(x, y)].filter(e => e.getRootNode() === root).flatMap(e => e.shadowRoot ? [...deep(e.shadowRoot), e] : [e]); // also what a component draws behind its text
    const stack = deep(document), i = stack.findIndex(e => holds(el, e));
    if (i < 0) return null;
    let back = [0, 0, 0, 0], fade = 1;
    for (const e of stack.slice(i)) {
      if (picture(e) || drawn(e)) return null;
      back = over(back, rgba(css(e).backgroundColor));
      if (back[3] > 0.98) break;
    }
    for (let p = el; p; p = up(p)) fade *= +css(p).opacity;
    if (back[3] < 0.98) { // what is left is the colour of the whole page, also where <body> is shorter than its content
      const root = document.documentElement, page = [root, document.body].find(e => rgba(css(e).backgroundColor)[3] > 0 || css(e).backgroundImage !== "none");
      if (page && css(page).backgroundImage !== "none") return null;
      if (page) back = over(back, rgba(css(page).backgroundColor));
      const dark = /dark/.test(css(root).colorScheme) && (!/light/.test(css(root).colorScheme) || matchMedia("(prefers-color-scheme: dark)").matches);
      back = over(back, dark ? [18, 18, 18, 1] : [255, 255, 255, 1]);
    }
    const ratio = contrast(over([c[0], c[1], c[2], c[3] * fade], back), back);
    if (ratio >= 2.1) return null;
    return { rect: R(el), words: `The text "${short(own(el))}" can hardly be read: its colour is almost the colour behind it (contrast ${ratio.toFixed(1)} to 1).` };
  }

  function pictureCheck(el) {
    if (!visible(el) || !el.complete || !attr(el, "src")) return null;
    const r = R(el), s = css(el);
    if (!el.naturalWidth) return r.width > 8 && r.height > 8 ? { rule: "no-picture", rect: r, words: `${Say(el)} did not load.` } : null;
    if (s.objectFit !== "fill" || el.naturalWidth < 4) return null;
    const src = el.currentSrc || el.src;
    if (/^data:image\/svg|\.svg([?#]|$)/i.test(src)) { // an SVG with a viewBox keeps its shape in any box
      let code = ""; try { if (/^data:/i.test(src)) code = /;base64,/i.test(src) ? atob(src.split(",")[1]) : decodeURIComponent(src.slice(src.indexOf(",") + 1)); } catch { }
      if (!/<svg[^>]*\swidth=/i.test(code) || (/viewBox/i.test(code) && !/preserveAspectRatio\s*=\s*.none/i.test(code))) return null;
    }
    const w = el.clientWidth - px(s.paddingLeft) - px(s.paddingRight), h = el.clientHeight - px(s.paddingTop) - px(s.paddingBottom);
    const by = w / h / (el.naturalWidth / el.naturalHeight);
    if (!w || !h || w < 16 || (by > 0.88 && by < 1.14)) return null;
    return { rect: r, words: `${Say(el)} is stretched: ${(by > 1 ? by : 1 / by).toFixed(1)} times too ${by > 1 ? "wide" : "tall"}.` };
  }

  function crooked(p) {
    const all = [...kids(p)].filter(visible);
    if (all.length < 3 || all.length > 24) return null;
    const first = all[0], same = all.filter(k => k.tagName === first.tagName && k.className === first.className && framed(k));
    if (same.length < 3 || same.length !== all.length) return null;
    const boxes = same.map(R);
    for (const [i, b] of boxes.entries()) {
      const row = boxes.filter(o => Math.abs(o.top - b.top) < 7 && Math.abs(o.height - b.height) < 1);
      const line = row.filter(o => o !== b && Math.abs(o.top - row.find(q => q !== b)?.top) < 0.6);
      const off = line.length ? Math.abs(line[0].top - b.top) : 0;
      if (line.length >= 2 && line.length === row.length - 1 && off >= 1.5) return { rect: b, other: same[i], words: `${Say(same[i])} sits ${Math.round(off)} px off the line of its neighbours.` };
    }
    return null;
  }

  function wrongWay(el) {
    if (!visible(el) || css(el).direction !== "ltr") return null;
    const t = own(el), letters = t.match(/\p{L}/gu) || [];
    if (letters.length < 12 || letters.filter(c => RTL.test(c)).length / letters.length < 0.7 || !/[.!?؟:،)]$/.test(t)) return null;
    return { rect: R(el), words: `The right-to-left text "${short(t)}" is set left to right: its last mark jumps to the wrong end.` };
  }

  const CHECK = { "covered": covered, "cut-text": cutText, "text-out": textOut, "sideways": sideways, "cut-by-screen": cutByScreen, "text-on-text": textOnText,
    "squeezed": squeezed, "lonely-wrap": lonelyWrap, "hard-to-read": hardToRead, "stretched": pictureCheck, "no-picture": pictureCheck, "crooked": crooked, "wrong-direction": wrongWay };

  // ---- looking at the whole page ----------------------------------------------------------------------------------
  function settle() { for (const a of document.getAnimations()) { if (a.timeline && !(a.timeline instanceof DocumentTimeline)) continue; try { a.finish(); } catch { a.pause(); } } }
  const solid = new CSSStyleSheet(); // layers that let clicks through are invisible to elementsFromPoint, but not to people
  solid.replaceSync("* { pointer-events: auto !important }");
  const layered = run => { document.adoptedStyleSheets = [...document.adoptedStyleSheets, solid]; try { return run(); } finally { document.adoptedStyleSheets = [...document.adoptedStyleSheets].filter(s => s !== solid); } };
  function look() {
    settle();
    styles = new Map();
    const from = [scrollX, scrollY], found = new Map();
    const add = (rule, el, res) => {
      if (!res) return;
      el = res.el || el; rule = res.rule || rule;
      const sign = [rule, el.tagName, attr(el, "class"), above(el) && attr(above(el), "class"), rule === "covered" ? id(res.other) : ""].join("|");
      if (found.has(sign)) { found.get(sign).more++; return; }
      const box = (e, { left: l, right: r, top: t, bottom: b }) => { // what lies further down in a scrolling box is marked at that box
        for (const c of clips(e)) if (r <= c.l || l >= c.r || b <= c.t || t >= c.b) ({ l, r, t, b } = c);
        return { x: l + scrollX, y: t + scrollY, w: r - l, h: b - t };
      };
      found.set(sign, { rule, el: id(el), other: id(res.other), words: res.words, selector: selector(el), meant: !!res.meant, box: box(el, res.rect), otherBox: res.other ? box(res.other, R(res.other)) : null, more: 0 });
    };
    const all = [...document.body.querySelectorAll("*")].filter(e => !within(e, "svg,script,style,noscript,template"));
    const talk = all.filter(e => own(e) && e.tagName !== "OPTION" && visible(e));
    add("sideways", null, sideways());
    for (const el of talk) {
      const cut = cutText(el), out = cut ? null : textOut(el);
      add("cut-text", el, cut); add("text-out", el, out);
      add("cut-by-screen", el, cutByScreen(el)); add("squeezed", el, squeezed(el)); add("text-on-text", el, pile(el)); add("wrong-direction", el, wrongWay(el));
    }
    for (const el of all) { if (kids(el).length > 2) { add("lonely-wrap", el, lonelyWrap(el)); add("crooked", el, crooked(el)); } if (el.tagName === "IMG") add("stretched", el, pictureCheck(el)); }
    const flat = talk.map(el => ({ el, ls: lines(el) })).filter(t => t.ls.length)
      .map(t => ({ el: t.el, l: Math.min(...t.ls.map(l => l.l)), r: Math.max(...t.ls.map(l => l.r)), t: Math.min(...t.ls.map(l => l.t)), b: Math.max(...t.ls.map(l => l.b)) })).sort((a, b) => a.t - b.t);
    for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length && flat[j].t < flat[i].b; j++)
      if (flat[j].l < flat[i].r - 3 && flat[j].r > flat[i].l + 3 && Math.min(flat[i].b, flat[j].b) - flat[j].t > 4) add("text-on-text", flat[i].el, textOnText(flat[i].el, flat[j].el));
    layered(() => { for (const el of talk) add("hard-to-read", el, hardToRead(el)); });
    for (const el of all) if (is(el, CONTROLS)) add("covered", el, covered(el));
    scrollTo({ left: from[0], top: from[1], behavior: "instant" });
    return [...found.values()];
  }

  const find = (n, sel) => { const el = things[n]; return el?.isConnected ? el : sel ? document.querySelector(sel) : null; };
  function again(f) { // is this one problem still there?
    settle();
    const el = find(f.el, f.selector), other = f.other == null ? null : things[f.other];
    if (!el) return null;
    const from = [scrollX, scrollY];
    let res = f.rule === "hard-to-read" ? layered(() => hardToRead(el)) : CHECK[f.rule](el, other);
    if (f.rule === "sideways" && res && res.el !== el && !holds(res.el, el) && !holds(el, res.el)) res = null;
    scrollTo({ left: from[0], top: from[1], behavior: "instant" });
    return res;
  }

  // ---- the CSS line behind it -------------------------------------------------------------------------------------
  const MATTERS = /^(width|min-width|max-width|height|min-height|max-height|white-space|text-wrap|overflow|overflow-x|overflow-y|position|top|right|bottom|left|inset.*|margin.*|padding.*|transform|translate|scale|rotate|z-index|flex|flex-.*|grid.*|gap|column-gap|row-gap|display|word-break|overflow-wrap|word-wrap|hyphens|line-height|font|font-size|letter-spacing|word-spacing|text-indent|color|background|background-color|opacity|object-fit|aspect-ratio|direction|text-align|pointer-events|float|columns|column-.*|align-.*|justify-.*|place-.*|inline-size|block-size|min-inline-size|max-inline-size|box-sizing|content|filter|mix-blend-mode|visibility|-webkit-text-fill-color)$/;
  const FIRST = { "covered": /z-index|margin|position|inset|top|bottom|left|right|pointer-events|height|transform/, "cut-text": /height|width|white-space/, "text-out": /width|height|white-space|flex|letter-spacing|word-break|overflow-wrap/,
    "sideways": /width|white-space|flex|grid|margin|left|right|transform|padding/, "text-on-text": /margin|position|top|bottom|line-height|height|transform|left|right|grid|inset/, "cut-by-screen": /left|right|margin|transform|width|inset|white-space|text-indent/,
    "squeezed": /width|flex|grid|word-break|padding|columns/, "lonely-wrap": /gap|padding|letter-spacing|font-size|width|margin|flex/, "hard-to-read": /color|opacity|background/, "stretched": /width|height|object-fit|aspect-ratio/, "crooked": /margin|top|transform|align|padding/, "wrong-direction": /direction/ };

  function parse(text) { // every style rule of the source, in order, with the line of each declaration
    const out = [], open = [];
    let part = "", line = 1, at = 1;
    const end = () => {
      const top = open[open.length - 1], i = part.indexOf(":");
      if (top?.decls && i > 0 && part.trim() && !part.trim().startsWith("@")) top.decls.push({ prop: part.slice(0, i).trim().toLowerCase(), value: part.slice(i + 1).trim(), line: at });
      part = "";
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === "/" && text[i + 1] === "*") { const j = text.indexOf("*/", i + 2), stop = j < 0 ? text.length : j + 2; line += text.slice(i, stop).split("\n").length - 1; i = stop - 1; continue; }
      if (c === '"' || c === "'") { let j = i + 1; while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1; part += text.slice(i, j + 1); i = j; continue; }
      if (c === "(") { let d = 0, j = i; do { if (text[j] === "(") d++; if (text[j] === ")") d--; if (text[j] === "\n") line++; j++; } while (d && j < text.length); part += text.slice(i, j); i = j - 1; continue; }
      if (c === "\\") { part += text.slice(i, i + 2); i++; continue; }
      if (c === "\n") line++;
      if (c === "{") { const s = part.trim(), around = s.startsWith("@") && open.findLast(r => r.selector), rule = around ? { selector: around.selector, line: at, decls: [], nested: true } : s.startsWith("@") ? { at: s } : { selector: s, line: at, decls: [] }; if (rule.decls) out.push(rule); open.push(rule); part = ""; continue; }
      if (c === "}") { end(); open.pop(); continue; }
      if (c === ";") { end(); continue; }
      if (!part.trim() && c.trim()) at = line;
      part += c;
    }
    return out;
  }
  const norm = s => s.replace(/\/\*.*?\*\//gs, "").replace(/\s+/g, "").replace(/::/g, ":").replace(/["']/g, "").toLowerCase();
  let rulebook = null;
  const sources = new Map();
  async function rules() {
    if (rulebook) return rulebook;
    const out = [];
    let page = null;
    const queue = [...document.styleSheets, ...document.adoptedStyleSheets]; // grows with every @import
    const read = url => { if (!sources.has(url)) sources.set(url, fetch(url, { cache: "force-cache", signal: AbortSignal.timeout(5000) }).then(r => r.text())); return sources.get(url); };
    for (const sheet of queue) {
      if (!inUse(sheet)) continue;
      let list; try { list = sheet.cssRules; } catch { continue; } // from another site: the browser does not show it
      let text = "", file = sheet.href || "", shift = 0;
      try {
        if (sheet.href) text = await read(sheet.href);
        else if (copies.has(sheet)) { text = sheet.ownerNode.textContent; file = copies.get(sheet).href; }
        else if (sheet.ownerNode) {
          text = sheet.ownerNode.textContent; file = location.href;
          page ??= await read(location.href).catch(() => "");
          const i = page.indexOf(text); shift = i > 0 ? page.slice(0, i).split("\n").length - 1 : 0;
          if (i < 0) file = "<style>";
        }
      } catch { }
      const source = parse(text);
      let i = 0;
      const take = (selector, nested = false) => { const key = norm(selector); let j = i; while (j < source.length && !(norm(source[j].selector) === key && !!source[j].nested === nested)) j++; if (j === source.length) return null; i = j + 1; return source[j]; };
      const lines = (style, src) => { // of a property that is written twice, the last one the browser understands counts
        if (!src) return [...style].map(p => ({ prop: p, value: style.getPropertyValue(p), line: null }));
        const last = new Map();
        for (const d of src.decls) if (!last.has(d.prop) || /var\(|env\(/.test(d.value) || CSS.supports(d.prop, d.value.replace(/!\s*important/i, "").trim())) last.set(d.prop, { ...d, line: d.line + shift });
        return [...last.values()];
      };
      const visit = (list, outer, selector) => {
        for (const rule of list) {
          if (rule instanceof CSSStyleRule) {
            const src = take(rule.selectorText);
            const full = outer ? (rule.selectorText.includes("&") ? rule.selectorText.replaceAll("&", `:is(${outer})`) : `:is(${outer}) ${rule.selectorText}`) : rule.selectorText;
            out.push({ style: rule.style, selector: rule.selectorText, full: full.replace(/::?(before|after|first-line|first-letter|placeholder|marker|selection|backdrop|-webkit-[\w-]+)\b(\([^)]*\))?/g, ""),
              file, decls: lines(rule.style, src) });
            if (rule.cssRules?.length) visit(rule.cssRules, full, rule.selectorText);
          } else if (rule.styleSheet) queue.push(rule.styleSheet);
          else if (rule.style && !rule.cssRules && outer && !(rule instanceof CSSFontFaceRule)) out.push({ style: rule.style, selector, full: outer, file, decls: lines(rule.style, take(selector, true)) }); // declarations after a nested @media
          else if (rule.cssRules && !(rule instanceof CSSKeyframesRule) && !(rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches)) visit(rule.cssRules, outer, selector);
          else if (rule instanceof CSSMediaRule) { const skip = r => { for (const q of r.cssRules || []) { if (q instanceof CSSStyleRule) take(q.selectorText); else if (q.style && !q.cssRules && selector) take(selector, true); if (q.cssRules) skip(q); } }; skip(rule); }
        }
      };
      visit(list, null);
    }
    return rulebook = out;
  }

  async function cause(f) {
    rulebook = null; // other media queries may apply at this width
    const book = await rules(), el = find(f.el, f.selector), other = f.other == null ? null : things[f.other];
    if (!el || !again(f)) return null;
    const near = new Map(), put = (e, d) => { if (e && e !== document.documentElement && !(near.get(e) <= d)) near.set(e, d); };
    for (let e = el, d = 0; e && d < 9; e = above(e), d++) put(e, d);
    if (other) for (let e = other, d = 0; e && d < 5; e = above(e), d++) put(e, d);
    if (f.rule === "lonely-wrap" || f.rule === "crooked") for (const k of el.querySelectorAll("*")) { if (near.size > 60) break; put(k, 1); }
    if (f.rule === "sideways" || f.rule === "covered") for (const k of (f.rule === "sideways" ? el : other || el).querySelectorAll("*")) { if (near.size > 80) break; if (f.rule === "covered" || beyond(k) > 1) put(k, 1); }
    if (f.rule === "squeezed" || f.rule === "text-out") for (let e = el, d = 1; e && above(e) && d < 4; e = above(e), d++) for (const k of kids(above(e))) if (k !== e) put(k, d);
    put(document.body, 6);
    const tries = [], seen = new Set();
    for (const [e, d] of near) {
      for (const r of book) {
        let hit; try { hit = r.full && is(e, r.full); } catch { hit = false; }
        if (hit) for (const c of r.decls) {
          const key = r.selector + "|" + r.file + "|" + c.line + "|" + c.prop;
          if (MATTERS.test(c.prop) && !seen.has(key)) { seen.add(key); tries.push({ style: r.style, selector: r.selector, full: r.full, file: r.file, d, ...c }); }
        }
      }
      const here = style(e);
      for (const p of new Set([...here].map(p => p.replace(/^(margin|padding|inset|overflow)-.*/, "$1")))) if (MATTERS.test(p) && here.getPropertyValue(p)) tries.push({ style: here, selector: selector(e), file: "style attribute", d, prop: p, value: here.getPropertyValue(p), line: null });
    }
    const without = (t, run) => {
      const was = t.style.cssText;
      t.style.removeProperty(t.prop);
      if (t.style.cssText === was) return undefined;
      try { return run(); } finally { t.style.cssText = was; }
    };
    tries.sort((a, b) => a.d - b.d);
    const cures = tries.slice(0, 260).filter(t => without(t, () => !again(f) && visible(el) && (!other || visible(other)))); // hiding it is no cure
    if (!cures.length) return null;
    const before = look().length, first = FIRST[f.rule] || /./;
    const clash = /covered|text-on-text|cut-by-screen/.test(f.rule);
    for (const t of cures) { // the nearest and the most unusual line first
      t.rank = t.d + (first.test(t.prop) ? 0 : 6) + (t.full ? Math.min(5, Math.log2(document.querySelectorAll(t.full).length || 1) / 2) : 0); // a reset or a utility class helps by accident
      if (/^(display|overflow.*|box-sizing|font|content)$/.test(t.prop)) t.rank += 8;
      if (t.prop === "position" && !/fixed|sticky/.test(t.value)) t.rank += 3;
      if (/height/.test(t.prop) && f.rule === "covered") t.rank += 3;
      if (f.rule === "stretched" && /%$/.test(t.value)) t.rank += 3;
      if (t.prop === "flex-wrap") t.rank += f.rule === "lonely-wrap" ? 6 : 0;
      if (/^(left|right)$/.test(t.prop) && f.rule === "covered") t.rank += 1;
      if (/^margin/.test(t.prop) && clash) t.rank += /(^|[\s(])-\d/.test(t.value) ? -4 : 7;
      if (/^padding/.test(t.prop) && !/sideways|lonely-wrap/.test(f.rule)) t.rank += 5;
      if (/^(0|0px|none|normal|auto|inherit|visible|static|wrap)$/.test(t.value) && !/^flex/.test(t.prop)) t.rank += 4;
    }
    cures.sort((a, b) => a.rank - b.rank);
    for (const t of cures.slice(0, 8)) t.rank += 5 * Math.max(0, without(t, () => look().length) - (before - 1));
    const tell = t => ({ selector: t.selector, property: t.prop, value: t.value, file: t.file, line: t.line, css: `${t.prop}: ${t.value}` });
    const [best, ...rest] = cures.slice(0, 8).sort((a, b) => a.rank - b.rank).filter(t => t.rank < 10); // the true line of all 46 planted faults ranked 7 or better; what comes later helps by accident
    if (!best) return null;
    return { ...tell(best), cures: cures.length, others: rest.slice(0, 2).map(tell) }; // without any one of these the problem is gone
  }

  function breakpoints() {
    const out = new Set();
    const visit = list => { for (const r of list) { if (r instanceof CSSMediaRule) for (const m of r.conditionText.matchAll(/(\d+(?:\.\d+)?)(px|em|rem)/g)) out.add(Math.round(m[1] * (m[2] === "px" ? 1 : 16))); if (r.cssRules) visit(r.cssRules); } };
    for (const s of document.styleSheets) { try { visit(s.cssRules); } catch { } }
    return [...out];
  }

  // ---- style sheets that scripts may not read (from another address, without CORS) ---------------------------------
  const copies = new Map(); // the sheet of a readable copy -> the closed sheet it stands for
  let texts = {}; // what the browser told us about them: address -> text
  const inUse = s => !s.disabled && matchMedia(s.media?.mediaText || "all").matches;
  function closed(always) { // the addresses of those that could hold the guilty line at this width, or at any; a sheet with nothing but fonts cannot
    const out = [], visit = s => {
      if (!s || s.disabled || !(always || inUse(s))) return;
      try { for (const r of s.cssRules) if (r instanceof CSSImportRule) visit(r.styleSheet); } catch { const t = texts[s.href]; if (t === undefined || /@import/i.test(t) || parse(t).length) out.push(s.href); }
    };
    for (const s of document.styleSheets) visit(s);
    return out;
  }
  function copy(given) { // makes a readable copy of every closed <link>, still switched off
    texts = given;
    for (const s of [...document.styleSheets]) {
      if (s.disabled || !texts[s.href] || s.ownerNode?.tagName !== "LINK") continue;
      try { s.cssRules; continue; } catch { }
      const style = document.createElement("style");
      style.media = s.ownerNode.media; style.textContent = texts[s.href];
      s.ownerNode.append(style); // inside the <link>: the same place in the order of the sheets, and no :nth-child counts it
      if (!style.sheet) { style.remove(); break; } // the security rules of the page forbid it
      style.sheet.disabled = true; copies.set(style.sheet, s);
    }
    return copies.size;
  }
  async function exchange(on) { // the copies take the places of the closed sheets, or give them back
    for (const [ours, shut] of copies) { ours.disabled = !on; shut.disabled = on; }
    document.body.getBoundingClientRect(); // starts the loading of their fonts
    await Promise.race([document.fonts.ready, new Promise(d => setTimeout(d, 3000))]);
  }

  // ---- what is missing, and what this script does not look into ----------------------------------------------------
  function unstyled(failed) { // style sheets that this screen should have, and that did not load
    const why = u => failed[u], empty = l => { try { return !l.sheet?.cssRules.length; } catch { return true; } };
    const cleanUrl = u => String(u || "").split("#")[0];
    const shownUrl = u => u.startsWith(location.origin + "/") ? u.slice(location.origin.length + 1) : u;
    const active = new Set(), inactive = new Set(), loaded = new Set(), emitted = new Set(), out = [];
    const seenSheets = new Set();
    const visitSheet = (sheet, parentActive = true) => {
      if (!sheet || seenSheets.has(sheet)) return;
      seenSheets.add(sheet);
      const on = parentActive && inUse(sheet), base = sheet.href || document.baseURI;
      try {
        const list = sheet.cssRules;
        if (sheet.href && on && list.length) loaded.add(cleanUrl(sheet.href));
        for (const r of list) {
          if (r instanceof CSSImportRule) {
            let u = ""; try { u = cleanUrl(r.styleSheet?.href || new URL(r.href, base).href); } catch { }
            const rOn = on && matchMedia(r.media?.mediaText || "all").matches;
            if (u) (rOn ? active : inactive).add(u);
            if (r.styleSheet) visitSheet(r.styleSheet, rOn);
          }
        }
      } catch { }
    };
    const scanRoot = (root, light) => {
      for (const l of root.querySelectorAll("link[rel~=stylesheet i][href]")) {
        const u = cleanUrl(l.href), on = !l.disabled && !l.relList.contains("alternate") && matchMedia(l.media || "all").matches;
        if (u) (on ? active : inactive).add(u);
        if (light && u && why(u) && empty(l) && on) {
          emitted.add(u);
          out.push({ rule: "no-style", el: id(l), other: null, words: `The style sheet ${short(attr(l, "href"), 90)} did not load (${why(u)}), so the page is shown without it.`, selector: selector(l), box: null, otherBox: null, more: 0 });
        }
      }
      for (const s of [...root.styleSheets, ...(root.adoptedStyleSheets || [])]) visitSheet(s, true);
      for (const el of root.querySelectorAll("*")) { const sr = shadow(el); if (sr) scanRoot(sr, false); }
    };
    scanRoot(document, true);
    for (const [raw, reason] of Object.entries(failed)) {
      const u = cleanUrl(raw);
      if (!u || !reason || emitted.has(u) || loaded.has(u) || (inactive.has(u) && !active.has(u))) continue;
      emitted.add(u);
      const name = short(shownUrl(u), 90);
      out.push({ rule: "no-style", el: null, other: null, words: `The style sheet ${name} did not load (${reason}), so the page is shown without it.`, selector: name, box: null, otherBox: null, more: 0 });
    }
    return out;
  }
  function unseen() {
    const big = el => { const r = R(el); return r.width >= 40 && r.height >= 20 && r.right > 0 && r.bottom + scrollY > 0; };
    const shows = root => own(root) || [...root.querySelectorAll("*")].some(e => visible(e) && (own(e) || e.matches(CONTROLS + ",img,svg,canvas,video,iframe")) || (e.shadowRoot && shows(e.shadowRoot)));
    return [...document.querySelectorAll("*")].filter(e => e.tagName === "IFRAME" ? visible(e) && big(e) : e.shadowRoot && (big(e) || [...e.shadowRoot.children].some(big)) && shows(e.shadowRoot))
      .map(e => ({ what: e.tagName === "IFRAME" ? "iframe" : "web component", selector: selector(e) }));
  }
  globalThis.__eyesore = { look, again, cause, breakpoints, settle, closed, copy, exchange, unstyled, unseen };
})();
