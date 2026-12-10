import express from "express";
import { installWebsiteSupport } from "./support-chat.js";
import session from "express-session";
import { createHostedRuntime } from "./hosted-runtime.js";
import { installAdmin } from "./admin-auth.js";
import { createOrderWebhook, webhookDiagnostic } from "./order-webhook.js";
import { installSupportAgent } from "./support-agent.js";
import { randomBytes, randomUUID, createHash, createHmac } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SESSION_MS, UUID, MEAL_FIELDS, readConfig, exactKeys, normalizeCheckout, fingerprint, equalToken } from "./server-utils.js";

const root = dirname(fileURLToPath(import.meta.url));
const token = () => randomBytes(32).toString("hex");
const sha256 = value => createHash("sha256").update(value).digest("hex");

// Bounded, expiring development-only store. No delivery information lives here.
class LocalSessionStore extends session.Store {
  constructor() { super(); this.records = new Map(); }
  prune() {
    for (const [id, value] of this.records) if (value.expiresAt <= Date.now()) this.records.delete(id);
  }
  get(id, callback) { this.prune(); callback(null, this.records.has(id) ? structuredClone(this.records.get(id)) : null); }
  set(id, value, callback = () => {}) {
    this.prune();
    if (!this.records.has(id) && this.records.size >= 1000) return callback(new Error("Session capacity reached."));
    this.records.set(id, structuredClone(value)); callback(null);
  }
  destroy(id, callback = () => {}) { this.records.delete(id); callback(null); }
  touch(id, value, callback = () => {}) { callback(null); } // no sliding expiry
}

export function createApp(config, { fetchImpl = fetch, adminNow = Date.now, webhookLogger = console.info, chatTimeoutMs } = {}) {
  if (process.env.VERCEL === "1" && !config.hosted) throw new Error("Use the hosted configuration on Vercel.");
  const app = express();
  const runtime = config.hosted ? createHostedRuntime(config, fetchImpl) : null;
  if (runtime) fetchImpl = runtime.guardedFetch;
  const store = runtime ? runtime.store("guest") : new LocalSessionStore();
  const busySessions = new Set();
  const ipRates = new Map();
  const notifyOrderCreated = createOrderWebhook(config.webhook, { fetchImpl });
  const browserHost = new URL(config.origin).host;
  const toolAddress = new URL(config.origin);
  toolAddress.hostname = "127.0.0.1";
  app.disable("x-powered-by");
  app.disable("etag");
  app.set("trust proxy", false);
  app.set("strict routing", true);
  app.set("case sensitive routing", true);
  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    // n8n may resolve localhost to ::1 while this server binds IPv4 loopback.
    // Allow the exact numeric Host/port only for the two read-only tool routes.
    if (config.hosted) {
      res.set({ "Strict-Transport-Security": "max-age=31536000", "X-Frame-Options": "DENY",
        "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" });
      if (req.get("x-forwarded-proto") !== "https" || (req.get("x-forwarded-host") && req.get("x-forwarded-host") !== browserHost)) {
        return res.status(400).send("Use the configured HTTPS address.");
      }
      if (req.url.length > 2048) return res.status(414).send("Request address is too long.");
      const rawPath = req.url.split("?")[0];
      if (rawPath.includes("%") || rawPath.split("/").some(part => part.startsWith(".")) || rawPath === "/api/index.js") return res.status(404).send("Not found.");
      if (rawPath === "/api/support/demo-order-status" || rawPath.startsWith("/api/support/demo-order-status/")) return res.status(404).send("Not found.");
    }
    const localToolRead = !config.hosted && req.method === "GET" && ["/api/meals", "/api/support/demo-order-status"].includes(req.path);
    if (req.headers.host !== browserHost && !(localToolRead && req.headers.host === toolAddress.host)) {
      return res.status(400).send("Use the configured localhost address.");
    }
    next();
  });

  const files = ["index.html", "menu.html", "cart.html", "checkout.html", "style.css", "cart.js", "menu.js",
    "support-chat-page.js", "support-chat.css", "admin-support-page.js", "cart-page.js", "checkout.js", "catalogue.js", "mock-order.js", "order-api.js", "admin-login.html", "admin.js", "admin-dashboard.js", "admin-meals-page.js", "admin-orders-page.js",
    "assets/images/classic-burger.jpg", "assets/images/margherita-pizza.jpg",
    "assets/images/grilled-chicken.jpg", "assets/images/chicken-shawarma.jpg"];
  const fileMap = new Map(files.map(file => [`/${file}`, resolve(root, file)]));
  fileMap.set("/", resolve(root, "index.html"));
  app.use((req, res, next) => {
    // Exact URL allowlist, before any decoding/routing. No workspace-wide static().
    const file = fileMap.get(req.url.split("?")[0]);
    if (!file || !["GET", "HEAD"].includes(req.method)) return next();
    res.set("Cache-Control", "no-store");
    res.sendFile(file);
  });

  app.use("/api", (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use("/api", (req, res, next) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
    if (req.get("origin") !== config.origin || (req.get("sec-fetch-site") && req.get("sec-fetch-site") !== "same-origin")) {
      return res.status(403).json({ error: "Same-origin requests are required." });
    }
    if (!req.is("application/json") || (req.get("content-encoding") && req.get("content-encoding") !== "identity")) {
      return res.status(415).json({ error: "Send uncompressed JSON." });
    }
    next();
  });
  app.use("/api", express.json({ limit: "16kb", strict: true, inflate: false }));
  if (runtime) app.use(runtime.middleware);
  // Read-only service authentication is separate from guest/admin browser sessions.
  installSupportAgent(app, config, { fetchImpl });
  // Admin middleware owns a separate cookie/store and protects its HTML route.
  installAdmin(app, config, { fetchImpl, root, Store: LocalSessionStore, now: adminNow, runtime });
  const guestSession = session({ store, name: "quickbite_guest", secret: config.sessionSecret,
    proxy: Boolean(config.hosted),
    genid: token, resave: false, saveUninitialized: false, rolling: false,
    cookie: { httpOnly: true, sameSite: "strict", secure: Boolean(config.hosted), path: "/", maxAge: SESSION_MS } });
  // Public menu chat has its own identity. Never replace a lost checkout cookie.
  const chatSession = session({ store: runtime ? runtime.store("chat") : new LocalSessionStore(), name: "quickbite_chat", secret: config.sessionSecret,
    proxy: Boolean(config.hosted),
    genid: token, resave: false, saveUninitialized: false, rolling: false,
    cookie: { httpOnly: true, sameSite: "strict", secure: Boolean(config.hosted), path: "/api/support/chat", maxAge: SESSION_MS } });
  app.use("/api", (req, res, next) => {
    if (req.path === "/meals") return next();
    const menuChat = ["/support/chat", "/support/chat/session"].includes(req.path);
    return (menuChat ? chatSession : guestSession)(req, res, next);
  });

  async function supabase(path, key, body) {
    const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/${path}`, {
      method: body ? "POST" : "GET", headers: { apikey: key, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      // Never return upstream details: PostgreSQL errors can include row contents.
      const error = new Error("Database request failed.");
      // Only an explicit transactional PostgreSQL error proves rollback. A proxy
      // timeout/unknown response might arrive after commit and must stay uncertain.
      let details;
      try { details = await response.json(); } catch { /* Do not expose/log details. */ }
      error.databaseRejected = ["22023", "23514", "23503", "23505", "23502", "22P02", "22003"].includes(details?.code);
      throw error;
    }
    return response.json();
  }

  function requireSession(req, res, next) {
    if (!req.session?.expiresAt || req.session.expiresAt <= Date.now()) {
      return res.status(401).json({ error: "Session expired or was lost after a server restart. Do not retry an uncertain order under a new session." });
    }
    next();
  }
  function requireCsrf(req, res, next) {
    if (!equalToken(req.get("x-csrf-token"), req.session.csrf)) return res.status(403).json({ error: "Invalid CSRF token." });
    next();
  }
  function sessionHash(req) { return createHmac("sha256", config.sessionSecret).update(`guest-session:${req.sessionID}`).digest("hex"); }
  const saveSession = req => new Promise((resolveSave, reject) => req.session.save(error => error ? reject(error) : resolveSave()));

  installWebsiteSupport(app, config, { requireSession, requireCsrf, supabase, sessionHash, sha256, exactKeys, fetchImpl, timeoutMs: chatTimeoutMs, runtime });

  app.get("/api/meals", async (req, res) => {
    try {
      const data = await supabase(`meals?select=${MEAL_FIELDS}&is_available=eq.true&order=id.asc`, config.publishableKey);
      if (!Array.isArray(data)) throw new Error("Invalid catalogue response.");
      res.json(data);
    } catch { res.status(503).json({ error: "The meal catalogue is temporarily unavailable. Please retry." }); }
  });

  app.post("/api/session", async (req, res) => {
    if (!exactKeys(req.body, [])) return res.status(400).json({ error: "Session bootstrap expects an empty JSON object." });
    if (req.session.expiresAt > Date.now()) return res.json({ csrfToken: req.session.csrf, expiresAt: req.session.expiresAt });
    // An old/unknown signed cookie must not silently establish a fresh retry identity.
    if (req.headers.cookie?.split(";").some(part => part.trim().startsWith("quickbite_guest="))) {
      return res.status(401).json({ error: "The previous session is unavailable. Review any uncertain order before explicitly clearing the old cookie and starting a new session." });
    }
    req.session.expiresAt = Date.now() + SESSION_MS;
    req.session.csrf = token();
    req.session.attempts = {};
    await saveSession(req);
    res.json({ csrfToken: req.session.csrf, expiresAt: req.session.expiresAt });
  });

  // Recovery metadata only: no delivery payloads, confirmation secrets, or hashes.
  app.get("/api/checkout-state", requireSession, (req, res) => {
    const attempts = Object.entries(req.session.attempts);
    const active = attempts.find(([, a]) => ["pending", "uncertain"].includes(a.state)) ||
      attempts.find(([, a]) => a.state === "completed" && !a.acknowledged);
    const latestCompleted = attempts.filter(([, a]) => a.state === "completed").at(-1);
    const latestNew = attempts.filter(([, a]) => a.state === "new").at(-1);
    const selected = active || latestNew || latestCompleted;
    res.json({ csrfToken: req.session.csrf, expiresAt: req.session.expiresAt,
      attempt: selected ? { id: selected[0], state: selected[1].state,
        orderId: selected[1].orderId, acknowledged: selected[1].acknowledged === true } : null });
  });

  // Serialize metadata mutation per session; persistent duplicate protection is SQL's job.
  app.use(["/api/checkout-attempts", "/api/orders"], (req, res, next) => {
    if (runtime) return next(); // database lease serializes every guest request
    if (req.method !== "POST") return next();
    if (busySessions.has(req.sessionID)) return res.status(409).json({ error: "A checkout request is processing. Retry the same attempt later." });
    busySessions.add(req.sessionID);
    const release = () => busySessions.delete(req.sessionID);
    res.once("finish", release); res.once("close", release);
    next();
  });
  function rateLimit(req, res, next) {
    if (runtime) return next(); // shared quotas run before session access
    const now = Date.now();
    for (const [ip, rate] of ipRates) if (rate.resetAt <= now) ipRates.delete(ip);
    if (!ipRates.has(req.ip) && ipRates.size >= 1000) return res.status(429).json({ error: "Try again later." });
    const rate = ipRates.get(req.ip) || { count: 0, resetAt: now + 60000 };
    ipRates.set(req.ip, rate); rate.count += 1;
    if (!req.session.rate || req.session.rate.resetAt <= now) req.session.rate = { count: 0, resetAt: now + 60000 };
    req.session.rate.count += 1;
    if (rate.count > 60 || req.session.rate.count > 10) return res.status(429).json({ error: "Too many checkout requests. Retry the same attempt later." });
    next();
  }
  app.post("/api/checkout-attempts", requireSession, requireCsrf, rateLimit, async (req, res) => {
    if (!exactKeys(req.body, [])) return res.status(400).json({ error: "Attempt creation expects an empty JSON object." });
    const attempts = req.session.attempts;
    if (Object.values(attempts).some(a => a.state === "uncertain" || a.state === "pending")) {
      return res.status(409).json({ error: "Resolve the earlier attempt by retrying its ID; do not create a replacement order." });
    }
    if (Object.keys(attempts).length >= 20) return res.status(429).json({ error: "This session has reached its 20-attempt limit." });
    const id = randomUUID();
    attempts[id] = { secret: token(), payloadHash: null, state: "new", orderId: null, acknowledged: false };
    await saveSession(req);
    res.status(201).json({ attemptId: id, expiresAt: req.session.expiresAt });
  });

  app.post("/api/orders", requireSession, requireCsrf, rateLimit, async (req, res) => {
    if (!exactKeys(req.body, ["attemptId", "payload"]) || !UUID.test(req.body.attemptId)) return res.status(400).json({ error: "Invalid attempt." });
    const attempt = req.session.attempts[req.body.attemptId];
    if (!attempt) return res.status(404).json({ error: "Checkout attempt unavailable." });
    if (Object.entries(req.session.attempts).some(([id, other]) => id !== req.body.attemptId &&
        ["pending", "uncertain"].includes(other.state))) {
      return res.status(409).json({ code: "OUTCOME_UNCERTAIN", error: "Resolve the earlier uncertain attempt first, even if another attempt ID was issued previously." });
    }
    let payload;
    try { payload = normalizeCheckout(req.body.payload); }
    catch { return res.status(400).json({ error: "Check the cart, quote, and fictional delivery details." }); }
    const hash = fingerprint(payload);
    if (attempt.payloadHash && attempt.payloadHash !== hash) return res.status(409).json({ error: "An attempt cannot be reused with different details, prices, or outcome." });
    attempt.payloadHash = hash; attempt.state = "pending";
    await saveSession(req); // bind before any possibly-committing network request
    let result;
    try {
      result = await supabase("rpc/quickbite_submit_order", config.secretKey, {
        p_attempt_id: req.body.attemptId, p_guest_session_hash: sessionHash(req),
        p_session_expires_at: new Date(req.session.expiresAt).toISOString(),
        p_confirmation_token_hash: sha256(attempt.secret), p_payload: payload
      });
      if (result?.ok === true && UUID.test(result.order?.id)) {
        attempt.state = "completed"; attempt.orderId = result.order.id;
      } else if (result?.ok === false && ["PRICE_CHANGED", "SIMULATED_FAILURE"].includes(result.code)) {
        attempt.state = "rejected";
      } else throw new Error("Uncertain database result.");
      await saveSession(req);
    } catch (error) {
      attempt.state = error.databaseRejected ? "rejected" : "uncertain";
      await saveSession(req);
      return res.status(error.databaseRejected ? 422 : 503).json({ code: error.databaseRejected ? "CHECKOUT_REJECTED" : "OUTCOME_UNCERTAIN", error: error.databaseRejected
        ? "The database rejected this checkout. Review current meals and details."
        : "The outcome is uncertain. Retry the same attempt ID and unchanged payload; do not create a new order." });
    }
    if (config.hosted) {
      if (result.ok === true && result.replayed === false) {
        try { await notifyOrderCreated(result.order, payload.items); } catch { /* saved order is unaffected */ }
      }
      return res.status(result.ok ? 200 : 409).json(result);
    }
    res.status(result.ok ? 200 : 409).json(result);
    // Separate from checkout's error boundary and response: notification failure
    // cannot change a committed order into an uncertain/failed submission.
    if (result.ok === true && result.replayed === false) {
      void notifyOrderCreated(result.order, payload.items)
        .then(outcome => webhookLogger(webhookDiagnostic(outcome)))
        .catch(() => {}); // even a diagnostic/logger failure cannot affect checkout
    } else if (result.ok === true && result.replayed === true) {
      try { webhookLogger("QuickBite webhook: skipped replayed checkout; no new event sent."); } catch { /* no checkout impact */ }
    }
  });

  app.post("/api/checkout-attempts/:id/recover", requireSession, requireCsrf, rateLimit, async (req, res) => {
    if (!UUID.test(req.params.id) || !exactKeys(req.body, [])) return res.status(400).json({ error: "Invalid recovery request." });
    const attempt = req.session.attempts[req.params.id];
    if (!attempt || attempt.state === "new") return res.status(404).json({ error: "Confirmation unavailable." });
    try {
      const order = await supabase("rpc/quickbite_recover_attempt", config.secretKey, {
        p_attempt_id: req.params.id, p_guest_session_hash: sessionHash(req), p_confirmation_token_hash: sha256(attempt.secret)
      });
      if (!order) return res.status(202).json({ ok: false, code: "NO_CONFIRMED_RESULT",
        error: "No authorized successful result is available yet. This does not prove failure. Do not create a replacement order." });
      if (!UUID.test(order.id)) throw new Error("Invalid confirmation response.");
      attempt.state = "completed"; attempt.orderId = order.id;
      await saveSession(req);
      res.json({ ok: true, order });
    } catch { res.status(503).json({ error: "Confirmation recovery is temporarily unavailable. No new order was submitted." }); }
  });

  // A receipt is acknowledged only after the UI has actually displayed it.
  // This is session metadata, not an order mutation. It prevents refresh from
  // silently treating a lost successful response as a fresh checkout.
  app.post("/api/orders/:id/acknowledge", requireSession, requireCsrf, async (req, res) => {
    if (!UUID.test(req.params.id) || !exactKeys(req.body, [])) return res.status(400).json({ error: "Invalid acknowledgment." });
    const attempt = Object.values(req.session.attempts).find(a => a.orderId === req.params.id && a.state === "completed");
    if (!attempt) return res.status(404).json({ error: "Confirmation unavailable." });
    attempt.acknowledged = true;
    await saveSession(req);
    res.json({ ok: true });
  });

  app.get("/api/orders/:id", requireSession, async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Confirmation unavailable." });
    const attempt = Object.values(req.session.attempts).find(a => a.orderId === req.params.id && a.state === "completed");
    if (!attempt) return res.status(404).json({ error: "Confirmation unavailable." });
    try {
      const result = await supabase("rpc/quickbite_get_confirmation", config.secretKey, {
        p_order_id: req.params.id, p_guest_session_hash: sessionHash(req), p_confirmation_token_hash: sha256(attempt.secret)
      });
      if (!result) return res.status(404).json({ error: "Confirmation unavailable." });
      res.json(result);
    } catch { res.status(503).json({ error: "Confirmation temporarily unavailable. No new order has been submitted." }); }
  });

  app.use((req, res) => res.status(404).send("Not found."));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    // No error/body/credentials logging. Parsing errors can contain customer input.
    const status = error.type === "entity.too.large" ? 413 : error.status === 400 ? 400 : 503;
    res.status(status).json({ error: status === 413 ? "Request exceeds 16 KiB." : "Request could not be processed safely. No new attempt should be created for an uncertain order." });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let config;
  try {
    config = readConfig(process.env);
  } catch (error) {
    // readConfig returns only fixed validation messages, never environment values.
    console.error(`QuickBite could not start: ${error.message}`);
    process.exitCode = 1;
  }
  if (config) {
    try {
      createApp(config).listen(config.port, config.host, () => {
        console.log(`QuickBite: ${config.origin} (local development only)`);
        console.info(config.webhook.enabled ? "QuickBite webhook: enabled; local POST destination, 3000 ms timeout."
          : "QuickBite webhook: disabled.");
      })
        .on("error", error => {
          // Network errors may contain internal details: show only actionable codes.
          console.error(error.code === "EADDRINUSE" ? "QuickBite could not start: the configured port is already in use. Stop the other server or choose another PORT."
            : "QuickBite could not start: unable to listen on the configured loopback address and port.");
          process.exitCode = 1;
        });
    } catch {
      console.error("QuickBite could not start: the server could not initialize. Check the installed dependencies and Node version.");
      process.exitCode = 1;
    }
  }
}
