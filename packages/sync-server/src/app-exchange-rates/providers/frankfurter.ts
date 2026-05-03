// Frankfurter.app is a free, no-auth exchange-rate service backed by
// European Central Bank reference rates. Supports USD and CRC among
// ~30 currencies. Docs: https://www.frankfurter.app/docs/
//
// Rate shape returned from /latest:
//   { amount: 1, base: "USD", date: "2026-05-02", rates: { CRC: 512.34 } }
//
// We store rates as PPM integers (1 base = (rate / 1e6) quote) so downstream
// math stays in integers. 1 USD = 512.34 CRC -> 512_340_000 PPM.

const FRANKFURTER_BASE_URL = 'https://api.frankfurter.app';

export type FrankfurterRate = {
  date: string; // ISO date (YYYY-MM-DD)
  base: string; // ISO 4217
  quote: string; // ISO 4217
  ratePpm: number; // PPM integer
};

export type FrankfurterProvider = {
  readonly name: 'frankfurter';
  fetchLatest: (base: string, quotes: string[]) => Promise<FrankfurterRate[]>;
  fetchHistorical: (
    date: string, // YYYY-MM-DD
    base: string,
    quotes: string[],
  ) => Promise<FrankfurterRate[]>;
};

function toPpm(rate: number): number {
  // Round to nearest PPM to avoid drifting decimals.
  return Math.round(rate * 1_000_000);
}

async function fetchRates(
  path: string,
  base: string,
  quotes: string[],
): Promise<FrankfurterRate[]> {
  const url = new URL(`${FRANKFURTER_BASE_URL}${path}`);
  url.searchParams.set('from', base);
  if (quotes.length > 0) {
    url.searchParams.set('to', quotes.join(','));
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `frankfurter: ${path} failed with ${res.status} ${res.statusText}`,
    );
  }

  const body = (await res.json()) as {
    date: string;
    base: string;
    rates: Record<string, number>;
  };

  return Object.entries(body.rates).map(([quote, rate]) => ({
    date: body.date,
    base: body.base,
    quote,
    ratePpm: toPpm(rate),
  }));
}

export const frankfurterProvider: FrankfurterProvider = {
  name: 'frankfurter',

  async fetchLatest(base, quotes) {
    return fetchRates('/latest', base, quotes);
  },

  async fetchHistorical(date, base, quotes) {
    // Frankfurter uses the date as the path segment for historical lookups.
    return fetchRates(`/${date}`, base, quotes);
  },
};
