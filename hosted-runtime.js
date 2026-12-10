// Shared security state lives in Supabase, never in a warm function's memory.
import session from "express-session";
import { AsyncLocalStorage } from "node:async_hooks";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { isIP } from "node:net";

export function createHostedRuntime(config, fetchImpl = fetch) {
  const requests = new AsyncLocalStorage();
  const hash = value => createHmac("sha256", config.sessionSecret).update(value).digest("hex");
  async function rpc(name, body) {
    try {
      const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
        method: "POST", redirect: "error", headers: { apikey: config.secretKey, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) throw new Error();
      return await response.json();
    } catch { throw new Error("Shared security state is unavailable."); }
  }
  function current() {
    const state = requests.getStore();
    if (!state) throw new Error("Shared request context is required.");
    return state;
  }
  const limit = (key, count, seconds) => ({ key: hash(key), count, seconds });
  async function consume(limits) {
    return (await rpc("quickbite_runtime_quota", { p_limits: limits })) === true;
  }
  function seal(namespace, key, value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(config.sessionEncryptionKey, "hex"), iv);
    cipher.setAAD(Buffer.from(`${namespace}:${key}`));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), bytes.toString("base64url")].join(".");
  }
  function open(namespace, key, value) {
    const [version, iv, tag, bytes, extra] = value.split(".");
    if (version !== "v1" || !bytes || extra) throw new Error("Invalid stored session.");
    const cipher = createDecipheriv("aes-256-gcm", Buffer.from(config.sessionEncryptionKey, "hex"), Buffer.from(iv, "base64url"));
    cipher.setAAD(Buffer.from(`${namespace}:${key}`));
    cipher.setAuthTag(Buffer.from(tag, "base64url"));
    const result = JSON.parse(Buffer.concat([cipher.update(Buffer.from(bytes, "base64url")), cipher.final()]).toString("utf8"));
    if (!Number.isFinite(result?.expiresAt)) throw new Error("Invalid stored session.");
    return result;
  }
  function store(namespace) {
    return new class extends session.Store {
      async run(action, id, value) {
        const state = current();
        if (state.namespace !== namespace) throw new Error("Session namespace mismatch.");
        const key = hash(`${namespace}:${id}`);
        if (state.sessionKey && state.sessionKey !== key && action === "get") throw new Error("Session identity mismatch.");
        const result = await rpc("quickbite_runtime_session", {
          p_action: action, p_namespace: namespace, p_key: key, p_lock_key: state.lockKey, p_owner: state.owner,
          p_data: action === "put" ? seal(namespace, key, value) : null,
          p_expires_at: action === "put" ? new Date(value.expiresAt).toISOString() : null
        });
        if (action !== "get" && result !== true) throw new Error("Session persistence was not confirmed.");
        return action === "get" && result !== null ? open(namespace, key, result) : null;
      }
      get(id, callback) { this.run("get", id).then(value => callback(null, value), () => callback(new Error("Session could not be read safely."))); }
      set(id, value, callback = () => {}) { this.run("put", id, value).then(() => callback(null), () => callback(new Error("Session could not be saved safely."))); }
      destroy(id, callback = () => {}) { this.run("destroy", id).then(() => callback(null), () => callback(new Error("Session could not be revoked safely."))); }
      touch(id, value, callback = () => {}) { callback(null); } // fixed expiry; no sliding writes
    }();
  }
  function cookieId(req, name) {
    const part = req.headers.cookie?.split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`));
    try { return /^s:([a-f0-9]{64})\.[A-Za-z0-9/+]+={0,2}$/.exec(decodeURIComponent(part?.slice(name.length + 1)))?.[1]; }
    catch { return undefined; }
  }
  async function middleware(req, res, next) {
    if (!req.path.startsWith("/api/") && req.path !== "/admin.html") return next();
    if (req.path === "/api/support/demo-order-status") return res.status(404).send("Not found.");
    const ip = req.get("x-forwarded-for");
    // The Vercel edge must overwrite this header. Ambiguous proxy chains are denied.
    if (typeof ip !== "string" || !isIP(ip)) return res.status(400).json({ error: "A trusted client address is required." });
    const admin = req.path === "/admin.html" || req.path.startsWith("/api/admin/");
    const chat = ["/api/support/chat", "/api/support/chat/session"].includes(req.path);
    const namespace = admin ? "admin" : chat ? "chat" : "guest";
    const id = cookieId(req, `quickbite_${namespace}`);
    const identity = id || `new:${hash(ip)}`;
    const limits = [limit("all:day", 10000, 86400), limit(`ip:${ip}`, 120, 60)];
    if (req.path.endsWith("/bootstrap") || req.path.endsWith("/session") || req.path === "/api/session") limits.push(limit(`bootstrap:${ip}`, 20, 900));
    if (req.path === "/api/admin/login") limits.push(limit(`login:${ip}`, 5, 900));
    if (req.method === "POST" && (req.path === "/api/orders" || req.path.startsWith("/api/checkout-attempts"))) {
      limits.push(limit(`checkout-ip:${ip}`, 60, 60), limit(`checkout:${identity}`, 10, 60));
      if (req.path === "/api/checkout-attempts") limits.push(limit("new-attempts:day", 300, 86400));
    }
    if (req.path.startsWith("/api/support/")) limits.push(limit(`support-ip:${ip}`, 40, 60), limit(`support:${identity}`, 10, 60));
    try {
      if (!await consume(limits)) { res.set("Retry-After", "60"); return res.status(429).json({ error: "The demonstration request limit was reached. Retry later; do not replace uncertain orders." }); }
      if (req.path === "/api/meals") return next(); // public catalogue needs no session/lease
      const sessionKey = id ? hash(`${namespace}:${id}`) : null;
      const state = { namespace, sessionKey, lockKey: sessionKey || hash(`new:${randomUUID()}`), owner: randomUUID(), ip };
      if ((await rpc("quickbite_runtime_lease", { p_action: "acquire", p_key: state.lockKey, p_owner: state.owner })) !== true) {
        return res.status(409).json({ error: "Another request for this session is processing. Retry the same request later." });
      }
      // express-session saves before calling this underlying end(). Await release;
      // if interrupted, the database lease expires and fences the previous owner.
      const end = res.end;
      let ended = false;
      res.end = function (...args) {
        if (ended) return this;
        ended = true;
        void rpc("quickbite_runtime_lease", { p_action: "release", p_key: state.lockKey, p_owner: state.owner })
          .catch(() => {}) // leave the lease to expire; never change a committed order result
          .then(() => end.apply(res, args));
        return this;
      };
      return requests.run(state, next);
    } catch { return res.status(503).json({ error: "Shared security checks are unavailable. Retry the same request later." }); }
  }
  const guarded = new Set(["quickbite_submit_order", "quickbite_admin_meals", "quickbite_admin_orders", "quickbite_request_support_review"]);
  async function guardedFetch(url, options = {}) {
    const prefix = `${config.supabaseUrl}/rest/v1/rpc/`;
    const name = typeof url === "string" && url.startsWith(prefix) ? url.slice(prefix.length) : "";
    if (guarded.has(name)) {
      const state = current();
      return fetchImpl(`${prefix}quickbite_hosted_rpc`, { ...options, redirect: "error", body: JSON.stringify({
        p_name: name, p_args: JSON.parse(options.body), p_lock_key: state.lockKey, p_owner: state.owner
      }) });
    }
    return fetchImpl(url, { ...options, redirect: "error" });
  }
  async function reserveAI() {
    const state = current();
    return consume([limit("ai:day", config.aiDailyLimit, 86400), limit("ai:hour", config.aiHourlyLimit, 3600),
      limit(`ai-ip:${state.ip}`, 5, 60), limit(`ai-session:${state.sessionKey || state.lockKey}`, 5, 60)]);
  }
  return { middleware, store, guardedFetch, reserveAI };
}
