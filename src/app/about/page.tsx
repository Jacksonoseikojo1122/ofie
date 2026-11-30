import type { Metadata } from "next";
import { CITE } from "@/core/sources-cited";

export const metadata: Metadata = { title: "How Ofie works" };

export default function About() {
  return (
    <div className="wrap" style={{ maxWidth: 820 }}>
      <article className="panel">
        <h1>How Ofie works</h1>
        <p>
          Ofie takes the climate of a place, chooses the passive design moves that suit it, draws a small house that uses them, and estimates how comfortable that house would be without air-conditioning. Every step uses published, citable methods. None of it is new science; the new part is putting it together in one free tool.
        </p>
        <h2>1. Climate</h2>
        <p>
          Ofie downloads ten years (2015 to 2024) of hourly weather for the place from Open-Meteo, which serves the ERA5 reanalysis from the European Copernicus programme. It builds one typical year from it with the method used for US TMY3 files: for each month it picks the real month whose temperature, humidity, wind and sunshine look most like the ten-year average. The data covers a grid cell about 11 km across, so it describes the regional climate, not your street: it smooths out sea breezes, valleys and the heat of a city centre.
        </p>
        <h2>2. Diagnosis</h2>
        <p>
          From the typical year Ofie works out the Köppen-Geiger climate class, monthly averages, the day-to-night swing, heating and cooling degree-days, wind roses, and the sun path (NOAA solar position equations). It places every hour on the Givoni building bioclimatic chart and runs the Mahoney Tables, two classic tools for choosing passive strategies in the tropics.
        </p>
        <h2>3. Design moves</h2>
        <p>
          Fourteen design moves have plain rules: for example "rooms with windows on two sides" when moving air alone would make many hours comfortable, or "heavy walls" when days and nights differ by more than about 10 °C. Each move shows its reason with the place's own numbers and its sources. A short comfort check then tests a few moves (heavy walls, night cooling, roof, window sizes, shading): if the simulation clearly disagrees with a rule, Ofie follows the simulation and says so on the card.
        </p>
        <h2>4. The house</h2>
        <p>
          Plans are laid along a spine that can be straight, bent, curved, S-shaped, wrapped round a courtyard or oval. Ofie builds every plan form the climate and the moves allow, runs each one through the comfort model and offers the best three. In the futuristic style the forms are curved: an S-curve turned to the breeze, a crescent with its back to the hot wind, an oval ring, twin wings over a breezeway, a compact pebble for the cold. Roof shells take their eave depth, direction by direction, from the sun path; perforated screens get denser where a wall gets more sun.
        </p>
        <h2>5. Comfort estimate</h2>
        <p>
          An hourly thermal model (the ISO 13790 "5R1C" method, plus a roof node because roofs drive heat in the tropics) runs the house through the typical year with windows opened and closed by simple rules. Airflow uses the CIBSE AM10 opening equations. Comfort is judged with the ASHRAE 55 adaptive model, which suits naturally ventilated homes, with the allowance for moving air from fans or breezes. In cold places the house is assumed heated to 21 °C and the heating energy is reported instead.
        </p>
        <div className="note">
          <p>
            These numbers are estimates. The model has passed hand-checked test cases, but it has not yet been compared with EnergyPlus or with a real, measured house. Use the results to compare designs, not to predict exact temperatures.
          </p>
        </div>
        <h2>Sources</h2>
        <ul className="small">
          {Object.values(CITE).map((c) => (
            <li key={c.key} style={{ marginBottom: 4 }}>
              {c.full}{" "}
              {"url" in c && c.url ? (
                <a href={c.url} target="_blank" rel="noreferrer">
                  link
                </a>
              ) : null}
            </li>
          ))}
        </ul>
        <h2>Data and privacy</h2>
        <p>
          The design is worked out in your browser. Ofie's server only fetches and caches climate data for a grid cell. Searches go to the Open-Meteo geocoding service. Map tiles come from OpenStreetMap. Nothing about your house is stored on a server; a design is shared by its link.
        </p>
        <p>Code: MIT licence. Weather data: Open-Meteo.com, CC BY 4.0.</p>
      </article>
    </div>
  );
}
