# Ofie

*Ofie* is Twi for "home". It is a free, open-source house designer that runs in the browser. You pick a place, and Ofie designs a small house for that place's climate: which way it faces, where the rooms go, how big the windows are, how deep the eaves are, what the walls and roof are made of, how high the floor sits and how big the rain tank should be. Every choice comes with a plain reason and a source, and you can switch any choice off to see what it was worth.

![The same family house designed for Accra, Delhi, Nairobi, Dhaka and Oslo](docs/screenshots/compare-futuristic.jpg)

This is version 0.1. It works, it is tested, and its comfort numbers are **estimates** from a simple model that has not yet been checked against EnergyPlus. See [docs/validation.md](docs/validation.md).

## What it does

1. **Climate.** Ten years (2015-2024) of hourly ERA5 data from Open-Meteo for a 0.1° grid cell, turned into one typical year (TMY3 method). NASA POWER and PVGIS are fallbacks.
2. **Diagnosis.** Köppen-Geiger class, monthly summary, day-night swing, degree-days, wind roses, sun path (NOAA), Givoni bioclimatic chart, Mahoney Tables.
3. **Design moves.** Fourteen rules (orientation, sun-sized overhangs, west shading, cross-ventilation, light-and-open, heavy walls, night cooling, insulated or reflective roof, courtyard, compact and insulated, sun-side windows, ceiling fans, rain roof, flood floor), each with a reason, a source and a switch. A short simulation check can overrule a rule, and the card says when it did.
4. **Layout search.** Every plan form the climate and moves allow is built and run through the comfort model, and the best three are offered. Plans are polygons laid along a spine, so they can be straight, bent, curved, S-shaped, wrapped round a courtyard or oval. Each demo city gets a different form: an S-curve turned to the breeze in Accra, a crescent wrapped round a courtyard in Delhi, an oval ring in Nairobi, twin curved wings over a central breezeway on pilotis in Dhaka, and a two-storey pebble in Oslo.
5. **Three styles.** *Futuristic* (default): fluid shell roofs whose eaves deepen where the sun analysis needs shade and whose corners sweep down to the ground, curved walls with faceted glazing, perforated screens whose density follows each wall's sun. *Contemporary*: straight bars, L and U plans, thin roof planes, tall glazing, screens. *Simple build*: block walls, a sheet roof on timber, ordinary windows, for low budgets. The climate moves drive all three, and the comfort estimate is computed for the style you pick.
6. **3D and plan.** three.js view with real shadows for any month and hour, the month's sun path, and a cut-away. A dimensioned SVG plan that also prints.
7. **Comfort estimate.** Hourly ISO 13790 (5R1C) model with a roof node, CIBSE AM10 natural ventilation, ASHRAE 55 adaptive comfort with air-speed allowance. Compared with a typical local house of the same size.
8. **Rain, materials, export.** Daily tank model on ten years of rain, a rough materials take-off, a printable A4 sheet, SVG and JSON downloads, share by link.
9. **Five cities.** The same family designed for Accra, Delhi, Nairobi, Dhaka and Oslo, side by side. Their climate files ship with the app, so the demo works offline.

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # unit tests (vitest)
npm run typecheck
npm run build
```

More in [docs/getting-started.md](docs/getting-started.md).

## Project layout

```
src/core/        Science core: pure TypeScript, no DOM, no three.js. Runs in the browser, in Node and in tests.
  solar.ts         NOAA sun position
  climate.ts       types, compact storage, psychrometrics
  typical.ts       typical year (TMY3 / Finkelstein-Schafer)
  sources.ts       Open-Meteo, NASA POWER and PVGIS request builders and parsers
  comfort.ts       ASHRAE 55 and EN 16798 adaptive comfort, heat index
  diagnose.ts      monthly summary, Köppen, Givoni, Mahoney, wind rose
  strategies.ts    the design moves (rules, reasons, sources)
  irradiance.ts    sun on walls and roofs, overhang sizing
  geom.ts          spines, bands and polygons
  plan.ts          plan forms and the candidate set for the layout search
  shell.ts         roof surfaces (shared by 3D, plan, materials, rain)
  generator.ts     openings, eaves, screens, constructions, baseline house
  house.ts         the HouseModel type and wall finding
  thermal.ts       5R1C hourly model with roof node
  ventilation.ts   CIBSE AM10 opening equations
  rain.ts          yield-after-spillage tank model
  materials.ts     rough take-off
  design.ts        the whole pipeline, layout search, simulation check, move values
src/viewer/      three.js scene (lazy-loaded)
src/components/  React UI
src/app/         Next.js pages and the /api/climate route
public/climate/  typical years for the five demo cities (built by scripts/build-demo-climate.ts)
scripts/         climate builder, debug summary, validation run
tests/           unit tests
docs/            how it works, data, validation, getting started
```

## Documentation

- [Getting started](docs/getting-started.md)
- [How it works](docs/how-it-works.md): the science in plain words, with citations
- [Data](docs/data.md): sources, licences, limits
- [Validation](docs/validation.md): what has and has not been checked

## Not in v0.1 (planned for v0.2)

Cut to keep v0.1 small and honest, roughly in the order design.md suggested:

- **2050 climate toggle** (Open-Meteo CMIP6, morphing method). First thing cut.
- **EnergyPlus comparison** and the public accuracy page. EnergyPlus is not installed here; see docs/validation.md.
- **Plot input.** The layout search does not yet take plot size, shape or setbacks; plans are not checked against a site. Room arrangement within each form follows fixed adjacency rules rather than a free search.
- **Editing** walls and windows by hand (v0.1 edits by switching moves only).
- **Multi-zone model** (bedrooms and living separately), SET/PMV humidity comfort, Perez sky model.
- **Web Worker** for the simulation (it runs on the main thread in short steps; fine on a laptop, slower on a cheap phone).
- **PDF export** with pdf-lib, elevations and a section (v0.1 prints an A4 sheet from the browser and downloads SVG and JSON).
- **Prices** in the materials list, glTF and EPW export, French and other languages, feet-and-inches.
- **MapLibre map** with self-hosted tiles (v0.1 has a small OSM tile picker), user-uploaded EPW files.

## Limits

Ofie does not check structure, foundations, fire safety, earthquakes or building regulations. The climate data describes an area about 11 km across, not your street. Comfort and energy figures are estimates for comparing designs. Ask a qualified person to check any design before building.

## Ownership

Ofie is created and owned by Jackson Kojo Osei (Accra, Ghana), who holds the copyright to the code, documentation and design rules in this repository. It is released under the MIT licence, so anyone may use, change and share it. "Ofie" is not a registered trademark.

## Safety: what Ofie is not

Ofie gives early design guidance and estimates. It is not structural, fire or electrical engineering, and it does not replace a qualified architect or engineer, local building regulations, or a building permit. Comfort and energy figures are estimates from a simplified model and are labelled as such in the app. See [docs/validation.md](docs/validation.md) for how far they have been checked.

## Privacy and conduct

Ofie has no accounts and stores no designs or personal data. See [PRIVACY.md](PRIVACY.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Credits and licences

Code: MIT, see [LICENSE](LICENSE). Weather data by [Open-Meteo.com](https://open-meteo.com/) (ERA5 reanalysis, Copernicus Climate Change Service), CC BY 4.0. Map tiles © OpenStreetMap contributors. Some three.js helpers (procedural textures, plants, the building kit and sky) are adapted from the author's portfolio scenes.
