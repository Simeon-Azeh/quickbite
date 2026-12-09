import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { readFile } from "node:fs/promises";
import { createApp } from "../server.js";
import { ADMIN_MS } from "../admin-auth.js";
import { normalizeMeal } from "../admin-meals.js";
import { validateStatusChange } from "../admin-orders.js";

const config = { origin: "http://localhost:8000", supabaseUrl: "https://fictional-test.supabase.co",
  publishableKey: "sb_publishable_fictional", secretKey: "sb_secret_fictional", sessionSecret: "a".repeat(96) };
const id = "11111111-1111-4111-8111-111111111111";
const credentials = { email: "admin@example.test", password: "FICTIONAL-TEST-ONLY" };
const mealInput = () => ({ name: " Fictional Burger ", description: "A fictional meal for testing.", category: "Burgers",
  image_reference: "assets/images/classic-burger.jpg", price_fcfa: 2500, is_available: true });
const cookie = result => result.headers["set-cookie"]?.[0].split(";")[0];
const orderId = "33333333-3333-4333-8333-333333333333";
const savedOrder = () => ({ id: orderId, reference: "QB-DEMO-ORDER-TEST", status: "pending", created_at: "2026-12-07T10:00:00Z",
  updated_at: "2026-12-07T10:00:00.123456+00:00", subtotal_fcfa: 5000, delivery_fee_fcfa: 0, total_fcfa: 5000,
  payment_method: "simulated", payment_status: "simulated_success", delivery: { name: "Demo Customer", phone: "000000000", address: "123 Example Street, Demo City", instructions: "Demo only" },
  items: [{ meal_id: null, name: "Historical Burger", unit_price_fcfa: 2500, quantity: 2, line_total_fcfa: 5000 }], confirmation_token_hash: "PRIVATE HASH" });

async function fixture(t) {
  const state = { role: true, identity: id, valid: true, unavailable: false, logoutFails: false,
    elapsed: 0, lifetime: 3600, calls: [], meals: [], orders: [] };
  const initial = Date.now();
  const fetchImpl = async (url, options) => {
    state.calls.push({ url, options });
    if (state.unavailable) throw new Error("PRIVATE UPSTREAM SECRET");
    const reply = (value, status = 200) => ({ ok: status < 400, status, json: async () => value });
    if (url.includes("/auth/v1/token?grant_type=password")) {
      if (state.tokenWait) await state.tokenWait;
      assert.equal(options.headers.apikey, config.publishableKey);
      assert.deepEqual(JSON.parse(options.body), credentials);
      return state.valid ? reply({ access_token: "PRIVATE_ACCESS_TOKEN", refresh_token: "PRIVATE_REFRESH_TOKEN", expires_in: state.lifetime })
        : reply({ message: "PRIVATE account enumeration detail" }, 400);
    }
    if (url.endsWith("/auth/v1/user")) {
      assert.equal(options.headers.Authorization, "Bearer PRIVATE_ACCESS_TOKEN");
      if (state.authRevoked) return reply({}, 401);
      return reply({ id: state.identity });
    }
    if (url.endsWith("/rpc/quickbite_is_admin")) {
      assert.equal(options.headers.apikey, config.secretKey);
      assert.equal(JSON.parse(options.body).p_user_id, state.identity);
      return reply(state.role, state.roleUnavailable ? 503 : 200);
    }
    if (url.endsWith("/rpc/quickbite_admin_support_reviews")) {
      assert.equal(options.headers.apikey, config.secretKey);
      assert.deepEqual(JSON.parse(options.body), { p_admin_user_id: id });
      return reply(state.reviews ?? []);
    }
    if (url.endsWith("/rpc/quickbite_admin_dashboard")) {
      assert.equal(options.headers.apikey, config.secretKey);
      assert.deepEqual(JSON.parse(options.body), { p_admin_user_id: id });
      return reply(state.dashboard ?? { metrics: { non_cancelled_order_count: "0", simulated_order_value_fcfa: "0" }, recent_orders: [] }, state.dashboardFails ? 503 : 200);
    }
    if (url.endsWith("/rpc/quickbite_admin_meals")) {
      assert.equal(options.headers.apikey, config.secretKey);
      const args = JSON.parse(options.body);
      assert.equal(args.p_admin_user_id, id);
      if (state.mealFails) return reply({ detail: "PRIVATE SQL" }, 503);
      if (args.p_action === "list") return reply({ ok: true, meals: state.meals });
      if (state.mealConflict) return reply({ ok: false, code: "CONFLICT" });
      const old = state.meals.find(meal => meal.id === args.p_meal_id);
      if (args.p_action !== "create" && !old) return reply({ ok: false, code: "NOT_FOUND" });
      if (args.p_action === "delete") {
        state.meals = state.meals.filter(meal => meal.id !== args.p_meal_id);
        return reply({ ok: true, deleted_id: args.p_meal_id });
      }
      const meal = { ...args.p_meal, id: args.p_meal_id, updated_at: "2026-12-07T10:00:00.123456+00:00" };
      state.meals = [...state.meals.filter(item => item.id !== meal.id), meal];
      return reply({ ok: true, meal });
    }
    if (url.endsWith("/rpc/quickbite_admin_orders")) {
      assert.equal(options.headers.apikey, config.secretKey);
      const args = JSON.parse(options.body);
      assert.equal(args.p_admin_user_id, id);
      if (state.orderFails) return reply({ detail: "PRIVATE SQL" }, 503);
      if (args.p_action === "list") return reply({ ok: true, orders: state.orders.slice((args.p_page - 1) * 50, args.p_page * 50), has_more: state.orders.length > args.p_page * 50 });
      const order = state.orders.find(item => item.id === args.p_order_id);
      if (!order) return reply({ ok: false, code: "NOT_FOUND" });
      if (args.p_action === "status") {
        if (state.orderConflict || args.p_expected_status !== order.status || args.p_expected_updated_at !== order.updated_at) return reply({ ok: false, code: "CONFLICT" });
        order.status = args.p_next_status; order.updated_at = "2026-12-07T11:00:00.123456+00:00";
      }
      return reply({ ok: true, order });
    }
    if (url.endsWith("/auth/v1/logout?scope=local")) return reply({}, state.logoutFails ? 503 : 200);
    assert.fail(`Unexpected upstream ${url}`);
  };
  const server = createApp(config, { fetchImpl, adminNow: () => initial + state.elapsed }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function send(path, { method = "GET", body, cookies, csrf, origin = config.origin } = {}) {
    const encoded = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = request({ hostname: "127.0.0.1", port: server.address().port, path, method,
        headers: { Host: "localhost:8000", ...(method !== "GET" ? { Origin: origin, "Content-Type": "application/json" } : {}),
          ...(encoded === undefined ? {} : { "Content-Length": Buffer.byteLength(encoded) }),
          ...(cookies ? { Cookie: cookies } : {}), ...(csrf ? { "X-CSRF-Token": csrf } : {}) } }, res => {
        let text = "";
        res.on("data", chunk => text += chunk);
        res.on("end", () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, text, json }); });
      });
      req.on("error", reject);
      req.setTimeout(5000, () => req.destroy(new Error("Local test timed out")));
      req.end(encoded);
    });
  }
  async function bootstrap() {
    const result = await send("/api/admin/bootstrap", { method: "POST", body: {} });
    assert.equal(result.status, 200);
    return { method: "POST", cookies: cookie(result), csrf: result.json.csrfToken };
  }
  async function login() {
    const before = await bootstrap();
    const result = await send("/api/admin/login", { ...before, body: credentials });
    assert.equal(result.status, 200);
    return { before, result, cookies: cookie(result) };
  }
  return { state, send, bootstrap, login };
}

test("meal normalization rejects invalid fields, prices, availability and unsafe image references", () => {
  assert.equal(normalizeMeal(mealInput()).name, "Fictional Burger");
  for (const [key, value] of [["price_fcfa", 0], ["price_fcfa", -1], ["price_fcfa", 1.2], ["price_fcfa", "2500"],
    ["price_fcfa", 1000001], ["price_fcfa", null], ["is_available", "true"], ["name", " "], ["name", "x".repeat(121)],
    ["description", "x".repeat(1001)], ["category", "x".repeat(81)], ["image_reference", "https://example.com/photo.jpg"],
    ["image_reference", "assets/images/../secret.jpg"], ["image_reference", "assets/images/nonexistent.jpg"]]) {
    assert.throws(() => normalizeMeal({ ...mealInput(), [key]: value }));
  }
  assert.throws(() => normalizeMeal({ ...mealInput(), id: "overwrite-id" }));
});

test("order status validation permits exactly the five approved transitions", () => {
  const statuses = ["pending","preparing","out_for_delivery","delivered","cancelled"];
  const allowed = new Set(["pending/preparing","pending/cancelled","preparing/out_for_delivery","preparing/cancelled","out_for_delivery/delivered"]);
  for (const from of statuses) for (const to of statuses) {
    const body = { expected_status: from, expected_updated_at: savedOrder().updated_at, next_status: to };
    if (allowed.has(`${from}/${to}`)) assert.doesNotThrow(() => validateStatusChange(body));
    else assert.throws(() => validateStatusChange(body));
  }
  const valid = { expected_status: "pending", expected_updated_at: savedOrder().updated_at, next_status: "preparing" };
  for (const body of [{ ...valid, total_fcfa: 1 }, { ...valid, delivery_fee_fcfa: 999 }, { ...valid, quantity: 1 },
    { ...valid, expected_updated_at: "yesterday" }, { ...valid, next_status: "refunded" }]) assert.throws(() => validateStatusChange(body));
});

test("admin order list omits private data; protected details project historical snapshots and delivery", async t => {
  const { send, login, state } = await fixture(t);
  state.orders = [savedOrder()];
  const user = await login();
  const list = await send("/api/admin/orders", { cookies: user.cookies });
  assert.equal(list.status, 200); assert.equal(list.headers["cache-control"], "no-store");
  assert.equal(list.json.orders[0].reference, savedOrder().reference);
  assert(!list.text.includes("Demo Customer")); assert(!list.text.includes("PRIVATE"));
  const details = await send(`/api/admin/orders/${orderId}`, { cookies: user.cookies });
  assert.equal(details.status, 200); assert.equal(details.headers["cache-control"], "no-store");
  assert.equal(details.json.order.delivery.name, "Demo Customer");
  assert.equal(details.json.order.items[0].unit_price_fcfa, 2500);
  assert(!details.text.includes("PRIVATE")); assert(!details.text.includes("meal_id"));
});

test("admin status changes preserve financial/delivery snapshots and reject forged totals, conflicts and invalid moves", async t => {
  const { send, login, state } = await fixture(t);
  state.orders = [savedOrder()];
  const original = structuredClone(state.orders[0]);
  const user = await login(), session = await send("/api/admin/session", { cookies: user.cookies });
  const options = { method: "PATCH", cookies: user.cookies, csrf: session.json.csrfToken };
  const body = { expected_status: "pending", expected_updated_at: original.updated_at, next_status: "preparing" };
  const endpoint = `/api/admin/orders/${orderId}/status`;
  for (const extra of [{ total_fcfa: 1 }, { items: [] }, { delivery: {} }]) assert.equal((await send(endpoint, { ...options, body: { ...body, ...extra } })).status, 400);
  assert.equal((await send(endpoint, { ...options, body: { ...body, next_status: "delivered" } })).status, 400);
  const saved = await send(endpoint, { ...options, body });
  assert.equal(saved.status, 200); assert.equal(saved.json.order.status, "preparing");
  for (const key of ["items","subtotal_fcfa","delivery_fee_fcfa","total_fcfa","delivery","payment_method","payment_status"]) assert.deepEqual(state.orders[0][key], original[key]);
  assert.equal((await send(endpoint, { ...options, body })).status, 409);
  assert.equal((await send(endpoint, { ...options, body: { expected_status: "preparing", expected_updated_at: saved.json.order.updated_at, next_status: "cancelled" } })).status, 200);
  assert.equal((await send(endpoint, { ...options, body: { expected_status: "cancelled", expected_updated_at: state.orders[0].updated_at, next_status: "pending" } })).status, 400);
});

test("all order endpoints deny guest/non-admin/signed-out access; sign-out invalidates pages, meals and orders", async t => {
  const { send, login, state } = await fixture(t);
  const paths = ["/api/admin/orders", `/api/admin/orders/${orderId}`];
  for (const path of paths) assert.equal((await send(path)).status, 401);
  const guest = await send("/api/session", { method: "POST", body: {} });
  for (const path of paths) assert.equal((await send(path, { cookies: cookie(guest) })).status, 401);
  const user = await login(), session = await send("/api/admin/session", { cookies: user.cookies });
  const change = { expected_status: "pending", expected_updated_at: savedOrder().updated_at, next_status: "preparing" };
  assert.equal((await send(`/api/admin/orders/${orderId}/status`, { method: "PATCH", cookies: user.cookies, body: change })).status, 403);
  state.role = false;
  assert.equal((await send(`/api/admin/orders/${orderId}/status`, { method: "PATCH", cookies: user.cookies, csrf: session.json.csrfToken, body: change })).status, 401);
  state.role = true;
  const other = await login(), otherSession = await send("/api/admin/session", { cookies: other.cookies });
  assert.equal((await send("/api/admin/logout", { method: "POST", cookies: other.cookies, csrf: otherSession.json.csrfToken, body: {} })).status, 200);
  for (const path of [...paths, "/api/admin/meals"]) assert.equal((await send(path, { cookies: other.cookies })).status, 401);
  assert.equal((await send("/admin.html", { cookies: other.cookies })).status, 303);
  assert(!state.calls.some(call => call.url.endsWith("/quickbite_admin_orders")));
});

test("order APIs handle empty/paged lists, missing orders and sanitized outages", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  const empty = await send("/api/admin/orders", { cookies: user.cookies });
  assert.equal(empty.status, 200); assert.deepEqual(empty.json.orders, []);
  for (const page of ["0","-1","1.5","1000000","1&page=2"]) assert.equal((await send(`/api/admin/orders?page=${page}`, { cookies: user.cookies })).status, 400);
  state.orders = Array.from({ length: 51 }, () => savedOrder());
  const first = await send("/api/admin/orders?page=1", { cookies: user.cookies });
  assert.equal(first.json.orders.length, 50); assert.equal(first.json.has_more, true);
  const second = await send("/api/admin/orders?page=2", { cookies: user.cookies });
  assert.equal(second.json.orders.length, 1); assert.equal(second.json.has_more, false);
  state.orders = [];
  assert.equal((await send(`/api/admin/orders/${orderId}`, { cookies: user.cookies })).status, 404);
  state.orderFails = true;
  const failure = await send("/api/admin/orders", { cookies: user.cookies });
  assert.equal(failure.status, 503); assert(!failure.text.includes("PRIVATE"));
  assert.equal((await send("/admin-orders.js")).status, 404);
});

test("admin meal CRUD retains identifiers, includes unavailable records and checks confirmation", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  const session = await send("/api/admin/session", { cookies: user.cookies });
  const options = { cookies: user.cookies, csrf: session.json.csrfToken };
  const created = await send("/api/admin/meals", { ...options, method: "POST", body: mealInput() });
  assert.equal(created.status, 201);
  const meal = created.json.meal;
  assert.match(meal.id, /^meal-[a-f0-9-]{36}$/);
  assert.equal(meal.name, "Fictional Burger");
  const changed = { ...normalizeMeal(mealInput()), name: "Edited Burger", is_available: false };
  const edited = await send(`/api/admin/meals/${meal.id}`, { ...options, method: "PATCH", body: { meal: changed, expected_updated_at: meal.updated_at } });
  assert.equal(edited.status, 200); assert.equal(edited.json.meal.id, meal.id);
  const all = await send("/api/admin/meals", { cookies: user.cookies });
  assert.equal(all.status, 200); assert.equal(all.json.meals[0].is_available, false);
  assert.equal((await send(`/api/admin/meals/${meal.id}`, { ...options, method: "DELETE", body: { expected_updated_at: meal.updated_at, confirm: false } })).status, 400);
  const removed = await send(`/api/admin/meals/${meal.id}`, { ...options, method: "DELETE", body: { expected_updated_at: meal.updated_at, confirm: true } });
  assert.equal(removed.status, 200); assert.equal(removed.json.deleted_id, meal.id); assert.equal(state.meals.length, 0);
});

test("admin meal reads/writes deny guests/non-admins and reject missing CSRF or wrong origin", async t => {
  const { send, login, state } = await fixture(t);
  assert.equal((await send("/api/admin/meals")).status, 401);
  assert.equal((await send("/api/admin/meals", { method: "POST", body: mealInput() })).status, 401);
  const user = await login();
  assert.equal((await send("/api/admin/meals", { method: "POST", cookies: user.cookies, body: mealInput() })).status, 403);
  for (const method of ["PATCH", "DELETE"]) {
    assert.equal((await send("/api/admin/meals/classic-burger", { method, cookies: user.cookies, body: {} })).status, 403);
  }
  const session = await send("/api/admin/session", { cookies: user.cookies });
  assert.equal((await send("/api/admin/meals", { method: "POST", cookies: user.cookies, csrf: session.json.csrfToken, body: mealInput(), origin: "https://evil.example" })).status, 403);
  state.role = false;
  assert.equal((await send("/api/admin/meals", { cookies: user.cookies })).status, 401);
  assert(!state.calls.some(call => call.url.endsWith("/quickbite_admin_meals")));
});

test("meal API handles stale edits, removed records, invalid bodies and sanitized failures", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  const session = await send("/api/admin/session", { cookies: user.cookies });
  const options = { cookies: user.cookies, csrf: session.json.csrfToken };
  const version = "2026-12-07T10:00:00.123456+00:00";
  assert.equal((await send("/api/admin/meals/classic-burger", { ...options, method: "PATCH", body: { meal: mealInput(), expected_updated_at: version } })).status, 404);
  state.mealConflict = true;
  assert.equal((await send("/api/admin/meals/classic-burger", { ...options, method: "PATCH", body: { meal: mealInput(), expected_updated_at: version } })).status, 409);
  const before = state.calls.filter(call => call.url.endsWith("/quickbite_admin_meals")).length;
  assert.equal((await send("/api/admin/meals", { ...options, method: "POST", body: { ...mealInput(), price_fcfa: "2500" } })).status, 400);
  assert.equal((await send("/api/admin/meals/classic-burger", { ...options, method: "PATCH", body: { meal: { ...mealInput(), id: "other" }, expected_updated_at: version } })).status, 400);
  assert.equal(state.calls.filter(call => call.url.endsWith("/quickbite_admin_meals")).length, before);
  state.mealFails = true;
  const failed = await send("/api/admin/meals", { cookies: user.cookies });
  assert.equal(failed.status, 503); assert(!failed.text.includes("PRIVATE"));
});

test("admin page/API reject signed-out access; private server files stay blocked", async t => {
  const { send, state } = await fixture(t);
  const page = await send("/admin.html");
  assert.equal(page.status, 303); assert.match(page.headers.location, /^\/admin-login.html/);
  assert.equal((await send("/api/admin/session")).status, 401);
  assert.equal((await send("/api/admin/future-private-route")).status, 401);
  assert.equal((await send("/admin-login.html")).status, 200);
  for (const path of ["/admin-auth.js", "/supabase/06_admin_auth.sql", "/.env", "/package.json"]) assert.equal((await send(path)).status, 404);
  assert.equal(state.calls.length, 0);
});

test("login validates fields, CSRF and origin before talking to Auth", async t => {
  const { send, bootstrap, state } = await fixture(t);
  assert.equal((await send("/api/admin/bootstrap", { method: "POST", body: {}, origin: "https://evil.example" })).status, 403);
  const pre = await bootstrap();
  assert.equal((await send("/api/admin/login", { method: "POST", cookies: pre.cookies, body: credentials })).status, 403);
  for (const body of [{ email: "bad", password: "x" }, { ...credentials, role: "admin" }, { ...credentials, password: "" }]) {
    assert.equal((await send("/api/admin/login", { ...pre, body })).status, 400);
  }
  assert.equal(state.calls.length, 0);
});

test("login rotates cookie/CSRF, verifies identity and role, and never returns tokens", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  assert.notEqual(user.cookies, user.before.cookies);
  assert.match(user.result.headers["set-cookie"][0], /HttpOnly/);
  assert.match(user.result.headers["set-cookie"][0], /SameSite=Strict/);
  assert.equal(user.result.headers["cache-control"], "no-store");
  assert(!user.result.text.includes("PRIVATE"));
  assert.equal((await send("/api/admin/session", { cookies: user.before.cookies })).status, 401);
  const session = await send("/api/admin/session", { cookies: user.cookies });
  assert.equal(session.status, 200); assert.notEqual(session.json.csrfToken, user.before.csrf);
  assert(!session.text.includes("PRIVATE"));
  assert.equal((await send("/admin.html", { cookies: user.cookies })).status, 200);
  assert.equal(state.calls.filter(call => call.url.endsWith("/auth/v1/user")).length, 3);
  assert.equal((await send("/api/admin/future-private-route", { method: "POST", cookies: user.cookies, body: {} })).status, 403);
});

test("wrong credentials and non-admin users get the same generic rejection", async t => {
  const { send, bootstrap, state } = await fixture(t);
  let pre = await bootstrap();
  state.valid = false;
  const invalid = await send("/api/admin/login", { ...pre, body: credentials });
  assert.equal(invalid.status, 401); assert(!invalid.text.includes("PRIVATE"));
  state.valid = true; state.role = false;
  pre = await bootstrap();
  const ordinary = await send("/api/admin/login", { ...pre, body: credentials });
  assert.equal(ordinary.status, 401); assert.deepEqual(ordinary.json, invalid.json);
  assert(state.calls.some(call => call.url.includes("logout?scope=local")));
  assert.equal((await send("/api/admin/session", { cookies: pre.cookies })).status, 401);
});

test("role removal, identity mismatch and Auth outages fail closed", async t => {
  const { send, login, state } = await fixture(t);
  const a = await login();
  state.role = false;
  assert.equal((await send("/api/admin/session", { cookies: a.cookies })).status, 401);
  state.role = true;
  assert.equal((await send("/api/admin/session", { cookies: a.cookies })).status, 401);
  const b = await login();
  state.identity = "22222222-2222-4222-8222-222222222222";
  assert.equal((await send("/api/admin/session", { cookies: b.cookies })).status, 401);
  state.identity = id;
  const c = await login();
  state.unavailable = true;
  const outage = await send("/admin.html", { cookies: c.cookies });
  assert.equal(outage.status, 503); assert(!outage.text.includes("PRIVATE"));
});

test("admin sessions expire at one hour or earlier Auth expiry without sliding", async t => {
  const { send, login, state } = await fixture(t);
  state.lifetime = 7200;
  const a = await login();
  state.elapsed = ADMIN_MS - 1000;
  assert.equal((await send("/api/admin/session", { cookies: a.cookies })).status, 200);
  state.elapsed = ADMIN_MS + 1;
  assert.equal((await send("/api/admin/session", { cookies: a.cookies })).status, 401);
  state.elapsed = 0; state.lifetime = 60;
  const b = await login();
  state.elapsed = 60001;
  assert.equal((await send("/api/admin/session", { cookies: b.cookies })).status, 401);
});

test("login rate limit survives new cookies and resets after 15 minutes", async t => {
  const { send, bootstrap, state } = await fixture(t);
  state.valid = false;
  for (let n = 0; n < 5; n++) {
    const pre = await bootstrap();
    assert.equal((await send("/api/admin/login", { ...pre, body: credentials })).status, 401);
  }
  let pre = await bootstrap();
  const limited = await send("/api/admin/login", { ...pre, body: credentials });
  assert.equal(limited.status, 429); assert.equal(limited.headers["retry-after"], "900");
  state.elapsed = 900001;
  pre = await bootstrap();
  assert.equal((await send("/api/admin/login", { ...pre, body: credentials })).status, 401);
});

test("sign-out removes access even on upstream failure and preserves the guest session", async t => {
  const { send, login, state } = await fixture(t);
  const guest = await send("/api/session", { method: "POST", body: {} });
  const guestCookie = cookie(guest);
  const a = await login();
  const both = `${guestCookie}; ${a.cookies}`;
  const session = await send("/api/admin/session", { cookies: both });
  assert.equal((await send("/api/admin/logout", { method: "POST", cookies: both, body: {} })).status, 403);
  state.logoutFails = true;
  const out = await send("/api/admin/logout", { method: "POST", cookies: both, csrf: session.json.csrfToken, body: {} });
  assert.equal(out.status, 200); assert.match(out.json.message, /could not be confirmed/);
  assert.match(out.headers["set-cookie"][0], /^quickbite_admin=;/);
  assert.equal((await send("/api/admin/session", { cookies: a.cookies })).status, 401);
  const recovered = await send("/api/checkout-state", { cookies: guestCookie });
  assert.equal(recovered.status, 200); assert.equal(recovered.json.csrfToken, guest.json.csrfToken);
});

test("SQL keeps role lookup backend-only and does not create promotion policies", async () => {
  const sql = await readFile(new URL("../supabase/06_admin_auth.sql", import.meta.url), "utf8");
  assert.match(sql, /SET search_path = pg_catalog/);
  assert.match(sql, /FROM public\.profiles/);
  assert.match(sql, /GRANT EXECUTE.*TO service_role, quickbite_backend/);
  assert(!/CREATE POLICY|GRANT .* ON TABLE|INSERT INTO public\.profiles/i.test(sql));
});

test("successful sign-out revokes only this Auth session and invalidates its cookie", async t => {
  const { send, login, state } = await fixture(t);
  const a = await login();
  const session = await send("/api/admin/session", { cookies: a.cookies });
  const out = await send("/api/admin/logout", { method: "POST", cookies: a.cookies, csrf: session.json.csrfToken, body: {} });
  assert.equal(out.json.message, "You have signed out.");
  assert(state.calls.some(call => call.url.endsWith("/logout?scope=local")));
  assert.equal((await send("/admin.html", { cookies: a.cookies })).status, 303);
});

test("revoked Auth identity and role-service failure cannot authorize access", async t => {
  const { send, login, state } = await fixture(t);
  const a = await login();
  state.authRevoked = true;
  assert.equal((await send("/api/admin/session", { cookies: a.cookies })).status, 401);
  state.authRevoked = false;
  const b = await login();
  state.roleUnavailable = true;
  assert.equal((await send("/api/admin/session", { cookies: b.cookies })).status, 503);
});

test("overlapping login requests cannot create two authenticated sessions", async t => {
  const { send, bootstrap, state } = await fixture(t);
  const pre = await bootstrap();
  let release;
  state.tokenWait = new Promise(resolve => { release = resolve; });
  const first = send("/api/admin/login", { ...pre, body: credentials });
  // Wait until the first request has acquired its session lock and reached Auth.
  while (!state.calls.some(call => call.url.includes("/token?"))) await new Promise(resolve => setImmediate(resolve));
  const second = await send("/api/admin/login", { ...pre, body: credentials });
  release();
  assert.equal(second.status, 409);
  assert.equal((await first).status, 200);
  assert.equal(state.calls.filter(call => call.url.includes("/token?")).length, 1);
});

test("dashboard uses the verified admin UUID and projects only approved fields", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  state.dashboard = { metrics: { non_cancelled_order_count: "2", simulated_order_value_fcfa: "9000", secret: "PRIVATE" },
    recent_orders: [{ reference: "QB-DEMO-TEST", status: "pending", created_at: "2026-12-07T10:00:00Z", total_fcfa: 5000,
      recipient_phone: "PRIVATE PHONE", delivery_address: "PRIVATE ADDRESS", confirmation_token_hash: "PRIVATE HASH" }], private: "PRIVATE" };
  const before = state.calls.length;
  const data = await send("/api/admin/dashboard?adminId=forged", { cookies: user.cookies });
  assert.equal(data.status, 200); assert.equal(data.headers["cache-control"], "no-store");
  assert.equal(data.json.metrics.simulated_order_value_fcfa, "9000");
  assert.deepEqual(Object.keys(data.json.recent_orders[0]).sort(), ["created_at", "reference", "status", "total_fcfa"]);
  assert(!data.text.includes("PRIVATE"));
  assert.equal(state.calls.length - before, 3); // Auth, role check, read-only dashboard RPC
  assert.equal((await send("/api/admin/dashboard", { cookies: user.cookies })).status, 200);
  assert.equal(state.calls.length - before, 6); // authorization repeats on every refresh
});

test("dashboard denies signed-out, guest, expired and revoked-role requests before querying orders", async t => {
  const { send, login, state } = await fixture(t);
  assert.equal((await send("/api/admin/dashboard")).status, 401);
  const guest = await send("/api/session", { method: "POST", body: {} });
  assert.equal((await send("/api/admin/dashboard", { cookies: cookie(guest) })).status, 401);
  const user = await login();
  state.role = false;
  assert.equal((await send("/api/admin/dashboard", { cookies: user.cookies })).status, 401);
  state.role = true;
  const other = await login();
  state.elapsed = ADMIN_MS + 1;
  assert.equal((await send("/api/admin/dashboard", { cookies: other.cookies })).status, 401);
  assert(!state.calls.some(call => call.url.endsWith("/quickbite_admin_dashboard")));
});

test("dashboard treats zero orders as success and preserves large aggregate integers", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  const empty = await send("/api/admin/dashboard", { cookies: user.cookies });
  assert.equal(empty.status, 200); assert.deepEqual(empty.json.recent_orders, []);
  assert.equal(empty.json.metrics.non_cancelled_order_count, "0");
  state.dashboard = { metrics: { non_cancelled_order_count: "9999999999999999", simulated_order_value_fcfa: "19800000000000000000" }, recent_orders: [] };
  const large = await send("/api/admin/dashboard", { cookies: user.cookies });
  assert.equal(large.status, 200); assert.equal(large.json.metrics.simulated_order_value_fcfa, "19800000000000000000");
});

test("dashboard failures/malformed data produce sanitized errors, never empty-success results", async t => {
  const { send, login, state } = await fixture(t);
  const user = await login();
  state.dashboardFails = true;
  assert.equal((await send("/api/admin/dashboard", { cookies: user.cookies })).status, 503);
  state.dashboardFails = false;
  for (const invalid of [{}, { metrics: { non_cancelled_order_count: "-1", simulated_order_value_fcfa: "0" }, recent_orders: [] },
    { metrics: { non_cancelled_order_count: "1", simulated_order_value_fcfa: "5000" }, recent_orders: [{ reference: "PRIVATE", status: "forged" }] }]) {
    state.dashboard = invalid;
    const response = await send("/api/admin/dashboard", { cookies: user.cookies });
    assert.equal(response.status, 503); assert(!response.text.includes("PRIVATE")); assert(!response.json.metrics);
  }
});

test("support review queue requires current admin identity/role and projects minimal validated fields", async t => {
  const f = await fixture(t);
  assert.equal((await f.send("/api/admin/support-reviews")).status, 401);
  const admin = await f.login();
  f.state.reviews = [{ reference: "QB-DEMO", category: "late_order", created_at: "2026-12-09T10:00:00Z", delivery: "PRIVATE" }];
  const result = await f.send("/api/admin/support-reviews", { cookies: admin.cookies });
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { reviews: [{ reference: "QB-DEMO", category: "late_order", created_at: "2026-12-09T10:00:00Z" }] });
  assert.equal(result.headers["cache-control"], "no-store");
  f.state.reviews[0].category = "injected";
  assert.equal((await f.send("/api/admin/support-reviews", { cookies: admin.cookies })).status, 503);
  f.state.role = false;
  assert.equal((await f.send("/api/admin/support-reviews", { cookies: admin.cookies })).status, 401);
});
