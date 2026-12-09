import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

async function page(request) {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.textContent = ""; this.hidden = false; this.attributes = {}; }
    append(...items) { for (const item of items) this.children.push(...(item.tag === "fragment" ? item.children : [item])); }
    replaceChildren(...items) { this.children = []; this.append(...items); }
    addEventListener(type, fn) { this.events[type] = fn; }
    setAttribute(key, value) { this.attributes[key] = value; }
  }
  const elements = {};
  const events = {};
  const document = { getElementById: id => elements[id] ||= new Element(id), createElement: tag => new Element(tag), createDocumentFragment: () => new Element("fragment") };
  document.getElementById("dashboard-content").hidden = true;
  const window = { addEventListener: (name, fn) => { events[name] = fn; } };
  const source = await readFile(new URL("../admin-dashboard.js", import.meta.url), "utf8");
  vm.runInNewContext(source, { document, window });
  const ready = () => events["quickbite:admin-ready"]({ detail: { request } });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return { elements, ready, settle, changed: () => events["quickbite:orders-changed"](), end: () => events["quickbite:admin-ended"]() };
}
const order = (status = "pending") => ({ reference: "QB-DEMO-TEST", status, created_at: "2026-12-07T10:00:00Z", total_fcfa: 5000 });
const data = (orders = []) => ({ metrics: { non_cancelled_order_count: "2", simulated_order_value_fcfa: "9000" }, recent_orders: orders });

test("overview waits for authorization, announces loading, and safely renders real-response fields", async () => {
  let finish, calls = 0;
  const p = await page(async path => { calls++; assert.equal(path, "dashboard"); return new Promise(resolve => { finish = resolve; }); });
  assert.equal(calls, 0);
  p.ready();
  assert.equal(calls, 1); assert.equal(p.elements["dashboard-content"].hidden, true);
  assert.match(p.elements["dashboard-status"].textContent, /Loading/);
  assert.equal(p.elements["dashboard-refresh"].disabled, true);
  const injected = order(); injected.reference = "<img src=x onerror=alert(1)>";
  finish(data([injected, order("cancelled")]));
  await p.settle();
  assert.equal(p.elements["dashboard-order-count"].textContent, "2");
  assert.equal(p.elements["dashboard-order-value"].textContent, "9,000 FCFA");
  assert.equal(p.elements["dashboard-content"].hidden, false);
  const cards = p.elements["dashboard-recent-orders"].children;
  assert.equal(cards.length, 2); assert.equal(cards[0].children[0].tag, "h4");
  assert.equal(cards[0].children[0].textContent, injected.reference);
  assert.equal(cards[1].children[1].textContent, "Status: Cancelled");
  assert.equal(cards[0].children[2].children[0].dateTime, injected.created_at);
});

test("overview error is distinct from empty catalogue and Retry restores zero figures", async () => {
  let fails = true;
  const p = await page(async () => {
    if (fails) throw new Error("PRIVATE UPSTREAM");
    return { metrics: { non_cancelled_order_count: "0", simulated_order_value_fcfa: "0" }, recent_orders: [] };
  });
  p.ready(); await p.settle();
  assert.equal(p.elements["dashboard-error"].hidden, false);
  assert.equal(p.elements["dashboard-content"].hidden, true);
  assert(!p.elements["dashboard-error-message"].textContent.includes("PRIVATE"));
  fails = false;
  await p.elements["dashboard-retry"].events.click();
  assert.equal(p.elements["dashboard-error"].hidden, true);
  assert.equal(p.elements["dashboard-content"].hidden, false);
  assert.equal(p.elements["dashboard-order-count"].textContent, "0");
  assert.equal(p.elements["dashboard-order-value"].textContent, "0 FCFA");
  assert.equal(p.elements["dashboard-empty"].hidden, false);
});

test("overview prevents overlapping refreshes and clears/ignores responses after sign-out", async () => {
  let finish, calls = 0;
  const p = await page(async () => { calls++; return new Promise(resolve => { finish = resolve; }); });
  p.ready();
  await p.elements["dashboard-refresh"].events.click();
  assert.equal(calls, 1);
  p.end(); finish(data([order()])); await p.settle();
  assert.equal(p.elements["dashboard-content"].hidden, true);
  assert.equal(p.elements["dashboard-recent-orders"].children.length, 0);
  assert.equal(p.elements["dashboard-refresh"].disabled, true);
  assert.match(p.elements["dashboard-status"].textContent, /Signed out/);
});

test("overview formats aggregate FCFA exactly beyond JavaScript safe integer range", async () => {
  const p = await page(async () => ({ metrics: { non_cancelled_order_count: "9999999999999999", simulated_order_value_fcfa: "19800000000000000000" }, recent_orders: [] }));
  p.ready(); await p.settle();
  assert.equal(p.elements["dashboard-order-value"].textContent, "19,800,000,000,000,000,000 FCFA");
});

test("overview fetches fresh database metrics after a successful order change", async () => {
  let calls = 0;
  const p = await page(async () => {
    calls++;
    return { metrics: { non_cancelled_order_count: calls === 1 ? "2" : "1", simulated_order_value_fcfa: calls === 1 ? "9000" : "5000" }, recent_orders: [order()] };
  });
  p.ready(); await p.settle();
  assert.equal(p.elements["dashboard-order-value"].textContent, "9,000 FCFA");
  p.changed(); await p.settle();
  assert.equal(p.elements["dashboard-order-count"].textContent, "1");
  assert.equal(p.elements["dashboard-order-value"].textContent, "5,000 FCFA");
});

test("order changes during an overview load queue a fresh metrics read", async () => {
  let finish, calls = 0;
  const p = await page(async () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { finish = resolve; });
    return { metrics: { non_cancelled_order_count: "1", simulated_order_value_fcfa: "5000" }, recent_orders: [] };
  });
  p.ready(); p.changed();
  finish(data([order()])); await p.settle();
  assert.equal(calls, 2);
  assert.equal(p.elements["dashboard-order-value"].textContent, "5,000 FCFA");
});
