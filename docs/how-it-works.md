# How Ofie works

This is the science in plain words, with the sources. Each method is marked:

- **fact**: accurate enough to show as a plain number for that dataset;
- **estimate**: shown with a range or an "estimate" label;
- **guide**: a rule of thumb, shown as advice.

## 1. Climate data (fact for the dataset)

Ofie fetches ten years of hourly weather (2015-2024) for a 0.1° grid cell from the Open-Meteo Historical Weather API, which serves the ERA5 and ERA5-Land reanalyses (Hersbach et al. 2020). Variables: air temperature, relative humidity, wind speed and direction at 10 m, global, direct-normal and diffuse radiation, rain and cloud cover.

From the ten years it builds one **typical year** with the Sandia method used for TMY3 (Wilcox & Marion 2008): for each calendar month, each year's daily statistics (max, min and mean temperature and dew point, max and mean wind, daily global and direct radiation) are compared with the ten-year distribution using the Finkelstein-Schafer statistic, weighted as in TMY3, and the closest month is picked. Joins are smoothed over six hours. Simplification: TMY3 also applies persistence tests to a short list of five candidates; v0.1 takes the lowest weighted score.

Ten years is short (TMY normally uses 15-30), so Ofie also keeps the 10th and 90th percentile of each month's mean temperature and rainfall, and the daily rain of all ten years for the tank model.

Radiation values are hour-ending means, so the sun position for an hour is taken at its midpoint.

Code: `src/core/typical.ts`, `src/core/sources.ts`.

## 2. Sun position (fact)

NOAA Solar Calculator equations, after Meeus, *Astronomical Algorithms* (1998). Tests check the declination and equation of time against Meeus's worked examples 25.a and 28.b, the yearly extremes of the equation of time, solstice declination, equinox day length and polar day and night. Used for the 3D shadows, the sun path, the overhang sizing and the thermal model. Code: `src/core/solar.ts`.

Radiation on walls uses the isotropic sky model (Liu & Jordan 1960) with ground reflectance 0.2. Perez (1990) is a planned upgrade.

## 3. Climate diagnosis (guide)

- **Köppen-Geiger** class from monthly temperature and rain (rules of Peel et al. 2007, with 0 °C as the C/D boundary as in Beck et al. 2018).
- **Givoni building bioclimatic chart**: every hour is placed in one zone (comfortable as is; comfortable with moving air; with heavy walls; heavy walls plus night cooling; evaporative cooling; internal gains; passive solar; heating; air-conditioning or dehumidifying). Boundaries are simplified from Givoni (1992) for hot developing countries and the zones used by Climate Consultant. Each hour goes to the first zone it fits, so shares add to 100 %.
- **Mahoney Tables** (Koenigsberger et al. 1974; UN DESA 1971): monthly humidity groups, day and night thermal stress, the six indicators (H1-H3, A1-A3) and the layout, spacing, air movement, opening, wall and roof recommendations. Recommendation wording is simplified.
- **Degree-days** (base 18 °C) from daily means, hours above 35 °C, wind roses for the whole year and for hot hours (hours more than 2 K above the adaptive neutral temperature).

Code: `src/core/diagnose.ts`.

## 4. Design moves (guide)

`src/core/strategies.ts` holds the rules as data plus small functions. The climate is first put in one of four classes: hot-humid, hot-dry, mild or cold (from heating degree-days, hours above 35 °C, day-night swing and humidity). Then each move fires or not:

| Move | Fires when (simplified) | Main sources |
|---|---|---|
| Long walls face north and south | latitude below 66° | Olgyay 1963; Mahoney; Givoni 1976 |
| Overhangs sized to the sun | warm sunny hours are common | Olgyay & Olgyay 1957; NOAA |
| Shade the west side | warm side of the chart over 15 % and strong west sun | Givoni 1976; Mahoney |
| Rooms with windows on two sides | moving air fixes 15 %+ of hours, or Mahoney H1 in 3+ months | Givoni 1992; Mahoney; CIBSE AM10 |
| Light and open | hot-humid class | Mahoney; UN-Habitat 2014 |
| Heavy walls | Mahoney A1 in 3+ months or mean swing 10 °C+, not hot-humid or cold | Mahoney; Givoni 1994 |
| Cool the house at night | hot-dry, or mild with a warm season and a big swing | Givoni 1994 |
| Insulated roof, reflective where heat is the problem | all but cold climates; reflective only where warm hours outnumber cool ones | Akbari et al. 2001; ASHRAE Fundamentals |
| Rooms around a courtyard | hot-dry class, 2+ bedrooms | Mahoney; Fathy 1986 |
| Compact, insulated, airtight | over 2,000 heating degree-days | Passive House principles; ISO 13790 |
| Bigger windows to the sun side | cool side of the chart over 30 % | Givoni 1992 |
| Ceiling fans | warm side of the chart over 10 % | ASHRAE 55 |
| Roof that drains to one tank | over 600 mm of rain a year | Thomas & Martinson 2007; Fewkes & Butler 2000 |
| Floor raised above flood water | the user says the plot floods, or "not sure" on low, very wet sites | FEMA P-312 |

**Overhang depth** is computed, not guessed: for every warm, sunny hour, Ofie finds the overhang depth that would fully shade a window on that wall (depth = (gap above window + window height) / tan(profile angle)) and takes the depth that covers 80 % of the direct sun energy on that wall in those hours. Depths are capped (1.2 m east and west, 1.5 m on the pole side, 2.4 m on the equator side); above 1.2 m on the equator side the house gets a veranda instead of plain eaves.

**Simulation check.** Rules come from century-old design guidance and sometimes disagree with the hourly model. After the rules run, Ofie flips each of six moves (heavy walls, night cooling, roof, sun-side windows, overhangs, west shading) one at a time and keeps the flip if it gives at least 1.5 more comfortable hours in every 100 (or, in heated climates, at least 3 % less heating). The card says so when this happens. Examples from the demo: in Dhaka the check adds heavy walls and night cooling (cool winter nights); in Nairobi it drops the roof insulation the rule proposed.

**Floors.** In v0.1 the floor is raised only for floods, and then on a solid plinth. Earlier drafts raised hot-humid houses on piers, as the Mahoney Tables and much tropical guidance suggest, but the model found that contact with the ground (which stays near the annual mean temperature) helped comfort in every demo city. Whether the model is right about this, given termites, damp and how ground temperature really behaves under a house, is a question for the architect reviews planned for v0.2.

## 5. The house (guide)

`src/core/generator.ts` builds a `HouseModel` (`src/core/house.ts`): rooms as rectangles on a 0.6 m grid, walls and openings derived from them, constructions, roof, floor, tank. Everything downstream reads only this.

Layouts (v0.1 uses fixed, hand-checked arrangements of rooms, sized from the brief, rather than the slicing-tree search in design.md):

- **Two blocks with a breezeway** (hot-humid): a living block and a sleeping block, both one room deep so every room has windows on two opposite walls, with verandas on the equator side and a covered breezeway between. Store, bathroom and kitchen at the west end as a buffer.
- **Rooms around a courtyard** (hot-dry): bedrooms on the pole side, living and kitchen on the equator side, bathroom and store on the west, a shaded gallery along the courtyard, flat insulated roof, concrete sunshades over windows.
- **Compact single storey** (mild): bedrooms off a short hall, living and kitchen on the equator side.
- **Compact two storeys** (cold, 3 bedrooms): living and kitchen below, bedrooms above, a central stair.

Southern-hemisphere houses are mirrored so the equator side faces north. Switching off "long walls face north and south" turns the house a quarter turn.

Windows: a window-to-floor ratio per climate (13-20 %), shared over a room's outside walls by orientation weights (smaller to the west when the west is shaded, larger to the equator side when sun-side windows are on), split into units no wider than 2.4 m, sill 0.6 m (body height) where cross-ventilation matters. Doors go to a hall, veranda or breezeway first.

### Styles

The same moves can be built two ways. The style changes geometry and materials, and the model sees those changes:

| | Modern (default) | Simple build |
|---|---|---|
| Roof | Hot-humid: a curved shell (wave) rising to the equator side, or a butterfly roof with a valley gutter where rain is heavy. Mild: a thin single-pitch plate with a glazed clerestory. Hot-dry: a flat insulated plate projecting 0.6 m. Cold: a sharp gable in dark standing-seam metal with minimal eaves. Rounded plan corners on the shells. | Hipped or single-pitch sheet roof; gable tiles in cold places; flat slab with parapet for courtyards. |
| Windows | Near floor-to-ceiling where a veranda, courtyard or deep eave shades them (more glass on shaded walls, 18-30 % of floor area); narrow slots, at most 0.6 m wide, on screened east and west walls; glazed doors from bedrooms to verandas; big south glazing in cold climates. | Ordinary windows, 13-20 % of floor area. |
| Sun screens | Perforated panels 0.4 m in front of the west (and in hot places east, and in hot-dry places the equator-side) walls. The model cuts direct sun on those walls and windows by 50 %. | Trees on the west only. |
| Floor | Floating plinth; for floods, a slab on slim columns (pilotis), which loses ground contact in the model. | Solid plinth. |
| Landscape | Terrace (mild), courtyard reflecting pool (hot-dry, not modelled), timber-clad tank, stepping stones, planting. | Paving and a few shrubs. |

The modern style's extra glass has a cost the app shows rather than hides: in the demo, Oslo's modern house needs about 30 % more heating than the simple one (still about half of the typical older house), and Dhaka's pilotis cost a few comfortable hours against a solid plinth.

## 6. Comfort estimate (estimate)

**Thermal model** (`src/core/thermal.ts`): the ISO 13790:2008 annex C simple hourly method (5R1C network: air, surface and mass nodes) for the whole house as one zone, solved with the standard's Crank-Nicolson scheme. Areal heat capacities and the effective mass area follow ISO 13790 12.3.1.2 from the constructions (EN ISO 13786 values). Solar gains through windows use g × 0.9 (ISO's angle factor) × (1 - frame), with hourly overhang shading from the sun's profile angle; opaque walls get absorbed sun and lose long-wave heat to the sky (ISO 13790 11.3.5).

**Roof node.** In tropical single-storey houses the roof is the largest heat gain, and a lumped U-value misses how hot the ceiling gets. Ofie adds one node for the roof space (or the roof slab): it is driven by the sol-air temperature of the outer skin (absorbed sun minus sky radiation, ASHRAE Fundamentals), vented to outside air, and coupled through the ceiling to the internal surface node. It is solved implicitly each hour.

**Ground.** Ground floors exchange heat with a constant ground temperature equal to the annual mean air temperature, a common simplification.

**Ventilation** (`src/core/ventilation.ts`, CIBSE AM10 and BS 5925): cross ventilation Q = Cd A_eff U √ΔCp between opposite facades, single-sided Q = 0.025 A U, stack Q = Cd A √(2 g h ΔT / T), wind and stack combined in quadrature; site wind reduced from 10 m open country to eaves height with the ASHRAE power law; ΔCp from a smooth fit to the shape of low-rise data. Windows open and close by simple rules (for example "open whenever it is warm inside" in hot-humid places, "open only when it is cooler outside" with night cooling). Indoor air speed is 12-35 % of the site wind depending on how open the plan is (Givoni 1976), or 0.9 m/s under a fan.

**Comfort**: ASHRAE 55-2023 adaptive model, t_cmf = 0.31 t_pma + 17.8, 80 % band ± 3.5 K, with the elevated air-speed allowance (+1.2/1.8/2.2 K at 0.6/0.9/1.2 m/s) above 25 °C. Prevailing mean outdoor temperature: exponentially weighted running mean of daily means, α = 0.8. Outside 10-33.5 °C the model does not apply: hotter hours are judged at the limit and counted; in heated (cold) climates, days with a running mean below 10 °C use a fixed 20-26 °C band (EN 16798-1 category II) and the house is heated to 21 °C. All 8,760 hours count (people are at home at night).

The adaptive model ignores humidity, so Ofie also counts hours with an indoor heat index above 32 °C (NWS "extreme caution").

**Typical local house**: the same rooms in a compact plan, same orientation, 150 mm sandcrete block, bare metal roof with a thin uninsulated ceiling, single-glazed aluminium sliding windows, 0.45 m eaves, slab on the ground, no fans, windows open by day only. In cold places: an older timber house with 100 mm insulation and double glazing.

**Air-conditioning estimate**: the same model with windows shut and ideal cooling to 26 °C (ISO 13790 C.4.2), sensible load only, COP 3, shown as ± 30 %. **Heating**: ideal heating to 21 °C, shown as ± 25 %.

**What a move is worth**: flip the move, keep the rest, rerun, and compare comfortable hours (or heating). Air movement from fans and from cross-ventilation overlap in the model, so cross-ventilation can show little value where fans are assumed. It still matters when fans are off or the power is out, which the model does not count.

## 7. Rain (estimate)

Yield = roof plan area × rain × runoff coefficient (0.85 metal, 0.75 concrete, 0.7 tiles) × 0.9 for first-flush and filter losses (Thomas & Martinson 2007). Tank: daily yield-after-spillage model (Fewkes & Butler 2000) on all ten years of daily rain, for 2,000-20,000 litre tanks, with 25 litres per person per day for washing, laundry and flushing. Ofie suggests the smallest tank within 5 points of the best reliability and shows the driest year.

## 8. Materials (estimate)

Rough quantities from the drawing (`src/core/materials.ts`): 10 blocks per m² of 150 mm sandcrete wall plus 5 % breakage; about 110 bricks per m² of 230 mm wall; 1 bag of cement per 40 blocks laid and per 8 m² of plaster; 100 mm floor slab; strip footings 0.6 × 0.25 m; roof sheet area plus 10 % for laps; rafters at 1.2 m; purlins at 0.9 m. Plus or minus 10-20 %. No prices in v0.1.

## 9. What Ofie does not do

Structure, foundations, fire, earthquakes, termites, damp, local building rules, plot setbacks, costs. The 3D airflow is not shown at all in v0.1 rather than shown wrongly.

## References

Full list in `src/core/sources-cited.ts` and on the app's "How it works" page. Key ones:

- ANSI/ASHRAE Standard 55-2023, section 5.4.
- ISO 13790:2008, annex C.
- CIBSE AM10 (2005), Natural ventilation in non-domestic buildings; BS 5925:1991.
- Givoni, B. (1992). Comfort, climate analysis and building design guidelines. Energy and Buildings 18:11-23.
- Koenigsberger, O. H. et al. (1974). Manual of Tropical Housing and Building, Part 1.
- Olgyay, V. (1963). Design with Climate.
- Wilcox, S. & Marion, W. (2008). Users Manual for TMY3 Data Sets. NREL/TP-581-43156.
- Fewkes, A. & Butler, D. (2000). BSERT 21(2):99-106.
- NOAA Global Monitoring Laboratory, Solar Calculation Details.
- Peel, M. C. et al. (2007). HESS 11:1633-1644.
