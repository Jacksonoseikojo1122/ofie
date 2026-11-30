# Validation: what has and has not been checked

Short version: the building blocks are tested against published reference values and hand calculations. The whole-house comfort estimates have **not** yet been compared with EnergyPlus or with a measured house. Until they are, the app labels every comfort and energy figure as an estimate and tells people to read comfort hours as plus or minus about 10 points.

## Checked (automated, `npm test`, 69 tests)

| Part | Checked against | Result |
|---|---|---|
| Solar declination | Meeus, *Astronomical Algorithms*, example 25.a (1992 Oct 13): -7.78507° | within 0.001° |
| Equation of time | Meeus example 28.b: +13 min 42.7 s; yearly extremes (about -14.2 min mid-February, +16.4 min early November) | within 0.05 min |
| Sun position | Solar noon in June at 40° N (azimuth 180°, altitude 90 - 40 + 23.44); equinox at the equator (day length 12 h + about 7 min, east and west azimuths); polar night and day at Tromsø | pass |
| Profile angle | Hand calculation | exact |
| Adaptive comfort | ASHRAE 55 formula; same numbers as pythermalcomfort `adaptive_ashrae` for a running mean of 20 °C (24.0, 20.5, 27.5); EN 16798-1 category II; air-speed steps; applicability limits | exact |
| Running mean | Constant input; step response with α = 0.8 | exact |
| Heat index | NWS table (90 °F / 70 % gives 106 °F; 100 °F / 40 % gives 109 °F) | within 0.5 °C |
| Psychrometrics | Dew point and humidity ratio at 25 °C / 50 %; Stull (2011) wet-bulb example | within 0.5 |
| Köppen-Geiger | Synthetic Af, Dfb, BWh and highland records | pass |
| Mahoney Tables | Hot-humid and hot-dry synthetic months give the expected indicators and recommendations | pass |
| Typical year | Finkelstein-Schafer statistic; a three-year record offset by ±2 K picks the middle year for all 12 months; leap days dropped; gap filling | pass |
| 5R1C model, no gains | Settles at the outdoor temperature | within 0.001 K |
| 5R1C model, ideal heating | Steady heating power equals the hand-derived network conductance × ΔT | within 1 % |
| 5R1C model, internal gain | Steady-state energy balance (heat in = heat out through all paths) | within 1 % |
| 5R1C model, mass | More thermal mass gives a smaller daily indoor swing | pass |
| Roof node | Hot roof with uninsulated ceiling warms the room more than an insulated one | pass |
| Ventilation | AM10 equations (series areas, cross, single-sided, stack), wind profile | exact |
| Rain tank | Hand-worked four-day yield-after-spillage case; bigger tanks never less reliable | exact |
| Generator | For all five demo cities: no overlapping rooms, every room has a door, every habitable room has a window, area within 75-120 m², expected layout per climate | pass |
| Design vs typical house | For all five cities the design is at least as comfortable (or uses less heating) | pass |
| Layout search | The five demo cities get five different plan forms (S-curve or arc, crescent, oval ring, twin wings or arc, pebble); alternatives are ranked best first; every style, climate and move setting has at least one candidate | pass |
| Plan, walls and roof agree | Every outside wall lies on its room's boundary; outside plus inside wall lengths add up to the room perimeters (within 0.5 m, from tiny slivers at curve joints); openings fit their walls; the roof shell covers every roofed room | pass |
| Styles | Futuristic, contemporary and simple share the same moves; futuristic has curved walls, a shell roof and screens; simple has no screens | pass |

## Checked (indicative): BESTEST-style free-float cases

`npm run validate` builds the ASHRAE Standard 140 cases 600FF (lightweight) and 900FF (heavyweight) in Ofie's thermal model: an 8 × 6 × 2.7 m box, 12 m² of south glazing, 200 W of internal gains, 0.5 air changes per hour, BESTEST U-values and absorptances, no heating or cooling.

**Caveat.** The real test uses a specific Denver TMY weather file, which we did not have. These runs use Ofie's own typical year for the Denver airport grid cell (ERA5, 2015-2024). Its outdoor extremes and radiation differ (for example its coldest hour is -16.8 °C), so this is a check that the model behaves sensibly, not a BESTEST pass or fail.

Run on 29-30 November 2026:

| Case | Ofie max °C | Reference max | Ofie min °C | Reference min | Ofie mean °C | Reference mean |
|---|---|---|---|---|---|---|
| 600FF | 70.0 | 64.9 to 69.5 | -11.5 | -18.8 to -15.6 | 26.8 | 24.2 to 27.4 |
| 900FF | 49.5 | 41.8 to 44.8 | 2.4 | -6.4 to -1.6 | 26.8 | 24.5 to 27.5 |

The reference ranges are the spread of the reference programs as commonly reproduced from ASHRAE 140 and IEA BESTEST; check them against the current edition of ASHRAE 140 before quoting.

What this says:

- **Annual means are inside the reference range** for both cases.
- **Minimums are warmer** than the reference. Expected: our weather's coldest hour is several degrees milder than the BESTEST file's.
- **Maximums are too high**, slightly for the light case (+0.5 K above the range) and clearly for the heavy case (+4.7 K). Part of this is weather; part is likely the model. A single-node 5R1C network is known to be less accurate for heavy buildings, and Ofie's window gains use a fixed angle factor rather than angle-dependent transmittance. **Treat Ofie's peak indoor temperatures for heavy houses (Delhi, Dhaka, Nairobi) with extra caution.** The app shows peak temperature only rounded and only next to the typical house.

One change was made after the first run: the ISO 13790 angle factor F_w = 0.9 for window solar gains (ISO 13790 11.3.3) had been left out. Adding it moved the means into range. No other tuning was done.

## Not yet checked

- **EnergyPlus comparison** (design.md, section 6): the same five demo houses and five typical houses, exported from the same `HouseModel` and the same weather, compared hour by hour. Targets set in advance: comfort hours within ± 5 points, hourly temperature CV(RMSE) ≤ 15 % and NMBE within ± 5 %, and agreement on which design is better in at least 9 of 10 pairs. EnergyPlus is not installed on the development machine; this is a v0.2 task.
- **The real BESTEST weather file** for a proper ASHRAE 140 run.
- **SET / PMV** cross-check for humid hours (pythermalcomfort).
- **Ventilation rates** against measurements or CFD. The AM10 equations are rough; neighbours and trees are ignored.
- **The window opening rules.** They are assumptions about behaviour, not measurements.
- **Rain**: no comparison with measured tank behaviour.
- **A real house**: a temperature logger in one built house (for example in Accra) is the most convincing check and is planned.

## Known model limitations

- One thermal zone for the whole house. Bedrooms and living rooms are not separated.
- Curved walls are faceted into ~0.4 m edges; window and wall solar gains use each edge's direction, grouped in 5 degree bins.
- The wind model treats openings facing within about 75 degrees of the wind as inlets and those facing away as outlets; on curved plans this is a rough reading of AM10.
- Air movement from fans and from cross-ventilation overlap, so the value of cross-ventilation is understated where fans are assumed.
- Ground temperature is the constant annual mean.
- Overhang shading ignores the ends of overhangs and side fins; trees on the west are a fixed 60 % cut in direct sun on west walls and windows.
- Diffuse sky is isotropic.
- The humid-heat count uses outdoor moisture content indoors (no moisture from cooking, people or washing).
