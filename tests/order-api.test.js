import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const meals = JSON.parse(await readFile(new URL("../data/meals.json", import.meta.url), "utf8"));
const source = await readFile(new URL("../order-api.js", import.meta.url), "utf8");
const ATTEMPT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NEXT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID = "11111111-1111-4111-8111-111111111111";
const entries = [{ meal_id: "classic-burger", quantity: 2 }];
const delivery = { name: "Demo Customer", phone: "000000000", address: "123 Fictional Street, Demo City", instructions: "Demo only" };
function order(price = 2500) {
  return { id: ID, reference: "QB-DEMO-FICTIONAL", status: "pending", payment: "Simulated success - no money charged",
    items: [{ meal_id: "classic-burger", name: "Classic Burger", unit_price_fcfa: price, quantity: 2, line_total_fcfa: price * 2 }],
    subtotal_fcfa: price * 2, delivery_fee_fcfa: 0, total_fcfa: price * 2, delivery: { ...delivery } };
}
const reply = (status, data) => ({ status, ok: status >= 200 && status < 300, json: async () => data });
const state = attempt => reply(200, { csrfToken: "csrf-test", expiresAt: Date.now() + 86400000, attempt });
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.value = ""; this.textContent = ""; this.events = {}; this.attrs = {}; this.hidden = false; this.disabled = false; }
  append(...items) { for (const item of items) this.children.push(...(item.tag === "fragment" ? item.children : [item])); }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  addEventListener(key, fn) { this.events[key] = fn; }
  setAttribute(key, value) { this.attrs[key] = value; }
  focus() { this.focused = true; }
}

async function adapter(handler) {
  const calls = [], elements = {};
  const context = vm.createContext({ window: {}, AbortSignal, document: { querySelectorAll: () => [] },
    localStorage: { getItem: () => null }, fetch: async (url, options) => {
      calls.push({ url, options, body: options.body ? JSON.parse(options.body) : undefined });
      return handler(url, options, calls.at(-1).body);
    } });
  // Real calculation functions; navigation/storage code is not used by the adapter.
  context.window = context; context.addEventListener = () => {};
  vm.runInContext(await readFile(new URL("../cart.js", import.meta.url), "utf8"), context);
  vm.runInContext(source, context);
  return { api: context.QuickBiteOrders.createSession(), calls, elements };
}
const submit = api => api.submit({ entries, catalogue: meals, delivery, outcome: "success" });

test("persistent adapter sends only necessary fields, validates saved result, and never duplicates success", async () => {
  const s = await adapter((url, options, body) => {
    if (url === "/api/checkout-state") return state(null);
    if (url === "/api/checkout-attempts") return reply(201, { attemptId: ATTEMPT });
    if (url === "/api/orders") {
      assert.deepEqual(Object.keys(body).sort(), ["attemptId", "payload"]);
      assert.deepEqual(Object.keys(body.payload).sort(), ["delivery", "items", "outcome"]);
      assert.deepEqual(Object.keys(body.payload.items[0]).sort(), ["expected_unit_price_fcfa", "meal_id", "quantity"]);
      assert.equal(options.headers["X-CSRF-Token"], "csrf-test");
      return reply(200, { ok: true, order: order() });
    }
    return reply(200, { ok: true });
  });
  assert((await submit(s.api)).ok);
  assert.equal((await submit(s.api)).ok, false);
  assert.equal(s.calls.filter(c => c.url === "/api/orders").length, 1);
  assert(await s.api.acknowledge());
  assert(s.calls.every(c => !c.url.includes("csrf") && !c.url.includes("000000000")));
});

test("lost submission response keeps identical attempt and payload; busy and replacement submissions are blocked", async () => {
  let orderCalls = 0;
  const s = await adapter(url => {
    if (url === "/api/checkout-state") return state(null);
    if (url === "/api/checkout-attempts") return reply(201, { attemptId: ATTEMPT });
    if (url === "/api/orders" && ++orderCalls === 1) throw new Error("Response lost after commit");
    return reply(200, { ok: true, replayed: true, order: order() });
  });
  const first = await submit(s.api); assert.equal(first.code, "OUTCOME_UNCERTAIN");
  assert(s.api.getState().canRetry);
  assert.equal((await submit(s.api)).code, "OUTCOME_UNCERTAIN");
  assert((await s.api.retryUncertain()).ok);
  const posted = s.calls.filter(c => c.url === "/api/orders");
  assert.equal(posted.length, 2); assert.equal(posted[0].options.body, posted[1].options.body);
  assert.equal(s.calls.filter(c => c.url === "/api/checkout-attempts").length, 1);
});

test("overlapping persistent submissions do not issue a second request", async () => {
  let finish;
  const s = await adapter(url => {
    if (url === "/api/checkout-state") return state(null);
    if (url === "/api/checkout-attempts") return reply(201, { attemptId: ATTEMPT });
    return new Promise(resolve => { finish = resolve; });
  });
  const pending = submit(s.api); await tick();
  assert.equal((await submit(s.api)).ok, false);
  assert.equal(s.calls.filter(c => c.url === "/api/orders").length, 1);
  finish(reply(200, { ok: true, order: order() })); assert((await pending).ok);
});

test("refresh recovery uses protected attempt lookup only, with no new order request or restored delivery payload", async () => {
  const s = await adapter((url, options, body) => {
    if (url === "/api/checkout-state") return state({ id: ATTEMPT, state: "uncertain", orderId: null });
    assert.equal(url, `/api/checkout-attempts/${ATTEMPT}/recover`);
    assert.deepEqual(body, {}); return reply(200, { ok: true, order: order() });
  });
  await s.api.initialize(); assert(s.api.getState().uncertain); assert(!s.api.getState().canRetry);
  assert((await s.api.recover()).ok);
  assert.equal(s.calls.filter(c => c.url === "/api/orders").length, 0);
  assert.equal(s.calls.filter(c => c.url === "/api/checkout-attempts").length, 0);
});

test("unacknowledged success requires recovery; order UUID alone is sent only with same-origin credentials", async () => {
  const s = await adapter((url, options) => {
    if (url === "/api/checkout-state") return state({ id: ATTEMPT, state: "completed", orderId: ID, acknowledged: false });
    assert.equal(url, `/api/orders/${ID}`); assert.equal(options.credentials, "same-origin"); return reply(200, order());
  });
  await s.api.initialize(); assert(s.api.getState().uncertain);
  assert.equal((await submit(s.api)).ok, false); assert((await s.api.recover()).ok);
});

test("changed-price rejection does not auto-retry; the next explicit reviewed submission uses a new attempt", async () => {
  let attempts = 0, orders = 0;
  const s = await adapter(url => {
    if (url === "/api/checkout-state") return state(null);
    if (url === "/api/checkout-attempts") return reply(201, { attemptId: ++attempts === 1 ? ATTEMPT : NEXT });
    if (++orders === 1) return reply(409, { ok: false, code: "PRICE_CHANGED", items: order(3000).items,
      subtotal_fcfa: 6000, delivery_fee_fcfa: 0, total_fcfa: 6000 });
    return reply(200, { ok: true, order: order(3000) });
  });
  const result = await submit(s.api); assert.equal(result.code, "PRICE_CHANGED"); assert.equal(orders, 1); assert.equal(attempts, 1);
  const updated = meals.map(m => ({ ...m, price_fcfa: m.id === "classic-burger" ? 3000 : m.price_fcfa }));
  assert((await s.api.submit({ entries, catalogue: updated, delivery, outcome: "success" })).ok);
  const posted = s.calls.filter(c => c.url === "/api/orders"); assert.notEqual(posted[0].body.attemptId, posted[1].body.attemptId);
});

test("unconfirmed, expired, and malformed responses never create a successful receipt or mock fallback", async () => {
  for (const response of [reply(202, { code: "NO_CONFIRMED_RESULT" }), reply(401, { error: "Expired" }), reply(200, { order: { id: ID } })]) {
    const s = await adapter(url => url === "/api/checkout-state" ? state({ id: ATTEMPT, state: "uncertain", orderId: null }) : response);
    await s.api.initialize(); assert.equal((await s.api.recover()).ok, false); assert(!s.api.getState().completed);
    assert(s.calls.every(c => c.url !== "/api/orders"));
  }
});

test("new uncertain checkout never recovers an earlier acknowledged order", async () => {
  const s = await adapter(url => {
    if (url === "/api/checkout-state") return state({ id: NEXT, state: "completed", orderId: ID, acknowledged: true });
    if (url === "/api/checkout-attempts") return reply(201, { attemptId: ATTEMPT });
    if (url === "/api/orders") throw new Error("lost new response");
    assert.equal(url, `/api/checkout-attempts/${ATTEMPT}/recover`);
    return reply(202, { code: "NO_CONFIRMED_RESULT" });
  });
  await submit(s.api); assert.equal(s.api.getState().orderId, null);
  assert.equal((await s.api.recover()).ok, false);
});

async function checkoutPage(handler, { clearFail = false, empty = false, catalogue = () => meals } = {}) {
  const elements = {}, events = {}, calls = [], redirects = [];
  let raw = empty ? null : JSON.stringify(entries);
  const badge = new Element("a");
  const context = vm.createContext({ document: { activeElement: null,
    getElementById: id => elements[id] ||= new Element(id), querySelectorAll: () => [badge],
    createElement: tag => new Element(tag), createDocumentFragment: () => new Element("fragment") },
    localStorage: { getItem: () => raw, setItem: () => assert.fail("Unexpected delivery/cart write"),
      removeItem: () => { if (clearFail) throw new Error("Storage blocked"); raw = null; } },
    fetch: async (url, options = {}) => {
      calls.push({ url, body: options.body && JSON.parse(options.body) });
      return url === "/api/meals" ? reply(200, catalogue()) : handler(url, options, calls.at(-1).body);
    }, AbortSignal, console, crypto: { randomUUID: () => ID }, setTimeout: fn => setImmediate(fn) });
  context.window = context; context.addEventListener = (name, fn) => { (events[name] ||= []).push(fn); };
  context.location = { replace: path => redirects.push(path) };
  context.document.getElementById("checkout-mode").value = "persistent";
  for (const [id, value] of Object.entries({ "recipient-name": delivery.name, "recipient-phone": delivery.phone,
    "delivery-address": delivery.address, "delivery-instructions": delivery.instructions, "demo-outcome": "success" })) {
    context.document.getElementById(id).value = value;
  }
  for (const file of ["cart.js", "catalogue.js", "order-api.js", "mock-order.js", "checkout.js"]) {
    vm.runInContext(await readFile(new URL(`../${file}`, import.meta.url), "utf8"), context);
  }
  await tick();
  return { context, elements, events, calls, redirects, badge, get raw() { return raw; },
    submit: () => elements["delivery-form"].events.submit({ preventDefault() {} }) };
}
const happyBackend = (url) => {
  if (url === "/api/checkout-state") return state(null);
  if (url === "/api/checkout-attempts") return reply(201, { attemptId: ATTEMPT });
  if (url === "/api/orders") return reply(200, { ok: true, order: order() });
  return reply(200, { ok: true });
};

test("checkout defaults to persistence, shows authoritative receipt, clears cart only after success and locks repeat submission", async () => {
  const page = await checkoutPage(happyBackend);
  assert.equal(page.calls.filter(c => c.url === "/api/orders").length, 0);
  await page.submit(); assert.equal(page.raw, null); assert.equal(page.badge.textContent, "Cart (0)");
  assert.equal(page.elements["demo-confirmation"].hidden, false);
  assert.match(page.elements["confirmation-notice"].textContent, /Your order is saved/);
  assert.equal(page.elements["delivery-fields"].disabled, true); assert(page.elements["confirmation-heading"].focused);
  await page.submit(); assert.equal(page.calls.filter(c => c.url === "/api/orders").length, 1);
});

test("checkout failure preserves cart and fields; clearing failure accurately preserves a saved receipt", async () => {
  const page = await checkoutPage(url => url === "/api/orders" ? reply(409, { ok: false, code: "SIMULATED_FAILURE" }) : happyBackend(url));
  const original = page.raw; await page.submit(); assert.equal(page.raw, original);
  assert.equal(page.elements["recipient-name"].value, delivery.name);
  assert.equal(vm.runInContext("confirmedOrder", page.context), null);
  const blocked = await checkoutPage(happyBackend, { clearFail: true }); await blocked.submit();
  assert.notEqual(blocked.raw, null); assert.match(blocked.elements["cart-clear-status"].textContent, /could not be cleared/);
  assert.equal(blocked.elements["demo-confirmation"].hidden, false);
});

test("checkout displays a changed database quote and requires explicit renewed review", async () => {
  let changed = false, posted = 0, created = 0;
  const newMeals = meals.map(m => ({ ...m, price_fcfa: m.id === "classic-burger" ? 3000 : m.price_fcfa }));
  const page = await checkoutPage(url => {
    if (url === "/api/checkout-state") return state(null);
    if (url === "/api/checkout-attempts") return reply(201, { attemptId: ++created === 1 ? ATTEMPT : NEXT });
    if (url === "/api/orders" && ++posted === 1) {
      changed = true;
      return reply(409, { ok: false, code: "PRICE_CHANGED", items: order(3000).items,
        subtotal_fcfa: 6000, delivery_fee_fcfa: 0, total_fcfa: 6000 });
    }
    return reply(200, url === "/api/orders" ? { ok: true, order: order(3000) } : { ok: true });
  }, { catalogue: () => changed ? newMeals : meals });
  await page.submit(); assert.equal(posted, 1);
  assert.equal(page.elements["checkout-total"].textContent, "6000 FCFA");
  assert.match(page.elements["checkout-status"].textContent, /Review/);
  assert.notEqual(page.raw, null); assert.equal(vm.runInContext("confirmedOrder", page.context), null);
  await page.submit(); assert.equal(posted, 2); assert.equal(created, 2); assert.equal(page.raw, null);
});

test("checkout lost response can retry frozen payload; refresh recovery works with empty cart without resubmission", async () => {
  let posts = 0;
  const page = await checkoutPage(url => url === "/api/orders" && ++posts === 1 ? Promise.reject(new Error("lost response")) : happyBackend(url));
  await page.submit(); assert.notEqual(page.raw, null); assert.equal(page.elements["delivery-fields"].disabled, true);
  assert.equal(page.elements["retry-order"].hidden, false);
  await page.elements["retry-order"].events.click(); assert.equal(page.raw, null);
  const requests = page.calls.filter(c => c.url === "/api/orders"); assert.deepEqual(requests[0].body, requests[1].body);
  const refreshed = await checkoutPage(url => {
    if (url === "/api/checkout-state") return state({ id: ATTEMPT, state: "uncertain", orderId: null });
    if (url.endsWith("/recover")) return reply(200, { ok: true, order: order() });
    return reply(200, { ok: true });
  }, { empty: true });
  assert.equal(refreshed.redirects.length, 0); assert.equal(refreshed.elements["retry-order"].hidden, true);
  await refreshed.elements["recover-confirmation"].events.click();
  assert.equal(refreshed.elements["demo-confirmation"].hidden, false);
  assert(refreshed.calls.every(c => c.url !== "/api/orders"));
});

test("empty checkout with no previous authorization redirects; explicit learning mode never invokes persistent submission", async () => {
  const empty = await checkoutPage(happyBackend, { empty: true }); assert.deepEqual(empty.redirects, ["cart.html#empty-checkout"]);
  const learning = await checkoutPage(happyBackend);
  learning.elements["checkout-mode"].value = "mock";
  learning.elements["checkout-mode"].events.change(); await tick(); await learning.submit();
  assert(learning.calls.every(c => c.url !== "/api/orders"));
  assert.match(learning.elements["confirmation-notice"].textContent, /This preview is not saved and disappears when you refresh/);
});
