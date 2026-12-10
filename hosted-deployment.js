// Hosted configuration is separate from the loopback development configuration.
import { isIP } from "node:net";
import { readConfig } from "./server-utils.js";
import { createApp } from "./server.js";

function webhook(env, flag, urlName, secretName) {
  if (!env[flag] || env[flag] === "false") return { enabled: false };
  try {
    if (env[flag] !== "true") throw new Error();
    const url = new URL(env[urlName]);
    const secret = env[secretName];
    if (url.protocol !== "https:" || !url.hostname.endsWith(".app.n8n.cloud") || url.port ||
        url.username || url.password || url.search || url.hash || !/^\/webhook\/[A-Za-z0-9/_-]+$/.test(url.pathname) ||
        typeof secret !== "string" || !/^[\x21-\x7e]{32,256}$/.test(secret) ||
        [env.SESSION_SECRET, env.SESSION_ENCRYPTION_KEY, env.SUPABASE_SECRET_KEY, env.SUPPORT_AGENT_SECRET,
          env[secretName === "N8N_WEBHOOK_SECRET" ? "N8N_SUPPORT_CHAT_SECRET" : "N8N_WEBHOOK_SECRET"]].includes(secret)) throw new Error();
    return { enabled: true, url: url.href, secret };
  } catch { return { enabled: false, configurationError: true }; } // disable only this integration
}

export function readHostedConfig(env) {
  if (env.VERCEL !== "1" || env.NODE_ENV !== "production") throw new Error("Use the Vercel production Node runtime.");
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { throw new Error("Configure one fixed HTTPS APP_ORIGIN."); }
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.port || origin.pathname !== "/" ||
      origin.search || origin.hash || isIP(origin.hostname) || origin.hostname.endsWith(".localhost") ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(origin.hostname)) throw new Error("Configure one fixed HTTPS APP_ORIGIN.");
  const base = readConfig({ ...env, VERCEL: undefined, HOST: "127.0.0.1", NODE_ENV: "development",
    N8N_WEBHOOK_ENABLED: "false", SUPPORT_CHAT_ENABLED: "false", SUPPORT_AGENT_ENABLED: "false" });
  if (!/^[0-9a-f]{64}$/i.test(env.SESSION_ENCRYPTION_KEY || "") || env.SESSION_ENCRYPTION_KEY === env.SESSION_SECRET) {
    throw new Error("Configure a separate 32-byte hex SESSION_ENCRYPTION_KEY.");
  }
  function budget(name, fallback, max) {
    const value = Number(env[name] || fallback);
    if (!Number.isInteger(value) || value < 1 || value > max) throw new Error("AI request budgets must be positive bounded integers.");
    return value;
  }
  return { ...base, hosted: true, origin: origin.origin, sessionEncryptionKey: env.SESSION_ENCRYPTION_KEY,
    aiDailyLimit: budget("AI_DAILY_REQUEST_LIMIT", 50, 500), aiHourlyLimit: budget("AI_HOURLY_REQUEST_LIMIT", 10, 100),
    webhook: webhook(env, "N8N_WEBHOOK_ENABLED", "N8N_WEBHOOK_URL", "N8N_WEBHOOK_SECRET"),
    supportChat: webhook(env, "SUPPORT_CHAT_ENABLED", "N8N_SUPPORT_CHAT_URL", "N8N_SUPPORT_CHAT_SECRET"),
    supportAgent: { enabled: false } };
}

export function createHostedHandler(env, options = {}) {
  try { return createApp(readHostedConfig(env), options); }
  catch {
    return (req, res) => {
      res.statusCode = 503;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
      res.end("QuickBite configuration is unavailable. Demo only: no real payments or deliveries.");
    };
  }
}
