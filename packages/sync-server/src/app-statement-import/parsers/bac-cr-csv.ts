// BAC San José (Costa Rica) CSV statement parser.
//
// NOTE: BAC's web export format has changed over the years and is not
// publicly documented. The implementation below targets the columns seen
// in 2024-2026 exports from the "Movimientos" / "Estado de cuenta" pages.
// Real files validate this — if BAC changes the format, update the column
// detection in `mapHeaders` below rather than the parsing loop.
//
// Representative header row (Spanish, varies by account/product):
//   "Fecha de transacción","Referencia","Código de transacción","Descripción",
//   "Débito","Crédito","Balance"
//
// Amounts use the locale format: thousands separator ".", decimal ",".

import type {
  ParsedStatement,
  StatementParser,
} from '#app-statement-import/types';
import { makeFingerprint } from '#app-statement-import/util/make-fingerprint';
import { parseCsv } from '#app-statement-import/util/parse-csv';

// Accept any of these spellings for each logical column. Matching is
// case-insensitive and accent-insensitive.
const HEADER_SYNONYMS: Record<string, string[]> = {
  date: ['fecha de transaccion', 'fecha', 'fecha transaccion', 'date'],
  reference: ['referencia', 'codigo de referencia', 'reference', 'numero'],
  description: ['descripcion', 'detalle', 'description', 'concepto'],
  debit: ['debito', 'debit', 'debitos'],
  credit: ['credito', 'credit', 'creditos'],
};

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function mapHeaders(headers: string[]): Record<string, number> {
  const normalized = headers.map(normalize);
  const map: Record<string, number> = {};
  for (const [logical, synonyms] of Object.entries(HEADER_SYNONYMS)) {
    const idx = normalized.findIndex(h => synonyms.includes(h));
    if (idx !== -1) map[logical] = idx;
  }
  return map;
}

function parseCrcAmount(raw: string): number {
  // Strip whitespace and currency symbols. BAC sometimes prefixes "¢" or "$".
  const cleaned = raw.replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return 0;

  // Locale format: "." thousands, "," decimals. Replace last "," with ".".
  const lastComma = cleaned.lastIndexOf(',');
  let normalized: string;
  if (lastComma !== -1 && cleaned.length - lastComma <= 3) {
    normalized =
      cleaned.slice(0, lastComma).replace(/[.,]/g, '') +
      '.' +
      cleaned.slice(lastComma + 1);
  } else {
    // No decimal separator — treat all dots/commas as thousands separators.
    normalized = cleaned.replace(/[.,]/g, '');
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100); // minor units
}

function parseDate(raw: string): string | null {
  // BAC dates appear as "DD/MM/YYYY" or "DD-MM-YYYY".
  const match = raw.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return null;
  const [, d, m, y] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export const bacCrCsvParser: StatementParser = {
  id: 'bac-cr-csv',
  bank: 'BAC San José',
  format: 'csv',

  canParse({ filename, sample }) {
    if (!filename.toLowerCase().endsWith('.csv')) return false;
    const head = normalize(sample.slice(0, 2000));
    // Heuristic: BAC exports typically carry these Spanish words somewhere
    // near the top of the file. Tightening this once we have real samples.
    return (
      head.includes('bac') ||
      (head.includes('fecha') &&
        (head.includes('credito') || head.includes('debito')))
    );
  },

  async parse(buffer) {
    const rows = parseCsv(buffer.toString('utf-8'));
    const warnings: string[] = [];

    // Find the header row. BAC files sometimes prepend account-info rows.
    const headerIdx = rows.findIndex(r => {
      const m = mapHeaders(r);
      return m.date != null && m.description != null;
    });

    if (headerIdx === -1) {
      return {
        parser: 'bac-cr-csv',
        currency: 'CRC',
        transactions: [],
        warnings: ['header-row-not-found'],
      };
    }

    const headerMap = mapHeaders(rows[headerIdx]);
    const dataRows = rows.slice(headerIdx + 1);

    const transactions = dataRows
      .filter(r => r.length >= 3 && r[headerMap.date]?.trim())
      .map(r => {
        const dateStr = parseDate(r[headerMap.date] ?? '');
        if (!dateStr) {
          warnings.push(`unparseable-date: ${r[headerMap.date]}`);
          return null;
        }

        const debit = parseCrcAmount(r[headerMap.debit] ?? '');
        const credit = parseCrcAmount(r[headerMap.credit] ?? '');
        const amount = credit - debit; // positive = credit, negative = debit

        const description = (r[headerMap.description] ?? '').trim();
        const reference = (r[headerMap.reference] ?? '').trim();

        // Prefer the bank's own reference for dedup if present, else fall
        // back to content-hash.
        const fingerprint = reference
          ? makeFingerprint(['bac', reference])
          : makeFingerprint(['bac', dateStr, amount, description]);

        return {
          fingerprint,
          date: dateStr,
          amount,
          currency: 'CRC' as const,
          description,
          rawDescription: description,
          raw: { reference, row: r },
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);

    const statement: ParsedStatement = {
      parser: 'bac-cr-csv',
      currency: 'CRC',
      transactions,
      warnings,
    };
    return statement;
  },
};
