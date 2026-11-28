# Frontend (GPL-3.0)

Zero-dependency browser app: native ES2020 + SVG + Canvas, `<script defer>` IIFEs, no build step.
Brand, domain and support address come only from `packs/_shared/brand.json`. See `NOTICE.md` for upstream credit.

## Commands

```sh
node scripts/build_pages.mjs        # docs/*.md (one level up) → pages/*.html
npm run check                       # 7 static checks
node --test tests/unit              # unit tests
node scripts/dev/serve.mjs          # static server + contract-shaped mock API on http://127.0.0.1:4173
npx playwright test                 # E2E (desktop 1280×800 + mobile 390×844) against the mock server
E2E_BASE_URL=http://127.0.0.1:8787 npx playwright test   # same specs against wrangler dev (Wave 2)
```

Open `http://127.0.0.1:4173/?mock=1` (or any local static server) to run fully in-browser with fixtures.

## Data

`data/italy/**` is produced by the pipeline and git-ignored. Without it, the dev server falls back to the
one-epoch fixture in `tests/fixtures/data/italy/` (1475–1481, contains 1478).
