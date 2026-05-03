// Minimal CSV parser tuned for the small bank statements we handle (few MB
// at most). Handles:
//   - RFC 4180 quoted fields with embedded commas and doubled-quote escapes
//   - CRLF or LF line endings
//   - Optional BOM at start of file
//
// We avoid adding a dependency (papaparse / csv-parse) for 60 lines of work
// in a well-bounded shape.

export type CsvRow = string[];

export function parseCsv(input: string, delimiter = ','): CsvRow[] {
  // Strip UTF-8 BOM if present.
  if (input.charCodeAt(0) === 0xfeff) {
    input = input.slice(1);
  }

  const rows: CsvRow[] = [];
  let field = '';
  let row: CsvRow = [];
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = '';
      continue;
    }
    if (ch === '\r') {
      continue;
    }
    if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    field += ch;
  }

  // Flush final field/row if file doesn't end with newline.
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Drop empty trailing rows.
  while (rows.length > 0 && rows[rows.length - 1].every(c => c === '')) {
    rows.pop();
  }

  return rows;
}
