import { existsSync } from "fs";
import { join } from "path";
import maxmind, { CityResponse, Reader } from "maxmind";

/**
 * IP → country (and city when the database has it), looked up on our own
 * server: IP addresses are never sent to a third party.
 * Database: DB-IP "IP to Country/City Lite" (CC BY 4.0, https://db-ip.com),
 * downloaded at build time into server/data/geoip.mmdb. Missing file = no location.
 */
let reader: Reader<CityResponse> | null = null;
let tried = false;

async function load() {
  tried = true;
  const file =
    process.env.GEOIP_DB ?? join(__dirname, "..", "..", "data", "geoip.mmdb");
  if (!existsSync(file)) return;
  try {
    reader = await maxmind.open<CityResponse>(file);
  } catch (e) {
    console.error(
      "GeoIP database could not be opened:",
      e instanceof Error ? e.message : e,
    );
  }
}

export async function locate(
  ip: string | undefined,
): Promise<{ country: string | null; city: string | null }> {
  if (!tried) await load();
  if (!reader || !ip) return { country: null, city: null };
  try {
    const r = reader.get(ip.replace(/^::ffff:/, ""));
    const name = (n?: { names?: object }) => {
      const names = n?.names as Record<string, string> | undefined;
      return names?.ar ?? names?.en ?? null;
    };
    return { country: name(r?.country), city: name(r?.city) };
  } catch {
    return { country: null, city: null };
  }
}
