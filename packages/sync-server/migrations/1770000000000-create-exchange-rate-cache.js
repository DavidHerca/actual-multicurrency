import { getAccountDb } from '../src/account-db';

// Server-side cache of external exchange rates (e.g. from frankfurter.app).
// This is a shared cache across all budgets hosted by the server so we
// don't hit the provider from every client. Individual budgets still snapshot
// the rates they apply into their own per-budget `exchange_rates` table.
export const up = async function () {
  await getAccountDb().exec(`
    CREATE TABLE IF NOT EXISTS exchange_rate_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      base TEXT NOT NULL,
      quote TEXT NOT NULL,
      rate_ppm INTEGER NOT NULL,
      provider TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      UNIQUE(date, base, quote, provider)
    );

    CREATE INDEX IF NOT EXISTS idx_exchange_rate_cache_date
      ON exchange_rate_cache(date);
  `);
};

export const down = async function () {
  await getAccountDb().exec(`
    DROP TABLE IF EXISTS exchange_rate_cache;
  `);
};
