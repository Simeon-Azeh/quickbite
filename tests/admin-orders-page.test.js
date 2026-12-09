import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const order = () => ({ id: "33333333-3333-4333-8333-333333333333", reference: "QB-DEMO-ORDER", status: "pending", created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-07T10:00:00Z",
  subtotal_fcfa: 5000, delivery_fee_fcfa: 0, total_fcfa: 5000, payment_method: "simulated", payment_status: "simulated_success",
  delivery: { name: "Demo Customer", phone: "000000000", address: "123 Example Street, Demo City", instructions: "Fictional only" },
  items: [{ name: "Historical Burger", quantity: 2, unit_price_fcfa: 2500, line_total_fcfa: 5000 }] });
async function page() {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.value = ""; this.textContent = ""; this.hidden = false; }
    append(...items) { for (const item of items) this.children.push(...(item.tag === "fragment" ? item.children : [item])); }
    replaceChildren(...items) { this.children = []; this.append(...items); }
    setAttribute() {}
    addEventListener(type, fn) { this.events[type] = fn; }
    querySelectorAll(tag) { return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)]); }
    focus() { this.focused = true; }
  }
  const elements = {}, events = {}, calls = [], dispatched = [];
  const state = { order: order(), fail: false, detailWait: null, empty: false };
  const document = { getElementById: id => elements[id] ||= new Element(id), createElement: tag => new Element(tag), createDocumentFragment: () => new Element("fragment") };
  const window = { addEventListener: (name, fn) => { events[name] = fn; }, dispatchEvent: event => { dispatched.push(event.type); events[event.type]?.(event); } };
  const request = async (path, body, method) => {
    calls.push({ path, body: body && JSON.parse(JSON.stringify(body)), method });
    if (state.fail) throw new Error("Order changed. Reload details.");
    if (path.startsWith("orders?page=")) return { orders: state.empty ? [] : [structuredClone(state.order)], page: Number(path.split("=")[1]), has_more: false };
    if (method === "PATCH") { state.order.status = body.next_status; state.order.updated_at = "2026-12-07T11:00:00Z"; }
    if (state.detailWait) await state.detailWait;
    return { ok: true, order: structuredClone(state.order) };
  };
  vm.runInNewContext(await readFile(new URL("../admin-orders-page.js", import.meta.url), "utf8"), { document, window, Event });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  events["quickbite:admin-ready"]({ detail: { request } }); await settle();
  const view = () => elements["orders-list"].querySelectorAll("button")[0].events.click();
  const submit = () => elements["order-status-form"].events.submit({ preventDefault() {} });
  const allText = element => element.textContent + " " + element.children.map(allText).join(" ");
  return { elements, state, calls, dispatched, view, submit, settle, allText, end: () => events["quickbite:admin-ended"]() };
}

test("order interface loads private details on demand and renders historical data read-only", async () => {
  const p = await page();
  assert.equal(p.calls.length, 1);
  assert(!p.allText(p.elements["orders-list"]).includes("Demo Customer"));
  p.view(); await p.settle();
  const details = p.allText(p.elements["order-detail-content"]);
  assert.match(details, /Historical Burger: 2 × 2,500 FCFA = 5,000 FCFA/);
  assert.match(details, /Demo Customer/); assert.match(details, /Delivery fee: 0 FCFA/);
  assert.equal(p.elements["order-detail-content"].querySelectorAll("input").length, 0);
  assert.deepEqual(p.elements["order-next-status"].children.map(item => item.value), ["preparing", "cancelled"]);
});

test("successful status save sends no financial fields, refreshes the list and signals overview refresh", async () => {
  const p = await page(); p.view(); await p.settle();
  p.elements["order-next-status"].value = "cancelled";
  await p.submit();
  const update = p.calls.find(call => call.method === "PATCH");
  assert.deepEqual(Object.keys(update.body).sort(), ["expected_status","expected_updated_at","next_status"]);
  assert.equal(update.body.expected_status, "pending"); assert.equal(update.body.next_status, "cancelled");
  assert(p.dispatched.includes("quickbite:orders-changed"));
  assert.equal(p.elements["order-status-form"].hidden, true);
  assert.equal(p.elements["order-final-status"].hidden, false);
  assert.match(p.allText(p.elements["orders-list"]), /Cancelled/);
  assert.match(p.elements["orders-status"].textContent, /Status saved/);
});

test("invalid or conflicting changes do not announce success and require renewed detail review", async () => {
  const p = await page(); p.view(); await p.settle();
  const before = p.calls.length;
  p.elements["order-next-status"].value = "delivered"; await p.submit();
  assert.equal(p.calls.length, before);
  p.elements["order-next-status"].value = "preparing"; p.state.fail = true; await p.submit();
  assert.equal(p.elements["order-status-save"].disabled, true);
  assert.match(p.elements["orders-status"].textContent, /not confirmed/);
  assert(!p.dispatched.includes("quickbite:orders-changed"));
  p.state.fail = false; p.elements["order-reload"].events.click(); await p.settle();
  assert.equal(p.elements["order-status-save"].disabled, false);
});

test("sign-out erases delivery details and ignores an in-flight detail response", async () => {
  const p = await page(); p.view(); await p.settle();
  let release; p.state.detailWait = new Promise(resolve => { release = resolve; });
  p.elements["order-reload"].events.click();
  p.end(); release(); await p.settle();
  assert.equal(p.elements["order-detail-content"].children.length, 0);
  assert.equal(p.elements["orders-list"].children.length, 0);
  assert.equal(p.elements["order-detail"].hidden, true);
  assert.equal(p.elements["orders-refresh"].disabled, true);
});
