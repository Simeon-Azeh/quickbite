// Server-only, best-effort notification. Never pass a full order to fetch/logging.
export const WEBHOOK_TIMEOUT_MS = 3000;

export function readWebhookConfig(env) {
  const enabled = env.N8N_WEBHOOK_ENABLED || "false";
  if (!["true", "false"].includes(enabled)) throw new Error("N8N_WEBHOOK_ENABLED must be true or false.");
  if (enabled === "false") return { enabled: false };
  let url;
  try { url = new URL(env.N8N_WEBHOOK_URL); } catch { throw new Error("Configure a valid local N8N_WEBHOOK_URL."); }
  if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) throw new Error("Use a fixed loopback n8n webhook URL without credentials, query or fragment.");
  if (url.pathname === "/") throw new Error("N8N_WEBHOOK_URL must be the full webhook endpoint, not n8n's base URL. Check the environment in the QuickBite terminal.");
  if (!/^[\x21-\x7e]{16,256}$/.test(env.N8N_WEBHOOK_SECRET || "")) throw new Error("Configure a private N8N_WEBHOOK_SECRET of 16–256 printable non-space characters.");
  return { enabled: true, url: url.href, secret: env.N8N_WEBHOOK_SECRET };
}

// Fixed messages only: never format an error object, URL, secret or event payload.
export function webhookDiagnostic(result) {
  if (result?.sent === true) return "QuickBite webhook: receiver accepted the request (HTTP 2xx). Check n8n Executions.";
  if (result?.reason === "disabled") return "QuickBite webhook: disabled.";
  if (result?.reason === "invalid_event") return "QuickBite webhook: not sent because committed-order data was invalid.";
  if (result?.reason === "http_error") {
    if ([401, 403].includes(result.status)) return `QuickBite webhook: authentication rejected (HTTP ${result.status}). Check the n8n Header Auth name and matching secret.`;
    if (result.status === 404) return "QuickBite webhook: endpoint not found (HTTP 404). Check the POST path and published workflow.";
    if (Number.isInteger(result.status) && result.status >= 300 && result.status <= 599) return `QuickBite webhook: receiver returned HTTP ${result.status}. Check the n8n terminal.`;
    return "QuickBite webhook: receiver returned an unsuccessful HTTP response.";
  }
  if (result?.failure === "timeout") return "QuickBite webhook: timed out. The saved order is unaffected.";
  if (result?.failure === "connection") return "QuickBite webhook: connection failed. Check that n8n is running on the configured local address.";
  return "QuickBite webhook: delivery could not be confirmed. The saved order is unaffected.";
}

export function buildOrderCreatedEvent(order, submittedItems) {
  if (!order || typeof order.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(order.id) ||
      typeof order.reference !== "string" || !order.reference.trim() || order.reference.length > 80 || order.status !== "pending" ||
      !Number.isInteger(order.total_fcfa) || order.total_fcfa < 1 || order.total_fcfa > 1980000000 ||
      !Array.isArray(submittedItems) || !submittedItems.length || submittedItems.length > 20) throw new Error("Invalid committed order event.");
  const itemCount = submittedItems.reduce((sum, item) => {
    if (!Number.isInteger(item?.quantity) || item.quantity < 1 || item.quantity > 99) throw new Error("Invalid accepted quantity.");
    return sum + item.quantity;
  }, 0);
  // Explicit projection: no customer data, ownership metadata or secrets.
  return { event: "order.created", event_id: `order.created:${order.id.toLowerCase()}`, order_reference: order.reference,
    total_fcfa: order.total_fcfa, item_count: itemCount, status: order.status, simulated: true };
}

export function createOrderWebhook(config = { enabled: false }, { fetchImpl = fetch, timeoutMs = WEBHOOK_TIMEOUT_MS } = {}) {
  // Internal timeout injection supports fast local tests; never allow an unbounded delay.
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > WEBHOOK_TIMEOUT_MS) throw new Error("Invalid webhook timeout.");
  return async function notifyOrderCreated(order, submittedItems) {
    if (!config.enabled) return { sent: false, reason: "disabled" };
    let event;
    try { event = buildOrderCreatedEvent(order, submittedItems); }
    catch { return { sent: false, reason: "invalid_event" }; }
    try {
      const response = await fetchImpl(config.url, { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json", "X-QuickBite-Webhook-Secret": config.secret },
        body: JSON.stringify(event), signal: AbortSignal.timeout(timeoutMs) });
      // An HTTP acknowledgement is enough. Do not read/log arbitrary receiver data.
      await response.body?.cancel();
      return response.ok ? { sent: true } : { sent: false, reason: "http_error",
        ...(Number.isInteger(response.status) ? { status: response.status } : {}) };
    } catch (error) {
      // Classify only known safe identifiers; never return arbitrary error text.
      const failure = ["TimeoutError", "AbortError"].includes(error?.name) ? "timeout"
        : ["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH"].includes(error?.cause?.code) ? "connection" : null;
      // Do not expose errors (which may contain a URL/header) or reject checkout.
      return { sent: false, reason: "request_failed", ...(failure ? { failure } : {}) };
    }
  };
}
