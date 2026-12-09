import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import vm from "node:vm";
import { readConfig, normalizeCheckout, fingerprint, equalToken, SESSION_MS } from "../server-utils.js";

const testEnv = { PORT: "8000", HOST: "127.0.0.1", NODE_ENV: "development",
  SUPABASE_URL: "https://fictional-test.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fictional",
  SUPABASE_SECRET_KEY: "sb_secret_fictional", SESSION_SECRET: "a".repeat(96) };
const payload = () => ({ items: [{ meal_id: "classic-burger", quantity: 2, expected_unit_price_fcfa: 2500 }],
  delivery: { name: " Demo Customer ", phone: "+237 (000) 000-001", address: "123 Example Street, Demo City", instructions: "Demo only" }, outcome: "success" });

test("configuration is loopback-only, secret-safe and bounded", () => {
  const c = readConfig(testEnv);
  assert.equal(c.origin, "http://localhost:8000");
  for (const overrides of [{ HOST: "0.0.0.0" }, { NODE_ENV: "production" }, { PORT: "0" },
    { SUPABASE_URL: "http://example.com" }, { SUPABASE_URL: "https://x.supabase.co/private" },
    { SESSION_SECRET: "short" }, { SUPABASE_SECRET_KEY: "" }]) assert.throws(() => readConfig({ ...testEnv, ...overrides }));
  assert.equal(SESSION_MS, 86400000);
});

test("canonical payload is independent of item/object order and phone formatting", () => {
  const a = payload(); a.items.push({ meal_id: "chicken-shawarma", quantity: 1, expected_unit_price_fcfa: 2000 });
  const b = { outcome: a.outcome, delivery: { ...a.delivery, name: "Demo Customer", phone: "+237000000001" }, items: [...a.items].reverse() };
  assert.equal(fingerprint(normalizeCheckout(a)), fingerprint(normalizeCheckout(b)));
  b.items = b.items.map(item => ({ ...item, quantity: 3 }));
  assert.notEqual(fingerprint(normalizeCheckout(a)), fingerprint(normalizeCheckout(b)));
  assert.equal(a.delivery.name, " Demo Customer ");
});

test("raw quantities, duplicate IDs, quote bounds and unexpected totals are rejected", () => {
  for (const q of [0, 100, 1.5, "2", null]) {
    const p = payload(); p.items[0].quantity = q; assert.throws(() => normalizeCheckout(p));
  }
  const duplicate = payload(); duplicate.items.push({ ...duplicate.items[0] }); assert.throws(() => normalizeCheckout(duplicate));
  const forged = payload(); forged.total_fcfa = 1; assert.throws(() => normalizeCheckout(forged));
  const high = payload(); high.items[0].expected_unit_price_fcfa = 1000001; assert.throws(() => normalizeCheckout(high));
});

test("delivery limits mirror browser rules including UTF-16 and letter rejection", () => {
  for (const [field, values] of Object.entries({ name: ["x", "x".repeat(81)], phone: ["letters1234567", "123456", "1".repeat(16)],
    address: ["short", "x".repeat(251)], instructions: ["x".repeat(301)] })) {
    for (const value of values) { const p = payload(); p.delivery[field] = value; assert.throws(() => normalizeCheckout(p)); }
  }
  const p = payload(); p.delivery.name = "😀".repeat(40); assert.doesNotThrow(() => normalizeCheckout(p));
  p.delivery.name += "x"; assert.throws(() => normalizeCheckout(p));
  assert(equalToken("abc", "abc")); assert(!equalToken("ab", "abc")); assert(!equalToken(undefined, "abc"));
});

test("catalogue adapter uses same-origin API and never falls back to JSON", async () => {
  const source = await readFile(new URL("../catalogue.js", import.meta.url), "utf8");
  const meals = JSON.parse(await readFile(new URL("../data/meals.json", import.meta.url), "utf8"));
  let calls = 0;
  const c = vm.createContext({ window: {}, AbortSignal, QuickBiteCart: { validateCatalogue: data => assert(Array.isArray(data)) },
    fetch: async path => { calls++; assert.equal(path, "/api/meals"); return { ok: true, json: async () => meals }; } });
  vm.runInContext(source, c);
  assert.equal((await c.window.QuickBiteCatalogue.loadMeals()).length, 4);
  c.fetch = async path => { calls++; assert.equal(path, "/api/meals"); return { ok: false }; };
  await assert.rejects(c.window.QuickBiteCatalogue.loadMeals()); assert.equal(calls, 2);
});

test("menu/cart/checkout reuse catalogue adapter and preserve filtering, totals and local demo orders", async () => {
  const meals = JSON.parse(await readFile(new URL("../data/meals.json", import.meta.url), "utf8"));
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.value = ""; this.events = {}; this.textContent = ""; this.hidden = false; }
    append(...items) { for (const item of items) this.children.push(...(item.tag === "fragment" ? item.children : [item])); }
    replaceChildren(...items) { this.children = []; this.append(...items); }
    addEventListener(type, fn) { this.events[type] = fn; }
    setAttribute() {}
    focus() {}
  }
  async function page(script) {
    const elements = {};
    let raw = JSON.stringify([{ meal_id: "classic-burger", quantity: 2 }]);
    let apiCalls = 0;
    const context = vm.createContext({
      document: { activeElement: null, getElementById: id => elements[id] ||= new Element(id),
        querySelectorAll: () => [], createElement: tag => new Element(tag), createDocumentFragment: () => new Element("fragment") },
      localStorage: { getItem: () => raw, setItem: (key, value) => { raw = value; }, removeItem: () => { raw = null; } },
      fetch: async path => { assert.equal(path, "/api/meals"); apiCalls++; return { ok: true, json: async () => meals }; },
      AbortSignal, crypto: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
      setTimeout: resolve => setImmediate(resolve), console
    });
    context.window = context; context.addEventListener = () => {}; context.location = { replace: () => assert.fail("Unexpected redirect") };
    if (script === "checkout.js") context.document.getElementById("checkout-mode").value = "mock";
    for (const file of ["cart.js", "catalogue.js", ...(script === "checkout.js" ? ["order-api.js", "mock-order.js"] : []), script]) {
      vm.runInContext(await readFile(new URL(`../${file}`, import.meta.url), "utf8"), context);
    }
    await new Promise(resolve => setImmediate(resolve));
    return { context, elements, get raw() { return raw; }, get apiCalls() { return apiCalls; } };
  }
  const menu = await page("menu.js");
  assert.equal(menu.elements["meal-list"].children.length, 4);
  menu.elements["meal-search"].value = " CHICKEN "; menu.elements["meal-search"].events.input();
  assert.equal(menu.elements["meal-list"].children.length, 2);
  menu.elements["meal-category"].value = "Wraps"; menu.elements["meal-category"].events.change();
  assert.equal(menu.elements["meal-list"].children.length, 1);
  menu.elements["clear-filters"].events.click(); assert.equal(menu.elements["meal-list"].children.length, 4);
  const cart = await page("cart-page.js"); assert.equal(cart.elements["cart-total"].textContent, "5000 FCFA");
  assert.equal(cart.elements["proceed-checkout"].hidden, false);
  const checkout = await page("checkout.js");
  for (const id of ["recipient-name", "recipient-phone", "delivery-address", "delivery-instructions"]) {
    checkout.context.document.getElementById(id);
  }
  checkout.elements["recipient-name"].value = "Demo Customer";
  checkout.elements["recipient-phone"].value = "000000000";
  checkout.elements["delivery-address"].value = "123 Fictional Street, Demo City";
  checkout.elements["demo-outcome"] = new Element("select"); checkout.elements["demo-outcome"].value = "success";
  await checkout.elements["delivery-form"].events.submit({ preventDefault() {} });
  assert.equal(checkout.apiCalls, 2); // only catalogue reads, no persistent order POST
  assert.equal(checkout.elements["demo-confirmation"].hidden, false);
  assert.equal(checkout.raw, null);
});

// These tests become active after the user explicitly runs npm install. They use
// real Express/express-session locally but a fake upstream: no Supabase traffic.
let createApp;
try { ({ createApp } = await import("../server.js")); }
catch (error) {
  if (error.code !== "ERR_MODULE_NOT_FOUND" || !/package 'express(?:-session)?'/.test(error.message)) throw error;
}
const requiresDependencies = { skip: !createApp && "Install requested Express dependencies manually to run HTTP integration checks." };

async function fixture(t, upstream) {
  const server = createApp(readConfig(testEnv), { fetchImpl: upstream }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (path, { method = "GET", body, cookie, csrf, origin = "http://localhost:8000", headers = {} } = {}) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = httpRequest({ hostname: "127.0.0.1", port: server.address().port, path, method,
        headers: { Host: "localhost:8000", ...(method === "POST" ? { Origin: origin, "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { "X-CSRF-Token": csrf } : {}), ...headers } }, res => {
        let text = ""; res.on("data", part => { text += part; });
        res.on("end", () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, json, text }); });
      });
      req.on("error", reject); req.setTimeout(5000, () => req.destroy(new Error("Test timeout")));
      req.end(data);
    });
  };
}

test("HTTP allowlist, publishable catalogue and sanitized upstream failure", requiresDependencies, async t => {
  const send = await fixture(t, async (url, options) => {
    assert(url.includes("/rest/v1/meals?select=")); assert.equal(options.headers.apikey, testEnv.SUPABASE_PUBLISHABLE_KEY);
    return { ok: false, status: 500, json: async () => ({ details: "PRIVATE DATABASE DETAIL" }) };
  });
  assert.equal((await send("/")).status, 200);
  for (const path of ["/.env", "/server.js", "/package.json", "/.git/config", "/supabase/03_checkout.sql", "/data/meals.json", "/docs/PRD.md", "/assets/../server.js"]) {
    assert.equal((await send(path)).status, 404, path);
  }
  const result = await send("/api/meals"); assert.equal(result.status, 503); assert(!result.text.includes("PRIVATE"));
});

test("HTTP session cookie, CSRF, fixed expiry and protected confirmation", requiresDependencies, async t => {
  const send = await fixture(t, () => { throw new Error("Unexpected upstream request"); });
  assert.equal((await send("/api/session", { method: "POST", body: {}, origin: "https://evil.example" })).status, 403);
  const first = await send("/api/session", { method: "POST", body: {} });
  assert.equal(first.status, 200);
  const setCookie = first.headers["set-cookie"][0]; assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /SameSite=Strict/i);
  const cookie = setCookie.split(";")[0];
  const again = await send("/api/session", { method: "POST", body: {}, cookie }); assert.equal(again.json.expiresAt, first.json.expiresAt);
  assert.equal((await send("/api/checkout-attempts", { method: "POST", body: {}, cookie })).status, 403);
  const attempt = await send("/api/checkout-attempts", { method: "POST", body: {}, cookie, csrf: first.json.csrfToken }); assert.equal(attempt.status, 201);
  assert.equal((await send("/api/orders/11111111-1111-4111-8111-111111111111", { cookie })).status, 404);
  assert.equal((await send("/api/session", { method: "POST", body: {}, cookie: "quickbite_guest=stale" })).status, 401);
});

test("HTTP lost response locks new attempts; same-ID retry recovers and prevents conflicts", requiresDependencies, async t => {
  let calls = 0, originalHash, confirmationHash;
  const orderId = "11111111-1111-4111-8111-111111111111";
  const send = await fixture(t, async (url, options) => {
    assert.equal(options.headers.apikey, testEnv.SUPABASE_SECRET_KEY);
    const args = JSON.parse(options.body); calls++;
    originalHash ??= args.p_guest_session_hash; confirmationHash ??= args.p_confirmation_token_hash;
    assert.equal(args.p_guest_session_hash, originalHash); assert.equal(args.p_confirmation_token_hash, confirmationHash);
    if (calls === 1) throw new Error("Lost response after possible commit");
    return { ok: true, json: async () => ({ ok: true, replayed: true, order: { id: orderId, total_fcfa: 5000 } }) };
  });
  const bootstrap = await send("/api/session", { method: "POST", body: {} });
  const options = { method: "POST", cookie: bootstrap.headers["set-cookie"][0].split(";")[0], csrf: bootstrap.json.csrfToken };
  const attempt = await send("/api/checkout-attempts", { ...options, body: {} });
  const spare = await send("/api/checkout-attempts", { ...options, body: {} });
  const body = { attemptId: attempt.json.attemptId, payload: payload() };
  assert.equal((await send("/api/orders", { ...options, body })).status, 503);
  assert.equal((await send("/api/orders", { ...options, body: { ...body, attemptId: spare.json.attemptId } })).status, 409);
  assert.equal((await send("/api/checkout-attempts", { ...options, body: {} })).status, 409);
  const result = await send("/api/orders", { ...options, body }); assert.equal(result.status, 200); assert.equal(result.json.order.id, orderId);
  body.payload.delivery.name = "Different Demo";
  assert.equal((await send("/api/orders", { ...options, body })).status, 409); assert.equal(calls, 2);
});

test("HTTP protected attempt recovery is read-only, session-isolated, expiring, and acknowledgment is metadata-only", requiresDependencies, async t => {
  const id = "11111111-1111-4111-8111-111111111111";
  const saved = { id, reference: "QB-DEMO-TEST", status: "pending", payment: "Simulated success",
    items: [{ meal_id: "classic-burger", name: "Classic Burger", unit_price_fcfa: 2500, quantity: 2, line_total_fcfa: 5000 }],
    subtotal_fcfa: 5000, delivery_fee_fcfa: 0, total_fcfa: 5000,
    delivery: { name: "Demo Customer", phone: "000000000", address: "123 Example Street, Demo City", instructions: "" } };
  let submissions = 0, recoveries = 0, sessionHash, confirmationHash, expired = false;
  const send = await fixture(t, async (url, options) => {
    const args = JSON.parse(options.body);
    if (url.endsWith("/quickbite_submit_order")) {
      submissions++; sessionHash = args.p_guest_session_hash; confirmationHash = args.p_confirmation_token_hash;
      throw new Error("Lost response after commit");
    }
    assert.equal(args.p_guest_session_hash, sessionHash);
    assert.equal(args.p_confirmation_token_hash, confirmationHash);
    if (url.endsWith("/quickbite_recover_attempt")) recoveries++;
    return { ok: true, json: async () => expired ? null : saved };
  });
  async function guest() {
    const response = await send("/api/session", { method: "POST", body: {} });
    return { method: "POST", cookie: response.headers["set-cookie"][0].split(";")[0], csrf: response.json.csrfToken };
  }
  const a = await guest(), b = await guest();
  const attempt = await send("/api/checkout-attempts", { ...a, body: {} });
  assert.equal((await send("/api/orders", { ...a, body: { attemptId: attempt.json.attemptId, payload: payload() } })).status, 503);
  const pending = await send("/api/checkout-state", { cookie: a.cookie });
  assert.equal(pending.json.attempt.state, "uncertain");
  assert(!pending.text.includes("000000000")); assert(!pending.text.includes("guest_session_hash")); assert(!pending.text.includes('"secret"'));
  const path = `/api/checkout-attempts/${attempt.json.attemptId}/recover`;
  assert.equal((await send(path, { ...b, body: {} })).status, 404);
  assert.equal((await send(`/api/orders/${id}`, { cookie: b.cookie })).status, 404);
  assert.equal(recoveries, 0);
  assert.equal((await send(path, { method: "POST", cookie: a.cookie, body: {} })).status, 403);
  const recovered = await send(path, { ...a, body: {} });
  assert.equal(recovered.status, 200); assert.deepEqual(recovered.json.order, saved);
  assert.equal(recovered.headers["cache-control"], "no-store");
  assert.equal(submissions, 1); assert.equal(recoveries, 1);
  let state = await send("/api/checkout-state", { cookie: a.cookie }); assert.equal(state.json.attempt.acknowledged, false);
  assert.equal((await send(`/api/orders/${id}/acknowledge`, { ...a, body: {} })).status, 200);
  state = await send("/api/checkout-state", { cookie: a.cookie }); assert.equal(state.json.attempt.acknowledged, true);
  const own = await send(`/api/orders/${id}`, { cookie: a.cookie }); assert.equal(own.status, 200);
  assert.equal(own.headers["cache-control"], "no-store");
  expired = true;
  assert.equal((await send(`/api/orders/${id}`, { cookie: a.cookie })).status, 404);
  assert.equal(submissions, 1);
});
