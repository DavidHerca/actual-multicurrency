// Common types shared by all statement parsers.

export type StatementCurrency = 'USD' | 'CRC';

// Normalized transaction shape every parser must return. Amounts are signed
// minor units (cents/céntimos): negative = debit, positive = credit. This
// matches Actual's internal representation.
export type ParsedTransaction = {
  // Stable per-statement identifier derived from bank data. Used for dedup.
  // If the bank provides a reference/auth number, use it. Otherwise use a
  // hash of (date, amount, description) — see util/make-fingerprint.
  fingerprint: string;
  date: string; // YYYY-MM-DD
  amount: number; // signed minor units
  currency: StatementCurrency;
  description: string;
  rawDescription: string;
  // Additional data we couldn't map to the standard fields but want to keep.
  raw: Record<string, unknown>;
};

export type ParsedStatement = {
  parser: string; // e.g. 'bac-cr-csv'
  accountHint?: string; // account number or IBAN if present
  currency: StatementCurrency;
  transactions: ParsedTransaction[];
  warnings: string[];
};

export type StatementFileFormat = 'csv' | 'pdf' | 'xlsx';

export type StatementParser = {
  readonly id: string; // e.g. 'bac-cr-csv'
  readonly bank: string; // e.g. 'BAC San José'
  readonly format: StatementFileFormat;
  // Heuristic to decide whether this parser can handle the incoming file.
  canParse: (opts: { filename: string; sample: string }) => boolean;
  parse: (
    buffer: Buffer,
    opts: { filename: string },
  ) => Promise<ParsedStatement>;
};
