# Contributing

The most useful report is either a **false alarm** (a healthy page where `eyesore` flags a defect) or a **missed layout bug** (a visibly broken page where `eyesore` exits `0`). Please include a minimal self-contained HTML/CSS file that reproduces it.

## Running tests locally

Requirements: Node `>=20` and a local Chrome, Chromium, Edge, or Brave binary (`--chrome` or `CHROME_PATH` if not auto-detected). Zero npm install is needed.

```bash
npm test
node test/measure.mjs test/pages/fresh test/pages/fresh/expected.json
node test/measure.mjs test/pages/good
```

## Rules of the house

- Zero runtime dependencies and zero dev dependencies (Node `>=20` standard library + ESM).
- Keep the CLI non-interactive, deterministic, and fail-closed (`0` clean, `1` defects found, `2` could not inspect).
- Every fixed false alarm or missed defect gets a regression test under `test/`.
- Treat all page DOM text, attributes, URLs, and selectors as untrusted data.
