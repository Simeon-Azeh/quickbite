// Server-only administrator authentication. Never add this file to the asset list.
import session from "express-session";
import { installAdminMeals } from "./admin-meals.js";
import { installAdminOrders } from "./admin-orders.js";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { equalToken, exactKeys, UUID } from "./server-utils.js";

export const ADMIN_MS = 60 * 60 * 1000;
const PRELOGIN_MS = 15 * 60 * 1000;
const randomToken = () => randomBytes(32).toString("hex");
const save = req => new Promise((ok, fail) => req.session.save(error => error ? fail(error) : ok()));
const destroy = req => new Promise((ok, fail) => req.session.destroy(error => error ? fail(error) : ok()));
const regenerate = req => new Promise((ok, fail) => req.session.regenerate(error => error ? fail(error) : ok()));

export function installAdmin(app, config, { fetchImpl, root, Store, now = Date.now, runtime }) {
  const store = runtime ? runtime.store("admin") : new Store();
  const rates = new Map();
  const busy = new Set();
  const cookieName = "quickbite_admin";
  const cookieOptions = { httpOnly: true, sameSite: "strict", secure: Boolean(config.hosted), path: "/" };
  const adminSession = session({ store, name: cookieName, secret: config.sessionSecret,
    proxy: Boolean(config.hosted),
    genid: randomToken, resave: false, saveUninitialized: false, rolling: false,
    cookie: { ...cookieOptions, maxAge: PRELOGIN_MS } });

  // Restrict this session middleware to admin routes; guest req.session is untouched.
  app.use((req, res, next) => {
    if (req.path !== "/admin.html" && req.path !== "/api/admin" && !req.path.startsWith("/api/admin/")) return next();
    res.set("Cache-Control", "no-store");
    adminSession(req, res, next);
  });
  app.use("/api/admin", (req, res, next) => {
    if (runtime) return next();
    // Serialize admin requests so logout cannot race a login/authorization save.
    if (busy.has(req.sessionID)) return res.status(409).json({ error: "Another administrator request is processing. Please retry." });
    const id = req.sessionID;
    busy.add(id);
    const release = () => busy.delete(id);
    res.once("finish", release); res.once("close", release);
    next();
  });

  async function auth(path, accessToken, body) {
    return fetchImpl(`${config.supabaseUrl}/auth/v1/${path}`, {
      method: body === undefined ? (path.startsWith("logout") ? "POST" : "GET") : "POST",
      headers: { apikey: config.publishableKey, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000)
    });
  }
  async function revoke(accessToken) {
    try { return (await auth("logout?scope=local", accessToken)).ok; } catch { return false; }
  }
  async function verify(accessToken, expectedId) {
    const response = await auth("user", accessToken);
    if ([401, 403].includes(response.status)) return null;
    if (!response.ok) throw new Error("Auth unavailable");
    const user = await response.json();
    if (!UUID.test(user?.id) || (expectedId && user.id !== expectedId)) return null;
    const role = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/quickbite_is_admin`, {
      method: "POST", headers: { apikey: config.secretKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_user_id: user.id }), signal: AbortSignal.timeout(10000)
    });
    if (!role.ok) throw new Error("Role verification unavailable");
    return (await role.json()) === true ? user.id : null;
  }
  async function endSession(req, res) {
    await destroy(req);
    res.clearCookie(cookieName, cookieOptions);
  }
  function csrf(req, res, next) {
    if (!req.session.expiresAt || req.session.expiresAt <= now() || !equalToken(req.get("x-csrf-token"), req.session.csrf)) {
      return res.status(403).json({ error: "Your sign-in session expired or the security token is invalid. Reload the sign-in page." });
    }
    next();
  }
  function loginRate(req, res, next) {
    if (runtime) return next();
    for (const [ip, value] of rates) if (value.until <= now()) rates.delete(ip);
    if (!rates.has(req.ip) && rates.size >= 1000) return res.status(429).json({ error: "Sign-in is busy. Try again in 15 minutes." });
    const rate = rates.get(req.ip) || { count: 0, until: now() + PRELOGIN_MS };
    rates.set(req.ip, rate);
    if (++rate.count > 5) {
      res.set("Retry-After", String(Math.ceil((rate.until - now()) / 1000)));
      return res.status(429).json({ error: "Too many sign-in attempts. Try again in 15 minutes." });
    }
    next();
  }

  // Reusable trusted gate: apply to EVERY future admin page and data endpoint.
  async function requireAdmin(req, res, next) {
    const deny = async () => {
      await endSession(req, res);
      if (req.path === "/admin.html") return res.redirect(303, "/admin-login.html?reason=expired");
      return res.status(401).json({ error: "Administrator access expired or was revoked. Sign in again." });
    };
    if (!req.session.accessToken || req.session.expiresAt <= now()) return deny();
    try {
      const userId = await verify(req.session.accessToken, req.session.userId);
      if (!userId) return deny();
      req.adminUserId = userId;
      next();
    } catch {
      res.status(503).json({ error: "Administrator access could not be verified. Please retry." });
    }
  }
  // Place the gate before all future private admin API routes, not only today's handler.
  app.use("/api/admin", (req, res, next) => {
    if (["/bootstrap", "/login", "/logout"].includes(req.path)) return next();
    return requireAdmin(req, res, () => ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ? csrf(req, res, next) : next());
  });

  app.post("/api/admin/bootstrap", async (req, res) => {
    if (!exactKeys(req.body, [])) return res.status(400).json({ error: "Send an empty object." });
    if (!req.session.expiresAt || req.session.expiresAt <= now()) {
      await regenerate(req);
      req.session.expiresAt = now() + PRELOGIN_MS;
      req.session.csrf = randomToken();
    }
    await save(req);
    res.json({ csrfToken: req.session.csrf });
  });
  installAdminMeals(app, config, fetchImpl);
  installAdminOrders(app, config, fetchImpl);
  app.get("/api/admin/support-reviews", async (req, res) => {
    try {
      const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/quickbite_admin_support_reviews`, {
        method: "POST", headers: { apikey: config.secretKey, "Content-Type": "application/json" },
        body: JSON.stringify({ p_admin_user_id: req.adminUserId }), signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("Unavailable");
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > 100) throw new Error("Invalid reviews");
      const reviews = rows.map(row => {
        if (typeof row.reference !== "string" || !/^[A-Za-z0-9-]{1,80}$/.test(row.reference) ||
            !["late_order", "incorrect_order", "food_quality", "other"].includes(row.category) ||
            typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at))) throw new Error("Invalid review");
        return { reference: row.reference, category: row.category, created_at: row.created_at };
      });
      res.json({ reviews });
    } catch { res.status(503).json({ error: "Support reviews are temporarily unavailable." }); }
  });
  app.post("/api/admin/login", loginRate, csrf, async (req, res) => {
    if (req.session.accessToken) return res.status(409).json({ error: "Already signed in. Open the administrator page or sign out first." });
    const body = req.body;
    if (!exactKeys(body, ["email", "password"]) || typeof body.email !== "string" || typeof body.password !== "string" ||
        body.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
        !body.password.length || body.password.length > 1024) {
      return res.status(400).json({ error: "Enter a valid email address and a password of at most 1024 characters." });
    }
    let accessToken;
    const startedAt = now();
    try {
      const response = await auth("token?grant_type=password", null, { email: body.email.trim(), password: body.password });
      // Never expose upstream error bodies, which could reveal account details.
      if (!response.ok) return res.status(response.status === 429 ? 429 : response.status >= 500 ? 503 : 401)
        .json({ error: response.status === 429 ? "Too many sign-in attempts. Please try again later." : response.status >= 500 ? "Sign-in is temporarily unavailable. Please retry." : "Sign-in failed. Check your credentials and administrator access." });
      const result = await response.json();
      accessToken = result.access_token;
      if (typeof accessToken !== "string" || !Number.isFinite(result.expires_in) || result.expires_in <= 0) throw new Error("Invalid Auth response");
      const userId = await verify(accessToken);
      if (!userId) {
        await revoke(accessToken);
        return res.status(401).json({ error: "Sign-in failed. Check your credentials and administrator access." });
      }
      // No refresh: reauthentication is required at the earlier of one hour/Auth expiry.
      const duration = startedAt + Math.min(ADMIN_MS, result.expires_in * 1000) - now();
      if (duration <= 0) throw new Error("Expired Auth response");
      await regenerate(req); // destroys the pre-login identifier (fixation protection)
      req.session.expiresAt = now() + duration;
      req.session.cookie.maxAge = duration;
      req.session.csrf = randomToken();
      req.session.accessToken = accessToken;
      req.session.userId = userId;
      await save(req);
      res.json({ ok: true, expiresAt: req.session.expiresAt });
    } catch {
      if (accessToken) await revoke(accessToken);
      await endSession(req, res);
      res.status(503).json({ error: "Sign-in could not be completed safely. Reload the sign-in page and retry." });
    }
  });
  app.get("/api/admin/session", (req, res) => res.json({ csrfToken: req.session.csrf, expiresAt: req.session.expiresAt }));
  // The existing /api/admin gate verifies Auth identity and role on every read.
  app.get("/api/admin/dashboard", async (req, res) => {
    try {
      const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/quickbite_admin_dashboard`, {
        method: "POST", headers: { apikey: config.secretKey, "Content-Type": "application/json" },
        body: JSON.stringify({ p_admin_user_id: req.adminUserId }), signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("Dashboard unavailable");
      const data = await response.json();
      const decimal = value => typeof value === "string" && /^(0|[1-9][0-9]{0,39})$/.test(value);
      const statuses = ["pending", "preparing", "out_for_delivery", "delivered", "cancelled"];
      if (!decimal(data?.metrics?.non_cancelled_order_count) || !decimal(data?.metrics?.simulated_order_value_fcfa) ||
          !Array.isArray(data.recent_orders) || data.recent_orders.length > 10) throw new Error("Invalid dashboard");
      const recent = data.recent_orders.map(order => {
        if (!order || typeof order.reference !== "string" || !order.reference.trim() || order.reference.length > 80 ||
            !statuses.includes(order.status) || typeof order.created_at !== "string" || !Number.isFinite(Date.parse(order.created_at)) ||
            !Number.isInteger(order.total_fcfa) || order.total_fcfa < 1 || order.total_fcfa > 1980000000) throw new Error("Invalid order summary");
        // Explicit response projection: never pass delivery details/hashes through.
        return { reference: order.reference, status: order.status, created_at: order.created_at, total_fcfa: order.total_fcfa };
      });
      res.json({ metrics: { non_cancelled_order_count: data.metrics.non_cancelled_order_count,
        simulated_order_value_fcfa: data.metrics.simulated_order_value_fcfa }, recent_orders: recent });
    } catch {
      res.status(503).json({ error: "Dashboard information is temporarily unavailable. Please retry." });
    }
  });
  app.post("/api/admin/logout", csrf, async (req, res) => {
    if (!exactKeys(req.body, [])) return res.status(400).json({ error: "Send an empty object." });
    const accessToken = req.session.accessToken;
    await endSession(req, res); // local access is removed even if Supabase is unavailable
    const revoked = !accessToken || await revoke(accessToken);
    res.json({ ok: true, message: revoked ? "You have signed out." : "Signed out of QuickBite. Supabase sign-out could not be confirmed; its token expires automatically." });
  });
  app.get("/admin.html", requireAdmin, (req, res) => res.sendFile(resolve(root, "admin.html")));
  return { requireAdmin };
}
