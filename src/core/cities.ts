// The five demo places for "one family, five climates". Their typical-year
// files are built by scripts/build-demo-climate.ts and committed under
// public/climate/ so the demo works offline.

import type { Brief } from "./house.ts";

export type City = { id: string; name: string; country: string; lat: number; lon: number; floods: Brief["floods"]; blurb: string };

export const CITIES: City[] = [
  { id: "accra", name: "Accra", country: "Ghana", lat: 5.6037, lon: -0.187, floods: "unsure", blurb: "Hot and humid all year, small day-night swing, sea breeze." },
  { id: "delhi", name: "Delhi", country: "India", lat: 28.6139, lon: 77.209, floods: "no", blurb: "Very hot dry season, then the monsoon; cool winter nights." },
  { id: "nairobi", name: "Nairobi", country: "Kenya", lat: -1.2921, lon: 36.8219, floods: "no", blurb: "Mild highland climate, warm days and cool nights." },
  { id: "dhaka", name: "Dhaka", country: "Bangladesh", lat: 23.8103, lon: 90.4125, floods: "yes", blurb: "Hot and humid, heavy monsoon rain, low and flood-prone." },
  { id: "oslo", name: "Oslo", country: "Norway", lat: 59.9139, lon: 10.7522, floods: "no", blurb: "Cold winters, mild summers. Here to show Ofie is not only for the tropics." },
];

export const DEFAULT_BRIEF: Brief = { beds: 3, people: 5, floods: "unsure", terrain: "suburban", style: "futuristic" };

export const HOUSE_TYPES: { beds: Brief["beds"]; people: number; name: string; size: string }[] = [
  { beds: 3, people: 5, name: "Family house, 3 bedrooms", size: "about 90 m²" },
  { beds: 2, people: 4, name: "Two-bedroom house", size: "about 65 m²" },
  { beds: 1, people: 2, name: "Starter house, 1 bedroom", size: "about 45 m²" },
];
