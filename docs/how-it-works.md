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

## 5. The house and the layout search (guide)

**Plan model.** Every plan is one or more bands of rooms laid along a spine: a straight line, a bent line (L, U), a circular arc, an S-curve (two opposite arcs), a crescent or a closed oval (`src/core/geom.ts`, `src/core/plan.ts`). A room is a span along the spine between two offsets across it. Rooms that touch share exactly the same edges, so walls are found from the rooms: a shared edge is an inside wall, any other edge is an outside wall, facing either open air or an outdoor room. Curved walls are runs of short straight edges (about 0.4 m), so they can be built from ordinary blocks, and the thermal model sees each edge's own compass direction.

**Plan forms by style and climate:**

| | Futuristic | Contemporary and simple |
|---|---|---|
| Hot-humid (cross-ventilation) | Curved arc or S-curve, one room deep, veranda on the sunny side, turned towards the hot-season breeze; with heavy monsoon rain, twin curved wings either side of a covered breezeway under a roof that drains to the middle | Straight bar or L, one room deep, with a breezeway |
| Hot-dry (courtyard) | Crescent around a shaded courtyard, its closed back to the hot wind | U around a courtyard |
| Mild | Oval ring around a hall, or a gentle arc opening to the sun | Compact double-loaded plan with a terrace, or L |
| Cold (compact) | Two-storey pebble (the most compact smooth shape) | Two-storey box |

Within a form, rooms follow fixed rules: stores and wet rooms at the west end when the west is shaded, living room centred on the sun side, bedrooms off a veranda, gallery, hall or central stair. Southern-hemisphere plans are mirrored.

**The search** (`searchPlans` in `src/core/design.ts`): build every candidate form the moves allow, in several bends and turns (up to about 20), run each through the hourly model, score it (comfortable hours, or heating in cold places, with a small penalty for drifting from the target floor area), and keep the best three, preferring different forms. The UI shows them as "Layouts the search found" and you can switch between them. The move checks and move values keep the chosen form unless the move changes the form itself (cross-ventilation, courtyard, compact, orientation, west shading).

**Eaves by direction.** Ofie computes the overhang each compass direction needs (every 15 degrees) from the sun path and keeps it in a table. Curved roofs use it point by point, so the edge of a shell deepens where it faces the sun in the warm hours and thins where it does not. Where a veranda already shades a side, the eave there is reduced by the veranda depth.

**Roof shells** (`src/core/shell.ts`): one grid laid along the spine and across it. Profiles: a scoop rising towards the hot-season wind (hot-humid) or the sun (mild), a valley draining to the middle (heavy rain), a crest rising towards the hot wind (hot-dry), a dome (cold). Futuristic shells curve and their corners sweep down to the ground at the ends; contemporary and simple roofs use straight pitches. The same grid gives the 3D roof, the dashed roof outline on the plan, the roof area in the materials list and the rain catchment.

**Screens.** In futuristic and contemporary styles, outside walls that get a lot of warm-hour sun get a perforated screen 0.4 m in front. Its openness (30-70 %) follows that wall's own sun, and the model cuts direct sun on that wall by the closed share. Cool-dominated climates get none.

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
