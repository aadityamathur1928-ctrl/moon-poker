// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — Azure OpenAI client. Used by the grader + API routes.
// Called via a direct REST fetch (global fetch, Node 18+) against the Azure
// OpenAI data-plane endpoint — no OpenAI/Foundry SDK. Returns null on any
// failure so callers fall back to heuristics gracefully (PRD "LLM only
// explains; solver is truth").
//
// Deployment is gpt-5 (a reasoning model): it requires `max_completion_tokens`
// (not `max_tokens`) and only the default temperature. We send those params
// first and adaptively retry on the specific 400s so the same client also works
// against gpt-4-class deployments that instead want `max_tokens` + temperature.
// ═══════════════════════════════════════════════════════════════════════════

const ENDPOINT = (process.env.AZURE_OPENAI_ENDPOINT || process.env.AZURE_OPENAI_ || '').replace(/\/$/, '');
const KEY = process.env.AZURE_OPENAI_API_KEY;
const VERSION = process.env.AZURE_OPENAI_API_VERSION || '2025-03-01-preview';
const DEPLOYMENT = process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-5';

export function azureConfigured() { return !!(ENDPOINT && KEY); }

/**
 * @param {Array<{role,content}>} messages
 * @param {{temperature?,maxTokens?,json?,timeoutMs?}} opts
 * @returns {Promise<string|object|null>}  string, parsed JSON (if opts.json), or null
 */
export async function azureChat(messages, opts = {}) {
  if (!azureConfigured()) return null;
  const url = `${ENDPOINT}/openai/deployments/${DEPLOYMENT}/chat/completions?api-version=${VERSION}`;

  // gpt-5 spends tokens on reasoning, so give it generous headroom.
  const tokenBudget = Math.max(opts.maxTokens ?? 600, 700);
  // Reasoning models use `max_completion_tokens` and only the default temperature.
  // If the deployment is swapped to a gpt-4-class model, the adaptive retry below
  // rewrites these to `max_tokens` + temperature.
  let body = {
    messages,
    max_completion_tokens: tokenBudget,
  };
  if (opts.temperature != null && opts.temperature !== 1) body.temperature = opts.temperature;
  if (opts.json) body.response_format = { type: 'json_object' };

  const post = async (payload) => {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': KEY },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timeout);
    }
  };

  try {
    let r = await post(body);

    // Adaptive retry for param-shape differences across model generations.
    // gpt-4o-mini wants `max_tokens` + temperature; reasoning models (gpt-5.x)
    // want `max_completion_tokens` + the default temperature. Rewrite whichever
    // the deployment rejects so this one client works against either.
    if (!r.ok && r.status === 400 && r.data?.error) {
      const err = r.data.error;
      const msg = err.message || '';
      const retry = { ...body };
      // Model rejects max_tokens → it's a reasoning model; use max_completion_tokens.
      if (err.param === 'max_tokens' || /max_completion_tokens/.test(msg)) {
        delete retry.max_tokens; retry.max_completion_tokens = tokenBudget;
      }
      // Model rejects max_completion_tokens → older model; use max_tokens.
      if (err.param === 'max_completion_tokens' || /'max_tokens'/.test(msg)) {
        delete retry.max_completion_tokens; retry.max_tokens = tokenBudget;
      }
      // Reasoning models only allow the default temperature.
      if (err.param === 'temperature' || /temperature/.test(msg)) delete retry.temperature;
      if (JSON.stringify(retry) !== JSON.stringify(body)) r = await post(retry);
    }

    if (!r.ok || !r.data) return null;
    const text = r.data?.choices?.[0]?.message?.content;
    if (!text) return null;
    if (opts.json) { try { return JSON.parse(text); } catch { return null; } }
    return text;
  } catch {
    return null;
  }
}
