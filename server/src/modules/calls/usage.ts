import { config } from "../../config";
import { queryOne } from "../../db/pool";

/** Cloudflare traffic this month (TURN relay + group calls share the free 1,000 GB). */
export const month = () => new Date().toISOString().slice(0, 7);

export async function usageThisMonth() {
  const r = await queryOne<{ bytes: string; calls: number }>(
    "SELECT bytes, calls FROM turn_usage WHERE month = $1",
    [month()],
  );
  const bytes = Number(r?.bytes ?? 0);
  return {
    month: month(),
    bytes,
    calls: r?.calls ?? 0,
    warnBytes: config.calls.warnBytes,
    stopBytes: config.calls.stopBytes,
    warning: bytes >= config.calls.warnBytes,
    paused: bytes >= config.calls.stopBytes,
  };
}
