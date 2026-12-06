# Pinpast frontend

A map game about Italian history. Slide the year from 1300 to 1871, watch the borders move, then pin where real events happened and see how far off you were.

**Play the public beta:** https://pinpast-preview.pinpast.workers.dev

![571 years of shifting Italian borders, 1300 to 1871](img/preview/italy-borders.gif)

| Atlas, 1478 | Daily result |
|---|---|
| ![Italy in 1478](img/preview/atlas-1478.png) | ![Daily 5 result](img/preview/daily-result.png) |

## What's in it

- **Atlas:** a time slider over Italian borders, 1300 to 1871. Try [1478](https://pinpast-preview.pinpast.workers.dev/italy?y=1478).
- **Daily 5:** five events a day, scored by distance. Share a link and friends play the same round against your pins.
- **City Blitz:** five free routes (Rome, Florence, Venice, Naples & Palermo, Milan to Siena), five landmarks each, in time order.
- **Six languages:** English, Chinese, German, French, Italian, Spanish.
- **No framework, no build step:** ES2020 + SVG + Canvas, loaded as deferred scripts.

## Run it locally

```sh
npm install                    # dev dependency: Playwright, for E2E tests
node scripts/dev/serve.mjs     # static server + mock API on http://127.0.0.1:4173
node --test tests/unit         # unit tests
npm run check                  # static checks
npx playwright test            # E2E, desktop 1280x800 and mobile 390x844, against the mock server
```

The production border slices (`data/italy/`) are built by a separate pipeline and are not in this repo. Without them the dev server uses the test fixture in `tests/fixtures/data/italy/`, which covers 1475 to 1481 only. The API backend (Cloudflare Worker) is not part of this repo either; the dev server ships a mock with the same contract.

## Data and credits

- Historical borders: [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) v0.2.2, Seshat Global History Databank, CC BY 4.0. Clipped to Italy, simplified, attributes reduced.
- Modern regions: ISTAT, administrative boundaries as of 1 January 2026, CC BY 4.0. Reprojected and simplified.
- Events: [Wikidata](https://www.wikidata.org), CC0 1.0.
- Source links: English [Wikipedia](https://en.wikipedia.org) (links only, no article text is shipped).
- Base map: [Natural Earth](https://www.naturalearthdata.com), public domain.

Borders before 1871 are approximate, and sources sometimes disagree on who held a place. When an event's ruler could not be checked, the game shows none.

## License

GPL-3.0. See [NOTICE.md](NOTICE.md) for upstream attribution and exact modifications.

Bug reports and border corrections are welcome as issues.
