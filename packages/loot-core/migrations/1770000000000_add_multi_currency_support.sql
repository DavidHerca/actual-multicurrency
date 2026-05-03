BEGIN TRANSACTION;

-- Multi-currency support (USD + CRC for this fork).
-- Adds per-account base currency and per-transaction FX data so accounts
-- holding different currencies can coexist in one budget.

-- Base currency for the account. NULL is treated as the user's default
-- currency (see preferences) to keep existing accounts working.
ALTER TABLE accounts ADD COLUMN currency TEXT;

-- Exchange rate captured at the time of the transaction, expressed as
-- "1 unit of transaction currency = <rate> units of the user's default
-- currency". Stored as an integer in parts-per-million (PPM) to preserve
-- precision without floats (e.g. 1 USD = 512.34 CRC -> 512340000 PPM).
-- NULL means no conversion was applied (same-currency transaction).
ALTER TABLE transactions ADD COLUMN exchange_rate INTEGER;

-- The amount of this transaction expressed in the user's default currency,
-- in minor units (cents/céntimos). Denormalised so reports don't have to
-- re-run conversion. NULL when exchange_rate is NULL.
ALTER TABLE transactions ADD COLUMN converted_amount INTEGER;

COMMIT;
