# NOTICE

This frontend (brand: **Pinpast**, configured in `packs/_shared/brand.json`) is free software under the
GNU General Public License v3.0 — see `LICENSE` (copied byte-for-byte from upstream).

## Upstream

- Project: 江山时序 Jiangshan Atlas — https://github.com/DeanChensj/jiangshan-map
- Author: DeanChensj
- Pinned commit: `b51504d9d5cf8f955b0711f00fd4bb677e13fe55` (2026-11-28T11:44:50Z)
- License: GPL-3.0

## What was taken and what changed

| File here | From upstream | Change |
|---|---|---|
| `LICENSE` | `LICENSE` (35,150 B) | unchanged |
| `js/core/projector.js` | `js/app.js` L74–328 `class MercatorProjector` | class body verbatim; standalone IIFE; `fitBounds` / `project` / `unproject` added in a subclass |
| `js/atlas_quiz.js` | `js/atlas_quiz.js` (992 lines) | local scoring, deck building, clue sanitising and place-name chips removed; runs, scores and reveals come from the HTTP API; three-part card and result page added |
| `js/quiz_poster.js` | `js/quiz_poster.js` (1,086 lines) | QR matrix, terrain image, hard-coded share URL and CJK fonts removed; short link + parchment rank card |
| `css/parchment.css` | `css/style.css` L1–16 design variables | CJK font stacks replaced by system fonts; components rewritten |
| `js/app.js` | structure / naming / mixin hook of `js/app.js` | rewritten (no code copied besides the projector) |

Everything else in upstream (CHGIS/Hartwell-derived boundaries, DataV provinces, guqin audio, terrain tiles,
Chinese dynasty/people/poetry data, upstream site assets, workers and scripts) is **not** included.
`scripts/check_strip.mjs` enforces this.

## Data shown by this frontend

- Historical borders: Cliopatria v0.2.2, Seshat Global History Databank, CC BY 4.0 (clipped, simplified, attributes reduced).
- Modern regions: ISTAT, Confini delle unità amministrative a fini statistici al 1° gennaio 2026, CC BY 4.0 (reprojected EPSG:32632 → 4326, simplified).
- Event facts: Wikidata, CC0 1.0. Source links: English Wikipedia revisions (links only; no article text is shipped).

The committed geometry under `tests/fixtures/data/` is a one-epoch test fixture (1475–1481) built by
`scripts/dev/make_fixture_data.mjs` from the same two sources; production slices are produced by the
pipeline into `data/` (git-ignored).
