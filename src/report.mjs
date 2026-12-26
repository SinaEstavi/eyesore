// Turns a result into one self-contained HTML file: the page, with a teacher's red pen on it.
// Every string that came from the page is untrusted: it only reaches the file through esc().
import { createHash } from 'node:crypto'

const INK = '#d0121b'
const HAND = "'Bradley Hand', 'Segoe Print', 'Noteworthy', 'Comic Neue', 'Ink Free', 'Chalkboard SE', cursive"
const LOW = 320
const HIGH = 1920

// What the pen writes on the page. The full sentence stands in the margin.
const REMARK = {
  'no-style': 'no style sheet',
  'covered': 'covered!',
  'cut-text': 'cut off',
  'text-out': 'spills out',
  'sideways': 'too wide',
  'text-on-text': 'on top of each other',
  'cut-by-screen': 'off the screen',
  'squeezed': 'squeezed',
  'lonely-wrap': 'left alone',
  'hard-to-read': 'hard to read',
  'stretched': 'stretched',
  'no-picture': 'no picture',
  'crooked': 'crooked',
  'wrong-direction': 'wrong direction',
}
const UNDERLINED = new Set(['cut-text', 'text-out', 'hard-to-read', 'wrong-direction'])

const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = value => String(value ?? '').replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"']/g, c => ENTITY[c])
const num = (value, fallback = 0) => (value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback)
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const short = (value, most) => { const s = String(value ?? '').trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s }
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const f = value => String(Math.round(value * 10) / 10)
const remark = rule => REMARK[rule] ?? short(String(rule ?? 'look here').replace(/-/g, ' '), 32)

// ---------- the hand ----------

// Same finding, same strokes: the wobble comes from a seed, never from Math.random().
function hand(seed) {
  let h = 2166136261
  for (const c of String(seed)) h = Math.imul(h ^ c.codePointAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A smooth line through the points (Catmull-Rom, written as cubic Béziers).
function curve(points) {
  let d = `M${f(points[0][0])} ${f(points[0][1])}`
  for (let i = 0; i < points.length - 1; i++) {
    const b = points[i], c = points[i + 1], a = points[i - 1] ?? b, e = points[i + 2] ?? c
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`
  }
  return d
}

// A little more than one turn around the box; the ends miss each other, as they do on paper.
function ring(box, pad, u, rnd) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2
  const rx = box.w / 2 + pad, ry = box.h / 2 + pad * 0.9
  const square = 2 / (2.2 + Math.min(1.6, Math.max(box.w, box.h) / (170 * u)))
  const start = -2.5 + rnd() * 0.8, turn = Math.PI * 2 * (1.06 + rnd() * 0.08)
  const p1 = rnd() * 6.28, p2 = rnd() * 6.28, wobble = Math.min(2.8 * u, pad * 0.26)
  const tilt = (rnd() - 0.65) * Math.min(0.07, (9 * u) / Math.max(rx, ry))
  const points = []
  for (let i = 0; i <= 26; i++) {
    const t = start + (turn * i) / 26, c = Math.cos(t), s = Math.sin(t)
    const grow = (i / 26 - 0.4) * pad * 0.62 + Math.sin(t + p1) * wobble + Math.sin(t * 2.3 + p2) * wobble * 0.6
    const x = (rx + grow) * Math.sign(c) * Math.abs(c) ** square
    const y = (ry + grow) * Math.sign(s) * Math.abs(s) ** square
    points.push([cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)])
  }
  return points
}

// Out to the right and back again, without lifting the pen.
function underline(box, u, rnd) {
  const left = box.x - 4 * u, right = box.x + box.w + 5 * u, y = box.y + box.h + 5 * u
  const slope = Math.min(4 * u, box.w * 0.02) * rnd(), p = rnd() * 6.28, points = []
  for (let i = 0; i <= 7; i++) points.push([left + ((right - left) * i) / 7, y - (slope * i) / 7 + Math.sin(i * 1.1 + p) * 1.5 * u])
  points.push([right + 3 * u, y + 3.5 * u - slope])
  for (let i = 6; i >= 1; i--) points.push([left + ((right - left) * i) / 7, y + 7.5 * u - (slope * i) / 7 + Math.sin(i * 1.4 + p) * 1.4 * u])
  return points
}

function wave(box, u, rnd) {
  const left = box.x - 3 * u, width = box.w + 6 * u, y = box.y + box.h + 6 * u
  const steps = clamp(Math.round(width / (8 * u)), 6, 64), points = []
  for (let i = 0; i <= steps; i++) points.push([left + (width * i) / steps, y + (i % 2 ? -1 : 1) * (2.4 + rnd() * 1.6) * u])
  return points
}

// One stroke: a pale halo so that it reads on any page, the ink, and a thinner second pass that
// makes the line swell and thin out like a real pen.
function stroke(points, u, rnd, weight = 3.2) {
  const d = curve(points), p = rnd() * 6.28
  const second = curve(points.map(([x, y], i) => [x + Math.sin(i * 0.7 + p) * 0.9 * u, y + Math.cos(i * 0.5 + p) * 0.9 * u]))
  return `<path class="halo" d="${d}" stroke="#fff" stroke-opacity=".6" stroke-width="${f((weight + 3.4) * u)}"/>` +
    `<path class="ink" pathLength="1" d="${d}" stroke-width="${f(weight * u)}"/>` +
    `<path class="ink" pathLength="1" d="${second}" stroke-width="${f(weight * 0.6 * u)}"/>`
}

// ---------- where things go ----------

const grown = (b, by) => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by })
const shared = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const apart = (a, b) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h))

function boxOf(raw) {
  if (!raw || typeof raw !== 'object') return null
  const b = { x: num(raw.x, NaN), y: num(raw.y, NaN), w: Math.max(0, num(raw.w)), h: Math.max(0, num(raw.h)) }
  return Number.isFinite(b.x) && Number.isFinite(b.y) ? b : null
}

// The part of the box that can be seen; a box outside the picture leaves a small one at the edge.
function seen(box, view, least) {
  const x = clamp(box.x, view.x, view.x + view.w - least), y = clamp(box.y, view.y, view.y + view.h - least)
  return {
    x, y,
    w: Math.max(least, Math.min(box.x + box.w, view.x + view.w) - x),
    h: Math.max(least, Math.min(box.y + box.h, view.y + view.h) - y),
  }
}

function lines(text, most) {
  const out = ['']
  for (const word of text.split(/\s+/)) {
    if (out.at(-1) && (out.at(-1) + word).length >= most) out.push(word)
    else out[out.length - 1] += (out.at(-1) ? ' ' : '') + word
  }
  return out
}

// Marks for findings [{n, f, view}] in one picture. `view` is the part of the picture (page pixels)
// that the mark and its remark must stay in, `edge` how far they may run over the page's side.
function pen(items, u, edge) {
  const marks = []
  for (const { n, finding, view } of items) {
    const raw = boxOf(finding.box)
    if (!raw) continue
    const box = seen(raw, view, 14 * u)
    const under = UNDERLINED.has(finding.rule) && box.w > 3.2 * box.h && box.h < 90 * u && box.y + box.h + 16 * u < view.y + view.h
    marks.push({ n, finding, view, box, under, area: under ? { ...box, h: box.h + 15 * u } : grown(box, 13 * u) })
  }
  const taken = []
  return marks.map(mark => {
    const { n, finding, view, box, under, area } = mark
    const rnd = hand(`${finding.rule}|${finding.selector}|${f(box.x)}|${f(box.y)}|${f(box.w)}`)
    let out = ''

    const second = boxOf(finding.other)
    if (second && second.w * second.h < view.w * view.h * 0.5) {
      const b = seen(second, view, 10 * u)
      out += `<path d="${curve(ring(b, 5 * u, u, rnd))}" stroke-width="${f(1.8 * u)}" stroke-dasharray="${f(7 * u)} ${f(6 * u)}" stroke-opacity=".85"/>`
    }
    out += stroke(under ? (finding.rule === 'hard-to-read' ? wave : underline)(box, u, rnd) : ring(box, 11 * u, u, rnd), u, rnd)

    // The remark: try the places a teacher would, nearest first, and take the least crowded.
    const others = marks.filter(m => m !== mark)
    const place = text => {
      const w = 32 * u + Math.max(0, ...text.map(l => l.length)) * 11.6 * u, h = Math.max(1, text.length) * 24 * u + 4 * u
      const right = area.x + area.w, bottom = area.y + area.h, middle = area.y + area.h / 2 - h / 2
      let best = null
      for (const gap of [7, 34, 64, 100, 150].map(g => g * u)) {
        for (const [x, y] of [
          [right + gap, middle], [area.x + 8 * u, bottom + gap], [right - w, bottom + gap], [area.x + 8 * u, area.y - h - gap],
          [right - w, area.y - h - gap], [area.x - w - gap, middle], [right + gap * 0.6, bottom + gap * 0.6], [right + gap * 0.6, area.y - h - gap * 0.6],
          [area.x + area.w / 2 - w / 2, bottom + gap], [area.x - w * 0.5, bottom + gap], [area.x - w * 0.5, area.y - h - gap],
        ]) {
          const spot = {
            x: clamp(x, view.x - edge, view.x + view.w + edge - w), y: clamp(y, view.y + 4 * u, view.y + view.h - h - 4 * u), w, h,
          }
          const cost = shared(spot, area) * 9 + others.reduce((sum, m) => sum + shared(spot, m.area) * 6, 0) +
            taken.reduce((sum, t) => sum + shared(grown(spot, 3 * u), t) * 12, 0) + apart(spot, area) * 9 * u
          if (!best || cost < best.cost - 0.01) best = { ...spot, cost, text, crowded: cost - apart(spot, area) * 9 * u }
        }
      }
      return best
    }
    let note = place(lines(remark(finding.rule), 13))
    if (note.crowded > note.w * note.h * 3) note = place([])
    taken.push(note)

    const away = apart(note, area)
    if (away > 20 * u) {
      const from = { x: clamp(area.x + area.w / 2, note.x + 6 * u, note.x + note.w - 6 * u), y: note.y > area.y + area.h ? note.y - 2 * u : note.y + note.h + 1 * u }
      if (note.y < area.y + area.h && note.y + note.h > area.y) Object.assign(from, { x: note.x > area.x ? note.x - 5 * u : note.x + note.w + 4 * u, y: note.y + note.h / 2 })
      const to = { x: clamp(from.x, area.x + area.w * 0.2, area.x + area.w * 0.8), y: clamp(from.y, area.y, area.y + area.h) }
      if (from.y > area.y && from.y < area.y + area.h) to.x = clamp(from.x, area.x, area.x + area.w)
      const dx = to.x - from.x, dy = to.y - from.y, bow = (rnd() < 0.5 ? -1 : 1) * (0.14 + rnd() * 0.1)
      const bend = [from.x + dx * 0.55 - dy * bow, from.y + dy * 0.55 + dx * bow]
      const angle = Math.atan2(to.y - bend[1], to.x - bend[0]), tip = 10 * u
      const barb = side => [to.x - Math.cos(angle + side) * tip, to.y - Math.sin(angle + side) * tip]
      out += stroke([[from.x, from.y], bend, [to.x, to.y]], u, rnd, 2.6) + stroke([barb(0.5), [to.x, to.y], barb(-0.55)], u, rnd, 2.6)
    }

    const nx = note.x + 14 * u, ny = note.y + 15 * u
    out += `<circle cx="${f(nx)}" cy="${f(ny)}" r="${f(13 * u)}" fill="#fff" fill-opacity=".88"/>` +
      `<path d="${curve(ring({ x: nx - 4 * u, y: ny - 4 * u, w: 8 * u, h: 8 * u }, 8.5 * u, u, rnd))}" stroke-width="${f(1.9 * u)}"/>` +
      `<g fill="${INK}" stroke="none" font-family="${HAND}" font-weight="700"><text x="${f(nx)}" y="${f(ny + 6.4 * u)}" font-size="${f((n > 9 ? 16 : 19) * u)}" text-anchor="middle">${n}</text>` +
      (note.text.length
        ? `<text font-size="${f(23 * u)}" stroke="#fff" stroke-opacity=".88" stroke-width="${f(5.5 * u)}" stroke-linejoin="round" paint-order="stroke">` +
          note.text.map((line, i) => `<tspan x="${f(note.x + 32 * u)}" y="${f(note.y + (22 + i * 24) * u)}">${esc(line)}</tspan>`).join('') + '</text>'
        : '') + '</g>'
    return `<g class="m m-${n}" fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round">${out}</g>`
  }).join('')
}

/** The red pen alone, as an SVG in page pixels: lay it over a screenshot of the same size. */
export function overlay(findings, width, height) {
  const w = Math.max(1, num(width, 1)), h = Math.max(1, num(height, 1)), view = { x: 0, y: 0, w, h }
  const items = (findings ?? []).map((finding, i) => ({ n: i + 1, finding, view }))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}" role="img" aria-label="${count(items.length, 'problem')} marked in red pen">${pen(items, Math.max(1, w / 900), 0)}</svg>`
}

// ---------- the report ----------

// Problems that stand close together share one cutting of the page; far ones get their own.
function cuttings(items, shot) {
  const context = Math.max(130, shot.width * 0.13), least = Math.min(shot.height, Math.max(380, shot.width * 0.5))
  const most = Math.max(820, shot.width * 0.95), cuts = []
  for (const item of items) {
    const box = seen(boxOf(item.finding.box) ?? { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: shot.width, h: shot.height }, 1)
    const top = Math.max(0, box.y - context), end = Math.min(shot.height, box.y + Math.min(box.h, most - 2 * context) + context)
    const last = cuts.at(-1)
    if (last && top < last.end + Math.max(context, least * 0.7) && Math.max(end, last.end) - last.top <= most) {
      last.end = Math.max(end, last.end)
      last.items.push(item)
    } else cuts.push({ top, end, items: [item] })
  }
  for (const cut of cuts) {
    const more = Math.max(0, least - (cut.end - cut.top))
    cut.top = clamp(cut.top - more / 2, 0, shot.height - Math.max(least, cut.end - cut.top))
    cut.end = Math.max(cut.end, cut.top + least)
    if (cut.top < context) cut.top = 0
    if (shot.height - cut.end < context) cut.end = shot.height
  }
  return cuts
}

function torn(width, cut, height, u, rnd) {
  const across = (y, inward) => {
    const steps = Math.round(width / (11 * u)), out = []
    let drift = 0
    for (let i = 0; i <= steps; i++) {
      drift = clamp(drift + (rnd() - 0.5) * 5 * u, 0, 9 * u)
      out.push(`${f((width * i) / steps)} ${f(y + inward * (drift + rnd() * 2.4 * u))}`)
    }
    return out
  }
  const top = cut.top > 0 ? across(cut.top, 1) : [`0 0`, `${f(width)} 0`]
  const end = cut.end < height ? across(cut.end, -1) : [`0 ${f(height)}`, `${f(width)} ${f(height)}`]
  return `M${top.join('L')}L${end.reverse().join('L')}Z`
}

function range(finding) {
  const from = num(finding.from, num(finding.at)), to = num(finding.to, from)
  return from === to ? `${from} px` : `${from} to ${to} px`
}

const badge = (n, seed) => `<svg class="n" viewBox="0 0 34 34" aria-hidden="true"><path d="${curve(ring({ x: 12, y: 12, w: 10, h: 10 }, 9, 1, hand(seed)))}"/><text x="17" y="23.4" text-anchor="middle"${n > 9 ? ' style="font-size:16px"' : ''}>${n}</text></svg>`

function note({ n, finding }) {
  const cause = finding.cause
  let blame = ''
  if (cause) {
    const plain = `${cause.property ?? ''}: ${cause.value ?? ''};`
    const written = String(cause.css ?? '').trim()
    const line = short(written && written.length <= 220 ? written : plain, 220)
    const owner = cause.selector && !line.includes('{') ? `<span class="owner">${esc(short(cause.selector, 160))} {</span>\n  ` : ''
    const file = cause.file ? `${short(String(cause.file).split(/[?#]/)[0].split('/').pop() || cause.file, 80)}${cause.line ? `, line\u00a0${num(cause.line)}` : ''}` : ''
    blame = `<div class="cause"><p>${finding.tested ? 'The line that does it' : 'Most likely this line'}${file ? `, in <bdi title="${esc(short(cause.file, 300))}">${esc(file)}</bdi>` : ''}</p>` +
      `<pre tabindex="0"><code>${owner}<mark>${esc(line)}</mark></code></pre>` +
      `${finding.tested ? '<p class="proof">Without this line the problem is gone.</p>' : ''}</div>`
  } else if (finding.why) blame = `<div class="cause"><p>${esc(short(finding.why, 300))}</p></div>`
  return `<li id="p-${n}">${badge(n, `${finding.rule}${n}`)}<div>
<p class="say" dir="auto"><span class="hide">Problem ${n}. </span>${esc(short(finding.words, 400))}</p>
<p class="where"><b>${esc(range(finding))}</b> <code dir="ltr">${esc(short(finding.selector, 200))}</code></p>
${blame}</div></li>`
}

function ruler(items, widths) {
  const at = width => clamp(((width - LOW) / (HIGH - LOW)) * 100, 0, 100)
  const lanes = []
  const bars = [...items].sort((a, b) => num(a.finding.from) - num(b.finding.from) || a.n - b.n).map(({ n, finding }) => {
    const a = at(num(finding.from, num(finding.at))), b = Math.max(a, at(num(finding.to, num(finding.at))))
    const back = a > 80, left = back ? Math.min(a, b - 17) : a, right = back ? b : Math.max(b, a + 17)
    let lane = lanes.findIndex(end => left > end + 1.5)
    if (lane < 0) lane = lanes.length
    lanes[lane] = right
    const rnd = hand(`bar${n}${finding.rule}`), y = () => f(5 + (rnd() - 0.5) * 2.4)
    return `<li style="--a:${f(a)};--b:${f(b)};--l:${lane}"${back ? ' class="back"' : ''}><a href="#p-${n}" title="${esc(short(finding.words, 200))}"><span class="hide">Problem </span>${n}<span class="hide">, ${esc(range(finding))}:</span> <span class="tag">${esc(remark(finding.rule))}</span><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0V10M100 0V10M0 ${y()}C20 ${y()} 35 ${y()} 50 ${y()}S80 ${y()} 100 ${y()}"/></svg></a></li>`
  })
  let ticks = ''
  for (let px = 0; px <= 1600; px += 32) ticks += `M${px} 0V${px % 160 ? 7 : 14}`
  const labels = []
  for (let px = LOW; px <= HIGH; px += 160) labels.push(`<span style="--a:${f(at(px))}">${px}</span>`)
  return `<nav class="ruler" aria-label="Problems by screen width">
<div class="scale" aria-hidden="true"><svg viewBox="0 0 1600 14" preserveAspectRatio="none"><path d="${ticks}"/></svg>${labels.join('')}${widths.filter(w => w >= LOW && w <= HIGH).map(w => `<i style="--a:${f(at(w))}"></i>`).join('')}</div>
${bars.length ? `<ol style="--lanes:${lanes.length}">${bars.join('')}</ol>` : ''}</nav>`
}

function picture(shot) {
  const data = String(shot.png ?? '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '')
  if (!data || !/^[A-Za-z0-9+/]+=*$/.test(data)) return ''
  const type = data.startsWith('/9j/') ? 'jpeg' : data.startsWith('UklGR') ? 'webp' : 'png'
  return `<image id="shot-${shot.width}" width="${shot.width}" height="${shot.height}" preserveAspectRatio="none" href="data:image/${type};base64,${data}"/>`
}

function section(width, items, shot) {
  const head = `<h2>${width} px wide <small>${count(items.length, 'problem')}</small></h2>`
  if (!shot) return `<section>${head}<div class="cut bare"><p class="where">There is no picture of this width.</p><ol class="notes">${items.map(note).join('')}</ol></div></section>`
  const u = Math.max(1, width / 900), edge = 15 * u, cuts = cuttings(items, shot)
  const body = cuts.map((cut, i) => {
    const id = `${width}-${i + 1}`, whole = cut.top === 0 && cut.end === shot.height
    const view = { x: 0, y: cut.top, w: width, h: cut.end - cut.top }
    const frame = (top, end) => `${f(-edge)} ${f(top - 5 * u)} ${f(width + 2 * edge)} ${f(end - top + 12 * u)}`
    const paper = torn(width, cut, shot.height, u, hand(id))
    const names = cut.items.map(item => item.n)
    const first = boxOf(cut.items[0].finding.box)
    const start = first ? clamp((first.y - cut.top) / view.h, 0, 0.8) : 0
    return `<div class="cut${width < 700 ? ' slim' : ''}" style="--w:${f(width + 2 * edge)}">
<div class="sheet"><div class="pan"><svg viewBox="${frame(cut.top, cut.end)}" data-other="${frame(0, shot.height)}" role="img" aria-label="The page at ${width} px with ${names.length === 1 ? 'problem' : 'problems'} ${names.join(', ')} marked in red">
<clipPath id="torn-${id}"><path d="${paper}"/></clipPath><path class="shade" d="${paper}" transform="translate(${f(2 * u)} ${f(3 * u)})"/>
<g class="shot" clip-path="url(#torn-${id})"><rect y="${f(cut.top)}" width="${width}" height="${f(view.h)}" fill="#fff"/><use href="#shot-${width}"/></g>
${cuts.map((_, k) => (k === i ? '' : `<use class="rest" href="#pen-${width}-${k + 1}"/>`)).join('')}<g class="pen" id="pen-${id}">${pen(cut.items.map(item => ({ ...item, view })), u, edge * 0.8)}</g></svg></div>
${whole ? '' : '<button type="button" class="more" aria-expanded="false" hidden>Show the whole page</button>'}</div>
<ol class="notes" style="--y:${f(start * 100)}%">${cut.items.map(note).join('')}</ol></div>`
  }).join('')
  return `<section>${head}${body}</section>`
}

const SCRIPT = `for (const pan of document.querySelectorAll('.pan')) {
  const svg = pan.firstElementChild, mark = svg.querySelector('.m'), more = pan.parentElement.querySelector('.more')
  const middle = () => { const a = mark.getBoundingClientRect(), b = pan.getBoundingClientRect(); pan.scrollLeft += a.left + a.width / 2 - b.left - b.width / 2 }
  if (mark) middle()
  if (pan.scrollWidth > pan.clientWidth + 1) pan.tabIndex = 0
  if (!more) continue
  more.hidden = false
  more.onclick = () => {
    const before = mark ? mark.getBoundingClientRect().top : 0, now = svg.getAttribute('viewBox')
    svg.setAttribute('viewBox', svg.dataset.other)
    svg.dataset.other = now
    const open = pan.closest('.cut').classList.toggle('whole')
    more.setAttribute('aria-expanded', open)
    more.textContent = open ? 'Show only this part' : 'Show the whole page'
    if (mark) scrollBy({ top: mark.getBoundingClientRect().top - before, behavior: 'instant' })
  }
}`

const STYLE = `
:root{color-scheme:light dark;--paper:#f4f5f1;--square:rgba(58,104,160,.13);--text:#25272b;--soft:#5d6168;--line:#b9bdc0;--red:#c4111a;--sheet:#fff;--shade:rgba(30,34,44,.2);--hand:${HAND.replace(/'/g, '"')};--quiet:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--code:ui-monospace,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace}
@media screen and (prefers-color-scheme:dark){:root{--paper:#1a1c20;--square:rgba(140,175,220,.075);--text:#e8e7e2;--soft:#a5a8ad;--line:#50545b;--red:#ff7b70;--sheet:#23262b;--shade:rgba(0,0,0,.5)}}
*{box-sizing:border-box;margin:0}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{background:var(--paper) linear-gradient(var(--square) 1px,transparent 1px) 0 0/24px 24px;background-image:linear-gradient(var(--square) 1px,transparent 1px),linear-gradient(90deg,var(--square) 1px,transparent 1px);color:var(--text);font:1rem/1.5 var(--quiet)}
.page{max-width:85rem;margin:0 auto;padding:clamp(1rem,3vw,3rem) clamp(1rem,4vw,3.5rem) 4rem}
.hide{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.store{position:absolute;width:0;height:0}
a{color:inherit}
:focus-visible{outline:3px solid var(--red);outline-offset:3px;border-radius:2px}
code,pre{font-family:var(--code);font-size:.875rem;overflow-wrap:anywhere}

header{display:grid;grid-template:"tool mark" auto "head head" auto/minmax(0,1fr) auto;gap:.25rem 2rem;align-items:start}
.tool{grid-area:tool;color:var(--soft);font-size:.9375rem;padding-top:.25rem}
.tool b{color:var(--text)}
.head{grid-area:head}
h1{font-size:clamp(1.6rem,1rem + 3.1vw,3.5rem);line-height:1.08;letter-spacing:-.03em;font-weight:700;overflow-wrap:anywhere;text-wrap:balance;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;padding-bottom:.1em}
h1 a{text-decoration:none}
h1 a:hover{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.12em}
.title{color:var(--soft);font-size:1.0625rem;margin-top:.4rem;overflow-wrap:anywhere}
.facts{margin-top:.9rem;max-width:44rem}
.mark{grid-area:mark;width:clamp(6.5rem,17vw,12rem);color:var(--red);transform:rotate(-4deg);overflow:visible;display:block}
.mark path{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}
.mark text{fill:currentColor;font-family:var(--hand);font-weight:700}

.ruler{margin:clamp(1.75rem,4vw,3rem) 0 0;position:relative}
.scale{position:relative;height:3.1rem;background:var(--sheet);border:1px solid var(--line);border-width:1px 0;font-size:.75rem;color:var(--soft);font-variant-numeric:tabular-nums}
.scale svg{position:absolute;inset:0 0 auto;width:100%;height:.875rem;overflow:visible}
.scale path{fill:none;stroke:var(--soft);vector-effect:non-scaling-stroke}
.scale span{position:absolute;top:1rem;left:calc(var(--a)*1%);transform:translateX(-50%)}
.scale span:first-of-type{transform:none}
.scale span:last-of-type{transform:translateX(-100%)}
.scale i{position:absolute;bottom:0;left:calc(var(--a)*1%);width:7px;height:7px;margin-left:-3.5px;background:var(--text);clip-path:polygon(50% 0,100% 100%,0 100%)}
.ruler ol{list-style:none;padding:0;position:relative;height:calc(var(--lanes)*2.4rem + .6rem)}
.ruler li{position:absolute;top:calc(var(--l)*2.4rem + .45rem);left:calc(var(--a)*1%);width:calc((var(--b) - var(--a))*1%);min-width:2rem;height:2.15rem}
.ruler li.back{left:auto;right:calc((100 - var(--b))*1%)}
.ruler li a{display:block;height:100%;font:700 1.1875rem/1.35 var(--hand);color:var(--red);text-decoration:none;white-space:nowrap;padding:0 .4rem}
.ruler li.back a{display:flex;justify-content:flex-end;gap:.1em}
.ruler li svg{position:absolute;left:0;bottom:0;width:100%;height:.625rem;overflow:visible}
.ruler li path{fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;vector-effect:non-scaling-stroke}
.ruler li a:hover path,.ruler li a:focus-visible path{stroke-width:6}
.looked{color:var(--soft);font-size:.875rem;margin-top:.5rem;max-width:60rem}

section{margin-top:clamp(2.5rem,6vw,4.5rem)}
h2{font-size:clamp(1.375rem,1.1rem + 1vw,1.875rem);line-height:1.2;letter-spacing:-.02em;font-weight:700;padding-bottom:.6rem}
h2 small{font-size:1rem;font-weight:400;letter-spacing:0;color:var(--soft);margin-left:.4rem}
.cut{display:grid;gap:1.25rem 2.5rem}
.cut+.cut{margin-top:3rem}
.sheet{min-width:0}
.pan{overflow-x:auto;margin:0 -15px}
.pan svg{display:block;width:100%;max-width:calc(var(--w)*1px);min-width:min(calc(var(--w)*1px),40rem);height:auto}
.slim .pan svg{min-width:0}
.shade{fill:var(--shade)}
.rest,.whole .shade{display:none}
.whole .rest{display:inline}
.whole .shot{clip-path:none}
.more{font:inherit;font-size:.9375rem;color:var(--text);background:var(--sheet);border:1px solid var(--soft);border-radius:3px;padding:.5rem .9rem;min-height:2.75rem;margin-top:.75rem;cursor:pointer}
.more:hover{border-color:var(--red);color:var(--red)}
.whole .more{position:sticky;bottom:.75rem}
.notes{list-style:none;padding:0;min-width:0;max-width:34rem}
.notes li{display:grid;grid-template-columns:2.25rem minmax(0,1fr);gap:.6rem;scroll-margin-top:55vh;padding:.25rem 0}
.notes li+li{margin-top:1.9rem}
.n{width:2.25rem;height:2.25rem;color:var(--red);overflow:visible}
.n path{fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round}
.n text{fill:currentColor;font-family:var(--hand);font-weight:700;font-size:19px}
.say{font:700 1.4375rem/1.3 var(--hand);color:var(--red);overflow-wrap:anywhere}
.where{margin-top:.5rem;font-size:.9375rem;color:var(--soft)}
.where b{color:var(--text);font-weight:600;font-variant-numeric:tabular-nums;margin-right:.5rem;white-space:nowrap}
.cause{margin-top:.75rem;font-size:.875rem;color:var(--soft)}
.cause pre{margin:.3rem 0 .4rem;padding:.6rem .75rem .75rem;background:var(--sheet);border:1px solid var(--line);color:var(--text);white-space:pre-wrap;line-height:1.75}
.owner{color:var(--soft)}
mark{background:none;color:inherit;text-decoration:underline 2px var(--red);text-underline-offset:.3em}
.proof{color:var(--text);font-weight:600}
.notes li:target .say{text-decoration:underline 2px;text-underline-offset:.22em}

.calm{margin-top:clamp(2.5rem,7vw,5rem);max-width:46rem}
.calm h2{font-size:clamp(1.75rem,1.2rem + 2.4vw,3rem);line-height:1.12;letter-spacing:-.03em;text-wrap:balance}
.calm p{max-width:38rem;color:var(--soft);font-size:1.0625rem}
.calm svg{display:block;width:min(100%,24rem);margin-top:2.5rem;overflow:visible}
footer{margin-top:4.5rem;color:var(--soft);font-size:.875rem}

@media (max-width:43.99rem){.tag{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.scale span:nth-of-type(even){display:none}.ruler li a{padding:0 .35rem}}
@media (min-width:44rem){header{grid-template:"tool mark" auto "head mark" 1fr/minmax(0,1fr) auto}}
@media (min-width:60rem){
.slim{grid-template-columns:minmax(0,calc(var(--w)*1px)) minmax(17rem,30rem)}
.slim .notes{display:flex;flex-direction:column}
.slim .notes::before{content:"";flex:0 1 var(--y);min-height:0}
.slim .notes li{scroll-margin-top:30vh;flex:none}
}
@media (min-width:72rem){
.cut:not(.slim,.bare){grid-template-columns:minmax(0,1fr) minmax(17rem,22rem)}
.cut:not(.slim,.bare) .notes{display:flex;flex-direction:column}
.cut:not(.slim,.bare) .notes::before{content:"";flex:0 1 var(--y);min-height:0}
.notes li{scroll-margin-top:30vh;flex:none}
}
@media (prefers-reduced-motion:no-preference){
html{scroll-behavior:smooth}
.mark path,.pen .ink{animation:draw .8s .25s ease-out backwards}
@keyframes draw{from{stroke-dasharray:1;stroke-dashoffset:1}to{stroke-dasharray:1;stroke-dashoffset:0}}
}
@media print{
.page{max-width:none;padding:0}
body{background:none;font-size:10pt}
.mark path,.pen .ink{animation:none}
.more{display:none}
.cut{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:1rem}
.slim{grid-template-columns:minmax(0,2fr) minmax(0,3fr)}
.pan{overflow:visible}.pan svg{min-width:0;max-height:17cm}
.notes li,.sheet,h2{break-inside:avoid}h2{break-after:avoid}
.say{font-size:13pt}
}`

const PEN = `<svg viewBox="0 0 380 44" aria-hidden="true"><path d="M4 40H376" stroke="var(--line)" stroke-dasharray="2 7" stroke-linecap="round"/><path d="M150 11H338q14 0 22 4 6 3 6 7t-6 7q-8 4-22 4H150z" fill="var(--sheet)" stroke="var(--soft)" stroke-width="1.5"/><path d="M160 22H330" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M24 9H156V35H24Q10 35 10 22T24 9z" fill="${INK}"/><path d="M58 5H146q5 0 5 4t-5 4H62" fill="none" stroke="#8d0a11" stroke-width="4" stroke-linecap="round"/></svg>`

/** The whole report as one HTML string. */
export function html(result) {
  const found = (result.findings ?? []).filter(Boolean)
  const widths = [...new Set((result.widths ?? []).map(w => num(w)).filter(w => w > 0))].sort((a, b) => a - b)
  const shots = new Map((result.shots ?? []).filter(Boolean).map(s => [num(s.width), { width: num(s.width), height: Math.max(1, num(s.height, 1)), png: s.png }]))
  const place = finding => boxOf(finding.box)?.y ?? Infinity
  const items = found
    .map(finding => ({ finding, at: num(finding.at, num(finding.from)) }))
    .sort((a, b) => a.at - b.at || (place(a.finding) === place(b.finding) ? 0 : place(a.finding) - place(b.finding)))
    .map((item, i) => ({ ...item, n: i + 1 }))
  const groups = new Map()
  for (const item of items) groups.set(item.at, [...(groups.get(item.at) ?? []), item])
  const images = new Map([...groups.keys()].filter(w => shots.has(w)).map(w => [w, picture(shots.get(w))]).filter(([, image]) => image))

  const url = String(result.url ?? ''), n = items.length
  const name = short(url.replace(/^https?:\/\//i, '').replace(/\/$/, '') || 'this page', 240)
  const tool = esc(result.tool ?? 'eyesore')
  const span = widths.length > 1 ? `, from ${widths[0]} to ${widths.at(-1)} px` : widths.length ? `, ${widths[0]} px` : ''
  const seconds = num(result.seconds) > 0 ? ` in ${count(Math.round(num(result.seconds) * 10) / 10, 'second')}` : ''
  const facts = `${n ? `<b>${count(n, 'problem')}</b>. ` : ''}Looked at ${count(widths.length, 'width')}${span}${seconds}.`
  const parts = (result.notSeen ?? []).map(p => short(p.selector && p.selector !== p.what ? `${p.what} ${p.selector}` : p.what, 120))
  const missed = parts.length ? ` Not looked at: ${parts.slice(0, 5).map(esc).join(', ')}${parts.length > 5 ? ` and ${parts.length - 5} more` : ''}.` : ''
  const from = result.asked ? `<p class="looked">${esc(short(result.asked, 240))} led to this address.</p>` : ''
  const shown = name.split(/(?<=[/?&=._-])/).map(esc).join('<wbr>')
  const heading = /^https?:\/\//i.test(url) ? `<a href="${esc(url)}" rel="noopener noreferrer">${shown}</a>` : shown
  const digits = String(n).length
  const grade = n ? `<svg class="mark" viewBox="0 0 200 190" aria-hidden="true"><path pathLength="1" stroke-width="6" d="${curve(ring({ x: 45, y: 40, w: 110, h: 90 }, 32, 2, hand(`${url}${n}`)))}"/><text x="100" y="${digits > 2 ? 106 : 112}" text-anchor="middle" font-size="${[96, 96, 84, 60][digits] ?? 46}">${n}</text><text x="100" y="142" text-anchor="middle" font-size="25">to fix</text></svg>` : ''
  const csp = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'; base-uri 'none'; form-action 'none'`
  // Hovering or jumping to a note makes its own mark on the picture heavier.
  const links = items.map(({ n }) => `.cut:has(#p-${n}:is(:hover,:target)) .m-${n} .ink{stroke-width:calc(var(--w)*.003px + 3px)}`).join('\n')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${n ? `${count(n, 'problem')} on` : 'Nothing looked broken on'} ${esc(short(name, 80))}</title>
<style>${STYLE}
${links}</style>
</head>
<body>
<svg class="store" aria-hidden="true"><defs>${[...images.values()].join('')}</defs></svg>
<div class="page">
<header>
<p class="tool"><b>${tool}</b></p>
${grade}
<div class="head"><h1 dir="auto" title="${esc(short(url, 500))}">${heading}</h1>
${result.title ? `<p class="title" dir="auto">${esc(short(result.title, 200))}</p>` : ''}
<p class="facts">${facts}${missed}</p>${from}</div>
</header>
${ruler(items, widths)}
<p class="looked">Widths looked at: ${widths.join(', ')} px.${n ? ' Each red line is one problem and the widths it shows up at.' : ''}</p>
<main>
${n
    ? [...groups].map(([width, group]) => section(width, group, images.has(width) ? shots.get(width) : null)).join('\n')
    : `<div class="calm"><h2>Nothing looked broken at ${widths.length === 1 ? 'this width' : `these ${widths.length} widths`}.</h2>
<p>That is all it says. The checks look for things like covered buttons, cut text and pages that scroll sideways. They cannot tell whether the page is good, and they did not look between these widths.</p>${PEN}</div>`}
</main>
<footer>Made by ${tool}. This file is complete: it loads nothing from the network.</footer>
</div>
<script>${SCRIPT}</script>
</body>
</html>
`
}
