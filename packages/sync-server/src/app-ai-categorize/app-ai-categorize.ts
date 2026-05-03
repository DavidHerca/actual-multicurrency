// AI categorization app: asks a local Ollama model to classify an
// uncategorized transaction into one of the user's existing categories.
//
// The server never *applies* the category — it just returns a suggestion +
// confidence. The client shows a review UI before writing to the ledger.
//
// Routes:
//   POST /status                 -> health + configured model
//   POST /suggest-categories     { transactions, categories } -> suggestions
//
// Config is read from secrets (see SecretName) so it's user-managed via UI,
// not environment variables.

import express from 'express';
import type { Request, Response } from 'express';

import { SecretName, secretsService } from '#services/secrets-service';
import {
  requestLoggerMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { ollamaGenerate, ollamaHealthCheck } from './ollama-client';
import type { OllamaClientConfig } from './ollama-client';

type SuggestRequestTxn = {
  id: string;
  description: string;
  amount?: number; // minor units, optional
  currency?: string;
};

type SuggestRequestCategory = {
  id: string;
  name: string;
  group?: string;
};

type Suggestion = {
  transactionId: string;
  categoryId: string | null;
  confidence: number; // 0..1
  rationale: string;
};

const app = express();
export { app as handlers };

app.use(requestLoggerMiddleware);
app.use(express.json());
app.use(validateSessionMiddleware);

function loadConfig(): OllamaClientConfig | null {
  const endpoint = secretsService.get(SecretName.ollama_endpoint);
  const model = secretsService.get(SecretName.ollama_model);
  if (
    endpoint == null ||
    endpoint === 'Forbidden' ||
    model == null ||
    model === 'Forbidden'
  ) {
    return null;
  }
  return { endpoint, model };
}

function buildPrompt(
  txn: SuggestRequestTxn,
  categories: SuggestRequestCategory[],
): string {
  const categoryList = categories
    .map(c => `- ${c.id}: ${c.name}${c.group ? ` (${c.group})` : ''}`)
    .join('\n');

  // We ask for strict JSON output. Temperature is 0 so retries are stable.
  return [
    'You categorize a single financial transaction into exactly one of the',
    'provided categories. Respond ONLY with a JSON object of the form:',
    '{"categoryId":"<id from the list or null>","confidence":0.0,"rationale":"short"}',
    '',
    'Pick null for categoryId only if no category reasonably fits.',
    '',
    'Categories:',
    categoryList,
    '',
    'Transaction:',
    `description: ${txn.description}`,
    txn.amount != null ? `amount (minor units): ${txn.amount}` : '',
    txn.currency ? `currency: ${txn.currency}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseSuggestion(
  raw: string,
  txnId: string,
  validCategoryIds: Set<string>,
): Suggestion {
  // Models sometimes wrap JSON in prose or code fences; find the first {...}.
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) {
    return {
      transactionId: txnId,
      categoryId: null,
      confidence: 0,
      rationale: 'no-json-in-response',
    };
  }

  try {
    const parsed = JSON.parse(match[0]) as {
      categoryId?: unknown;
      confidence?: unknown;
      rationale?: unknown;
    };

    const categoryId =
      typeof parsed.categoryId === 'string' &&
      validCategoryIds.has(parsed.categoryId)
        ? parsed.categoryId
        : null;

    const confidence =
      typeof parsed.confidence === 'number'
        ? Math.max(0, Math.min(1, parsed.confidence))
        : 0;

    const rationale =
      typeof parsed.rationale === 'string'
        ? parsed.rationale.slice(0, 200)
        : '';

    return { transactionId: txnId, categoryId, confidence, rationale };
  } catch {
    return {
      transactionId: txnId,
      categoryId: null,
      confidence: 0,
      rationale: 'invalid-json',
    };
  }
}

app.post('/status', async (_req: Request, res: Response) => {
  const config = loadConfig();
  if (!config) {
    res.send({ status: 'ok', data: { configured: false } });
    return;
  }
  const health = await ollamaHealthCheck(config);
  res.send({
    status: 'ok',
    data: {
      configured: true,
      reachable: health.ok,
      model: config.model,
      models: health.models,
    },
  });
});

app.post('/suggest-categories', async (req: Request, res: Response) => {
  const config = loadConfig();
  if (!config) {
    res.status(400).send({ status: 'error', reason: 'not-configured' });
    return;
  }

  const transactions = Array.isArray(req.body?.transactions)
    ? (req.body.transactions as SuggestRequestTxn[])
    : [];
  const categories = Array.isArray(req.body?.categories)
    ? (req.body.categories as SuggestRequestCategory[])
    : [];

  if (transactions.length === 0 || categories.length === 0) {
    res.status(400).send({ status: 'error', reason: 'invalid-arguments' });
    return;
  }

  const validIds = new Set(categories.map(c => c.id));
  const suggestions: Suggestion[] = [];

  // Sequential on purpose: 8GB NAS, small model, don't overwhelm it.
  for (const txn of transactions) {
    try {
      const response = await ollamaGenerate(
        config,
        buildPrompt(txn, categories),
      );
      suggestions.push(parseSuggestion(response, txn.id, validIds));
    } catch (err) {
      console.error('ai-categorize: generate failed for', txn.id, err);
      suggestions.push({
        transactionId: txn.id,
        categoryId: null,
        confidence: 0,
        rationale: 'generation-error',
      });
    }
  }

  res.send({ status: 'ok', data: { suggestions } });
});
