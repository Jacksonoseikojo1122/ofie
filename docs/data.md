# Data: sources, licences and limits

## Weather

| Role | Source | Licence and terms | Notes |
|---|---|---|---|
| Main | [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api) (ERA5 / ERA5-Land reanalysis) | Data CC BY 4.0. The free API is for **non-commercial use** with fair-use limits (up to 10,000 calls a day). Attribution "Weather data by Open-Meteo.com" is shown in the app footer. | One request per grid cell for 2015-2024, hourly; about 235 weighted calls. Cached forever per 0.1° cell. |
| Time zone | Open-Meteo (same API, one day, one variable) | as above | Used only to get the IANA zone; the standard UTC offset comes from the browser or Node's Intl data. |
| Fallback 1 | [NASA POWER](https://power.larc.nasa.gov/docs/services/api/temporal/hourly/) hourly | Public, no key. Cite the NASA Langley Research Center POWER Project. | Ten requests (one per year). Used only if Open-Meteo fails. Not exercised live in v0.1; parser is unit-tested. |
| Fallback 2 | [PVGIS](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis_en) TMY (EU JRC) | Free; 30 calls/s per IP | Already a typical year. No rainfall or cloud cover: the app says so and the tank panel is empty. Not exercised live in v0.1. |
| Not used | climate.onebuilding.org TMYx | No licence published ("All Rights Reserved") | Never mirrored. A future option lets users load their own EPW in the browser. |

If Ofie ever charges money, it must buy an Open-Meteo plan or self-host the open-source Open-Meteo server.

## Demo climate files

`public/climate/{accra,delhi,nairobi,dhaka,oslo}.json` are typical years built by `scripts/build-demo-climate.ts` from Open-Meteo on 29 November 2026. They are derived from ERA5 (CC BY 4.0) and carry the attribution in their metadata. About 240 KB each as JSON (about 70 KB gzipped). Format: integers (temperature × 10, wind × 10, rain × 10), 8,760 hours from 1 January 00:00 UTC, plus monthly 10th/90th percentiles and the daily rain of all ten years.

| City | Grid cell | Time zone | Months picked from |
|---|---|---|---|
| Accra | 5.6, -0.2 | Africa/Accra (UTC+0) | 2018-2024 |
| Delhi | 28.6, 77.2 | Asia/Kolkata (UTC+5.5) | 2017-2023 |
| Nairobi | -1.3, 36.8 | Africa/Nairobi (UTC+3) | 2016-2023 |
| Dhaka | 23.8, 90.4 | Asia/Dhaka (UTC+6) | 2018-2024 |
| Oslo | 59.9, 10.8 | Europe/Oslo (UTC+1) | 2016-2024 |

`validation/data/denver.json` is the same for the Denver airport cell, used only by the validation script.

## Other services

- **Place search**: [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api), called from the browser with what the user types. Same terms as above.
- **Map tiles**: tile.openstreetmap.org, © OpenStreetMap contributors (ODbL), under the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/). Fine for development and light use; for a public launch, switch to self-hosted Protomaps PMTiles or a tile provider (planned).

## Limits of the data

- **Resolution.** ERA5 is about 31 km (ERA5-Land about 9 km). It smooths sea breezes, valleys and city heat islands. The app says "regional climate, not your street".
- **Reanalysis bias.** ERA5 radiation and humidity can be biased in the tropics, coastal and urban sites. PVGIS (satellite radiation) is a better reference for radiation in Africa and South Asia; a comparison is a v0.2 task.
- **Ten years** is short for a typical year. Ofie shows a warm-year line (90th percentile) on the monthly chart and uses all ten years for the rain tank.
- **Wind** is at 10 m over open land. Ofie reduces it for the user's surroundings, but neighbours, walls and trees can halve real airflow.
- **No future climate yet.** The 2050 toggle (Open-Meteo CMIP6 data, morphing method) is planned for v0.2.

## Privacy

The design is computed in the browser. The server sees only the grid cell asked for. Designs are shared by URL; nothing is stored.
