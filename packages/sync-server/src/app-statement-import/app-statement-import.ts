// Statement-import app: accepts a user-uploaded bank/credit-union statement
// (CSV today, PDF/XLSX later), parses it with a registered parser, and
// returns a preview of normalized transactions. Nothing is persisted here —
// the client decides what to commit to the ledger after the user reviews.
//
// Routes:
//   POST /parsers       -> list available parsers
//   POST /preview       { filename, content (base64), parserId? } -> parsed
//
// Rationale for base64 JSON uploads (vs multipart):
//   - keeps this package dependency-free (no multer)
//   - statement files are small (<1 MB typical)
//   - easy to swap to multipart later without changing the parser layer

import express from 'express';
import type { Request, Response } from 'express';

import {
  requestLoggerMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { listParsers, pickParser } from './parsers/index';

// Hard cap on upload size to protect the server even though JSON middleware
// already enforces a global limit.
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const app = express();
export { app as handlers };

app.use(requestLoggerMiddleware);
app.use(express.json({ limit: '15mb' }));
app.use(validateSessionMiddleware);

app.post('/parsers', (_req: Request, res: Response) => {
  res.send({ status: 'ok', data: { parsers: listParsers() } });
});

app.post('/preview', async (req: Request, res: Response) => {
  try {
    const filename = String(req.body?.filename ?? '');
    const contentB64 = String(req.body?.content ?? '');
    const parserId =
      typeof req.body?.parserId === 'string' ? req.body.parserId : undefined;

    if (!filename || !contentB64) {
      res.status(400).send({ status: 'error', reason: 'invalid-arguments' });
      return;
    }

    // Rough size guard before allocating a Buffer.
    if (contentB64.length > (MAX_FILE_BYTES * 4) / 3 + 100) {
      res.status(413).send({ status: 'error', reason: 'file-too-large' });
      return;
    }

    const buffer = Buffer.from(contentB64, 'base64');
    if (buffer.length > MAX_FILE_BYTES) {
      res.status(413).send({ status: 'error', reason: 'file-too-large' });
      return;
    }

    // Sample the first few KB as UTF-8 for the parser's `canParse` heuristic.
    const sample = buffer.subarray(0, 4096).toString('utf-8');

    const parser = pickParser({ filename, sample, parserId });
    if (!parser) {
      res.status(400).send({ status: 'error', reason: 'no-matching-parser' });
      return;
    }

    const statement = await parser.parse(buffer, { filename });

    res.send({
      status: 'ok',
      data: {
        parser: parser.id,
        bank: parser.bank,
        currency: statement.currency,
        transactions: statement.transactions,
        warnings: statement.warnings,
      },
    });
  } catch (err) {
    console.error('statement-import /preview failed:', err);
    res.status(500).send({ status: 'error', reason: 'parse-failed' });
  }
});
