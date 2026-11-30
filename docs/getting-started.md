# Getting started

## Requirements

- Node.js 20 or newer (the scripts use `--experimental-strip-types`, which needs Node 22.6+; Node 24 runs them without warnings about missing support).
- About 400 MB of disk for `node_modules`.

## Run it

```bash
npm install
npm run dev            # http://localhost:3000
```

Open the app, pick one of the five demo cities, or search for a town. A new place takes 5-60 seconds the first time while the server fetches ten years of hourly data and builds a typical year; after that it is cached in `.cache/climate/`.

## Check it

```bash
npm run typecheck
npm test               # vitest: solar, comfort, climate, thermal, ventilation, rain, generator
npm run build          # set NEXT_DIST_DIR=.next-build to build while `npm run dev` is running
npm run validate       # BESTEST-style free-float run, prints a table, writes validation/results.json
```

`node --experimental-strip-types scripts/inspect.ts accra --values` prints a text summary of a city's design and what each move is worth. Useful when changing rules.

## Rebuild the demo climate files

```bash
npm run climate:demo -- --force          # all five cities and the Denver validation site
npm run climate:demo -- accra --force    # one city
```

Each city is one Open-Meteo request for ten years of hourly data, which counts as roughly 235 of the free tier's 10,000 daily "calls". The script waits 40 seconds between cities. Please keep it that way.

## Settings for the climate API route

| Variable | Default | Meaning |
|---|---|---|
| `OFIE_CACHE_DIR` | `.cache/climate` | Where typical years are cached as JSON |
| `OFIE_OPEN_METEO_URL` | `https://archive-api.open-meteo.com/v1/archive` | Open-Meteo archive API base; point it at a self-hosted Open-Meteo instance to avoid the public API |
| `OFIE_MAX_BUILDS_PER_HOUR` | `20` | New grid cells fetched upstream per hour, per server process |

On hosts with a read-only file system the route falls back to an in-memory cache. For a public launch, move the cache to object storage or KV (see design.md, section 3).

## Offline use

In a production build (`npm run build && npm start`) a service worker caches the app shell, the three pages and the five demo climate files, and any other place once it has been opened. Development mode does not register the worker.

## Code layout

`src/core` is framework-free TypeScript with relative `.ts` imports, so it runs in Node scripts, in tests and in the browser unchanged. The UI (`src/components`) and the 3D viewer (`src/viewer`) only read `HouseModel` and the pipeline results from `src/core/design.ts`.
