import { createHash, timingSafeEqual } from "node:crypto";
import { readChatConfig } from "./support-chat.js";
import { readWebhookConfig } from "./order-webhook.js";
import { readSupportConfig } from "./support-agent.js";

export const SESSION_MS = 24 * 60 * 60 * 1000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MEAL_FIELDS = "id,name,description,category,image_reference,price_fcfa,is_available";

export function readConfig(env) {
  if (env.VERCEL === "1") throw new Error("This configuration is local-only. Use the hosted entry point.");
  const port = Number(env.PORT || 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid port.");
  if ((env.HOST || "127.0.0.1") !== "127.0.0.1" || (env.NODE_ENV || "development") !== "development") {
    throw new Error("This temporary session store supports loopback development only. Production needs HTTPS and a durable session store.");
  }
  let url;
  try { url = new URL(env.SUPABASE_URL || "https://invalid.local"); }
  catch { throw new Error("Set SUPABASE_URL to your HTTPS Supabase project origin."); }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") || url.username || url.password ||
      url.port || url.pathname !== "/" || url.search || url.hash) throw new Error("Set SUPABASE_URL to your HTTPS Supabase project origin.");
  if (!env.SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_") || !env.SUPABASE_SECRET_KEY?.startsWith("sb_secret_")) {
    throw new Error("Configure the project's publishable and server-only secret API keys privately in .env.");
  }
  if (!/^[0-9a-f]{64,}$/i.test(env.SESSION_SECRET || "")) throw new Error("SESSION_SECRET must be at least 32 random bytes encoded as hex.");
  return { port, host: "127.0.0.1", origin: `http://localhost:${port}`, supabaseUrl: url.origin,
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY, secretKey: env.SUPABASE_SECRET_KEY, sessionSecret: env.SESSION_SECRET,
    webhook: readWebhookConfig(env), supportAgent: readSupportConfig(env), supportChat: readChatConfig(env) };
}

export function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function normalizeCheckout(value) {
  if (!exactKeys(value, ["items", "delivery", "outcome"]) ||
      !["success", "failure"].includes(value.outcome) || !Array.isArray(value.items) ||
      value.items.length < 1 || value.items.length > 20 ||
      !exactKeys(value.delivery, ["name", "phone", "address", "instructions"])) throw new Error("Invalid checkout structure.");
  const d = value.delivery;
  if (![d.name, d.phone, d.address, d.instructions].every(v => typeof v === "string")) throw new Error("Delivery details must be text.");
  const name = d.name.trim(), phone = d.phone.trim(), address = d.address.trim();
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2 || name.length > 80 || phone.length > 64 || !/^\+?[0-9\s().-]+$/.test(phone) ||
      digits.length < 7 || digits.length > 15 || address.length < 10 || address.length > 250 || d.instructions.length > 300) {
    throw new Error("Invalid fictional delivery details.");
  }
  const seen = new Set();
  const items = value.items.map(item => {
    if (!exactKeys(item, ["meal_id", "quantity", "expected_unit_price_fcfa"]) ||
        typeof item.meal_id !== "string" || !/^[a-z0-9-]{1,64}$/.test(item.meal_id) || seen.has(item.meal_id) ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99 ||
        !Number.isInteger(item.expected_unit_price_fcfa) || item.expected_unit_price_fcfa < 1 || item.expected_unit_price_fcfa > 1000000) {
      throw new Error("Invalid cart identifiers, quantities, or quote.");
    }
    seen.add(item.meal_id);
    return { meal_id: item.meal_id, quantity: item.quantity, expected_unit_price_fcfa: item.expected_unit_price_fcfa };
  }).sort((a, b) => a.meal_id < b.meal_id ? -1 : a.meal_id > b.meal_id ? 1 : 0);
  return { items, delivery: { name, phone: phone.replace(/[\s().-]/g, ""), address, instructions: d.instructions.trim() }, outcome: value.outcome };
}

export function fingerprint(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function equalToken(actual, expected) {
  if (typeof actual !== "string" || typeof expected !== "string") return false;
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
