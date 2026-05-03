// Thin client for a local Ollama server. We keep this dead simple — no
// streaming, no tools, no history — because transaction categorization is a
// one-shot classification task and we want it bounded/deterministic.
//
// Ollama API: https://github.com/ollama/ollama/blob/main/docs/api.md

export type OllamaClientConfig = {
  endpoint: string; // e.g. 'http://192.168.1.10:11434'
  model: string; // e.g. 'llama3.2:3b'
  timeoutMs?: number;
};

export type OllamaGenerateResponse = {
  model: string;
  response: string;
  done: boolean;
};

export async function ollamaGenerate(
  config: OllamaClientConfig,
  prompt: string,
  options: { temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    config.timeoutMs ?? 30_000,
  );

  try {
    const res = await fetch(`${config.endpoint}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        prompt,
        stream: false,
        options: {
          temperature: options.temperature ?? 0,
          num_predict: options.maxTokens ?? 128,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`ollama: ${res.status} ${res.statusText}`);
    }

    const body = (await res.json()) as OllamaGenerateResponse;
    return body.response.trim();
  } finally {
    clearTimeout(timeout);
  }
}

export async function ollamaHealthCheck(
  config: OllamaClientConfig,
): Promise<{ ok: boolean; models: string[] }> {
  try {
    const res = await fetch(`${config.endpoint}/api/tags`);
    if (!res.ok) return { ok: false, models: [] };
    const body = (await res.json()) as {
      models: Array<{ name: string }>;
    };
    return { ok: true, models: body.models.map(m => m.name) };
  } catch {
    return { ok: false, models: [] };
  }
}
