BEGIN TRANSACTION;

-- Daily exchange rates fetched from an external rate provider.
-- One row per (date, base, quote). Rate is stored as integer PPM
-- (parts-per-million) to avoid floating point drift in downstream math.
-- Provider is recorded so we can audit data sources.
CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,          -- ISO date (YYYY-MM-DD) the rate applies to
  base TEXT NOT NULL,          -- ISO 4217 code of the base currency
  quote TEXT NOT NULL,         -- ISO 4217 code of the quote currency
  rate INTEGER NOT NULL,       -- rate in PPM: 1 base = (rate / 1e6) quote
  provider TEXT NOT NULL,      -- e.g. 'frankfurter', 'manual'
  fetched_at INTEGER NOT NULL, -- epoch ms when we fetched this rate
  tombstone INTEGER DEFAULT 0
);

CREATE UNIQUE INDEX idx_exchange_rates_lookup
  ON exchange_rates(date, base, quote);

COMMIT;
