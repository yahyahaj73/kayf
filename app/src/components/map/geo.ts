/** The map's arithmetic (Web Mercator, 256-point pictures). */
export const TILE = 256;
export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;

export interface Point {
  lat: number;
  lng: number;
}

/** Where a place is on the whole map at this zoom, in points. */
export function project({ lat, lng }: Point, zoom: number) {
  const size = TILE * 2 ** zoom;
  const s = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

export function unproject(x: number, y: number, zoom: number): Point {
  const size = TILE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / size;
  return { lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, lng: ((((x / size) % 1) + 1) % 1) * 360 - 180 };
}

/** Points on the screen for this many metres. */
export function metres(m: number, lat: number, zoom: number) {
  return m / ((40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** zoom));
}

/** Opens in Google Maps (its app when it is there, else the browser). */
export const mapsLink = ({ lat, lng }: Point) =>
  `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
