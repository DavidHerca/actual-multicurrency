import type { StatementParser } from '#app-statement-import/types';

import { bacCrCsvParser } from './bac-cr-csv';
import { bacCrPdfParser } from './bac-cr-pdf';
import { multimoneyCsvParser } from './multimoney-csv';

// Registry of statement parsers. Order matters only in that `pickParser`
// returns the first match; put more specific parsers before generic ones.
export const parsers: readonly StatementParser[] = [
  bacCrCsvParser,
  bacCrPdfParser,
  multimoneyCsvParser,
];

export function pickParser(opts: {
  filename: string;
  sample: string;
  parserId?: string;
}): StatementParser | null {
  // Explicit override — user told us which parser to use.
  if (opts.parserId) {
    return parsers.find(p => p.id === opts.parserId) ?? null;
  }
  return parsers.find(p => p.canParse(opts)) ?? null;
}

export function listParsers() {
  return parsers.map(p => ({ id: p.id, bank: p.bank, format: p.format }));
}
