// Server-only website support. No model tools or conversation persistence.
import { randomBytes } from "node:crypto";
export const CHAT_TIMEOUT_MS = 30000;
const chatErrors = {
  CHAT_DISABLED: "AI menu chat is turned off. You can still browse the menu.",
  CHAT_TIMEOUT: "The assistant took too long to reply. Please try again.",
  CHAT_AUTH_FAILED: "The chat webhook rejected authentication. Please check the server configuration.",
  CHAT_UPSTREAM_FAILED: "The chat workflow returned an error. Please try again later.",
  CHAT_INVALID_RESPONSE: "The chat workflow did not return a valid reply. Please check its response setup.",
  CHAT_RESPONSE_TOO_LARGE: "The assistant's reply was too long. Please ask a shorter question.",
  CHAT_UNSAFE_RESPONSE: "This reply was blocked by the privacy filter. Please check the menu instead.",
  CHAT_CONNECTION_FAILED: "QuickBite could not reach the chat workflow. Please try again later."
};
function chatFailure(code) { const error = new Error("Chat unavailable"); error.chatCode = code; return error; }
export function readChatConfig(env) {
  const flag = env.SUPPORT_CHAT_ENABLED || "false";
  if (!["true", "false"].includes(flag)) throw new Error("SUPPORT_CHAT_ENABLED must be true or false.");
  if (flag === "false") return { enabled: false };
  let url;
  try { url = new URL(env.N8N_SUPPORT_CHAT_URL); } catch { throw new Error("Configure a fixed local N8N_SUPPORT_CHAT_URL."); }
  if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || url.pathname === "/") throw new Error("Use a fixed loopback chat webhook endpoint without credentials, query or fragment.");
  const secret = env.N8N_SUPPORT_CHAT_SECRET || "";
  if (!/^[\x21-\x7e]{32,256}$/.test(secret) || [env.SESSION_SECRET, env.SUPPORT_AGENT_SECRET, env.N8N_WEBHOOK_SECRET, env.SUPABASE_SECRET_KEY].includes(secret)) throw new Error("Configure a separate private chat secret of 32–256 printable non-space characters.");
  return { enabled: true, url: url.href, secret };
}

export const REVIEW_CATEGORIES = ["late_order", "incorrect_order", "food_quality", "other"];
export const sensitiveMessage = text => /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\d[\s().+-]*){7,}|\b(?:password|passwd|secret|api[ _-]?key|token|authorization|bearer|cvv|cvc|pin|address)\b|\b(?:sb_secret_|sk-|eyJ)[\w.-]+|\b[0-9a-f]{32,}\b/i.test(text);

export function hostedMenuPrompt(message) {
  if (/\b(ingredient|allerg|vegetarian)\b/i.test(message)) return "Explain where to check verified meal ingredients and dietary information. Do not invent allergen claims.";
  if (/\b(price|cost|fcfa)\b/i.test(message)) return "List current public QuickBite menu prices in FCFA using the live catalogue tool.";
  return "Describe the currently available QuickBite meals using the live public catalogue tool. Do not invent facts.";
}

export function installWebsiteSupport(app, config, { requireSession, requireCsrf, supabase, sessionHash, sha256, exactKeys, fetchImpl, timeoutMs = CHAT_TIMEOUT_MS, runtime }) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > CHAT_TIMEOUT_MS) throw new Error("Invalid chat timeout.");
  const rates = new Map();
  function limit(req, res, next) {
    if (runtime) return next();
    const now = Date.now();
    for (const [key, rate] of rates) if (rate.until <= now) rates.delete(key);
    const keys = [`ip:${req.ip}`, `session:${req.sessionID}`];
    if (rates.size + 2 > 2000) return res.status(429).json({ error: "Support is busy. Please retry later." });
    for (const key of keys) {
      const rate = rates.get(key) || { count: 0, until: now + 60000 };
      rates.set(key, rate);
      if (++rate.count > (key.startsWith("ip:") ? 40 : 10)) {
        res.set("Retry-After", "60");
        return res.status(429).json({ error: "Too many support requests. Please wait a minute." });
      }
    }
    next();
  }
  app.post("/api/support/chat/session", limit, async (req, res) => {
    if (!exactKeys(req.body, [])) return res.status(400).json({ error: "Send an empty object." });
    if (!req.session.expiresAt || req.session.expiresAt <= Date.now()) {
      req.session.expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      req.session.csrf = randomBytes(32).toString("hex");
    }
    await new Promise((ok, fail) => req.session.save(error => error ? fail(error) : ok()));
    res.json({ csrfToken: req.session.csrf });
  });
  app.use("/api/support/chat", (req, res, next) => {
    if (req.path === "/") {
      if (!req.session.expiresAt || req.session.expiresAt <= Date.now()) return res.status(401).json({ error: "Chat session expired. Please send your question again." });
      return next();
    }
    return requireSession(req, res, next);
  }, requireCsrf, limit);
  app.post("/api/support/chat", async (req, res) => {
    if (!exactKeys(req.body, ["message"]) || typeof req.body.message !== "string" || !req.body.message.trim() || req.body.message.length > 500) return res.status(400).json({ error: "Send a question of 1–500 characters." });
    const message = req.body.message.trim();
    if (sensitiveMessage(message)) return res.status(400).json({ error: "Remove personal information, credentials and payment details before sending." });
    // Personal/order support never enters the model path, even as free text.
    if (/\b(order|refund|cancel|complaint|human|payment|delivery status)\b/i.test(message)) return res.json({ ok: true, source: "local", message: "Use Check my order for verified status or Request human review for a complaint. I cannot change orders, cancel orders, process refunds or arrange live support." });
    if (!/\b(menu|meal|food|burger|pizza|chicken|shawarma|price|cost|vegetarian|ingredient|available|availability|eat|dish)\b/i.test(message)) return res.json({ ok: true, source: "local", message: "I can help with menu questions. Use the menu page for current prices and availability; I cannot verify information outside QuickBite's menu." });
    if (!config.supportChat?.enabled) return res.status(503).json({ code: "CHAT_DISABLED", error: chatErrors.CHAT_DISABLED });
    if (runtime) {
      try {
        if (!await runtime.reserveAI()) return res.status(429).json({ error: "The assistant's demonstration budget is exhausted. Please use the menu." });
      } catch { return res.status(503).json({ error: "AI budget checks are unavailable. Please use the menu." }); }
    }
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetchImpl(config.supportChat.url, { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json", "X-QuickBite-Chat-Secret": config.supportChat.secret },
        body: JSON.stringify({ message: config.hosted ? hostedMenuPrompt(message) : message }), signal });
      if (!response.ok) throw chatFailure([401, 403].includes(response.status) ? "CHAT_AUTH_FAILED" : "CHAT_UPSTREAM_FAILED");
      if (!response.headers.get("content-type")?.includes("application/json")) throw chatFailure("CHAT_INVALID_RESPONSE");
      // Bound bytes while streaming, before parsing untrusted upstream JSON.
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 16384) throw chatFailure("CHAT_RESPONSE_TOO_LARGE");
        chunks.push(Buffer.from(chunk));
      }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { throw chatFailure("CHAT_INVALID_RESPONSE"); }
      if (!exactKeys(data, ["output"]) || typeof data.output !== "string" || !data.output.trim()) throw chatFailure("CHAT_INVALID_RESPONSE");
      if (data.output.length > 4000) throw chatFailure("CHAT_RESPONSE_TOO_LARGE");
      if (sensitiveMessage(data.output)) throw chatFailure("CHAT_UNSAFE_RESPONSE");
      res.json({ ok: true, source: "ai", message: data.output.trim() });
    } catch (error) {
      const code = signal.aborted ? "CHAT_TIMEOUT" : Object.hasOwn(chatErrors, error?.chatCode) ? error.chatCode : "CHAT_CONNECTION_FAILED";
      res.status(503).json({ code, error: chatErrors[code] });
    }
  });
  async function authorizedOrder(req) {
    const entry = Object.entries(req.session.attempts || {}).reverse().find(([, a]) => ["completed", "pending", "uncertain"].includes(a.state));
    if (!entry) return null;
    const [id, attempt] = entry;
    const order = await supabase("rpc/quickbite_recover_attempt", config.secretKey, {
      p_attempt_id: id, p_guest_session_hash: sessionHash(req), p_confirmation_token_hash: sha256(attempt.secret) });
    if (order === null) return null;
    if (typeof order?.reference !== "string" || !/^[A-Za-z0-9-]{1,80}$/.test(order.reference) || !["pending", "preparing", "out_for_delivery", "delivered", "cancelled"].includes(order.status)) throw new Error("Invalid order");
    return { reference: order.reference, status: order.status };
  }
  app.post("/api/support/chat/order-status", async (req, res) => {
    if (!exactKeys(req.body, [])) return res.status(400).json({ error: "Send an empty object. Order references do not authorize access." });
    try {
      const order = await authorizedOrder(req);
      if (!order) return res.status(404).json({ error: "No authorized confirmation is available in this guest session. This does not prove an uncertain order failed. Use checkout recovery." });
      res.json({ ok: true, order });
    } catch { res.status(503).json({ error: "Order status is temporarily unavailable. No order was changed." }); }
  });
  app.post("/api/support/chat/reviews", async (req, res) => {
    if (!exactKeys(req.body, ["category", "confirmed"]) || req.body.confirmed !== true || !REVIEW_CATEGORIES.includes(req.body.category)) return res.status(400).json({ error: "Choose a complaint category and confirm the request." });
    try {
      const order = await authorizedOrder(req);
      if (!order) return res.status(404).json({ error: "An authorized order is required to request review." });
      const result = await supabase("rpc/quickbite_request_support_review", config.secretKey, { p_order_reference: order.reference, p_category: req.body.category });
      if (result?.saved !== true) throw new Error("Not saved");
      res.json({ ok: true, saved: true, message: "Your request is saved for administrator review. This is not live support; no response time is promised. No order was changed." });
    } catch { res.status(503).json({ error: "Saving could not be confirmed. Retry the same category later; duplicate requests are combined." }); }
  });
}
