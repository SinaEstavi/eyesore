# eyesore

**Your agent cannot see the page it just built. eyesore can, and says in words what looks broken and which CSS line does it.**

```
$ eyesore http://localhost:3000/a02-tea-checkout.html

 1  The button "Place order" cannot be clicked: the text "You can cancel free of charge until we pack…" lies on top of it.
    from 320 to 1920 px   button.pay
    a02-tea-checkout.html:101   .box .secure { margin-top: -48px }   without this line the problem is gone
```

![The red-pen page: a screenshot with the problem circled and the guilty CSS line next to it](docs/red-pen.png)

The code compiles, the tests pass, the agent says "done", and the button is under a text block. A screenshot does not help much: somebody still has to look at it, at every width, and then find the line. eyesore looks, and finds the line.

## It does not guess the line. It tries.

When something looks broken, eyesore switches the CSS declarations around it off, one at a time, in the live page, and looks again after each one. The line without which the problem is gone, and without which nothing new breaks, is the line it names, with file and line number.

## Try it

```bash
npx github:SinaEstavi/eyesore http://localhost:3000
npx github:SinaEstavi/eyesore index.html --html report.html
```

Node 20 or newer and any Chrome, Chromium, Edge or Brave. No dependencies, no account, no API key, no model. It opens the page in a new, empty profile. eyesore sends nothing anywhere, and Chrome's own calls home (updates, sign-in, lists) are switched off; a test listens for them. The page itself loads what it always loads. A file is shown through a small server on 127.0.0.1. It hands out only the web files of that project (the nearest folder above the file with `.git`, else the topmost with `package.json`, else the current folder), never hidden files and never your home folder. A script in the page can read nothing there but HTML and CSS.

## For coding agents

```bash
eyesore <url or file> --json
```

Exit code 0: nothing looked broken. 1: something did. 2: it could not look. The skill in [`skills/eyesore/SKILL.md`](skills/eyesore/SKILL.md) tells Claude Code, Codex and others when to run it and how to use the answer. Or put this into your `AGENTS.md` or `CLAUDE.md`:

```
After you change HTML or CSS, run `npx github:SinaEstavi/eyesore <url> --json` and fix what it finds before you say it is done.
```

## What it sees

| | |
| --- | --- |
| `covered` | a button or link that cannot be clicked because something lies on it |
| `no-style` | a style sheet that did not load |
| `cut-text` | text cut off by its box |
| `text-out` | text sticking out of its button, badge or card |
| `sideways` | a page that scrolls sideways, and the element that causes it |
| `text-on-text` | two texts, or the lines of one text, on top of each other |
| `cut-by-screen` | content beyond the edge of the screen that nobody can reach |
| `squeezed` | a column with room for only a few letters |
| `lonely-wrap` | one menu item alone on a second line |
| `hard-to-read` | text in almost the colour behind it |
| `stretched`, `no-picture` | a picture out of shape, or not there |
| `crooked` | one button a few pixels off its row |
| `wrong-direction` | Persian, Arabic or Hebrew text set left to right |

It looks at every width where the page's own CSS changes, and at common screens in between, then narrows down the exact range: "from 768 to 870 px". One page takes a few seconds, a large one up to two minutes; then it reports what it has.

## How good is it?

Measured on pages written by agents that had not seen the tool. They are all in [`test/pages`](test/pages), with the list of what is wrong on each. Repeat it with `node test/measure.mjs test/pages/fresh test/pages/fresh/expected.json`.

| Pages | Result |
| --- | --- |
| 23 new pages with one planted defect each, first run | 22 found, 18 with exactly the expected line, 3 more with another line of the same rule |
| 24 pages with one planted defect, used while building the tool | 24 found, 22 with exactly the expected line |
| 24 healthy pages full of things that look suspicious (sticky bars, open dialogs, carousels, clamped text, a Persian page), used while building the tool | 24 without a false alarm |

The one it missed in the first run (text in five narrow columns) was then added. These are small pages made for the test: real sites are messier, and there it will miss more and be wrong more often.

## What it cannot do

- It does not judge taste. "Nothing looked broken" does not mean beautiful.
- It names one line. When the problem needs two changes together, it says that no single line explains it, and keeps the finding apart (`--all` shows these).
- It names the line that makes the difference, which is not always the line you want to delete. Read it as "look here".
- Style sheets from another address are read through the browser. Where the security rules of the page forbid that, the problem is still reported, with the name of the style sheet instead of the line.
- It sees the page once nothing has changed for a moment, after 5 seconds at most. It does not click, go through steps, or log in. If the address leads somewhere else, such as a login page, it says so.
- It does not look inside iframes and web components (shadow roots), and names the ones it left out. A page sent with the `sandbox` security header cannot be looked at at all: exit code 2.
- Tried on macOS with Chrome and Node 26. Windows and Linux are written for, not tried yet.
- Pictures made of page elements and cropped on purpose can still be reported as cut text.

## Options

```
--from 320 --to 1920   the widths to look at
--html FILE            a page with screenshots and red-pen marks
--json                 the result as JSON
--only covered,...     only these kinds of problem
--dark                 look at the dark version of the page
--all                  also what may be meant that way: an open menu, a cookie banner, or no single CSS line explains it
--no-cause             do not search for the CSS line (faster)
--pause MS             wait this long after loading
--max 20               stop after this many problems per page
--chrome PATH          the browser to use (or CHROME_PATH)
--no-sandbox           start the browser without its own protection (as root in a container it does not start otherwise)
```

MIT © Sina Estavi
