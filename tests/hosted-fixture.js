// In-memory model of the SQL contract for HTTP regression tests, NOT production storage.
import assert from "node:assert/strict";
import { request, createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createHostedHandler } from "../hosted-deployment.js";

export const hostedEnv = { VERCEL: "1", NODE_ENV: "production", APP_ORIGIN: "https://demo.example.com",
  SUPABASE_URL: "https://fictional.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fictional",
  SUPABASE_SECRET_KEY: "sb_secret_fictional", SESSION_SECRET: "a".repeat(96), SESSION_ENCRYPTION_KEY: "b".repeat(64) };
export const userId = "11111111-1111-4111-8111-111111111111";
export const checkoutPayload = () => ({ items: [{ meal_id: "classic-burger", quantity: 2, expected_unit_price_fcfa: 2500 }],
  delivery: { name: "Demo Customer", phone: "000000000", address: "123 Fictional Street", instructions: "Demo only" }, outcome: "success" });
export const cookie = response => response.headers["set-cookie"]?.[0].split(";")[0];
const meals = JSON.parse(await readFile(new URL("../data/meals.json", import.meta.url), "utf8"));
const reply = value => ({ ok: true, status: 200, json: async () => value });

export function database() {
  const state = { sessions: new Map(), leases: new Map(), quotas: new Map(), orders: new Map(), tokens: new Set(), calls: [],
    now: Date.now(), adminRole: true, failSecurity: false, failQuota: false, failWebhook: false, loseOrderResponse: false, webhookCalls: [], chatCalls: [] };
  function lease(args) {
    const value = state.leases.get(args.p_lock_key);
    if (!value || value.owner !== args.p_owner || value.until <= state.now) throw new Error("PRIVATE LEASE ERROR");
  }
  async function fetchImpl(url, options = {}) {
    const args = options.body && JSON.parse(options.body);
    state.calls.push({ url, options, args });
    if (url.startsWith("https://workspace.app.n8n.cloud/webhook/orders")) {
      state.webhookCalls.push(args);
      if (state.waitWebhook) await state.waitWebhook;
      if (state.failWebhook) throw new Error("PRIVATE WEBHOOK ERROR");
      return new Response("", { status: 200 });
    }
    if (url.startsWith("https://workspace.app.n8n.cloud/webhook/menu")) {
      state.chatCalls.push(args);
      return Response.json({ output: "See the current QuickBite menu for meals and prices." });
    }
    if (url.includes("/rest/v1/meals?")) return reply(meals);
    const name = url.split("/").at(-1);
    if (name.startsWith("quickbite_runtime_") && state.failSecurity) throw new Error("PRIVATE DATABASE ERROR");
    if (name === "quickbite_runtime_quota") {
      if (state.failAIQuota && args.p_limits[0].count === 1) throw new Error("PRIVATE AI QUOTA ERROR");
      if (state.failQuota) return reply(false);
      for (const item of args.p_limits) {
        const old = state.quotas.get(item.key);
        const count = old?.until > state.now ? old.count + 1 : 1;
        state.quotas.set(item.key, { count, until: old?.until > state.now ? old.until : (Math.floor(state.now / (item.seconds * 1000)) + 1) * item.seconds * 1000 });
        if (count > item.count) return reply(false);
      }
      return reply(true);
    }
    if (name === "quickbite_runtime_lease") {
      const old = state.leases.get(args.p_key);
      if (args.p_action === "release") {
        if (old?.owner === args.p_owner) state.leases.delete(args.p_key);
        return reply(true);
      }
      if (old?.until > state.now) return reply(false);
      state.leases.set(args.p_key, { owner: args.p_owner, until: state.now + 120000 });
      return reply(true);
    }
    if (name === "quickbite_runtime_session") {
      if (args.p_action === "get" && state.waitSessionGet) {
        const waiting = state.waitSessionGet; state.waitSessionGet = null; state.sessionWaiting = true; await waiting;
      }
      lease(args);
      const key = `${args.p_namespace}:${args.p_key}`;
      const old = state.sessions.get(key);
      if (args.p_action === "get") return reply(old && !old.revoked && old.until > state.now ? old.data : null);
      if (args.p_action === "destroy") { if (old) old.revoked = true; return reply(true); }
      if (old?.revoked || (old && old.until <= state.now)) throw new Error("PRIVATE REVOKED SESSION");
      state.sessions.set(key, { data: args.p_data, until: Date.parse(args.p_expires_at), revoked: false });
      return reply(true);
    }
    if (name === "quickbite_hosted_rpc") {
      lease(args);
      if (args.p_name === "quickbite_submit_order") {
        if (state.waitOrder) await state.waitOrder;
        const body = args.p_args;
        const existing = state.orders.get(body.p_attempt_id);
        if (existing) {
          assert.equal(existing.guest, body.p_guest_session_hash);
          assert.equal(existing.secret, body.p_confirmation_token_hash);
          assert.deepEqual(existing.payload, body.p_payload);
          return reply({ ok: true, replayed: true, order: existing.order });
        }
        const order = { id: randomUUID(), reference: "QB-DEMO-TEST", status: "pending", payment: "Simulated success — no money charged",
          subtotal_fcfa: 5000, delivery_fee_fcfa: 0, total_fcfa: 5000, delivery: body.p_payload.delivery,
          items: [{ meal_id: "classic-burger", name: "Classic Burger", quantity: 2, unit_price_fcfa: 2500, line_total_fcfa: 5000 }] };
        state.orders.set(body.p_attempt_id, { order, guest: body.p_guest_session_hash, secret: body.p_confirmation_token_hash, payload: body.p_payload });
        if (state.loseOrderResponse) { state.loseOrderResponse = false; throw new Error("PRIVATE LOST RESPONSE AFTER COMMIT"); }
        return reply({ ok: true, replayed: false, order });
      }
      if (args.p_name === "quickbite_admin_meals") return reply({ ok: true, meals: [] });
      if (args.p_name === "quickbite_admin_orders") return reply({ ok: true, orders: [], has_more: false });
      if (args.p_name === "quickbite_request_support_review") return reply({ saved: true });
      throw new Error("Unexpected guarded operation");
    }
    if (name === "quickbite_recover_attempt" || name === "quickbite_get_confirmation") {
      const entry = name === "quickbite_recover_attempt" ? state.orders.get(args.p_attempt_id) : [...state.orders.values()].find(value => value.order.id === args.p_order_id);
      return reply(entry?.guest === args.p_guest_session_hash && entry?.secret === args.p_confirmation_token_hash ? entry.order : null);
    }
    if (url.includes("/auth/v1/token?grant_type=password")) {
      if (args.password !== "FICTIONAL-TEST-ONLY") return { ok: false, status: 401 };
      const access_token = randomUUID(); state.tokens.add(access_token);
      return reply({ access_token, expires_in: 3600 });
    }
    if (url.endsWith("/auth/v1/user")) return state.tokens.has(options.headers.Authorization?.slice(7)) ? reply({ id: userId }) : { ok: false, status: 401 };
    if (url.includes("/auth/v1/logout")) { state.tokens.delete(options.headers.Authorization?.slice(7)); return reply({}); }
    if (name === "quickbite_is_admin") return reply(state.adminRole);
    if (name === "quickbite_admin_dashboard") return reply({ metrics: { non_cancelled_order_count: "0", simulated_order_value_fcfa: "0" }, recent_orders: [] });
    throw new Error(`Unexpected mocked upstream route: ${name}`);
  }
  return { state, fetchImpl };
}

export async function hostedServer(t, db = database(), overrides = {}) {
  const app = createHostedHandler({ ...hostedEnv, ...overrides }, { fetchImpl: db.fetchImpl });
  const server = createServer(app).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const send = (path, { method = "GET", headers = {}, body, cookie: savedCookie, csrf } = {}) => new Promise((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port: server.address().port, path, method,
      headers: { Host: "demo.example.com", "X-Forwarded-Proto": "https", "X-Forwarded-For": "192.0.2.1",
        ...(body === undefined ? {} : { Origin: hostedEnv.APP_ORIGIN, "Content-Type": "application/json" }),
        ...(savedCookie ? { Cookie: savedCookie } : {}), ...(csrf ? { "X-CSRF-Token": csrf } : {}), ...headers } }, res => {
      let text = ""; res.on("data", part => { text += part; });
      res.on("end", () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on("error", reject); req.setTimeout(5000, () => req.destroy(new Error("Test timeout")));
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { send, ...db };
}

export async function guest(send) {
  const result = await send("/api/session", { method: "POST", body: {} });
  assert.equal(result.status, 200, result.text);
  return { cookie: cookie(result), csrf: result.json.csrfToken };
}

export async function admin(send) {
  const boot = await send("/api/admin/bootstrap", { method: "POST", body: {} });
  assert.equal(boot.status, 200, boot.text);
  const result = await send("/api/admin/login", { method: "POST", cookie: cookie(boot), csrf: boot.json.csrfToken,
    body: { email: "staff@example.test", password: "FICTIONAL-TEST-ONLY" } });
  assert.equal(result.status, 200, result.text);
  const settings = { cookie: cookie(result) };
  const current = await send("/api/admin/session", settings);
  assert.equal(current.status, 200, current.text);
  return { ...settings, csrf: current.json.csrfToken };
}
