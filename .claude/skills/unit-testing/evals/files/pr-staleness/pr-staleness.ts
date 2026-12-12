export interface PrSummary {
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged';
  updatedAt: string;
}

export const STALE_AFTER_DAYS = 14;
const DAY_MS = 86_400_000;

export function ageInDays(updatedAt: string): number {
  return Math.floor((Date.now() - Date.parse(updatedAt)) / DAY_MS);
}

export function staleOpenPrs(prs: PrSummary[]): PrSummary[] {
  return prs
    .filter((pr) => pr.state === 'open' && ageInDays(pr.updatedAt) >= STALE_AFTER_DAYS)
    .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
}

export function waitUntil(
  check: () => Promise<boolean>,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<boolean> {
  const intervalMs = opts.intervalMs ?? 5_000;
  const deadline = Date.now() + (opts.timeoutMs ?? 60_000);

  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        if (await check()) return resolve(true);
      } catch (err) {
        return reject(err);
      }
      if (Date.now() + intervalMs > deadline) return resolve(false);
      setTimeout(tick, intervalMs);
    };
    void tick();
  });
}
