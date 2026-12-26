# Changelog

## 0.1.0 (unreleased)

First version: zero-dependency layout defect finder and causal CSS-line isolator for Node `>=20` and local Chrome/Chromium/Edge/Brave.

- **14 visible defect kinds:** `no-style`, `covered`, `cut-text`, `text-out`, `sideways`, `text-on-text`, `cut-by-screen`, `squeezed`, `lonely-wrap`, `hard-to-read`, `stretched`, `no-picture`, `crooked`, and `wrong-direction`.
- **Causal CSS ablation:** tests declarations around each finding live in the page and reports the exact `file:line` declaration without which the defect disappears and nothing new breaks.
- **Responsive breakpoint sweep & binary-search narrowing:** inspects media-query breakpoints plus standard viewport widths and reports exact failing width ranges (`from`–`to` px) within a bounded 90-second run budget.
- **Hardening & G3 review fixes:**
  - Cap reload-restart loops (`<= 6` restarts) and enforce the run deadline unconditionally before restarting (`src/sweep.mjs`).
  - Detect non-`<link>` stylesheet load failures (`@import` and open/closed shadow-root `<link>` sheets) as `no-style` while ignoring inactive `print`/disabled/alternate sheets (`src/look.js`).
  - Isolate inspection scripts in a dedicated CDP world, silence Chrome background network calls, enforce strict `Host: 127.0.0.1:<port>` and home-directory refusal on the local file server, and clean temporary profiles across termination signals.
- **Outputs & automation:** plain-text CLI, `--json`, self-contained CSP-protected red-pen `--html` report, GitHub Action (`action.yml`), and coding-agent discovery files (`SKILL.md`, `skills/eyesore/SKILL.md`, `agents.json`, `llms.txt`).
