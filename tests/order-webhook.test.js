import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildOrderCreatedEvent, createOrderWebhook, readWebhookConfig, webhookDiagnostic, WEBHOOK_TIMEOUT_MS } from "../order-webhook.js";
import { readConfig } from "../server-utils.js";
import { createApp } from "../server.js";

const env = { PORT: "8000", HOST: "127.0.0.1", NODE_ENV: "development", SUPABASE_URL: "https://fictional-test.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fictional", SUPABASE_SECRET_KEY: "sb_secret_fictional", SESSION_SECRET: "a".repeat(96),
  N8N_WEBHOOK_ENABLED: "true", N8N_WEBHOOK_URL: "http://localhost:5678/webhook/quickbite-order-created", N8N_WEBHOOK_SECRET: "FICTIONAL_WEBHOOK_SECRET_".repeat(2) };
const orderId = "33333333-3333-4333-8333-333333333333";
const items = () => [{ meal_id: "classic-burger", quantity: 2, expected_unit_price_fcfa: 2500 }, { meal_id: "chicken-shawarma", quantity: 1, expected_unit_price_fcfa: 2000 }];
const payload = () => ({ items: items(), delivery: { name: "Demo Customer", phone: "000000000", address: "123 Example Street, Demo City", instructions: "Fictional only" }, outcome: "success" });
const order = () => ({ id: orderId, reference: "QB-DEMO-TEST", status: "pending", total_fcfa: 7000,
  delivery: payload().delivery, confirmation_token_hash: "PRIVATE HASH", guest_session_hash: "PRIVATE SESSION HASH", items: items() });

test("webhook configuration is opt-in, validates loopback destination and keeps errors secret-free", () => {
  assert.deepEqual(readWebhookConfig({}), { enabled: false });
  assert.deepEqual(readWebhookConfig({ ...env, N8N_WEBHOOK_ENABLED: "false", N8N_WEBHOOK_URL: "invalid" }), { enabled: false });
  assert.equal(readConfig(env).webhook.url, env.N8N_WEBHOOK_URL);
  for (const length of [16, 27, 32, 256]) assert.equal(readWebhookConfig({ ...env, N8N_WEBHOOK_SECRET: "x".repeat(length) }).secret.length, length);
  for (const length of [0, 15, 257]) assert.throws(() => readWebhookConfig({ ...env, N8N_WEBHOOK_SECRET: "x".repeat(length) }));
  for (const changes of [{ N8N_WEBHOOK_ENABLED: "yes" }, { N8N_WEBHOOK_URL: "https://remote.example/webhook" },
    { N8N_WEBHOOK_URL: "file:///private" }, { N8N_WEBHOOK_URL: "http://localhost:5678/" }, { N8N_WEBHOOK_URL: "http://user:PRIVATE@localhost:5678/webhook" },
    { N8N_WEBHOOK_URL: "http://localhost:5678/webhook?secret=PRIVATE" }, { N8N_WEBHOOK_SECRET: "short" },
    { N8N_WEBHOOK_SECRET: "a".repeat(40) + "\r\nHeader: x" }]) {
    assert.throws(() => readWebhookConfig({ ...env, ...changes }), error => !error.message.includes("PRIVATE"));
  }
});

test("startup reports the invalid setting without printing private configuration values", () => {
  for (const changes of [{ N8N_WEBHOOK_SECRET: "PRIVATE" }, { SUPABASE_URL: "PRIVATE_INVALID_URL" }]) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL("../server.js", import.meta.url))], {
      env: { ...process.env, ...env, ...changes }, encoding: "utf8", timeout: 5000
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /QuickBite could not start:/);
    assert(result.stderr.includes(Object.keys(changes)[0]));
    assert(!result.stderr.includes("PRIVATE"));
    assert.equal(result.stdout, "");
  }
});

test("event explicitly projects seven fields, counts quantities and uses trusted totals/stable order identity", () => {
  const event = buildOrderCreatedEvent(order(), items());
  assert.deepEqual(event, { event: "order.created", event_id: `order.created:${orderId}`, order_reference: "QB-DEMO-TEST",
    total_fcfa: 7000, item_count: 3, status: "pending", simulated: true });
  assert.deepEqual(buildOrderCreatedEvent({ ...order(), delivery: { name: "Other private details" } }, [...items()].reverse()), event);
  assert.equal(buildOrderCreatedEvent({ ...order(), total_fcfa: 8000 }, items()).total_fcfa, 8000); // DB total, not browser quote
  const raw = JSON.stringify(event);
  for (const secret of ["Demo Customer", "000000000", "Example Street", "Fictional only", "PRIVATE", "expected_unit_price_fcfa", "delivery"]) assert(!raw.includes(secret));
  assert.throws(() => buildOrderCreatedEvent(order(), [{ quantity: 0 }]));
});

test("sender posts authenticated JSON to the fixed destination without redirects or customer fields", async () => {
  let calls = 0;
  const notify = createOrderWebhook(readWebhookConfig(env), { fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, env.N8N_WEBHOOK_URL); assert.equal(options.method, "POST"); assert.equal(options.redirect, "error");
    assert.equal(options.headers["X-QuickBite-Webhook-Secret"], env.N8N_WEBHOOK_SECRET);
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(options.body), buildOrderCreatedEvent(order(), items()));
    assert(options.signal instanceof AbortSignal);
    return { ok: true, body: { cancel: async () => {} }, json: () => assert.fail("No response JSON is needed") };
  } });
  assert.deepEqual(await notify(order(), items()), { sent: true }); assert.equal(calls, 1);
});

test("disabled sender makes no request; HTTP, network and invalid-event failures are contained", async () => {
  const disabled = createOrderWebhook(undefined, { fetchImpl: () => assert.fail("Disabled webhook called fetch") });
  assert.deepEqual(await disabled(order(), items()), { sent: false, reason: "disabled" });
  for (const fetchImpl of [async () => ({ ok: false }), async () => { throw new Error("PRIVATE URL/SECRET"); }]) {
    const result = await createOrderWebhook(readWebhookConfig(env), { fetchImpl })(order(), items());
    assert.equal(result.sent, false); assert(!JSON.stringify(result).includes("PRIVATE"));
  }
  const invalid = createOrderWebhook(readWebhookConfig(env), { fetchImpl: () => assert.fail("Invalid event sent") });
  assert.equal((await invalid({ ...order(), status: "cancelled" }, items())).sent, false);
});

test("webhook diagnostics distinguish failures without exposing arbitrary data", () => {
  assert.match(webhookDiagnostic({ sent:false, reason:"http_error", status:401 }), /authentication rejected.*401/);
  assert.match(webhookDiagnostic({ sent:false, reason:"http_error", status:403 }), /authentication rejected.*403/);
  assert.match(webhookDiagnostic({ sent:false, reason:"http_error", status:404 }), /endpoint not found/);
  assert.match(webhookDiagnostic({ sent:false, reason:"http_error", status:500 }), /HTTP 500/);
  assert.match(webhookDiagnostic({ sent:false, reason:"request_failed", failure:"timeout" }), /timed out/);
  assert.match(webhookDiagnostic({ sent:false, reason:"request_failed", failure:"connection" }), /connection failed/);
  assert.match(webhookDiagnostic({ sent:false, reason:"invalid_event" }), /invalid/);
  assert(!webhookDiagnostic({ sent:false, reason:"http_error", status:"PRIVATE SECRET", error:"PRIVATE DETAILS" }).includes("PRIVATE"));
});

test("HTTP rejection retains only a safe status code for diagnostics", async () => {
  for (const status of [401,403,404,500]) {
    const notify = createOrderWebhook(readWebhookConfig(env), { fetchImpl: async () => ({ ok:false, status,
      json: () => assert.fail("Do not read potentially sensitive n8n response bodies") }) });
    assert.deepEqual(await notify(order(),items()), { sent:false, reason:"http_error", status });
  }
});

test("sender aborts slow requests within its configured bounded timeout", async () => {
  assert.equal(WEBHOOK_TIMEOUT_MS, 3000);
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const notify = createOrderWebhook(readWebhookConfig(env), { timeoutMs: 15, fetchImpl: async (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    }) });
    assert.deepEqual(await notify(order(), items()), { sent: false, reason: "request_failed", failure: "timeout" });
  } finally { clearTimeout(keepAlive); }
});

async function fixture(t, { enabled = true, webhookFailure = false, pendingWebhook = false, resultCode, databaseRejected = false, lostDatabaseResponse = false, loggerFails = false } = {}) {
  const events = [];
  const diagnostics = [];
  let submissions = 0, releaseWebhook;
  const config = readConfig({ ...env, N8N_WEBHOOK_ENABLED: String(enabled) });
  const server = createApp(config, { webhookLogger: line => { diagnostics.push(line); if (loggerFails) throw new Error("PRIVATE LOGGER FAILURE"); }, fetchImpl: async (url, options) => {
    if (url === env.N8N_WEBHOOK_URL) {
      events.push({ options, event: JSON.parse(options.body) });
      if (pendingWebhook) return new Promise(resolve => { releaseWebhook = () => resolve({ ok: true }); });
      if (webhookFailure) throw new Error("PRIVATE WEBHOOK FAILURE");
      return { ok: true };
    }
    assert(url.endsWith("/rpc/quickbite_submit_order"));
    submissions++;
    if (lostDatabaseResponse && submissions === 1) throw new Error("Response lost after possible commit");
    if (databaseRejected) return { ok: false, json: async () => ({ code: "22023" }) };
    return { ok: true, json: async () => resultCode ? { ok: false, code: resultCode } : { ok: true,
      replayed: submissions > 1, order: order() } };
  } }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => { releaseWebhook?.(); return new Promise(resolve => server.close(resolve)); });
  function send(path, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const req = request({ hostname: "127.0.0.1", port: server.address().port, path, method: body === undefined ? "GET" : "POST",
        headers: { Host: "localhost:8000", Origin: config.origin, "Content-Type": "application/json", ...headers } }, res => {
        let raw = ""; res.on("data", part => raw += part); res.on("end", () => {
          let json; try { json = JSON.parse(raw); } catch {} resolve({ status: res.statusCode, headers: res.headers, json, raw });
        });
      });
      req.setTimeout(2000, () => req.destroy(new Error("Local HTTP test timeout"))); req.on("error", reject); req.end(data);
    });
  }
  const boot = await send("/api/session", {});
  const headers = { Cookie: boot.headers["set-cookie"][0].split(";")[0], "X-CSRF-Token": boot.json.csrfToken };
  const attempt = await send("/api/checkout-attempts", {}, headers);
  return { events, diagnostics, send, headers, body: { attemptId: attempt.json.attemptId, payload: payload() } };
}

test("new committed checkout emits once; identical replay never emits another event", async t => {
  const f = await fixture(t);
  const first = await f.send("/api/orders", f.body, f.headers);
  assert.equal(first.status, 200); assert.equal(first.json.replayed, false);
  assert.equal(f.events.length, 1); assert.equal(f.events[0].event.item_count, 3);
  assert.equal((await f.send("/api/orders", f.body, f.headers)).status, 200);
  assert.equal(f.events.length, 1);
  assert(f.diagnostics.some(line => line.includes("receiver accepted")));
  assert(f.diagnostics.some(line => line.includes("skipped replayed")));
  assert.equal((await f.send("/order-webhook.js")).status, 404);
});

test("failed or unfinished webhook cannot change checkout confirmation or completed session state", async t => {
  for (const options of [{ webhookFailure: true }, { pendingWebhook: true }]) {
    const f = await fixture(t, options);
    const result = await f.send("/api/orders", f.body, f.headers);
    assert.equal(result.status, 200); assert.equal(result.json.order.id, orderId);
    const state = await f.send("/api/checkout-state", undefined, f.headers);
    assert.equal(state.json.attempt.state, "completed"); assert.equal(f.events.length, 1);
    assert(!result.raw.includes("PRIVATE WEBHOOK FAILURE"));
  }
});

test("disabled integration, failed checkout, repricing and database rejection never emit", async t => {
  for (const options of [{ enabled: false }, { resultCode: "SIMULATED_FAILURE" }, { resultCode: "PRICE_CHANGED" }, { databaseRejected: true }]) {
    const f = await fixture(t, options);
    const result = await f.send("/api/orders", f.body, f.headers);
    assert.equal(result.status, options.enabled === false ? 200 : options.databaseRejected ? 422 : 409);
    assert.equal(f.events.length, 0);
  }
});

test("lost database response followed by successful replay does not fabricate a new notification", async t => {
  const f = await fixture(t, { lostDatabaseResponse: true });
  assert.equal((await f.send("/api/orders", f.body, f.headers)).status, 503);
  const retry = await f.send("/api/orders", f.body, f.headers);
  assert.equal(retry.status, 200); assert.equal(retry.json.replayed, true);
  assert.equal(f.events.length, 0); // explicitly documented best-effort lost-event window
});

test("diagnostic logging failure cannot change a saved order into failure", async t => {
  const f = await fixture(t, { loggerFails:true });
  const result = await f.send("/api/orders",f.body,f.headers);
  assert.equal(result.status,200); assert.equal(result.json.order.id,orderId);
  const state = await f.send("/api/checkout-state",undefined,f.headers);
  assert.equal(state.json.attempt.state,"completed");
  assert(!result.raw.includes("PRIVATE LOGGER"));
});
