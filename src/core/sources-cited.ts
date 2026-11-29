// Bibliography. Every design move and method in Ofie points at one of these.
// Keep entries short and checkable; page numbers only where verified.

export type Citation = { key: string; short: string; full: string; url?: string };

export const CITE = {
  givoni1992: {
    key: "givoni1992",
    short: "Givoni 1992",
    full: "Givoni, B. (1992). Comfort, climate analysis and building design guidelines. Energy and Buildings, 18(1), 11-23.",
    url: "https://doi.org/10.1016/0378-7788(92)90047-K",
  },
  givoni1976: {
    key: "givoni1976",
    short: "Givoni 1976",
    full: "Givoni, B. (1976). Man, Climate and Architecture (2nd ed.). Applied Science Publishers, London.",
  },
  givoni1994: {
    key: "givoni1994",
    short: "Givoni 1994",
    full: "Givoni, B. (1994). Passive and Low Energy Cooling of Buildings. Van Nostrand Reinhold, New York.",
  },
  mahoney: {
    key: "mahoney",
    short: "Mahoney Tables",
    full: "Koenigsberger, O. H., Ingersoll, T. G., Mayhew, A. & Szokolay, S. V. (1974). Manual of Tropical Housing and Building, Part 1: Climatic Design. Longman, London. Mahoney Tables first published by UN DESA (1971), Climate and House Design.",
  },
  olgyay1963: {
    key: "olgyay1963",
    short: "Olgyay 1963",
    full: "Olgyay, V. (1963). Design with Climate: Bioclimatic Approach to Architectural Regionalism. Princeton University Press.",
  },
  olgyay1957: {
    key: "olgyay1957",
    short: "Olgyay & Olgyay 1957",
    full: "Olgyay, A. & Olgyay, V. (1957). Solar Control and Shading Devices. Princeton University Press.",
  },
  ashrae55: {
    key: "ashrae55",
    short: "ASHRAE 55-2023",
    full: "ANSI/ASHRAE Standard 55-2023, Thermal Environmental Conditions for Human Occupancy, section 5.4 (adaptive model) and 5.4.2.3 (elevated air speed).",
    url: "https://www.ashrae.org/technical-resources/bookstore/standard-55-thermal-environmental-conditions-for-human-occupancy",
  },
  en16798: {
    key: "en16798",
    short: "EN 16798-1:2019",
    full: "EN 16798-1:2019, Energy performance of buildings, Ventilation for buildings, Part 1: Indoor environmental input parameters. Annex B (adaptive comfort).",
  },
  iso13790: {
    key: "iso13790",
    short: "ISO 13790:2008",
    full: "ISO 13790:2008, Energy performance of buildings, Calculation of energy use for space heating and cooling. Annex C, simple hourly method (5R1C). Superseded by ISO 52016-1:2017.",
  },
  am10: {
    key: "am10",
    short: "CIBSE AM10",
    full: "CIBSE (2005). AM10: Natural ventilation in non-domestic buildings. Chartered Institution of Building Services Engineers, London. With BS 5925:1991.",
  },
  noaa: {
    key: "noaa",
    short: "NOAA Solar Calculator",
    full: "NOAA Global Monitoring Laboratory, Solar Calculation Details (after Meeus, Astronomical Algorithms, 1998).",
    url: "https://gml.noaa.gov/grad/solcalc/calcdetails.html",
  },
  tmy3: {
    key: "tmy3",
    short: "Wilcox & Marion 2008",
    full: "Wilcox, S. & Marion, W. (2008). Users Manual for TMY3 Data Sets. NREL/TP-581-43156. National Renewable Energy Laboratory.",
    url: "https://www.nrel.gov/docs/fy08osti/43156.pdf",
  },
  fewkes2000: {
    key: "fewkes2000",
    short: "Fewkes & Butler 2000",
    full: "Fewkes, A. & Butler, D. (2000). Simulating the performance of rainwater collection and reuse systems using behavioural models. Building Services Engineering Research and Technology, 21(2), 99-106.",
    url: "https://doi.org/10.1177/014362440002100204",
  },
  thomas2007: {
    key: "thomas2007",
    short: "Thomas & Martinson 2007",
    full: "Thomas, T. H. & Martinson, D. B. (2007). Roofwater Harvesting: A Handbook for Practitioners. IRC International Water and Sanitation Centre, Delft.",
  },
  akbari: {
    key: "akbari",
    short: "Akbari et al. 2001",
    full: "Akbari, H., Pomerantz, M. & Taha, H. (2001). Cool surfaces and shade trees to reduce energy use and improve air quality in urban areas. Solar Energy, 70(3), 295-310.",
    url: "https://doi.org/10.1016/S0038-092X(00)00089-X",
  },
  ashraeFund: {
    key: "ashraeFund",
    short: "ASHRAE Fundamentals",
    full: "ASHRAE Handbook, Fundamentals (2017), chapter 14 (climatic design, sol-air temperature) and chapter 24 (airflow around buildings, wind profile).",
  },
  fathy1986: {
    key: "fathy1986",
    short: "Fathy 1986",
    full: "Fathy, H. (1986). Natural Energy and Vernacular Architecture: Principles and Examples with Reference to Hot Arid Climates. University of Chicago Press for the United Nations University.",
  },
  unhabitat2014: {
    key: "unhabitat2014",
    short: "UN-Habitat 2014",
    full: "UN-Habitat (2014). Sustainable Building Design for Tropical Climates: Principles and Applications for Eastern Africa. Nairobi.",
    url: "https://unhabitat.org/sustainable-building-design-for-tropical-climates",
  },
  fema312: {
    key: "fema312",
    short: "FEMA P-312",
    full: "FEMA P-312 (2014). Homeowner's Guide to Retrofitting: Six Ways to Protect Your Home from Flooding (3rd ed.). Elevation and freeboard.",
  },
  passivhaus: {
    key: "passivhaus",
    short: "Feist et al.",
    full: "Feist, W. et al. Passive House Planning Package (PHPP) principles: compact form, insulation, airtightness, solar gain. Passive House Institute, Darmstadt.",
  },
  koppen: {
    key: "koppen",
    short: "Peel et al. 2007",
    full: "Peel, M. C., Finlayson, B. L. & McMahon, T. A. (2007). Updated world map of the Koppen-Geiger climate classification. Hydrology and Earth System Sciences, 11, 1633-1644.",
    url: "https://doi.org/10.5194/hess-11-1633-2007",
  },
  liuJordan: {
    key: "liuJordan",
    short: "Liu & Jordan 1960",
    full: "Liu, B. Y. H. & Jordan, R. C. (1960). The interrelationship and characteristic distribution of direct, diffuse and total solar radiation. Solar Energy, 4(3), 1-19.",
  },
  era5: {
    key: "era5",
    short: "ERA5 via Open-Meteo",
    full: "Hersbach, H. et al. (2020). The ERA5 global reanalysis. Q. J. R. Meteorol. Soc. 146:1999-2049. Served by Open-Meteo (Zippenfenig, P., 2023, Open-Meteo.com Weather API), CC BY 4.0.",
    url: "https://open-meteo.com/en/docs/historical-weather-api",
  },
} satisfies Record<string, Citation>;

export type CiteKey = keyof typeof CITE;
