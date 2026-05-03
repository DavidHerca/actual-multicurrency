// BAC PDF statement parser — scaffold only.
//
// PDF parsing is deliberately deferred. Dropping in `pdf-parse` or
// `pdfjs-dist` turns this into a text-extraction + line-grouping problem
// that needs a real sample file to tune. CSV export from BAC's portal
// already covers the same data, so PDF is only needed if your product
// (e.g. credit card statements) only ships in PDF.
//
// When implementing:
//   1. Extract raw text per page via pdf-parse.
//   2. Split lines and run a regex-based state machine to find the
//      "Movimientos" section.
//   3. Parse rows with the same amount/date helpers as bac-cr-csv.
//
// Leaving this stub in place means the registry + upload UI already knows
// about PDF, and we add a real parser later without touching callers.

import type {
  ParsedStatement,
  StatementParser,
} from '#app-statement-import/types';

export const bacCrPdfParser: StatementParser = {
  id: 'bac-cr-pdf',
  bank: 'BAC San José',
  format: 'pdf',

  canParse({ filename }) {
    return filename.toLowerCase().endsWith('.pdf');
  },

  async parse(): Promise<ParsedStatement> {
    return {
      parser: 'bac-cr-pdf',
      currency: 'CRC',
      transactions: [],
      warnings: [
        'pdf-parser-not-yet-implemented: export as CSV from the BAC portal for now',
      ],
    };
  },
};
