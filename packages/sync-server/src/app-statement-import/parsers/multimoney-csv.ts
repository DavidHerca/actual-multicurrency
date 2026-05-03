// MultiMoney (Costa Rica) CSV statement parser.
//
// Placeholder implementation. MultiMoney's export format is not documented
// and likely differs per product (HYSA vs. checking). The shape is kept
// compatible with `StatementParser` so the rest of the pipeline works; the
// first real file you drop in will drive the final mapping.
//
// If MultiMoney exports look similar enough to BAC's format, we can collapse
// this into a shared "generic-cr-csv" parser — wait to see real data.

import type {
  ParsedStatement,
  StatementParser,
} from '#app-statement-import/types';
import { makeFingerprint } from '#app-statement-import/util/make-fingerprint';
import { parseCsv } from '#app-statement-import/util/parse-csv';

export const multimoneyCsvParser: StatementParser = {
  id: 'multimoney-csv',
  bank: 'MultiMoney',
  format: 'csv',

  canParse({ filename, sample }) {
    if (!filename.toLowerCase().endsWith('.csv')) return false;
    const s = sample.toLowerCase();
    return (
      filename.toLowerCase().includes('multimoney') || s.includes('multimoney')
    );
  },

  async parse(buffer) {
    const rows = parseCsv(buffer.toString('utf-8'));
    const warnings: string[] = [
      'multimoney-parser-is-a-stub: confirm column layout with a real export',
    ];

    // Best-effort: assume columns [date, description, amount] in some order.
    // Real implementation to be filled in once we have a sample file.
    const transactions = rows
      .slice(1) // skip header
      .filter(r => r.length >= 3)
      .map(r => {
        const dateStr = r[0]?.trim() ?? '';
        const description = r[1]?.trim() ?? '';
        const amountStr = (r[2] ?? '').replace(/[^\d.,-]/g, '');
        const amount = Math.round(Number(amountStr.replace(',', '.')) * 100);
        if (!dateStr || !Number.isFinite(amount)) return null;
        return {
          fingerprint: makeFingerprint([
            'multimoney',
            dateStr,
            amount,
            description,
          ]),
          date: dateStr,
          amount,
          currency: 'USD' as const,
          description,
          rawDescription: description,
          raw: { row: r },
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);

    const statement: ParsedStatement = {
      parser: 'multimoney-csv',
      currency: 'USD',
      transactions,
      warnings,
    };
    return statement;
  },
};
