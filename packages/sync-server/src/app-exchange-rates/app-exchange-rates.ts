// Exchange-rates app: fetches and caches FX rates on the server so clients
// don't each hit the upstream provider, and exposes them via HTTP.
//
// Routes (all POST to match the rest of sync-server's style):
//   POST /latest      { base, quotes } -> cached latest rates, refreshing if stale
//   POST /historical  { date, base, quotes } -> historical rates for a date
//   POST /refresh     { base, quotes }  -> force a fetch now (used by cron)
//
// All rates stored as PPM integers (see providers/frankfurter.ts).

import express from 'express';
import type { Request, Response } from 'express';

import { getAccountDb } from '#account-db';
import {
  requestLoggerMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { frankfurterProvider } from './providers/frankfurter';

type CachedRate = {
  date: string;
  base: string;
  quote: string;
  ratePpm: number;
  provider: string;
  fetchedAt: number;
};

// How long we trust a cached rate before re-fetching. Rates only update once
// per day at the provider, so 12h is generous and keeps request count low.
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

const app = express();
export { app as handlers };

app.use(requestLoggerMiddleware);
app.use(express.json());
app.use(validateSessionMiddleware);

function readCachedLatest(base: string, quotes: string[]): CachedRate[] {
  if (quotes.length === 0) return [];
  const placeholders = quotes.map(() => '?').join(',');
  return getAccountDb().all(
    `SELECT date, base, quote, rate_ppm AS ratePpm, provider, fetched_at AS fetchedAt
     FROM exchange_rate_cache
     WHERE base = ? AND quote IN (${placeholders})
     ORDER BY date DESC, fetched_at DESC`,
    [base, ...quotes],
  ) as CachedRate[];
}

function readCachedForDate(
  date: string,
  base: string,
  quotes: string[],
): CachedRate[] {
  if (quotes.length === 0) return [];
  const placeholders = quotes.map(() => '?').join(',');
  return getAccountDb().all(
    `SELECT date, base, quote, rate_ppm AS ratePpm, provider, fetched_at AS fetchedAt
     FROM exchange_rate_cache
     WHERE date = ? AND base = ? AND quote IN (${placeholders})`,
    [date, base, ...quotes],
  ) as CachedRate[];
}

function writeRates(rates: CachedRate[]) {
  if (rates.length === 0) return;
  const db = getAccountDb();
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO exchange_rate_cache
       (date, base, quote, rate_ppm, provider, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const r of rates) {
      stmt.run(r.date, r.base, r.quote, r.ratePpm, r.provider, r.fetchedAt);
    }
  })();
}

function parseCurrencyList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v))
    .map(v => v.toUpperCase());
}

app.post('/latest', async (req: Request, res: Response) => {
  try {
    const base = String(req.body?.base ?? '').toUpperCase();
    const quotes = parseCurrencyList(req.body?.quotes);

    if (!/^[A-Z]{3}$/.test(base) || quotes.length === 0) {
      res.status(400).send({ status: 'error', reason: 'invalid-arguments' });
      return;
    }

    const now = Date.now();
    const cached = readCachedLatest(base, quotes);
    const fresh = cached.filter(r => now - r.fetchedAt < CACHE_TTL_MS);
    const freshQuotes = new Set(fresh.map(r => r.quote));
    const stale = quotes.filter(q => !freshQuotes.has(q));

    if (stale.length > 0) {
      const fetched = await frankfurterProvider.fetchLatest(base, stale);
      const rows: CachedRate[] = fetched.map(r => ({
        date: r.date,
        base: r.base,
        quote: r.quote,
        ratePpm: r.ratePpm,
        provider: frankfurterProvider.name,
        fetchedAt: now,
      }));
      writeRates(rows);
      fresh.push(...rows);
    }

    res.send({ status: 'ok', data: { rates: fresh } });
  } catch (err) {
    console.error('exchange-rates /latest failed:', err);
    res.status(502).send({ status: 'error', reason: 'provider-unavailable' });
  }
});

app.post('/historical', async (req: Request, res: Response) => {
  try {
    const date = String(req.body?.date ?? '');
    const base = String(req.body?.base ?? '').toUpperCase();
    const quotes = parseCurrencyList(req.body?.quotes);

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^[A-Z]{3}$/.test(base) ||
      quotes.length === 0
    ) {
      res.status(400).send({ status: 'error', reason: 'invalid-arguments' });
      return;
    }

    const cached = readCachedForDate(date, base, quotes);
    const cachedQuotes = new Set(cached.map(r => r.quote));
    const missing = quotes.filter(q => !cachedQuotes.has(q));

    if (missing.length > 0) {
      const fetched = await frankfurterProvider.fetchHistorical(
        date,
        base,
        missing,
      );
      const rows: CachedRate[] = fetched.map(r => ({
        date: r.date,
        base: r.base,
        quote: r.quote,
        ratePpm: r.ratePpm,
        provider: frankfurterProvider.name,
        fetchedAt: Date.now(),
      }));
      writeRates(rows);
      cached.push(...rows);
    }

    res.send({ status: 'ok', data: { rates: cached } });
  } catch (err) {
    console.error('exchange-rates /historical failed:', err);
    res.status(502).send({ status: 'error', reason: 'provider-unavailable' });
  }
});

app.post('/refresh', async (req: Request, res: Response) => {
  try {
    const base = String(req.body?.base ?? '').toUpperCase();
    const quotes = parseCurrencyList(req.body?.quotes);

    if (!/^[A-Z]{3}$/.test(base) || quotes.length === 0) {
      res.status(400).send({ status: 'error', reason: 'invalid-arguments' });
      return;
    }

    const fetched = await frankfurterProvider.fetchLatest(base, quotes);
    const now = Date.now();
    const rows: CachedRate[] = fetched.map(r => ({
      date: r.date,
      base: r.base,
      quote: r.quote,
      ratePpm: r.ratePpm,
      provider: frankfurterProvider.name,
      fetchedAt: now,
    }));
    writeRates(rows);

    res.send({ status: 'ok', data: { rates: rows } });
  } catch (err) {
    console.error('exchange-rates /refresh failed:', err);
    res.status(502).send({ status: 'error', reason: 'provider-unavailable' });
  }
});
