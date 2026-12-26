# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` (latest) | Yes |
| Earlier snapshots | No — upgrade to latest release |

## Reporting a Vulnerability

**Do NOT open a public GitHub issue, PR, or discussion for suspected security vulnerabilities.**

1. Preferred: use **GitHub Private Vulnerability Reporting** via the repository's **Security -> Advisories -> Report a vulnerability** tab.
2. Fallback: email `hello@sinaestavi.com` with subject `[SECURITY] eyesore` containing only a minimal synthetic reproduction (never real credentials, private pages, or customer data).

We acknowledge reports within `72` hours and coordinate disclosure before publishing a fix and regression test.

## Security Guarantees & Trust Boundary

- **Zero telemetry from eyesore or Chrome:** `eyesore` opens a fresh empty Chrome profile over a private debugging pipe (no open debugging port) with Chrome background networking, sync, crash reporting, and update pings disabled (covered by `test/command.test.mjs`). The target page itself still loads whatever resources its own HTML/JS requests.
- **Untrusted page execution:** `eyesore` loads and runs page JavaScript inside Chrome just like opening the URL in a browser. Point it only at pages you would open yourself. Inspection code runs in a dedicated CDP isolated world (`Page.createIsolatedWorld`), and all page strings emitted to terminal, JSON, or HTML reports are length-capped and stripped/escaped of control and bidirectional characters.
- **Local HTML file server boundary (`127.0.0.1`):** When passed a local `.html` file, `eyesore` serves only allowlisted web asset types inside the resolved project folder (nearest ancestor with `.git`, else topmost `package.json`, else cwd/file directory), refusing the user's home folder and its ancestors, hidden dot-paths (except `node_modules/.pnpm`), symlinks escaping the root, and non-matching `Host` headers (DNS rebinding guard). A script in a local page can still read HTML, CSS, and same-origin images (e.g. via `<canvas>`) served from that project folder.
- **Self-contained red-pen HTML reports (`--html`):** Reports enforce a strict Content-Security-Policy (`default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-...'; base-uri 'none'; form-action 'none'`) and escape all untrusted page strings.
- **Fail-closed posture:** Invalid flags, missing Chrome, HTTP `>=400`, empty/non-HTML responses, reload loops, or timed-out sweeps with no findings exit with code `2` rather than falsely passing (`0`).
