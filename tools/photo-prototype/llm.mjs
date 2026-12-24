// One function that asks either Claude (model name starts with "claude") or a local Ollama model.
// Both return { parsed, usage } so the test scripts don't care which one answered.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

let anthropic;

export function isLocal(model) {
  return !model.startsWith('claude');
}

export function defaultHost() {
  return process.env.OLLAMA_HOST_URL || 'http://localhost:11434';
}

/**
 * @param {object} o
 * @param {string} o.model       "claude-opus-5-6", or an Ollama tag like "qwen3.8:27b"
 * @param {string} o.system
 * @param {string} o.text
 * @param {{mediaType:string, base64:string}} [o.image]
 * @param {import('zod').ZodTypeAny} o.zod     validates the answer for both providers
 * @param {object} o.jsonSchema               the same shape as JSON Schema, for Ollama's `format`
 */
export async function ask({ model, host, system, text, image, zod, jsonSchema }) {
  if (!isLocal(model)) {
    anthropic ??= new Anthropic(); // credentials come from `ant auth login` or ANTHROPIC_API_KEY
    const content = [];
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } });
    content.push({ type: 'text', text });
    const r = await anthropic.messages.parse({
      model,
      max_tokens: 2000,
      system,
      output_config: { effort: 'low', format: zodOutputFormat(zod) },
      messages: [{ role: 'user', content }],
    });
    if (r.stop_reason !== 'end_turn' || !r.parsed_output) throw new Error(`stopped: ${r.stop_reason}`);
    return { parsed: r.parsed_output, usage: r.usage };
  }

  // Local model through Ollama's chat endpoint. Temperature 0 so repeat runs agree.
  const body = {
    model,
    stream: false,
    think: false, // skip long "thinking" on models that have it; retried without if the model rejects it
    format: jsonSchema,
    options: { temperature: 0 },
    messages: [
      { role: 'system', content: `${system}\n\nReply with JSON only, matching the requested format.` },
      { role: 'user', content: text, ...(image ? { images: [image.base64] } : {}) },
    ],
  };
  const url = `${host || defaultHost()}/api/chat`;
  const call = async (b) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(b),
    signal: AbortSignal.timeout(10 * 60 * 1000), // first request loads the model, which can be slow
  });
  let res = await call(body);
  if (res.status === 400) {
    const { think, ...noThink } = body;
    const retry = await call(noThink);
    if (retry.ok) res = retry;
  }
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  const parsed = zod.parse(JSON.parse(j.message?.content ?? ''));
  return { parsed, usage: { input_tokens: j.prompt_eval_count ?? 0, output_tokens: j.eval_count ?? 0 } };
}
