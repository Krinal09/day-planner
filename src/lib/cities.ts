export interface City {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

// Hard-coded (no geocoding call needed): the brief's six plus three nearby markets.
export const CITIES: readonly City[] = [
  { id: "brampton", name: "Brampton", lat: 43.7315, lon: -79.7624 },
  { id: "mississauga", name: "Mississauga", lat: 43.589, lon: -79.6441 },
  { id: "toronto", name: "Toronto", lat: 43.6532, lon: -79.3832 },
  { id: "vaughan", name: "Vaughan", lat: 43.8361, lon: -79.4983 },
  { id: "oakville", name: "Oakville", lat: 43.4675, lon: -79.6877 },
  { id: "milton", name: "Milton", lat: 43.5183, lon: -79.8774 },
  { id: "markham", name: "Markham", lat: 43.8561, lon: -79.337 },
  { id: "richmond-hill", name: "Richmond Hill", lat: 43.8828, lon: -79.4403 },
  { id: "burlington", name: "Burlington", lat: 43.3255, lon: -79.799 },
];

export const CITY_IDS = CITIES.map((c) => c.id);

export function getCity(id: string | null | undefined): City | undefined {
  return CITIES.find((c) => c.id === id);
}
